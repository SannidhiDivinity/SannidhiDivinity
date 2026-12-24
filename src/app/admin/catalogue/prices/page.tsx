// Bulk-price page /admin/catalogue/prices (03b spec Part A AC-16–AC-27, FR-2, FR-4, FR-5; Part B §8). store_admin
// only: requirePageAction('catalogue', 'write.catalogue') runs FIRST, so an inventory_operator gets the 403 page before
// any read (AC-16). The URL holds the selection (q, category, status) and the rule (mode, direction, value, mrp).
// One bulk_price_preview read per render whenever a filter or a rule is in the URL (FR-2): the selection read without
// a complete valid rule, the rule read with one; the step 1 result line and the preview both come from it. An invalid
// rule never reaches the database; its Part B messages show on the form (P4). Each render brings a fresh idempotency
// key for the preview (FR-5). A failed read renders its state, never a throw.
import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { CatalogueSubnav } from '@/components/admin/catalogue/catalogue-subnav';
import { BulkPricesWorkspace, type PreviewState, type SelectionState } from '@/components/admin/prices/bulk-prices-workspace';
import type { AdminSearchParams } from '@/lib/catalogue/admin-search-params';
import { parseBulkPriceParams } from '@/lib/catalogue/bulk-price-params';
import { messages } from '@/lib/i18n/messages/en';
import { requirePageAction } from '@/server/auth/session';
import { AppError } from '@/server/http/errors';
import { listCategoryTreeAdmin, type AdminCategoryNode } from '@/server/services/admin-catalogue';
import { previewBulkPrices, type BulkPreview } from '@/server/services/admin-pricing';
import { readKitUsage } from '../_lib/kit-usage';
import { catalogueTitle, categoryChoices } from '../_lib/page';
import { kitUsageKitCount } from '@/components/admin/catalogue/kit-usage-notice';

const t = messages.adminCatalogue.bulkPrice;
const NAMES_SHOWN = 5;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await catalogueTitle(t.title, { storeAdminOnly: true }) };
}

type Read = { kind: 'ok'; preview: BulkPreview } | { kind: 'tooMany'; count: number } | { kind: 'error' };

function tooManyCount(e: unknown): number | null {
  if (!(e instanceof AppError) || e.code !== 'BULK_TOO_MANY') return null;
  const count = e.details?.count;
  return typeof count === 'number' && Number.isSafeInteger(count) ? count : 0;
}

function distinctNames(preview: BulkPreview): string[] {
  const names: string[] = [];
  for (const row of preview.rows) {
    if (!names.includes(row.productName)) names.push(row.productName);
    if (names.length === NAMES_SHOWN) break;
  }
  return names;
}

// `props` is typed loosely so the page-matrix tests can call every admin page the same way.
export default async function BulkPricesPage(props?: unknown) {
  const { supabase } = await requirePageAction('catalogue', 'write.catalogue');
  const { searchParams } = (props ?? {}) as { searchParams?: Promise<AdminSearchParams> };
  const params = parseBulkPriceParams((await searchParams) ?? {});
  const { filter, rule, raw, ruleErrors } = params;
  const wanted = Boolean(filter.q || filter.category || filter.status || raw.mode !== undefined);

  const readPreview = async (): Promise<Read | null> => {
    if (!wanted) return null;
    try {
      return { kind: 'ok', preview: await previewBulkPrices(supabase, filter, rule) };
    } catch (e) {
      const count = tooManyCount(e);
      return count === null ? { kind: 'error' } : { kind: 'tooMany', count };
    }
  };
  const readTree = async (): Promise<AdminCategoryNode[]> => {
    try {
      return await listCategoryTreeAdmin(supabase);
    } catch {
      return [];
    }
  };
  const [read, tree] = await Promise.all([readPreview(), readTree()]);

  let selection: SelectionState = { kind: 'none' };
  let preview: PreviewState = { kind: 'none' };
  if (read?.kind === 'ok') {
    const total = Math.max(read.preview.total, read.preview.rows.length);
    selection = total === 0 ? { kind: 'empty' } : { kind: 'ok', count: total, names: distinctNames(read.preview) };
    if (rule) {
      preview = read.preview.rows.length === 0 ? { kind: 'empty' } : { kind: 'ok', rows: read.preview.rows, rule, idempotencyKey: randomUUID() };
    }
  } else if (read?.kind === 'tooMany') {
    selection = { kind: 'tooMany', count: read.count };
    if (rule) preview = { kind: 'tooMany', count: read.count };
  } else if (read?.kind === 'error') {
    // One message, where it applies: the preview section with a rule, the step 1 result line without one.
    if (rule) preview = { kind: 'error' };
    else selection = { kind: 'error' };
  }

  // 04a AC-16: a preview with a rule names how many kits use its variants (one read for ≤ 500 ids; advisory).
  const usage =
    read?.kind === 'ok' && rule && read.preview.rows.length > 0 ? await readKitUsage(supabase, read.preview.rows.map((r) => r.variantId)) : null;
  const kitCount = usage?.state.status === 'ok' ? kitUsageKitCount(usage.state.uses) : 0;
  const kitNote = usage === null ? null : usage.state.status === 'error' ? messages.adminKits.usage.failed : kitCount > 0 ? messages.adminKits.usage.bulkPreview(kitCount) : null;

  // Remount the sections whenever the URL state changes (a new selection or rule starts fresh); a refresh of the
  // same URL (the conflict refresh) keeps their client state (ticks, stale flag).
  const stateKey = JSON.stringify([filter.q, filter.category, filter.status, raw.mode, raw.direction, raw.value, raw.mrp]);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={t.title} />
      <CatalogueSubnav current="prices" showBulkPrices />
      <BulkPricesWorkspace
        key={stateKey}
        filter={filter}
        raw={raw}
        ruleErrors={ruleErrors}
        categories={categoryChoices(tree).map(({ id, label }) => ({ id, label }))}
        selection={selection}
        preview={preview}
      />
      {kitNote ? (
        <p role="note" className="rounded-control border-l-4 border-info bg-white p-3 text-body text-ink-900">
          {kitNote}
        </p>
      ) : null}
    </div>
  );
}
