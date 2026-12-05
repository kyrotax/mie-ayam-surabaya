const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Client, LocalAuth } = require("whatsapp-web.js");

const demoNumber = process.argv[2];
if (!/^62\d{8,13}$/.test(demoNumber ?? "")) {
  console.error("Gunakan: npm run whatsapp:demo -- 628xxxxxxxxxx");
  process.exit(1);
}

const port = Number(process.env.WHATSAPP_DEMO_WEB_PORT || 18981);
const webhookToken = process.env.WHATSAPP_API_TOKEN?.trim();
if (!webhookToken) {
  console.error("Isi WHATSAPP_API_TOKEN di environment web sebelum menjalankan bot.");
  process.exit(1);
}
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("WHATSAPP_DEMO_WEB_PORT harus berupa nomor port yang valid.");
  process.exit(1);
}

const browserPath = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
  .filter(Boolean)
  .flatMap(root => [
    path.join(root, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
  ])
  .find(candidate => fs.existsSync(candidate));

const client = new Client({
  authStrategy: new LocalAuth({
    clientId: demoNumber,
    dataPath: path.join(process.env.LOCALAPPDATA || os.homedir(), "MieAyamDemo", "whatsapp-web"),
  }),
  puppeteer: { headless: false, executablePath: browserPath },
});

const ADMIN_COOLDOWN_MS = 30 * 60 * 1000; // 30 menit jeda setelah admin membalas manual
const adminPausedUntil = new Map();
const botSentIds = new Set();
const botPendingChats = new Map();

function isOwnOrNonPersonalMessage(message) {
  const selfWid = client.info?.wid?._serialized;
  return Boolean(
    message.fromMe ||
      message.id?.fromMe ||
      message.isStatus ||
      (selfWid && message.from === selfWid) ||
      !/@(?:c\.us|lid)$/.test(message.from || "")
  );
}

let ready = false;
client.on("qr", () => {
  console.log("Scan QR di jendela WhatsApp Web menggunakan Perangkat tertaut di HP demo.");
});
client.on("ready", async () => {
  if (client.info.wid.user !== demoNumber) {
    console.error("Nomor tertaut berbeda dari nomor demo. Sesi akan dilepas.");
    try {
      await client.logout();
    } catch {
      await client.destroy();
    }
    process.exitCode = 1;
    return;
  }
  ready = true;
  console.log("Nomor demo tertaut. Bot siap menerima chat pribadi (maks 3 balasan, cooldown 30 menit).");
});
client.on("auth_failure", () => console.error("Autentikasi WhatsApp gagal."));
client.on("disconnected", () => {
  ready = false;
  console.log("Perangkat demo terputus dari WhatsApp.");
});

// Deteksi pesan keluar manual oleh admin dari HP/WA Web agar bot langsung jeda 30 menit
client.on("message_create", message => {
  if (!ready || !message.fromMe) return;
  const targetChat = message.to;
  if (!/@(?:c\.us|lid)$/.test(targetChat || "")) return;

  const msgId = message.id?._serialized;
  if (msgId && botSentIds.has(msgId)) {
    botSentIds.delete(msgId);
    return;
  }

  const pendingUntil = botPendingChats.get(targetChat);
  if (pendingUntil && Date.now() < pendingUntil) {
    return;
  }

  adminPausedUntil.set(targetChat, Date.now() + ADMIN_COOLDOWN_MS);
  console.log(`Admin membalas manual ke ${targetChat}. Chatbot jeda 30 menit untuk nomor ini.`);
});

client.on("message", async message => {
  const text = message.body?.trim();
  if (!ready || message.type !== "chat" || !text || isOwnOrNonPersonalMessage(message)) {
    return;
  }

  const pausedUntil = adminPausedUntil.get(message.from);
  if (pausedUntil) {
    if (Date.now() < pausedUntil) {
      console.log(`Chatbot dijeda untuk ${message.from} (menunggu/ditangani admin).`);
      return;
    }
    adminPausedUntil.delete(message.from);
  }

  let reply = "Pesan maksimal 1000 karakter. Silakan kirim pertanyaan yang lebih singkat.";
  try {
    if (text.length <= 1000) {
      const response = await fetch(`http://127.0.0.1:${port}/api/whatsapp/webhook`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${webhookToken}`,
        },
        body: JSON.stringify({
          message: text,
          senderId: message.from.replace(/@(?:c\.us|lid)$/, "").replace(/^(\d+)$/, "+$1"),
          platform: "whatsapp",
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (!response.ok) throw new Error(`Chatbot HTTP ${response.status}`);
      const data = await response.json();
      if (data.skipReply) {
        console.log(`Batas 3x balasan WA untuk ${message.from} tercapai (cooldown 30 menit aktif).`);
        return;
      }
      if (typeof data.reply !== "string" || !data.reply.trim()) throw new Error("Balasan chatbot kosong");
      reply = data.reply;
    }
  } catch (error) {
    console.error("Chatbot tidak dapat memproses pesan:", error.message);
    reply = "Maaf, chatbot sedang tidak bisa menjawab. Silakan coba lagi sebentar.";
  }
  try {
    botPendingChats.set(message.from, Date.now() + 10000);
    const sent = await message.reply(reply);
    if (sent?.id?._serialized) {
      botSentIds.add(sent.id._serialized);
    }
    console.log("Balasan WhatsApp dikirim.");
  } catch (error) {
    console.error("Balasan WhatsApp gagal dikirim:", error.message);
  } finally {
    setTimeout(() => botPendingChats.delete(message.from), 3000);
  }
});

client.initialize().catch(error => {
  console.error("WhatsApp Web gagal dimulai:", error.message);
  process.exitCode = 1;
});
