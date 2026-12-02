import type { ReactNode } from "react";
import { requirePanelPermission } from "@/lib/admin/auth/account";

export default async function KontenLayout({ children }: { children: ReactNode }) {
  await requirePanelPermission("edit_content");
  return children;
}
