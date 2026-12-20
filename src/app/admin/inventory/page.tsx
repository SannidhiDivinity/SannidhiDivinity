import type { Metadata } from 'next';
import { ComingSoon } from '@/components/admin/coming-soon';
import { messages } from '@/lib/i18n/messages/en';
import { adminPageTitle, requireRole } from '@/server/auth/session';

// The section's name is the title only for viewers who may open it (a 403 page names nothing).
export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('inventory', messages.admin.sections.inventory) };
}

export default async function AdminInventoryPage() {
  await requireRole('inventory');
  return <ComingSoon section="inventory" />;
}
