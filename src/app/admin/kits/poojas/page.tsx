// Poojas list /admin/kits/poojas (04a spec Part A AC-2, AC-27; Part B §12, §16). requireRole('kits') first, then ONE
// listPoojasAdmin (every pooja with its type name and kit counts) and listPoojaTypesAdmin for the "Type" filter. The
// GET filters (q, type, status) narrow the list the read returned; invalid values are ignored.
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LotusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { catalogueImageUrl } from '@/lib/catalogue/image-url';
import { messages } from '@/lib/i18n/messages/en';
import { supabaseUrl } from '@/lib/supabase/env';
import { ListQ } from '@/lib/validation/admin-catalogue';
import { cn } from '@/lib/cn';
import { listPoojasAdmin, listPoojaTypesAdmin } from '@/server/services/admin-kits';
import { attentionCount, isUuid, kitsTitle, requireKits, type AdminSearchParams } from '../_lib/page';

const pj = messages.adminKits.pooja;
const pl = messages.adminKits.poojaList;
const l = messages.adminKits.list;
const h1 = messages.adminKits.h1;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await kitsTitle(h1.poojas) };
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

type Filters = { q?: string; type?: string; status?: 'active' | 'inactive' };

function parseFilters(params: AdminSearchParams): Filters {
  const out: Filters = {};
  const q = ListQ.safeParse(first(params.q));
  if (q.success) out.q = q.data;
  const type = first(params.type);
  if (type === 'none' || isUuid(type)) out.type = type;
  const status = first(params.status);
  if (status === 'active' || status === 'inactive') out.status = status;
  return out;
}

const cell = 'px-3 py-3 align-top max-lg:p-0';

export default async function PoojasPage(props?: unknown) {
  const { supabase } = await requireKits();
  const { searchParams } = (props ?? {}) as { searchParams?: Promise<AdminSearchParams> };
  const filters = parseFilters((await searchParams) ?? {});
  const [poojasRes, typesRes, count] = await Promise.allSettled([listPoojasAdmin(supabase), listPoojaTypesAdmin(supabase), attentionCount(supabase)]);
  const poojas = poojasRes.status === 'fulfilled' ? poojasRes.value : null;
  const types = typesRes.status === 'fulfilled' ? typesRes.value : [];
  const attention = count.status === 'fulfilled' ? count.value : null;

  const needle = filters.q?.toLocaleLowerCase('en-IN');
  const rows = (poojas ?? []).filter(
    (p) =>
      (!needle || p.name.toLocaleLowerCase('en-IN').includes(needle) || (p.nameTa ?? '').includes(filters.q ?? '')) &&
      (!filters.type || (filters.type === 'none' ? p.poojaTypeId === null : p.poojaTypeId === filters.type)) &&
      (!filters.status || p.isActive === (filters.status === 'active')),
  );
  const filtered = Boolean(filters.q || filters.type || filters.status);
  const base = supabaseUrl() ?? '';
  const addPooja = (
    <Link href="/admin/kits/poojas/new" className={cn(buttonBase, buttonVariants.primary)}>
      {pj.addPooja}
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={h1.poojas} />
      <KitsSubnav current="poojas" attentionCount={attention} />
      <div className="flex max-sm:[&>*]:w-full">{addPooja}</div>
      <form method="get" action="/admin/kits/poojas" role="search" className="flex flex-col gap-4 lg:grid lg:grid-cols-[2fr_1fr_1fr_auto] lg:items-end">
        <Input type="search" name="q" label={pj.searchPoojas} helper={l.searchHelper} defaultValue={filters.q ?? ''} enterKeyHint="search" maxLength={100} />
        <Select name="type" label={pj.type} defaultValue={filters.type ?? ''}>
          <option value="">{l.all}</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.isActive ? t.name : l.inactiveOption(t.name)}
            </option>
          ))}
          <option value="none">{pj.noType}</option>
        </Select>
        <Select name="status" label={l.status} defaultValue={filters.status ?? ''}>
          <option value="">{l.all}</option>
          <option value="active">{l.active}</option>
          <option value="inactive">{l.inactive}</option>
        </Select>
        <button type="submit" className={cn(buttonBase, buttonVariants.secondary, 'max-lg:w-full')}>
          {l.search}
        </button>
      </form>

      {poojas === null ? (
        <EmptyState
          title={pl.loadError}
          text={messages.adminCatalogue.list.errorText}
          action={
            <Link href="/admin/kits/poojas" className={cn(buttonBase, buttonVariants.secondary)}>
              {pl.tryAgain}
            </Link>
          }
        />
      ) : rows.length === 0 ? (
        filtered ? (
          <EmptyState
            title={pl.noMatchTitle}
            text={l.noMatchText}
            action={
              <Link href="/admin/kits/poojas" className={cn(buttonBase, buttonVariants.secondary)}>
                {l.clearFilters}
              </Link>
            }
          />
        ) : (
          <EmptyState title={pj.emptyTitle} text={pj.emptyText} action={addPooja} />
        )
      ) : (
        <div className="flex flex-col gap-4">
          <p role="status" className="text-ink-600">
            {pl.showing(1, rows.length, rows.length)}
          </p>
          <h2 className="sr-only">{pl.caption}</h2>
          <table className="w-full border-collapse text-left max-lg:contents">
            <caption className="sr-only">{pl.caption}</caption>
            <thead className="max-lg:sr-only">
              <tr className="border-b border-line-strong">
                {Object.values(pl.columns).map((label) => (
                  <th key={label} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-lg:flex max-lg:flex-col max-lg:gap-3">
              {rows.map((p) => (
                <tr
                  key={p.id}
                  className="border-b border-line-soft max-lg:flex max-lg:flex-col max-lg:gap-2 max-lg:rounded-card max-lg:border-0 max-lg:bg-ivory-100 max-lg:p-4"
                >
                  <td className={cn(cell, 'w-16')}>
                    {p.imagePath ? (
                      <Image src={catalogueImageUrl(p.imagePath, base)} alt="" width={48} height={48} unoptimized className="size-12 rounded-full bg-white object-contain" />
                    ) : (
                      <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-white text-gold-500">
                        <LotusIcon width={28} height={28} />
                      </span>
                    )}
                  </td>
                  <td className={cn(cell, '[overflow-wrap:anywhere]')}>
                    {/* A11Y-2: the pooja name is the card's h3 below 1024 px and the name cell in the table. */}
                    <h3 className="font-sans text-body font-semibold max-lg:font-serif max-lg:text-h3">
                      <Link href={`/admin/kits/poojas/${p.id}`} className="inline-flex min-h-11 items-center font-semibold text-maroon-700 underline underline-offset-2">
                        {p.name}
                      </Link>
                    </h3>
                    {p.nameTa ? (
                      <span lang="ta" className="block text-small text-ink-600">
                        {p.nameTa}
                      </span>
                    ) : null}
                  </td>
                  <td className={cn(cell, 'text-ink-900')}>{p.typeName ?? pj.noType}</td>
                  <td className={cn(cell, 'text-ink-900')}>{pj.kitsCount(p.kitCount, p.activeKitCount)}</td>
                  <td className={cell}>
                    <StatusBadge active={p.isActive} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
