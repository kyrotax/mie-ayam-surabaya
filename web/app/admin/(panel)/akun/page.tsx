import { getPanelAccount } from "@/lib/admin/auth/account";
import { SettingsBackLink } from "@/components/admin/ui/SettingsBackLink";
import { AccountForm } from "./AccountForm";

export default async function AccountPage() {
  const account = await getPanelAccount();
  return (
    <section className="max-w-4xl">
      <SettingsBackLink />
      <h1 className="mb-6 mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">Akun saya</h1>
      <AccountForm key={account.uid} account={account} />
    </section>
  );
}
