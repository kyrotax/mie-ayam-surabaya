import type { ReactNode } from "react";
import { requirePanelPermission } from "@/lib/admin/auth/account";

export default async function LaporanLayout({ children }: { children: ReactNode }) {
  await requirePanelPermission("view_reports");
  return children;
}
