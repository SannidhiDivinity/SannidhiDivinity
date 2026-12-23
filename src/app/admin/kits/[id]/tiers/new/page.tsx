// Add tier /admin/kits/<id>/tiers/new (04a spec Part A AC-27, FR-2; Part B §1, §10, §16). Plan step 15 shell:
// requireRole('kits') first, the kit read (malformed or unknown kit → admin 404), header and sub-nav. The tier
// editor itself (details, contents, price, live price check) arrives with plan steps 18–19.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { messages } from '@/lib/i18n/messages/en';
import { attentionCount, isUuid, kitPath, loadKit, requireKits, rowTitle } from '../../../_lib/page';

const h1 = messages.adminKits.h1;

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: await rowTitle([id], (db) => loadKit(db, id), (found) => `${h1.tierNew} · ${found.kit.name}`, h1.tierNew) };
}

export default async function NewTierPage({ params }: Props) {
  const { supabase } = await requireKits();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [found, count] = await Promise.all([loadKit(supabase, id), attentionCount(supabase)]);
  if (!found) notFound();
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={h1.tierNew} backHref={kitPath(found.kit.id)} backLabel={found.kit.name} />
      <KitsSubnav current="kits" attentionCount={count} />
    </div>
  );
}
