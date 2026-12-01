"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Camera, Mail, ShieldCheck } from "lucide-react";
import type { SessionUser } from "@/lib/admin/types";
import { saveAccountProfile } from "./actions";

async function thumbnail(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(480, side);
    const context = canvas.getContext("2d");
    if (!context) throw new Error();
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error()), "image/jpeg", 0.86));
  } finally {
    bitmap.close();
  }
}

export function AccountForm({ account }: { account: SessionUser }) {
  const [name, setName] = useState(account.name);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!photo) { setPreview(""); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function selectPhoto(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setFeedback("Pilih foto JPG, PNG, atau WebP berukuran maksimal 5 MB.");
      return;
    }
    setBusy(true);
    try {
      setPhoto(await thumbnail(file));
      setFeedback("Foto siap disimpan.");
    } catch {
      setFeedback("Foto tidak bisa dibaca. Pilih berkas lain.");
    } finally { setBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFeedback("Menyimpan profil…");
    try {
      const form = new FormData();
      form.set("name", name);
      if (photo) form.set("avatar", photo, "avatar.jpg");
      const result = await saveAccountProfile(account.uid, form);
      if (result.name === undefined) { setFeedback(result.error); return; }
      setName(result.name);
      setPhoto(null);
      setFeedback("Perubahan profil tersimpan.");
    } catch {
      setFeedback("Penyimpanan belum terkonfirmasi. Periksa koneksi dan muat ulang.");
    } finally { setBusy(false); }
  }

  const image = preview || account.avatarUrl;
  return (
    <div className="grid overflow-hidden rounded-2xl border border-[#D8D1C9] bg-white md:grid-cols-[minmax(210px,.75fr)_1.4fr]">
      <aside className="flex flex-wrap items-center gap-4 bg-[#472821] p-6 text-[#FFF7EE] md:flex-col md:items-start md:justify-center md:p-8">
        <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-full bg-[#F6E7D5] text-3xl font-semibold text-[#71392D] md:h-28 md:w-28">
          {image ? <img src={image} alt="Foto profil" className="h-full w-full object-cover" /> : account.name.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="break-words text-xl font-semibold">{account.name}</p>
          <p className="mt-1 flex items-center gap-2 text-sm text-[#E5C9B8]"><ShieldCheck size={16} />{account.role === "owner" ? "Owner" : "Admin"}</p>
        </div>
      </aside>
      <form onSubmit={submit} className="min-w-0 space-y-5 p-5 sm:p-8">
        <h2 className="text-xl font-semibold">Profil pengelola</h2>
        <div>
          <input ref={picker} hidden type="file" accept="image/jpeg,image/png,image/webp"
            onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void selectPhoto(file); }} />
          <button type="button" disabled={busy} onClick={() => picker.current?.click()} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#CFC7BF] px-4 text-sm font-semibold hover:bg-[#F6F2EC]">
            <Camera size={17} aria-hidden="true" /> Pilih foto profil
          </button>
          <p className="mt-2 text-xs text-[#6E6259]">JPG, PNG, atau WebP hingga 5 MB. Foto dipotong persegi.</p>
        </div>
        <div>
          <label htmlFor="account-name" className="text-sm font-medium">Nama tampilan</label>
          <input id="account-name" required maxLength={80} autoComplete="name" value={name} disabled={busy}
            onChange={event => { setName(event.target.value); setFeedback(""); }}
            className="mt-2 block min-h-11 w-full rounded-lg border border-[#CFC7BF] px-3 focus:outline-[#8D0D00]" />
        </div>
        <div className="flex items-start gap-3 border-y border-[#E5DFD8] py-4">
          <Mail size={18} className="mt-1 shrink-0 text-[#74675E]" aria-hidden="true" />
          <div><p className="text-xs text-[#6E6259]">Email masuk</p><p className="break-all text-sm">{account.email}</p></div>
        </div>
        <button disabled={busy || !name.trim() || (!photo && name.trim() === account.name)} type="submit"
          className="min-h-11 rounded-lg bg-[#8D0D00] px-5 text-sm font-semibold text-white hover:bg-[#731208] disabled:bg-[#E5DFD8] disabled:text-[#62574F]">
          Simpan perubahan
        </button>
        <p role="status" className="text-sm text-[#51463E] empty:hidden">{feedback}</p>
      </form>
    </div>
  );
}
