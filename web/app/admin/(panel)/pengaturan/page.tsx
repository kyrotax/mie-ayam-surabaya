import Link from "next/link";
import {
  CheckCircle2,
  ChevronRight,
  FileText,
  Lock,
  MessageSquare,
  ScanLine,
  Settings,
  ShieldCheck,
  Store,
  UserRound,
  UsersRound,
  UtensilsCrossed,
} from "lucide-react";
import { getPanelAccount } from "@/lib/admin/auth/account";
import { can, type Action } from "@/lib/admin/permissions";
import { PageHeader } from "@/components/admin/ui/PageHeader";

const mainSettings = [
  {
    href: "/admin/pengguna",
    label: "Manajemen akun staf",
    detail: "Tambah akun Admin/Kasir baru, pantau profil aktif, reset kata sandi, dan nonaktifkan akses.",
    badge: "Owner",
    icon: UsersRound,
  },
  {
    href: "/admin/akun",
    label: "Akun saya",
    detail: "Ubah foto profil, nama tampilan, kata sandi masuk, dan lihat hak akses akun.",
    badge: "Profil",
    icon: UserRound,
  },
  {
    href: "/admin/konten",
    label: "Konten situs publik",
    detail: "Atur profil warung, galeri foto, testimoni pelanggan, serta tautan WhatsApp dan Maps.",
    badge: "Publik",
    icon: FileText,
  },
  {
    href: "/admin/kurasi-ocr",
    label: "Kurasi OCR & model",
    detail: "Tinjau potongan nota hasil koreksi kasir sebelum masuk batch pelatihan ulang.",
    badge: "OCR",
    icon: ScanLine,
  },
];

const operationalShortcuts = [
  { href: "/admin/toko", label: "Toko dan jadwal", detail: "Status buka/tutup & libur", icon: Store },
  { href: "/admin/menu", label: "Menu dan harga", detail: "Daftar menu & alias nota", icon: UtensilsCrossed },
  { href: "/admin/chatbot", label: "Pesan otomatis", detail: "Balasan tutup & log chat", icon: MessageSquare },
];

const capabilityItems: Array<{ action: Action; label: string }> = [
  { action: "edit_store_status", label: "Buka dan tutup status warung" },
  { action: "create_order", label: "Catat pesanan dari foto & manual" },
  { action: "manage_confirmed_order", label: "Hapus pesanan terkonfirmasi" },
  { action: "manage_menu", label: "Ubah daftar menu, harga, dan stok" },
  { action: "view_reports", label: "Akses laporan penjualan & ekspor CSV" },
  { action: "manage_users", label: "Kelola akun Admin, konten, & kurasi OCR" },
];

export default async function SettingsPage() {
  const account = await getPanelAccount();
  const roleLabel = account.role === "owner" ? "Owner" : "Admin";

  return (
    <div className="max-w-5xl space-y-6 pb-8">
      <section className="flex flex-col gap-5 pt-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#C8101A]">
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Konfigurasi panel</span>
          </div>
          <h1 className="text-[30px] font-semibold leading-none tracking-[-0.05em] text-[#1F1514] sm:text-[36px]">
            Pengaturan
          </h1>
          <p className="mt-2 max-w-xl text-[13px] leading-5 text-[#635552]">
            Kelola akun pengelola, konten halaman publik, dan konfigurasi kurasi OCR dalam satu tempat.
          </p>
        </div>
      </section>

      {/* Kartu Ringkasan Akun Aktif */}
      <section
        aria-labelledby="active-account-heading"
        className="admin-hero-gradient relative overflow-hidden rounded-[22px] p-6 text-white shadow-[0_16px_36px_rgba(90,10,14,0.2)] sm:p-7"
      >
        <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full border border-[#F5B53C]/25" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-16 right-16 h-40 w-40 rounded-full border border-[#F5B53C]/15" aria-hidden="true" />

        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4 min-w-0">
            <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-[#F5B53C] bg-[#FFF8ED] text-2xl font-bold text-[#A30D15]">
              {account.avatarUrl ? (
                <img src={account.avatarUrl} alt={`Foto ${account.name}`} className="h-full w-full object-cover" />
              ) : (
                account.name.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="active-account-heading" className="truncate text-xl font-semibold tracking-[-0.025em] text-white sm:text-2xl">
                  {account.name}
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#FFF3D6]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {roleLabel}
                </span>
              </div>
              <p className="mt-1 truncate text-sm text-[#FDECEB]">{account.email}</p>
            </div>
          </div>

          <Link
            href="/admin/akun"
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 self-start rounded-[12px] bg-[#FFF9F0] px-4 text-xs font-semibold text-[#A30D15] shadow-sm transition-colors hover:bg-[#FFF0D4] sm:self-auto"
          >
            <UserRound className="h-4 w-4" aria-hidden="true" />
            <span>Kelola akun saya</span>
          </Link>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.35fr_0.85fr]">
        {/* Kolom Kiri: Daftar Modul Pengaturan */}
        <section aria-labelledby="settings-modules-heading" className="space-y-3">
          <h2 id="settings-modules-heading" className="text-sm font-semibold text-[#51463E]">
            Modul pengaturan
          </h2>
          <div className="divide-y divide-[#ECE6DF] overflow-hidden rounded-[20px] border border-[#DED8D1] bg-white shadow-[0_6px_18px_rgba(46,31,21,0.03)]">
            {mainSettings.map(({ href, label, detail, badge, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className="group flex items-start gap-4 p-5 transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#FAF7F5] hover:shadow-[0_10px_24px_rgba(46,31,21,0.06)] focus-visible:outline-offset-[-3px]"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FDECEB] text-[#C8101A] transition-colors group-hover:bg-[#C8101A] group-hover:text-white">
                  <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-base font-semibold text-[#1F1514]">{label}</p>
                    <span className="rounded-md bg-[#F3EFE9] px-2 py-0.5 text-[10px] font-semibold text-[#635552]">
                      {badge}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-[#635552]">{detail}</p>
                </div>
                <ChevronRight
                  className="mt-1 h-4 w-4 shrink-0 text-[#74675E] transition-transform group-hover:translate-x-0.5 group-hover:text-[#C8101A]"
                  aria-hidden="true"
                />
              </Link>
            ))}
          </div>

          {/* Pintasan Operasional */}
          <div className="pt-2">
            <h3 className="mb-3 text-sm font-semibold text-[#51463E]">Pengaturan operasional warung</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              {operationalShortcuts.map(({ href, label, detail, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="flex min-h-[92px] flex-col justify-between rounded-[16px] border border-[#DED8D1] bg-white p-4 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#C8101A] hover:bg-[#FAF7F5] hover:shadow-[0_10px_24px_rgba(46,31,21,0.06)]"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FDECEB] text-[#C8101A]">
                    <Icon className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
                  </span>
                  <div className="mt-3">
                    <p className="text-xs font-semibold text-[#1F1514]">{label}</p>
                    <p className="mt-0.5 text-[11px] text-[#635552]">{detail}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* Kolom Kanan: Ringkasan Hak Akses Peran */}
        <aside
          aria-labelledby="role-access-heading"
          className="h-fit rounded-[20px] border border-[#DED8D1] bg-white p-5 shadow-[0_6px_18px_rgba(46,31,21,0.03)] sm:p-6"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#ECE6DF] pb-4">
            <div>
              <h2 id="role-access-heading" className="text-base font-semibold text-[#1F1514]">
                Hak akses {roleLabel}
              </h2>
              <p className="mt-0.5 text-xs text-[#635552]">Izin aktif pada sesi panel Anda</p>
            </div>
            <span className="rounded-full bg-[#FDECEB] px-2.5 py-1 text-[11px] font-semibold text-[#A30D15]">
              {roleLabel}
            </span>
          </div>

          <ul className="mt-4 space-y-3">
            {capabilityItems.map((item) => {
              const allowed = can(account.role, item.action);
              return (
                <li key={item.action} className="flex items-start gap-2.5 text-xs">
                  {allowed ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#276B2B]" aria-hidden="true" />
                  ) : (
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#8A7E75]" aria-hidden="true" />
                  )}
                  <span className={allowed ? "text-[#1F1514]" : "text-[#74675E]"}>
                    {item.label}
                    {!allowed && " (khusus Owner)"}
                  </span>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
    </div>
  );
}
