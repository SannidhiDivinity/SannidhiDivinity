// VariantStockFigures (03a spec Part B §2; AC-21, AC-39 status rule). Staff-only screens may show numbers (NFR-S6).
import { StockBadge } from '@/components/catalogue/stock-badge';
import { messages } from '@/lib/i18n/messages/en';
import type { StockStatus } from '@/lib/validation/catalogue';

export function stockStatusOf(available: number, lowStockThreshold: number): StockStatus {
  if (available <= 0) return 'out_of_stock';
  if (available <= lowStockThreshold) return 'low_stock';
  return 'in_stock';
}

export function VariantStockFigures({ onHand, reserved, lowStockThreshold }: { onHand: number; reserved: number; lowStockThreshold: number }) {
  const t = messages.adminCatalogue.figures;
  const available = onHand - reserved;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <dl className="flex flex-wrap gap-x-4 gap-y-1">
        <div className="flex gap-1">
          <dt className="text-ink-600">{t.onHand}</dt>
          <dd className="font-semibold text-ink-900">{onHand}</dd>
        </div>
        <div className="flex gap-1">
          <dt className="text-ink-600">{t.reserved}</dt>
          <dd className="font-semibold text-ink-900">{reserved}</dd>
        </div>
        <div className="flex gap-1">
          <dt className="text-ink-600">{t.available}</dt>
          <dd className="font-semibold text-ink-900">{available}</dd>
        </div>
      </dl>
      <StockBadge status={stockStatusOf(available, lowStockThreshold)} />
    </div>
  );
}
