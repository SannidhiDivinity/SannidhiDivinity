// Tier page /admin/kits/<id>/tiers/<tierId> (04a spec Part A AC-27, FR-2, FR-4; Part B §1, §10, §16; plan steps 15,
// 18–19). requireRole('kits') first; malformed ids → admin 404 with no read; ONE getTierAdmin (a tier of another kit
// is null → 404) and ONE discount-limit read (a failed one falls back to the store default, 15 %). The editor gets a
// fresh idempotency key per render (FR-4); every figure is the admin read as it is.
import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';
import { notFound } from 'next/navigation';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { TierEditor } from '@/components/admin/kits/tier-editor';
import { TierStatusPanel } from '@/components/admin/kits/tier-status-panel';
import { messages } from '@/lib/i18n/messages/en';
import { attentionCount, isUuid, kitPath, loadTier, readLimitBp, requireKits, rowTitle } from '../../../_lib/page';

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
  const [found, count, limitBp] = await Promise.all([loadTier(supabase, id, tierId), attentionCount(supabase), readLimitBp(supabase)]);
  if (!found) notFound();
  const { kit, tier, tiers, lines } = found;
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={h1.tier(tier.name, kit.name)} backHref={kitPath(kit.id)} backLabel={kit.name} status={<StatusBadge active={tier.isActive} />} />
      <KitsSubnav current="kits" attentionCount={count} />
      <TierStatusPanel kitId={id} tier={tier} tiers={tiers} />
      <TierEditor
        kit={{ id: kit.id, name: kit.name, slug: kit.slug }}
        tier={tier}
        lines={lines}
        tiers={tiers}
        copiedFrom={null}
        limitBp={limitBp}
        idempotencyKey={randomUUID()}
      />
    </div>
  );
}
