// Variant summary (03b spec Part B §4, §5; 03a receive page block, extracted with its markup unchanged; A11Y-18
// Tamil values carry lang="ta").
import { messages } from '@/lib/i18n/messages/en';

export type VariantSummaryData = {
  productName: string;
  productNameTa: string | null;
  label: string;
  labelTa: string | null;
  sku: string;
  variantIsActive: boolean;
  productIsActive: boolean;
};

export function VariantSummary({ variant: v }: { variant: VariantSummaryData }) {
  const c = messages.adminCatalogue;
  return (
    <div className="flex flex-col gap-1">
      <p className="font-semibold text-ink-900 [overflow-wrap:anywhere]">
        {v.productName}
        {v.productNameTa ? (
          <span lang="ta" className="ml-2 font-normal text-ink-600">
            {v.productNameTa}
          </span>
        ) : null}
      </p>
      <p className="text-ink-900">
        {v.label}
        {v.labelTa ? (
          <span lang="ta" className="ml-2 text-ink-600">
            {v.labelTa}
          </span>
        ) : null}
      </p>
      <p className="font-mono text-small text-ink-600">{c.variant.skuLine(v.sku)}</p>
      {v.variantIsActive ? null : <p className="text-small font-semibold text-ink-600">{c.status.variantInactive}</p>}
      {v.productIsActive ? null : <p className="text-small font-semibold text-ink-600">{messages.adminInventory.productInactive}</p>}
    </div>
  );
}
