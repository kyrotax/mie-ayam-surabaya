import type { ReactNode } from "react";
import { requirePanelPermission } from "@/lib/admin/auth/account";

export default async function KurasiOcrLayout({ children }: { children: ReactNode }) {
  await requirePanelPermission("manage_users");
  return children;
}
