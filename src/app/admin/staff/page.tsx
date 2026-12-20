// Step 12 stub: the role check is live; the staff list, grant form and revoke dialog land in plan step 14.
import type { Metadata } from 'next';
import { ComingSoon } from '@/components/admin/coming-soon';
import { messages } from '@/lib/i18n/messages/en';
import { adminPageTitle, requireRole } from '@/server/auth/session';

// The section's name is the title only for viewers who may open it (a 403 page names nothing).
export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('staff', messages.admin.sections.staff) };
}

export default async function AdminStaffPage() {
  await requireRole('staff');
  return <ComingSoon section="staff" />;
}
