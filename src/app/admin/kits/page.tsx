import type { Metadata } from 'next';
import { ComingSoon } from '@/components/admin/coming-soon';
import { messages } from '@/lib/i18n/messages/en';
import { adminPageTitle, requireRole } from '@/server/auth/session';

// The section's name is the title only for viewers who may open it (a 403 page names nothing).
export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('kits', messages.admin.sections.kits) };
}

export default async function AdminKitsPage() {
  await requireRole('kits');
  return <ComingSoon section="kits" />;
}
