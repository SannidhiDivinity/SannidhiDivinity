import type { Metadata } from 'next';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { DeepamIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { adminPageTitle, requireRole } from '@/server/auth/session';

// "No access" for viewers without a staff role (the layout renders the 403).
export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('dashboard', messages.admin.sections.dashboard) };
}

/** Admin dashboard placeholder (Part B §6): welcome, role badges, empty state. */
export default async function AdminDashboardPage() {
  const { user, roles } = await requireRole('dashboard');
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
      <Card className="flex flex-col items-center gap-3 py-10 text-center">
        <span aria-hidden="true" className="flex size-16 items-center justify-center rounded-full bg-ivory-50 text-gold-500">
          <DeepamIcon width={32} height={32} />
        </span>
        <p className="max-w-prose text-ink-600">{messages.admin.dashboardEmpty}</p>
      </Card>
    </div>
  );
}
