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
  console.log("Nomor demo tertaut. Bot siap menerima chat pribadi.");
});
client.on("auth_failure", () => console.error("Autentikasi WhatsApp gagal."));
client.on("disconnected", () => {
  ready = false;
  console.log("Perangkat demo terputus dari WhatsApp.");
});

client.on("message", async message => {
  const text = message.body?.trim();
  if (!ready || message.fromMe || message.type !== "chat" || !text ||
      !/@(?:c\.us|lid)$/.test(message.from)) {
    return;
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
          senderId: message.from.replace(/@c\.us$/, "").replace(/^(\d+)$/, "+$1"),
          platform: "whatsapp",
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (!response.ok) throw new Error(`Chatbot HTTP ${response.status}`);
      const { reply: botReply } = await response.json();
      if (typeof botReply !== "string" || !botReply.trim()) throw new Error("Balasan chatbot kosong");
      reply = botReply;
    }
  } catch (error) {
    console.error("Chatbot tidak dapat memproses pesan:", error.message);
    reply = "Maaf, chatbot sedang tidak bisa menjawab. Silakan coba lagi sebentar.";
  }
  try {
    await message.reply(reply);
    console.log("Balasan WhatsApp dikirim.");
  } catch (error) {
    console.error("Balasan WhatsApp gagal dikirim:", error.message);
  }
});

client.initialize().catch(error => {
  console.error("WhatsApp Web gagal dimulai:", error.message);
  process.exitCode = 1;
});
