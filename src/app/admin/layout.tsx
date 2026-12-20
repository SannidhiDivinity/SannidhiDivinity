import type { ReactNode } from 'react';
import Link from 'next/link';
import { AdminDrawer } from '@/components/admin/admin-drawer';
import { AdminNav, AdminSectionTitle } from '@/components/admin/admin-nav';
import { AccountMenu } from '@/components/layout/account-menu';
import { BrandLink } from '@/components/layout/brand-mark';
import { visibleSections } from '@/lib/auth/permissions';
import { messages } from '@/lib/i18n/messages/en';
import { requireStaff } from '@/server/auth/session';

/**
 * Admin shell (Part B §6). requireStaff(): anon → /sign-in?next=/admin, no staff role → 403 (forbidden()).
 * Every page below also calls requireRole(section) itself (AC-14); the nav only lists allowed sections.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { user, roles } = await requireStaff();
  const sections = visibleSections(roles);
  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <header className="surface-maroon bg-maroon-800 text-ivory-50">
        <div className="flex items-center gap-2 px-2 py-1 sm:px-4">
          <div className="hidden lg:block">
            <BrandLink tone="dark" />
          </div>
          <div className="min-w-0 flex-1 pl-2 lg:hidden">
            <AdminSectionTitle sections={sections} />
          </div>
          <p className="hidden flex-1 text-small font-semibold tracking-wide text-gold-400 uppercase lg:block">
            {messages.admin.navLabel}
          </p>
          {/* Menu sits on the right, beside the account menu, so the focused skip link never covers it. */}
          <AdminDrawer sections={sections} />
          <AccountMenu email={user.email ?? ''} isStaff tone="dark" />
        </div>
      </header>
      <div className="flex flex-1">
        <aside className="hidden w-60 shrink-0 flex-col gap-4 border-r border-line-soft bg-ivory-100 py-4 lg:flex">
          <AdminNav sections={sections} />
          <Link
            href="/"
            className="mt-auto flex min-h-11 items-center px-4 font-medium text-maroon-700 underline underline-offset-4"
          >
            {messages.admin.backToStore}
          </Link>
        </aside>
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 focus:outline-none">
          <div className="mx-auto w-full max-w-[1000px] px-4 py-6 sm:px-6 lg:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
