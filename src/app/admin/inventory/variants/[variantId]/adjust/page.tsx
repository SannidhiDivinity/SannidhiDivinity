// Stock adjust page /admin/inventory/variants/<variantId>/adjust (03b spec Part A AC-1–AC-7, AC-27; Part B §4).
// requireRole('inventory') first (store_admin, inventory_operator); a malformed or unknown id → admin 404. Header
// (variant summary + figures, the server's on every render) → variant stock nav → AdjustForm with a fresh key per
// page load (the form keeps its own across revalidation, FR-5). The form posts without JS too (Part B §4). A failed
// variant read renders an error state (plan step 17), never a throw.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { VariantStockFigures } from '@/components/admin/catalogue/variant-stock-figures';
import { AdjustForm } from '@/components/admin/inventory/adjust-form';
import { VariantStockNav, variantStockHref } from '@/components/admin/inventory/variant-stock-nav';
import { VariantSummary } from '@/components/admin/inventory/variant-summary';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { cn } from '@/lib/cn';
import { messages } from '@/lib/i18n/messages/en';
import { requireRole } from '@/server/auth/session';
import { isUuid } from '../../../../catalogue/_lib/page';
import { backLink, fallbackBackLink, parseFrom, stockPageTitle, tryLoadStockVariant } from '../_lib/stock-page';

const t = messages.adminInventory;

type Props = {
  params: Promise<{ variantId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { variantId } = await params;
  return { title: await stockPageTitle(t.adjust.title, variantId) };
}

export default async function AdjustStockPage({ params, searchParams }: Props) {
  const { supabase } = await requireRole('inventory');
  const { variantId } = await params;
  if (!isUuid(variantId)) notFound();
  const v = await tryLoadStockVariant(supabase, variantId);
  if (v === null) notFound();
  const from = parseFrom((await searchParams)?.from);
  if (v === 'error') {
    // Plan step 17: a failed variant read renders the error state, never a throw.
    const back = fallbackBackLink(from);
    return (
      <div className="flex flex-col gap-6">
        <AdminPageHeader title={t.adjust.title} backHref={back.href} backLabel={back.label} />
        <EmptyState
          title={t.adjust.loadErrorTitle}
          text={t.adjust.loadErrorText}
          action={
            <Link href={variantStockHref(variantId, 'adjust', from)} className={cn(buttonBase, buttonVariants.secondary)}>
              {t.adjust.tryAgain}
            </Link>
          }
        />
      </div>
    );
  }
  const back = backLink(from, v);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={t.adjust.title} backHref={back.href} backLabel={back.label}>
        <VariantSummary variant={v} />
        <VariantStockFigures onHand={v.onHand} reserved={v.reserved} lowStockThreshold={v.lowStockThreshold} />
      </AdminPageHeader>
      <VariantStockNav variantId={v.variantId} sku={v.sku} current="adjust" from={from} />
      <AdjustForm
        variantId={v.variantId}
        sku={v.sku}
        label={v.label}
        productName={v.productName}
        onHand={v.onHand}
        reserved={v.reserved}
        lowStockThreshold={v.lowStockThreshold}
        idempotencyKey={randomUUID()}
        adjustHref={variantStockHref(v.variantId, 'adjust', from)}
        historyHref={variantStockHref(v.variantId, 'history', from)}
        backHref={back.href}
        backLabel={back.label}
      />
    </div>
  );
}
