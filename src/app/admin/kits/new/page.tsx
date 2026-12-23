// Add kit /admin/kits/new (04a spec Part A AC-3, AC-27, FR-4; Part B §9 create form, §16). requireRole('kits')
// first; the pooja select reads listPoojasAdmin (an unreadable list leaves only "None").
import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { KitForm } from '@/components/admin/kits/kit-form';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { messages } from '@/lib/i18n/messages/en';
import { listPoojasAdmin } from '@/server/services/admin-kits';
import { attentionCount, kitsTitle, requireKits } from '../_lib/page';

const h1 = messages.adminKits.h1;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await kitsTitle(h1.kitNew) };
}

export default async function NewKitPage() {
  const { supabase } = await requireKits();
  const [poojas, count] = await Promise.all([
    listPoojasAdmin(supabase).then(
      (rows) => rows,
      () => [],
    ),
    attentionCount(supabase),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={h1.kitNew} backHref="/admin/kits" backLabel={messages.adminKits.subnav.kits} />
      <KitsSubnav current="kits" attentionCount={count} />
      <KitForm mode="create" idempotencyKey={randomUUID()} poojas={poojas.map((p) => ({ id: p.id, name: p.name, isActive: p.isActive }))} />
    </div>
  );
}
