import Link from "next/link";
import { ShieldAlert, ArrowLeft, LogOut } from "lucide-react";
import { logoutAction } from "@/app/admin/login/actions";

export default async function AksesDitolakPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason } = await searchParams;
  const isInactive = reason === "inactive";

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center p-6">
      <div className="w-16 h-16 rounded-full bg-[#FBE4E1] text-[#B42318] flex items-center justify-center mb-4">
        <ShieldAlert className="w-8 h-8" />
      </div>
      <h1 className="text-2xl font-semibold tracking-[-0.04em] text-[#251C17] sm:text-3xl mb-2">
        {isInactive ? "Akun Dinonaktifkan" : "Akses Ditolak"}
      </h1>
      <p className="text-sm text-[#6B5240] max-w-sm mb-6">
        {isInactive
          ? "Akun Anda sedang dinonaktifkan oleh Owner sehingga tidak dapat mengakses dashboard. Hubungi Owner bila diperlukan."
          : "Kamu tidak punya akses ke halaman ini. Halaman ini hanya diperuntukkan bagi peran Owner."}
      </p>
      {isInactive ? (
        <form action={logoutAction}>
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#8D0D00] hover:bg-[#6B0A00] text-white font-medium text-sm transition"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar ke Halaman Login</span>
          </button>
        </form>
      ) : (
        <Link
          href="/admin"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#8D0D00] hover:bg-[#6B0A00] text-white font-medium text-sm transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Ringkasan</span>
        </Link>
      )}
    </div>
  );
}

