import type { Metadata } from 'next';
import { ComingSoon } from '@/components/admin/coming-soon';
import { messages } from '@/lib/i18n/messages/en';
import { adminPageTitle, requireRole } from '@/server/auth/session';

// The section's name is the title only for viewers who may open it (a 403 page names nothing).
export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('orders', messages.admin.sections.orders) };
}

export default async function AdminOrdersPage() {
  await requireRole('orders');
  return <ComingSoon section="orders" />;
}
