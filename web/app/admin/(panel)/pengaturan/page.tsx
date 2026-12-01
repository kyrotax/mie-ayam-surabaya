import Link from "next/link";
import { ChevronRight, FileText, ScanLine, UserRound } from "lucide-react";

const settings = [
  { href: "/admin/akun", label: "Akun saya", detail: "Nama tampilan, email, dan peran", icon: UserRound },
  { href: "/admin/konten", label: "Konten situs", detail: "Informasi warung, galeri, dan testimoni", icon: FileText },
  { href: "/admin/kurasi-ocr", label: "Kurasi OCR", detail: "Periksa sampel tulisan tangan untuk pembacaan nota", icon: ScanLine },
];

export default function SettingsPage() {
  return (
    <section className="max-w-2xl">
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">Pengaturan</h1>
      <ul className="divide-y divide-[#E5DFD8] overflow-hidden rounded-2xl border border-[#DDD7D0] bg-white">
        {settings.map(({ href, label, detail, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex items-center gap-4 px-5 py-4 hover:bg-[#FAF7F2] focus-visible:outline-offset-[-3px]">
              <Icon className="h-5 w-5 shrink-0 text-[#8D0D00]" aria-hidden="true" />
              <div className="flex-1">
                <p className="font-semibold">{label}</p>
                <p className="mt-1 text-sm text-[#6E6259]">{detail}</p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#74675E]" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
