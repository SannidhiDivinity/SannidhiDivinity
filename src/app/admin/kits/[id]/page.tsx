// Kit page /admin/kits/<id> (04a spec Part A AC-3, AC-10, AC-13, AC-27, FR-1, FR-2; Part B §9, §15, §16).
// requireRole('kits') first; a malformed id → 404 with no read. Reads: ONE getKitAdmin (kit + tiers with their
// server quotes), ONE listPoojasAdmin (the pooja select and the checklist's pooja line) and the
// sub-nav count (which also carries the store's discount limit for the price-check labels). Every price, count,
// stock figure and status shown is the server's.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { StockBadge } from '@/components/catalogue/stock-badge';
import { tierPriceLine } from '@/components/admin/kits/format';
import { KitActivationPanel } from '@/components/admin/kits/kit-activation-panel';
import { KitForm } from '@/components/admin/kits/kit-form';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { PriceCheckStatus } from '@/components/admin/kits/price-check-status';
import { SingleImageSection } from '@/components/admin/kits/single-image-section';
import { Badge } from '@/components/ui/badge';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { listPoojasAdmin, type AdminTier } from '@/server/services/admin-kits';
import { attentionSummary, isUuid, loadKit, requireKits, rowTitle } from '../_lib/page';

const k = messages.adminKits.kit;

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: await rowTitle([id], (db) => loadKit(db, id), (found) => found.kit.name, messages.admin.sections.kits) };
}

function TierCard({ kitId, tier, limitBp }: { kitId: string; tier: AdminTier; limitBp: number | null }) {
  const price = tierPriceLine(tier);
  return (
    <li className="flex flex-col gap-2 rounded-card border border-line-soft bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-serif text-h3 font-bold text-maroon-700 [overflow-wrap:anywhere]">{tier.name}</h3>
        {tier.isDefault ? <Badge tone="maroon">{k.shownFirst}</Badge> : null}
        {tier.isPopular ? <Badge>{k.popular}</Badge> : null}
      </div>
      {tier.nameTa ? (
        <p lang="ta" className="text-small text-ink-600">
          {tier.nameTa}
        </p>
      ) : null}
      {price ? <p className="font-semibold text-ink-900">{price}</p> : null}
      <p className="text-ink-900">{k.lineCounts(tier.includedCount, tier.optionalCount)}</p>
      {tier.stockStatus ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StockBadge status={tier.stockStatus} />
          {tier.availableKits !== null ? <span className="text-small text-ink-900">{k.canMake(tier.availableKits)}</span> : null}
          {tier.limitingSku ? <span className="text-small text-ink-600">{k.limitedBy(tier.limitingSku)}</span> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <PriceCheckStatus status={tier.priceCheck} limitBp={limitBp} />
        <StatusBadge active={tier.isActive} />
      </div>
      <Link
        href={`/admin/kits/${kitId}/tiers/${tier.id}`}
        aria-label={k.editTier(tier.name)}
        className="inline-flex min-h-11 items-center self-start font-semibold text-maroon-700 underline underline-offset-2"
      >
        {k.edit}
      </Link>
    </li>
  );
}

export default async function KitPage({ params }: Props) {
  const { supabase } = await requireKits();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [found, poojasRes, summary] = await Promise.all([
    loadKit(supabase, id),
    listPoojasAdmin(supabase).then(
      (rows) => rows,
      () => null,
    ),
    attentionSummary(supabase),
  ]);
  if (!found) notFound();
  const { kit, tiers } = found;
  const poojas = poojasRes ?? [];
  const linked = kit.poojaId ? poojas.find((p) => p.id === kit.poojaId) : undefined;
  const pooja = linked ? { name: linked.name, isActive: linked.isActive } : null;
  const last = tiers.at(-1);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={kit.name} backHref="/admin/kits" backLabel={messages.adminKits.subnav.kits} status={<StatusBadge active={kit.isActive} />} />
      <KitsSubnav current="kits" attentionCount={summary.count} />
      <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-x-8">
        <div className="lg:sticky lg:top-4 lg:col-start-2 lg:row-span-3 lg:row-start-1">
          <KitActivationPanel kit={kit} tiers={tiers} pooja={pooja} />
        </div>
        <section aria-labelledby="tiers" className="flex flex-col gap-4 lg:col-start-1 lg:row-start-1">
          <h2 id="tiers" tabIndex={-1} className="scroll-mt-4 font-serif text-h2 font-bold text-maroon-700 focus:outline-none lg:text-h2-lg">
            {k.tiersHeading}
          </h2>
          {tiers.length === 0 ? (
            <p className="text-ink-900">{k.noTiers}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {tiers.map((tier) => (
                <TierCard key={tier.id} kitId={kit.id} tier={tier} limitBp={summary.limitBp} />
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link data-add-tier="" href={`/admin/kits/${kit.id}/tiers/new`} className={cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full')}>
              {k.addTier}
            </Link>
            {last ? (
              <Link href={`/admin/kits/${kit.id}/tiers/new?copy=${last.id}`} className={cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full')}>
                {k.addTierCopying(last.name)}
              </Link>
            ) : null}
          </div>
        </section>
        <section aria-labelledby="kit-details-heading" className="flex flex-col gap-4 lg:col-start-1 lg:row-start-2">
          <h2 id="kit-details-heading" className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
            {k.detailsHeading}
          </h2>
          <KitForm
            mode="edit"
            id={kit.id}
            updatedAt={kit.updatedAt}
            isActive={kit.isActive}
            values={{
              poojaId: kit.poojaId,
              name: kit.name,
              nameTa: kit.nameTa,
              slug: kit.slug,
              description: kit.description,
              sortOrder: kit.sortOrder,
              defaultTierId: kit.defaultTierId,
            }}
            poojas={poojas.map((p) => ({ id: p.id, name: p.name, isActive: p.isActive }))}
            activeTiers={tiers.filter((t) => t.isActive).map((t) => ({ id: t.id, name: t.name }))}
          />
        </section>
        <div className="lg:col-start-1 lg:row-start-3">
          <SingleImageSection
            entity="kits"
            id={kit.id}
            name={kit.name}
            heading={k.imageHeading}
            label={k.kitImage}
            imagePath={kit.imagePath}
            updatedAt={kit.updatedAt}
            idempotencyKey={randomUUID()}
          />
        </div>
      </div>
    </div>
  );
}
