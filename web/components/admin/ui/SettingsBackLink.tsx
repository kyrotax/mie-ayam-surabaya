import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export function SettingsBackLink() {
  return (
    <Link href="/admin/pengaturan" className="inline-flex min-h-11 items-center gap-2 rounded text-sm font-medium text-[#635552] hover:text-[#C8101A]">
      <ArrowLeft size={16} aria-hidden="true" /> Kembali ke Pengaturan
    </Link>
  );
}
