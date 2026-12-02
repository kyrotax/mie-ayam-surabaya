"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
  X,
} from "lucide-react";
import type { SessionUser } from "@/lib/admin/types";
import { can, type Action } from "@/lib/admin/permissions";
import { logoutAction } from "@/app/admin/login/actions";
import { saveAccountProfile, updateAccountPassword } from "./actions";

const accountCapabilities: Array<{ action: Action; label: string }> = [
  { action: "edit_store_status", label: "Ubah status buka/tutup warung" },
  { action: "create_order", label: "Catat pesanan (foto & manual)" },
  { action: "manage_confirmed_order", label: "Hapus transaksi terkonfirmasi" },
  { action: "manage_chatbot", label: "Atur pesan otomatis saat tutup" },
  { action: "manage_menu", label: "Ubah menu dan harga" },
  { action: "view_reports", label: "Lihat & ekspor laporan penjualan" },
  { action: "manage_users", label: "Pengaturan toko & tambah akun Admin" },
];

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
    context.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      canvas.width,
      canvas.height
    );
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error())),
        "image/jpeg",
        0.86
      )
    );
  } finally {
    bitmap.close();
  }
}

export function AccountForm({ account }: { account: SessionUser }) {
  const router = useRouter();
  const [savedName, setSavedName] = useState(account.name);
  const [name, setName] = useState(account.name);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [profileStatus, setProfileStatus] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!photo) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function selectPhoto(file?: File) {
    if (!file) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setProfileStatus({
        type: "error",
        text: "Pilih foto JPG, PNG, atau WebP berukuran maksimal 5 MB.",
      });
      return;
    }
    setBusy(true);
    try {
      setPhoto(await thumbnail(file));
      setProfileStatus({
        type: "info",
        text: "Foto baru siap disimpan. Tekan Simpan perubahan untuk menerapkan.",
      });
    } catch {
      setProfileStatus({
        type: "error",
        text: "Foto tidak bisa dibaca. Pilih berkas lain.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProfileStatus({ type: "info", text: "Menyimpan perubahan profil..." });
    try {
      const form = new FormData();
      form.set("name", name);
      if (photo) form.set("avatar", photo, "avatar.jpg");
      const result = await saveAccountProfile(account.uid, form);
      if (result.name === undefined) {
        setProfileStatus({ type: "error", text: result.error });
        return;
      }
      setSavedName(result.name);
      setName(result.name);
      setPhoto(null);
      setProfileStatus({ type: "success", text: "Perubahan profil tersimpan." });
      router.refresh();
    } catch {
      setProfileStatus({
        type: "error",
        text: "Penyimpanan belum terkonfirmasi. Periksa koneksi dan muat ulang.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordBusy) return;
    if (newPassword.length < 8) {
      setPasswordStatus({
        type: "error",
        text: "Kata sandi baru minimal harus 8 karakter.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordStatus({
        type: "error",
        text: "Konfirmasi kata sandi tidak cocok.",
      });
      return;
    }

    setPasswordBusy(true);
    setPasswordStatus(null);
    try {
      const form = new FormData();
      form.set("newPassword", newPassword);
      form.set("confirmPassword", confirmPassword);
      const result = await updateAccountPassword(account.uid, form);
      if ("error" in result && result.error) {
        setPasswordStatus({ type: "error", text: result.error });
        return;
      }
      setNewPassword("");
      setConfirmPassword("");
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setPasswordStatus({
        type: "success",
        text: "Kata sandi berhasil diperbarui untuk sesi login berikutnya.",
      });
    } catch {
      setPasswordStatus({
        type: "error",
        text: "Pembaruan kata sandi gagal diproses. Coba lagi.",
      });
    } finally {
      setPasswordBusy(false);
    }
  }

  const image = preview || account.avatarUrl;
  const roleLabel = account.role === "owner" ? "Owner" : "Admin";
  const hasProfileChanges = Boolean(photo) || name.trim() !== savedName;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.4fr)]">
      {/* Kolom Kiri: Kartu Identitas & Ringkasan Akses */}
      <aside className="overflow-hidden rounded-[22px] border border-[#DED8D1] bg-white shadow-[0_10px_28px_rgba(46,31,21,0.05)] lg:sticky lg:top-6">
        <div className="admin-hero-gradient relative overflow-hidden p-6 text-white sm:p-7">
          <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full border border-[#F5B53C]/25" aria-hidden="true" />
          <div className="relative flex flex-col items-start gap-4">
            <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-[#F5B53C] bg-[#FFF8ED] text-3xl font-bold text-[#A30D15] shadow-md">
              {image ? (
                <img src={image} alt={`Foto profil ${savedName}`} className="h-full w-full object-cover" />
              ) : (
                (name.trim() || savedName).charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0 w-full">
              <div className="flex flex-wrap items-center gap-2">
                <p className="break-words text-xl font-semibold tracking-[-0.02em] text-white">
                  {name.trim() || savedName}
                </p>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#FFF3D6]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {roleLabel}
                </span>
              </div>
              <p className="mt-1 break-all text-xs text-[#FDECEB]">{account.email}</p>
            </div>
          </div>
        </div>

        <div className="space-y-5 p-6">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#635552]">
              Hak akses akun
            </h2>
            <ul className="mt-3 space-y-2.5">
              {accountCapabilities.map((cap) => {
                const allowed = can(account.role, cap.action);
                return (
                  <li key={cap.action} className="flex items-start gap-2.5 text-xs">
                    {allowed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#276B2B]" aria-hidden="true" />
                    ) : (
                      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#8A7E75]" aria-hidden="true" />
                    )}
                    <span className={allowed ? "text-[#1F1514]" : "text-[#74675E]"}>
                      {cap.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="border-t border-[#ECE6DF] pt-4">
            <form action={logoutAction}>
              <button
                type="submit"
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[11px] border border-[#E7B9B2] bg-[#FDECEB]/60 px-4 text-xs font-semibold text-[#A30D15] transition-colors hover:bg-[#FDECEB]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Keluar dari panel</span>
              </button>
            </form>
          </div>
        </div>
      </aside>

      {/* Kolom Kanan: Form Profil & Form Keamanan */}
      <div className="space-y-6">
        <form
          onSubmit={submitProfile}
          className="space-y-5 rounded-[22px] border border-[#DED8D1] bg-white p-6 shadow-[0_6px_18px_rgba(46,31,21,0.03)] sm:p-7"
        >
          <div className="border-b border-[#ECE6DF] pb-4">
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#1F1514]">
              Profil pengelola
            </h2>
            <p className="mt-1 text-xs text-[#635552]">
              Nama tampilan dan foto profil akan muncul di sidebar panel dan log aktivitas.
            </p>
          </div>

          <div className="flex flex-col gap-4 rounded-[16px] border border-[#ECE6DF] bg-[#FAF7F5] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full border border-[#D4CBC2] bg-white text-lg font-bold text-[#A30D15]">
                {image ? (
                  <img src={image} alt="" className="h-full w-full object-cover" />
                ) : (
                  savedName.charAt(0).toUpperCase()
                )}
              </div>
              <div>
                <p className="text-xs font-semibold text-[#1F1514]">Foto profil</p>
                <p className="mt-0.5 text-[11px] text-[#635552]">
                  JPG, PNG, atau WebP maksimal 5 MB. Dipotong persegi otomatis.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={picker}
                hidden
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  void selectPhoto(file);
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => picker.current?.click()}
                className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-[#CFC7BF] bg-white px-3.5 text-xs font-semibold text-[#1F1514] transition-colors hover:border-[#C8101A] hover:text-[#A30D15]"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>{image ? "Ganti foto" : "Pilih foto"}</span>
              </button>
              {photo && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPhoto(null);
                    setProfileStatus(null);
                  }}
                  className="inline-flex min-h-10 items-center gap-1 rounded-[10px] border border-[#E5DFD8] bg-white px-3 text-xs font-medium text-[#635552] hover:text-[#1F1514]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Batal</span>
                </button>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="account-name" className="text-xs font-semibold text-[#1F1514]">
                Nama tampilan
              </label>
              <span className="text-[11px] text-[#635552] tabular-nums">
                {name.trim().length}/80
              </span>
            </div>
            <input
              id="account-name"
              required
              maxLength={80}
              autoComplete="name"
              value={name}
              disabled={busy}
              onChange={(event) => {
                setName(event.target.value);
                setProfileStatus(null);
              }}
              className="mt-2 block min-h-11 w-full rounded-[11px] border border-[#CFC7BF] bg-white px-3.5 text-sm text-[#1F1514] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15 disabled:bg-[#F3EFE9]"
            />
          </div>

          <div className="flex items-start gap-3 rounded-[14px] border border-[#ECE6DF] bg-[#FAF7F5] px-4 py-3.5">
            <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#635552]" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#1F1514]">Email masuk</p>
              <p className="mt-0.5 break-all text-xs text-[#51463E]">{account.email}</p>
              <p className="mt-1 text-[11px] text-[#635552]">
                Email dikelola melalui autentikasi panel dan digunakan sebagai identitas login.
              </p>
            </div>
          </div>

          {profileStatus && (
            <div
              role={profileStatus.type === "error" ? "alert" : "status"}
              className={`flex items-start gap-2.5 rounded-[12px] border px-3.5 py-3 text-xs font-medium ${
                profileStatus.type === "error"
                  ? "border-[#E7B9B2] bg-[#FDECEB] text-[#A30D15]"
                  : profileStatus.type === "success"
                  ? "border-[#B8DFBC] bg-[#EEF8EF] text-[#276B2B]"
                  : "border-[#E5DFD8] bg-[#FAF7F5] text-[#51463E]"
              }`}
            >
              {profileStatus.type === "error" ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{profileStatus.text}</span>
            </div>
          )}

          <div className="flex items-center justify-end border-t border-[#ECE6DF] pt-4">
            <button
              disabled={busy || !name.trim() || !hasProfileChanges}
              type="submit"
              className="admin-pill-gradient min-h-11 rounded-[11px] px-5 text-xs font-semibold text-white shadow-[0_8px_20px_-6px_rgba(200,16,26,0.45)] transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:bg-none disabled:bg-[#E5DFD8] disabled:text-[#62574F] disabled:shadow-none"
            >
              {busy ? "Menyimpan..." : "Simpan perubahan"}
            </button>
          </div>
        </form>

        {/* Form Keamanan & Ubah Kata Sandi */}
        <form
          onSubmit={submitPassword}
          className="space-y-5 rounded-[22px] border border-[#DED8D1] bg-white p-6 shadow-[0_6px_18px_rgba(46,31,21,0.03)] sm:p-7"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[#ECE6DF] pb-4">
            <div>
              <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#1F1514]">
                Keamanan & kata sandi
              </h2>
              <p className="mt-1 text-xs text-[#635552]">
                Perbarui kata sandi masuk panel secara berkala minimal 8 karakter.
              </p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#FDECEB] text-[#C8101A]">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="new-password" className="text-xs font-semibold text-[#1F1514]">
                Kata sandi baru
              </label>
              <div className="relative mt-2">
                <input
                  id="new-password"
                  type={showNewPassword ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  value={newPassword}
                  disabled={passwordBusy}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setPasswordStatus(null);
                  }}
                  placeholder="Minimal 8 karakter"
                  className="min-h-11 w-full rounded-[11px] border border-[#CFC7BF] bg-white pl-3.5 pr-12 text-sm text-[#1F1514] placeholder:text-[#8A7E75] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-pressed={showNewPassword}
                  aria-label={showNewPassword ? "Sembunyikan kata sandi baru" : "Tampilkan kata sandi baru"}
                  className="absolute inset-y-0 right-1 my-auto flex h-10 w-10 items-center justify-center rounded-[9px] text-[#635552] hover:bg-[#FAF7F5] hover:text-[#1F1514]"
                >
                  {showNewPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="confirm-password" className="text-xs font-semibold text-[#1F1514]">
                Konfirmasi kata sandi baru
              </label>
              <div className="relative mt-2">
                <input
                  id="confirm-password"
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  value={confirmPassword}
                  disabled={passwordBusy}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setPasswordStatus(null);
                  }}
                  placeholder="Ulangi kata sandi baru"
                  className="min-h-11 w-full rounded-[11px] border border-[#CFC7BF] bg-white pl-3.5 pr-12 text-sm text-[#1F1514] placeholder:text-[#8A7E75] focus:border-[#C8101A] focus:outline-none focus:ring-2 focus:ring-[#C8101A]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  aria-pressed={showConfirmPassword}
                  aria-label={
                    showConfirmPassword
                      ? "Sembunyikan konfirmasi kata sandi"
                      : "Tampilkan konfirmasi kata sandi"
                  }
                  className="absolute inset-y-0 right-1 my-auto flex h-10 w-10 items-center justify-center rounded-[9px] text-[#635552] hover:bg-[#FAF7F5] hover:text-[#1F1514]"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {passwordStatus && (
            <div
              role={passwordStatus.type === "error" ? "alert" : "status"}
              className={`flex items-start gap-2.5 rounded-[12px] border px-3.5 py-3 text-xs font-medium ${
                passwordStatus.type === "error"
                  ? "border-[#E7B9B2] bg-[#FDECEB] text-[#A30D15]"
                  : "border-[#B8DFBC] bg-[#EEF8EF] text-[#276B2B]"
              }`}
            >
              {passwordStatus.type === "error" ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{passwordStatus.text}</span>
            </div>
          )}

          <div className="flex items-center justify-end border-t border-[#ECE6DF] pt-4">
            <button
              type="submit"
              disabled={passwordBusy || !newPassword || !confirmPassword}
              className="inline-flex min-h-11 items-center gap-2 rounded-[11px] border border-[#C8101A] bg-white px-5 text-xs font-semibold text-[#A30D15] transition-colors hover:bg-[#FDECEB] disabled:cursor-not-allowed disabled:border-[#E5DFD8] disabled:bg-[#E5DFD8] disabled:text-[#62574F]"
            >
              {passwordBusy ? "Memperbarui..." : "Perbarui kata sandi"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
