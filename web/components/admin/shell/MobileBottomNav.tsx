"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  ClipboardList,
  LayoutDashboard,
  Settings,
  UtensilsCrossed,
} from "lucide-react";

import { canAccess } from "@/lib/admin/permissions";
import type { Role } from "@/lib/admin/types";

type BottomNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  match?: (pathname: string) => boolean;
};

const BOTTOM_NAV_ITEMS: BottomNavItem[] = [
  {
    href: "/admin",
    label: "Ringkasan",
    icon: LayoutDashboard,
    match: (p) => p === "/admin",
  },
  {
    href: "/admin/laporan",
    label: "Laporan",
    icon: BarChart3,
  },
  {
    href: "/admin/pesanan",
    label: "Pesanan",
    icon: ClipboardList,
    match: (p) => p.startsWith("/admin/pesanan"),
  },
  {
    href: "/admin/menu",
    label: "Menu",
    icon: UtensilsCrossed,
  },
  {
    href: "/admin/pengaturan",
    label: "Atur",
    icon: Settings,
    match: (p) =>
      ["/admin/pengaturan", "/admin/pengguna", "/admin/kurasi-ocr", "/admin/konten"].some(
        (prefix) => p === prefix || p.startsWith(`${prefix}/`)
      ),
  },
];

export function MobileBottomNav({ role }: { role: Role }) {
  const pathname = usePathname();
  const visibleItems = BOTTOM_NAV_ITEMS.filter((item) => canAccess(role, item.href));

  return (
    <nav
      aria-label="Navigasi cepat mobile"
      className="fixed bottom-[max(0.85rem,env(safe-area-inset-bottom))] left-1/2 z-30 -translate-x-1/2 lg:hidden"
    >
      <div className="flex max-w-[calc(100vw-24px)] items-center gap-1 rounded-full border border-[#DDD5CC] bg-white/95 p-1.5 shadow-[0_14px_34px_-8px_rgba(31,21,20,0.22)] backdrop-blur-md">
        {visibleItems.map((item) => {
          const isActive = item.match
            ? item.match(pathname)
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              aria-label={item.label}
              title={item.label}
              className={`inline-flex min-h-11 items-center justify-center rounded-full transition-all ${
                isActive
                  ? "admin-pill-gradient gap-1.5 px-3.5 text-xs font-semibold text-white shadow-[0_6px_16px_-4px_rgba(200,16,26,0.45)]"
                  : "w-11 text-[#51463E] hover:bg-[#FAF7F5] hover:text-[#A30D15]"
              }`}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.9} aria-hidden="true" />
              {isActive && <span className="whitespace-nowrap">{item.label}</span>}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
