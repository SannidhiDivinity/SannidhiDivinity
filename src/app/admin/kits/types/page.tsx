// Pooja types /admin/kits/types (04a spec Part A AC-1, AC-27; Part B §13, §16). requireRole('kits') first, then
// listPoojaTypesAdmin (every type, inactive included, with its pooja count) and the sub-nav count.
import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { AddTypeForm } from '@/components/admin/kits/add-type-form';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { PoojaTypeList } from '@/components/admin/kits/pooja-type-list';
import { EmptyState } from '@/components/ui/empty-state';
import { messages } from '@/lib/i18n/messages/en';
import { listPoojaTypesAdmin, type AdminPoojaType } from '@/server/services/admin-kits';
import { attentionCount, kitsTitle, requireKits } from '../_lib/page';

const t = messages.adminKits.types;
const h1 = messages.adminKits.h1;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await kitsTitle(h1.types) };
}

export default async function PoojaTypesPage() {
  const { supabase } = await requireKits();
  const [typesRes, count] = await Promise.all([
    listPoojaTypesAdmin(supabase).then(
      (rows) => rows,
      () => null,
    ),
    attentionCount(supabase),
  ]);
  const types: (AdminPoojaType & { poojaCount: number })[] | null = typesRes;
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={h1.types} />
      <KitsSubnav current="types" attentionCount={count} />
      <p className="text-ink-900">{t.intro}</p>
      <AddTypeForm idempotencyKey={randomUUID()} />
      {types === null ? <EmptyState title={messages.adminKits.poojaList.typesLoadError} text={messages.adminCatalogue.list.errorText} /> : <PoojaTypeList types={types} />}
    </div>
  );
}
