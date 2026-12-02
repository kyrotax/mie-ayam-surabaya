"use client";

import Link from "next/link";
import { Camera, ChevronRight, LogOut } from "lucide-react";
import type { SessionUser } from "@/lib/admin/types";
import { logoutAction } from "@/app/admin/login/actions";

export function Topbar({ user }: { user: SessionUser }) {
  const cleanName = user.name.replace(/\s*\([^)]*\)\s*/g, " ").trim();
  const parts = cleanName.split(/\s+/).filter(Boolean);
  const shortName =
    parts[0] && parts[0].length <= 2 && parts[1]
      ? `${parts[0]} ${parts[1]}`
      : parts[0] || user.name;
  const roleLabel = user.role === "owner" ? "Owner" : "Admin";

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-[#F2EFEA] px-4 py-3 lg:hidden">
      <Link
        href="/admin/akun"
        aria-label={`Profil ${user.name}, ${roleLabel}`}
        className="inline-flex min-h-11 min-w-0 max-w-[235px] items-center gap-2.5 rounded-full border border-[#DED8D1] bg-white py-1 pl-1.5 pr-3 shadow-[0_4px_14px_rgba(31,21,20,0.05)] transition-colors hover:border-[#C8101A]"
      >
        <span className="admin-pill-gradient flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold text-white">
          {user.avatarUrl ? (
            <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            user.name.charAt(0).toUpperCase()
          )}
        </span>
        <span className="min-w-0 truncate text-xs text-[#635552]">
          Halo, <strong className="font-semibold text-[#1F1514]">{shortName}</strong>
        </span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#74675E]" aria-hidden="true" />
      </Link>

      <div className="flex shrink-0 items-center gap-2">
        <Link
          href="/admin/pesanan/baru"
          aria-label="Catat pesanan dari foto"
          title="Catat pesanan"
          className="admin-pill-gradient flex h-11 w-11 items-center justify-center rounded-full text-white shadow-[0_8px_18px_-4px_rgba(200,16,26,0.45)] transition-opacity hover:opacity-95"
        >
          <Camera className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
        </Link>

        <form action={logoutAction}>
          <button
            type="submit"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#DED8D1] bg-white text-[#A30D15] shadow-[0_4px_14px_rgba(31,21,20,0.05)] transition-colors hover:border-[#C8101A] hover:bg-[#FDECEB]"
            aria-label="Keluar dari panel"
            title="Keluar dari panel"
          >
            <LogOut className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
          </button>
        </form>
      </div>
    </header>
  );
}
