import type { ReactNode } from "react";
import { requirePanelPermission } from "@/lib/admin/auth/account";

export default async function PenggunaLayout({ children }: { children: ReactNode }) {
  await requirePanelPermission("manage_users");
  return children;
}
