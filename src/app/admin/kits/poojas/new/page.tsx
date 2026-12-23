// Add pooja /admin/kits/poojas/new (04a spec Part A AC-2, AC-27, FR-4; Part B §12, §16). requireRole('kits') first;
// the pooja type select reads listPoojaTypesAdmin (an unreadable list leaves only "None").
import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { PoojaForm } from '@/components/admin/kits/pooja-form';
import { messages } from '@/lib/i18n/messages/en';
import { listPoojaTypesAdmin } from '@/server/services/admin-kits';
import { attentionCount, kitsTitle, requireKits } from '../../_lib/page';

const h1 = messages.adminKits.h1;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await kitsTitle(h1.poojaNew) };
}

export default async function NewPoojaPage() {
  const { supabase } = await requireKits();
  const [types, count] = await Promise.all([
    listPoojaTypesAdmin(supabase).then(
      (rows) => rows,
      () => [],
    ),
    attentionCount(supabase),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={h1.poojaNew} backHref="/admin/kits/poojas" backLabel={messages.adminKits.subnav.poojas} />
      <KitsSubnav current="poojas" attentionCount={count} />
      <PoojaForm mode="create" idempotencyKey={randomUUID()} types={types.map((t) => ({ id: t.id, name: t.name, isActive: t.isActive }))} />
    </div>
  );
}
