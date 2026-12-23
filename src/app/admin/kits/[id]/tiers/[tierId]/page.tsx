// Tier page /admin/kits/<id>/tiers/<tierId> (04a spec Part A AC-27, FR-2; Part B §1, §10, §16). Plan step 15 shell:
// requireRole('kits') first; malformed ids → admin 404 with no read; ONE getTierAdmin (a tier of another kit is null →
// 404); header with the tier's status and the sub-nav. The editor arrives with plan steps 18–19.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { messages } from '@/lib/i18n/messages/en';
import { attentionCount, isUuid, kitPath, loadTier, requireKits, rowTitle } from '../../../_lib/page';

const h1 = messages.adminKits.h1;

type Props = { params: Promise<{ id: string; tierId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, tierId } = await params;
  return { title: await rowTitle([id, tierId], (db) => loadTier(db, id, tierId), (found) => h1.tier(found.tier.name, found.kit.name), messages.admin.sections.kits) };
}

export default async function TierPage({ params }: Props) {
  const { supabase } = await requireKits();
  const { id, tierId } = await params;
  if (!isUuid(id) || !isUuid(tierId)) notFound();
  const [found, count] = await Promise.all([loadTier(supabase, id, tierId), attentionCount(supabase)]);
  if (!found) notFound();
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title={h1.tier(found.tier.name, found.kit.name)}
        backHref={kitPath(found.kit.id)}
        backLabel={found.kit.name}
        status={<StatusBadge active={found.tier.isActive} />}
      />
      <KitsSubnav current="kits" attentionCount={count} />
    </div>
  );
}
