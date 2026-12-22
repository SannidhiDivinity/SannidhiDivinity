// Product history /admin/catalogue/products/<id>/history (03a spec Part A AC-14; Part B §8; C2). store_admin only:
// audit_log is SA-only (01 AC-24), so inventory_operator gets 403 before any read.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { AuditList } from '@/components/admin/catalogue/audit-list';
import { ProductPageHeader } from '@/components/admin/catalogue/product-page-header';
import { messages } from '@/lib/i18n/messages/en';
import { HISTORY_PAGE_SIZE, productHistory, type HistoryEntry } from '@/server/services/admin-catalogue';
import { isUuid, loadProduct, productBase, productTitle, requireCatalogue } from '../../../_lib/page';

const t = messages.adminCatalogue;

type Props = { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: await productTitle(id, t.nav.history, { storeAdminOnly: true }) };
}

function pageOf(raw: string | string[] | undefined): number {
  const v = Array.isArray(raw) ? raw[0] : raw;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
}

export default async function ProductHistoryPage({ params, searchParams }: Props) {
  const { supabase } = await requireCatalogue({ storeAdminOnly: true });
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const detail = await loadProduct(supabase, id);
  if (!detail) notFound();
  const requested = pageOf((await searchParams)?.page);

  let entries: HistoryEntry[] = [];
  let total = 0;
  let failed = false;
  let page = requested;
  try {
    let res = await productHistory(supabase, id, page);
    const last = Math.max(1, Math.ceil(res.total / HISTORY_PAGE_SIZE));
    if (page > last) {
      page = last;
      res = await productHistory(supabase, id, page);
    }
    entries = res.items;
    total = res.total;
  } catch {
    failed = true;
  }
  const totalPages = Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE));
  const base = `${productBase(id)}/history`;

  return (
    <div className="flex flex-col gap-6">
      <ProductPageHeader detail={detail} current="history" canEdit />
      <section aria-labelledby="history-heading" className="flex flex-col gap-4">
        <h2 id="history-heading" className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
          {t.history.title}
        </h2>
        <p className="text-body text-ink-600">{t.history.intro}</p>
        <AuditList entries={entries} error={failed} retryHref={page > 1 ? `${base}?page=${page}` : base} />
        <AdminPagination page={page} totalPages={totalPages} hrefFor={(n) => (n > 1 ? `${base}?page=${n}` : base)} />
      </section>
    </div>
  );
}
