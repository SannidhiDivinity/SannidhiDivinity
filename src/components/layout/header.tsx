import Link from 'next/link';
import { UserIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { AccountMenu } from './account-menu';
import { AnnouncementBar } from './announcement-bar';
import { BrandLink } from './brand-mark';
import { MainNav } from './main-nav';
import { MainNavDrawer } from './main-nav-drawer';
import { mainNavItems, NO_OFFERINGS, type NavItem } from './nav-items';
import { SearchBox } from './search-box';

type HeaderProps = {
  /** Path of the current page, for aria-current in the main nav. */
  currentPath?: string;
  /** Signed-in user (from SiteHeader); null/undefined renders the "Sign in" link. */
  account?: { email: string; isStaff: boolean } | null;
  /** Current search on /shop, shown in the search field (Part B §6). */
  searchQuery?: string;
  /** Main nav items decided on the server (SiteHeader). Absent on client error pages: no kit or pooja links. */
  navItems?: NavItem[];
};

/**
 * Storefront header (mockup pattern 2–3): announcement bar, logo + tagline, product search (02), account slot,
 * main nav. Search sits between logo and account from 1024 px and on its own full-width row below.
 * Wishlist (non-goal) and Cart (05) are not rendered.
 * Server pages use SiteHeader, which resolves the signed-in state; the client error page renders the
 * minimal signed-out form (Part B §9).
 */
export function Header({ currentPath, account, searchQuery = '', navItems }: HeaderProps) {
  const items = navItems ?? mainNavItems(NO_OFFERINGS);
  return (
    <header className="bg-ivory-50">
      <AnnouncementBar />
      <div className="mx-auto grid max-w-content grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 pt-3 pb-3 sm:px-6 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-x-8">
        <div className="flex min-w-0 flex-col">
          <BrandLink />
          <p className="hidden pl-14 text-small text-ink-600 sm:block">{messages.brand.tagline}</p>
        </div>
        <div className="order-last col-span-2 lg:order-none lg:col-span-1 lg:mx-auto lg:w-full lg:max-w-xl">
          {/* key: a new query (client navigation) remounts the uncontrolled field with the new value */}
          <SearchBox key={searchQuery} defaultValue={searchQuery} />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {account ? (
            <AccountMenu email={account.email} isStaff={account.isStaff} />
          ) : (
            <Link
              href="/sign-in"
              prefetch={false}
              className="inline-flex min-h-11 min-w-11 flex-col items-center justify-center rounded-control px-1 text-xs font-medium text-maroon-700 hover:bg-maroon-50 sm:text-small"
            >
              <UserIcon />
              <span>{messages.header.signIn}</span>
            </Link>
          )}
          <MainNavDrawer currentPath={currentPath} items={items} />
        </div>
      </div>
      <div className="hidden border-y border-line-soft lg:block">
        <div className="mx-auto max-w-content px-2 py-1">
          <MainNav layout="inline" currentPath={currentPath} items={items} />
        </div>
      </div>
    </header>
  );
}
