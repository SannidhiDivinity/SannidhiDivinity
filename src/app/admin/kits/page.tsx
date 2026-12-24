// Kits list /admin/kits (04a spec Part A AC-3, AC-13, AC-27, FR-1, FR-2; Part B §1, §8, §16). requireRole('kits')
// first; then ONE listKitsAdmin (URL state parsed leniently), ONE listPoojasAdmin for the "Pooja" filter and the
// sub-nav count. Every figure (tier counts, price range, attention count, status) is the admin_kits row as it is.
// A failed list read renders the error state, never a throw.
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { BusyRegion, FilterFormSync } from '@/components/admin/catalogue/busy-region';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { priceRangeText } from '@/components/admin/kits/format';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { PriceCheckStatus } from '@/components/admin/kits/price-check-status';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { AlertIcon, LotusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { catalogueImageUrl } from '@/lib/catalogue/image-url';
import { messages } from '@/lib/i18n/messages/en';
import { supabaseUrl } from '@/lib/supabase/env';
import { cn } from '@/lib/cn';
import { adminPageTitle } from '@/server/auth/session';
import { ADMIN_KITS_PAGE_SIZE } from '@/lib/validation/admin-kits';
import { listKitsAdmin, listPoojasAdmin, type AdminKitRow } from '@/server/services/admin-kits';
import { attentionCount, parseKitListParams, requireKits, toKitListHref, type AdminSearchParams } from './_lib/page';

const l = messages.adminKits.list;
const c = messages.adminCatalogue;

// Part B §16: the section keeps its own section title; a refused viewer gets the 403 title.
export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('kits', messages.admin.sections.kits) };
}

const cell = 'px-3 py-3 align-top max-lg:p-0';

function KitRow({ row }: { row: AdminKitRow }) {
  const price = priceRangeText(row.minPricePaise, row.maxPricePaise);
  const base = supabaseUrl() ?? '';
  return (
    <tr className="border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:gap-2 max-lg:rounded-card max-lg:border-0 max-lg:bg-ivory-100 max-lg:p-4">
      <td className={cn(cell, 'w-16')}>
        {row.imagePath ? (
          <Image src={catalogueImageUrl(row.imagePath, base)} alt="" width={48} height={48} unoptimized className="size-12 rounded-control bg-white object-contain" />
        ) : (
          <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-control bg-white text-gold-500">
            <LotusIcon width={28} height={28} />
          </span>
        )}
      </td>
      <td className={cn(cell, '[overflow-wrap:anywhere]')}>
        {/* A11Y-2: below 1024 px each card is headed by an h3 naming the kit; in the desktop table the same h3 is the
            kit cell, so the outline stays one h3 per row under the list's h2. */}
        <h3 className="font-sans text-body font-semibold max-lg:font-serif max-lg:text-h3">
          <Link href={`/admin/kits/${row.id}`} className="inline-flex min-h-11 items-center font-semibold text-maroon-700 underline underline-offset-2">
            {row.name}
          </Link>
        </h3>
        {row.nameTa ? (
          <span lang="ta" className="block text-small text-ink-600">
            {row.nameTa}
          </span>
        ) : null}
      </td>
      <td className={cn(cell, 'text-ink-900 [overflow-wrap:anywhere]')}>{row.poojaName ?? l.noPooja}</td>
      <td className={cn(cell, 'text-ink-900')}>{l.tiers(row.tierCount, row.activeTierCount)}</td>
      <td className={cn(cell, 'whitespace-nowrap text-ink-900')}>{price ?? ''}</td>
      <td className={cell}>
        {row.attentionCount > 0 ? (
          <span className="inline-flex items-center gap-1.5 text-small font-semibold text-ink-900">
            <AlertIcon width={18} height={18} className="shrink-0 text-gold-700" />
            {l.attention(row.attentionCount)}
          </span>
        ) : row.tierCount > 0 ? (
          <PriceCheckStatus status="ok" limitBp={null} />
        ) : null}
      </td>
      <td className={cell}>
        <StatusBadge active={row.isActive} />
      </td>
    </tr>
  );
}

// `props` is typed loosely so the 01 page-matrix test can call every section page the same way.
export default async function AdminKitsPage(props?: unknown) {
  const { supabase } = await requireKits();
  const { searchParams } = (props ?? {}) as { searchParams?: Promise<AdminSearchParams> };
  const state = parseKitListParams((await searchParams) ?? {});
  const page = state.page ?? 1;

  const [listRes, poojasRes, count] = await Promise.allSettled([listKitsAdmin(supabase, state), listPoojasAdmin(supabase), attentionCount(supabase)]);
  const list = listRes.status === 'fulfilled' ? listRes.value : null;
  const poojas = poojasRes.status === 'fulfilled' ? poojasRes.value : [];
  const attention = count.status === 'fulfilled' ? count.value : null;

  const filtered = Boolean(state.q || state.status || state.pooja);
  const totalPages = list ? Math.max(1, Math.ceil(list.total / ADMIN_KITS_PAGE_SIZE)) : 1;
  const from = list && list.total > 0 ? (page - 1) * ADMIN_KITS_PAGE_SIZE + 1 : 0;
  const to = list ? from + list.items.length - 1 : 0;
  const addKit = (
    <Link href="/admin/kits/new" className={cn(buttonBase, buttonVariants.primary)}>
      {l.addKit}
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={messages.admin.sections.kits} />
      <KitsSubnav current="kits" attentionCount={attention} />
      <div className="flex max-sm:[&>*]:w-full">{addKit}</div>

      <form id="kit-filters" method="get" action="/admin/kits" role="search" className="flex flex-col gap-4 lg:grid lg:grid-cols-[2fr_1fr_1fr_auto] lg:items-end">
        <Input type="search" name="q" label={l.searchKits} helper={l.searchHelper} defaultValue={state.q ?? ''} enterKeyHint="search" maxLength={100} />
        <Select name="pooja" label={l.pooja} defaultValue={state.pooja ?? ''}>
          <option value="">{l.allPoojas}</option>
          <option value="none">{l.noPooja}</option>
          {poojas.map((p) => (
            <option key={p.id} value={p.id}>
              {p.isActive ? p.name : l.inactiveOption(p.name)}
            </option>
          ))}
        </Select>
        <Select name="status" label={l.status} defaultValue={state.status ?? ''}>
          <option value="">{l.all}</option>
          <option value="active">{l.active}</option>
          <option value="inactive">{l.inactive}</option>
        </Select>
        <button type="submit" className={cn(buttonBase, buttonVariants.secondary, 'max-lg:w-full')}>
          {l.search}
        </button>
      </form>
      <FilterFormSync formId="kit-filters" values={{ q: state.q ?? '', pooja: state.pooja ?? '', status: state.status ?? '' }} />

      {list === null ? (
        <EmptyState
          title={l.loadError}
          text={c.list.errorText}
          action={
            <Link href={toKitListHref(state)} className={cn(buttonBase, buttonVariants.secondary)}>
              {c.list.tryAgain}
            </Link>
          }
        />
      ) : list.total === 0 ? (
        filtered ? (
          <EmptyState
            title={l.noMatchTitle}
            text={l.noMatchText}
            action={
              <Link href="/admin/kits" className={cn(buttonBase, buttonVariants.secondary)}>
                {l.clearFilters}
              </Link>
            }
          />
        ) : (
          <EmptyState title={l.emptyTitle} text={l.emptyText} action={addKit} />
        )
      ) : (
        <BusyRegion label={l.caption} formId="kit-filters" className="flex flex-col gap-4">
          <p role="status" className="text-ink-600">
            {l.showing(from, Math.max(from, to), list.total)}
          </p>
          <h2 className="sr-only">{l.caption}</h2>
          <table className="w-full border-collapse text-left max-lg:contents">
            <caption className="sr-only">{l.caption}</caption>
            <thead className="max-lg:sr-only">
              <tr className="border-b border-line-strong">
                {l.columns.map((label) => (
                  <th key={label} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-lg:flex max-lg:flex-col max-lg:gap-3">
              {list.items.map((row) => (
                <KitRow key={row.id} row={row} />
              ))}
            </tbody>
          </table>
          <AdminPagination page={page} totalPages={totalPages} hrefFor={(p) => toKitListHref(state, { page: p })} />
        </BusyRegion>
      )}
    </div>
  );
}
