import { getAccountSummary } from '@/server/auth/account';
import { Header } from './header';

/** Storefront header with the signed-in state resolved on the server (AccountMenu or "Sign in"). */
export async function SiteHeader({ currentPath, searchQuery }: { currentPath?: string; searchQuery?: string }) {
  const account = await getAccountSummary();
  return <Header currentPath={currentPath} account={account} searchQuery={searchQuery} />;
}
