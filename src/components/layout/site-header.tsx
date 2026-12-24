import { getAccountSummary } from '@/server/auth/account';
import { getOfferingsForRequest } from '@/server/services/catalogue-kits';
import { Header } from './header';
import { mainNavItems } from './nav-items';

/**
 * Storefront header with the signed-in state and the main nav decided on the server (AccountMenu or "Sign in";
 * kit and pooja links only when something is visible, 04a AC-20). The offerings read is request-cached and
 * fail-soft (any error means no links), so this header never throws because of kits.
 */
export async function SiteHeader({ currentPath, searchQuery }: { currentPath?: string; searchQuery?: string }) {
  const [account, offerings] = await Promise.all([getAccountSummary(), getOfferingsForRequest()]);
  return <Header currentPath={currentPath} account={account} searchQuery={searchQuery} navItems={mainNavItems(offerings)} />;
}
