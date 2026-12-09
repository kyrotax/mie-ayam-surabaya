"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Camera,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  LayoutDashboard,
  MessageSquare,
  LogOut,
  Settings,
  SmilePlus,
  Store,
  UtensilsCrossed,
} from "lucide-react";
import type { SessionUser } from "@/lib/admin/types";
import { canAccess } from "@/lib/admin/permissions";
import { logoutAction } from "@/app/admin/login/actions";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  match?: (pathname: string) => boolean;
};

const overviewItems: NavItem[] = [
  {
    href: "/admin",
    label: "Ringkasan",
    icon: LayoutDashboard,
    match: (pathname) => pathname === "/admin",
  },
  { href: "/admin/laporan", label: "Laporan penjualan", icon: BarChart3 },
];

const orderItems: NavItem[] = [
  { href: "/admin/pesanan/baru", label: "Catat pesanan", icon: Camera },
  {
    href: "/admin/pesanan",
    label: "Riwayat pesanan",
    icon: ClipboardList,
    match: (pathname) =>
      pathname.startsWith("/admin/pesanan") &&
      !pathname.startsWith("/admin/pesanan/baru"),
  },
];

const managementItems: NavItem[] = [
  { href: "/admin/toko", label: "Toko dan jadwal", icon: Store },
  { href: "/admin/menu", label: "Menu dan harga", icon: UtensilsCrossed },
  { href: "/admin/chatbot", label: "Pesan otomatis", icon: MessageSquare },
  { href: "/admin/sentimen", label: "Sentimen ulasan", icon: SmilePlus },
];

const settingsItem: NavItem = {
  href: "/admin/pengaturan",
  label: "Pengaturan",
  icon: Settings,
  match: (path) =>
    ["/admin/pengaturan", "/admin/pengguna", "/admin/kurasi-ocr", "/admin/konten"].some(
      (p) => path === p || path.startsWith(`${p}/`)
    ),
};

const navigationGroups = [
  { label: "Laporan", items: overviewItems },
  { label: "Pesanan", items: orderItems },
  { label: "Operasional", items: managementItems },
];

function NavigationItem({
  item,
  pathname,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const isActive = item.match
    ? item.match(pathname)
    : pathname === item.href || pathname.startsWith(`${item.href}/`);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={isActive ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      title={collapsed ? item.label : undefined}
      className={`flex min-h-10 items-center rounded-[10px] text-[13px] transition-colors ${
        collapsed ? "justify-center px-0" : "gap-2.5 px-3"
      } ${
        isActive
          ? "admin-pill-gradient font-semibold text-white shadow-[0_8px_20px_-6px_rgba(200,16,26,0.42)]"
          : "text-[#51463E] hover:bg-[#F6EBE8] hover:text-[#A30D15]"
      }`}
    >
      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </Link>
  );
}

export function Sidebar({
  user,
  collapsed = false,
  canCollapse = true,
  onToggleCollapsed,
  onNavigate,
}: {
  user: SessionUser;
  collapsed?: boolean;
  canCollapse?: boolean;
  onToggleCollapsed?: () => void;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const roleLabel = user.role === "owner" ? "Owner" : "Admin";

  return (
    <aside className="flex h-full w-full select-none flex-col border-r border-[#DDD7D0] bg-[#FAF9F7] text-[#251C17]">
      <div className={`relative flex min-h-[68px] items-center border-b border-[#E7E1DA] ${collapsed ? "justify-center px-2" : "gap-2.5 px-3"}`}>
        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-[11px] border border-[#CDA35D] bg-[#FFF8ED]">
          <Image
            src="/images/logo-umkm.jpg"
            alt="Logo Mie Ayam Surabaya"
            fill
            sizes="36px"
            className="object-cover"
            priority
          />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-[13px] font-bold tracking-[-0.025em]">Mie Ayam Surabaya</p>
            <p className="mt-0.5 text-[11px] text-[#74675E]">Panel {roleLabel}</p>
          </div>
        )}
        {canCollapse && (
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="absolute -right-3 top-5 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-[#D8D1C9] bg-white text-[#5E5148] shadow-[0_4px_12px_rgba(46,31,21,0.1)] transition-colors hover:border-[#C8101A] hover:text-[#C8101A]"
            aria-label={collapsed ? "Tampilkan label navigasi" : "Sembunyikan label navigasi"}
            aria-expanded={!collapsed}
            title={collapsed ? "Buka sidebar" : "Ringkas sidebar"}
          >
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      <nav aria-label="Navigasi panel" className="flex-1 overflow-y-auto px-2.5 py-3">
        <div className="space-y-4">
          {navigationGroups.map((group, groupIndex) => {
            const visibleItems = group.items.filter((item) => canAccess(user.role, item.href));
            if (visibleItems.length === 0) return null;
            return (
              <div key={group.label}>
                {groupIndex > 0 && (
                  <div className={`mb-3 h-px bg-[#E5DFD8] ${collapsed ? "mx-1" : "mx-2.5"}`} />
                )}
                {!collapsed && (
                  <p className="px-3 pb-1.5 text-[11px] font-medium text-[#74675E]">{group.label}</p>
                )}
                <div className="space-y-1">
                  {visibleItems.map((item) => (
                    <NavigationItem
                      key={item.href}
                      item={item}
                      pathname={pathname}
                      collapsed={collapsed}
                      onNavigate={onNavigate}
                    />
                  ))}
                </div>
              </div>
            );
          })}
          {canAccess(user.role, settingsItem.href) && (
            <div className="border-t border-[#E5DFD8] pt-3">
              <NavigationItem item={settingsItem} pathname={pathname} collapsed={collapsed} onNavigate={onNavigate} />
            </div>
          )}
        </div>
      </nav>

      <div className="space-y-1 border-t border-[#E5DFD8] p-2.5">
        <form action={logoutAction}>
          <button
            type="submit"
            aria-label={collapsed ? "Keluar dari panel" : undefined}
            title={collapsed ? "Keluar dari panel" : undefined}
            className={`flex min-h-11 w-full items-center rounded-[10px] text-[11px] font-semibold text-[#A30D15] transition-colors hover:bg-[#FDECEB] active:bg-[#F9D8D6] ${
              collapsed ? "justify-center" : "gap-2.5 px-2.5"
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
            {!collapsed && <span>Keluar dari panel</span>}
          </button>
        </form>

        <Link
          href="/admin/akun"
          onClick={onNavigate}
          aria-label={`Akun saya, ${user.name}`}
          title={collapsed ? "Akun saya" : undefined}
          className={`flex min-h-11 hover:bg-[#E8E1DA] items-center rounded-[11px] bg-[#F1ECE6] ${collapsed ? "justify-center px-1" : "gap-2.5 px-2.5"}`}>
          <span className="admin-pill-gradient flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] text-[11px] font-bold text-white">
            {user.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full rounded-[9px] object-cover" /> : user.name.charAt(0)}
          </span>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold">{user.name}</p>
              <p className="mt-0.5 text-[11px] text-[#74675E]">{roleLabel}</p>
            </div>
          )}
        </Link>
      </div>
    </aside>
  );
}
