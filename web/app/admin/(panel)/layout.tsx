import { PanelShell } from "@/components/admin/shell/PanelShell";
import { getPanelAccount } from "@/lib/admin/auth/account";

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  return <PanelShell user={await getPanelAccount()}>{children}</PanelShell>;
}
