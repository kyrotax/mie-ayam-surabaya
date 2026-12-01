import { getPanelAccount } from "@/lib/admin/auth/account";
import { PageHeader } from "@/components/admin/ui/PageHeader";
import { SettingsBackLink } from "@/components/admin/ui/SettingsBackLink";
import { AccountForm } from "./AccountForm";

export default async function AccountPage() {
  const account = await getPanelAccount();
  return (
    <div className="max-w-5xl space-y-4 pb-8">
      <SettingsBackLink />
      <PageHeader
        title="Akun saya"
        description="Kelola profil pengelola, foto identitas, hak akses peran, dan kata sandi masuk."
      />
      <AccountForm key={account.uid} account={account} />
    </div>
  );
}
