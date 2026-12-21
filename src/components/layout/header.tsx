import Link from 'next/link';
import { UserIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { AccountMenu } from './account-menu';
import { AnnouncementBar } from './announcement-bar';
import { BrandLink } from './brand-mark';
import { MainNav } from './main-nav';
import { MainNavDrawer } from './main-nav-drawer';

type HeaderProps = {
  /** Path of the current page, for aria-current in the main nav. */
  currentPath?: string;
  /** Signed-in user (from SiteHeader); null/undefined renders the "Sign in" link. */
  account?: { email: string; isStaff: boolean } | null;
};

/**
 * Storefront header (mockup pattern 2–3): announcement bar, logo + tagline, account slot, main nav.
 * Search (02), Wishlist (non-goal) and Cart (05) are not rendered in 01.
 * Server pages use SiteHeader, which resolves the signed-in state; the client error page renders the
 * minimal signed-out form (Part B §9).
 */
export function Header({ currentPath, account }: HeaderProps) {
  return (
    <header className="bg-ivory-50">
      <AnnouncementBar />
      <div className="mx-auto flex max-w-content items-center justify-between gap-3 px-4 pt-3 pb-2 sm:px-6">
        <div className="flex min-w-0 flex-col">
          <BrandLink />
          <p className="hidden pl-14 text-small text-ink-600 sm:block">{messages.brand.tagline}</p>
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
          <MainNavDrawer currentPath={currentPath} />
        </div>
      </div>
      <div className="hidden border-y border-line-soft lg:block">
        <div className="mx-auto max-w-content px-2 py-1">
          <MainNav layout="inline" currentPath={currentPath} />
        </div>
      </div>
    </header>
  );
}
