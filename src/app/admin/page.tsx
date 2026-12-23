import type { Metadata } from 'next';
import { LowStockCard } from '@/components/admin/low-stock-card';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { DeepamIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { adminPageTitle, requireRole } from '@/server/auth/session';
import { lowStockCounts } from '@/server/services/stock';

// "No access" for viewers without a staff role (the layout renders the 403).
export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('dashboard', messages.admin.sections.dashboard) };
}

/** 03b Part B §7: only store_admin and inventory_operator see the stock card (others make no count call). */
const STOCK_CARD_ROLES = ['store_admin', 'inventory_operator'] as const;

type Counts = { out: number; low: number } | null;

/** Admin dashboard placeholder (Part B §6): welcome, role badges, the 03b stock card, empty state. */
export default async function AdminDashboardPage() {
  const { user, roles, supabase } = await requireRole('dashboard');
  const showStockCard = roles.some((r) => (STOCK_CARD_ROLES as readonly string[]).includes(r));
  let counts: Counts = null;
  if (showStockCard) {
    try {
      counts = await lowStockCounts(supabase);
    } catch {
      counts = null;
    }
  }
  const name = (user.email ?? '').split('@')[0] || messages.admin.sections.dashboard;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-serif text-h1 font-bold text-maroon-700 [overflow-wrap:anywhere] lg:text-h1-lg">
        {messages.admin.welcome(name)}
      </h1>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-body text-ink-900">{messages.admin.yourRoles}</p>
        <ul className="flex flex-wrap gap-2">
          {roles.map((role) => (
            <li key={role}>
              <Badge tone="maroon">{messages.staff.roles[role]}</Badge>
            </li>
          ))}
        </ul>
      </div>
      {showStockCard ? <LowStockCard counts={counts} /> : null}
      <Card className="flex flex-col items-center gap-3 py-10 text-center">
        <span aria-hidden="true" className="flex size-16 items-center justify-center rounded-full bg-ivory-50 text-gold-500">
          <DeepamIcon width={32} height={32} />
        </span>
        <p className="max-w-prose text-ink-600">{messages.admin.dashboardEmpty}</p>
      </Card>
    </div>
  );
}
