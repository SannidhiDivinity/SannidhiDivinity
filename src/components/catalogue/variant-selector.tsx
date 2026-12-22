'use client';

import { useId } from 'react';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import type { VariantDto } from '@/lib/validation/catalogue';
import { cn } from '@/lib/cn';

type VariantSelectorProps = {
  variants: VariantDto[];
  selectedId: string;
  onSelect(id: string): void;
  legend?: string;
};

/**
 * Native radio group of variant "pills" (Part B §2, A11Y-5, A11Y-7). Arrow keys are the browser's own radio
 * behaviour. Out-of-stock variants stay selectable and say so; prices show when the variants differ.
 */
export function VariantSelector({ variants, selectedId, onSelect, legend }: VariantSelectorProps) {
  const name = useId();
  const pricesDiffer = new Set(variants.map((v) => v.pricePaise)).size > 1;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-small font-semibold text-ink-900">{legend ?? messages.catalogue.product.chooseOption}</legend>
      <div className="flex flex-wrap gap-2">
        {variants.map((v) => {
          const checked = v.id === selectedId;
          const oos = v.stockStatus === 'out_of_stock';
          return (
            <label
              key={v.id}
              className={cn(
                'relative flex min-h-11 min-w-20 cursor-pointer flex-col justify-center rounded-card border-[1.5px] px-4 py-2 text-center',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-maroon-700',
                checked ? 'border-maroon-700 bg-maroon-50' : 'border-line-strong bg-white hover:border-maroon-700',
              )}
            >
              <input
                type="radio"
                name={name}
                value={v.id}
                checked={checked}
                onChange={() => onSelect(v.id)}
                className="absolute inset-0 z-10 m-0 size-full cursor-pointer appearance-none rounded-card opacity-0"
              />
              <span className={cn('font-semibold', checked ? 'text-maroon-700' : 'text-ink-900', oos && 'line-through')}>{v.label}</span>
              {pricesDiffer ? <span className="text-small text-ink-600">{formatPaise(v.pricePaise)}</span> : null}
              {oos ? <span className="text-xs text-ink-600">{messages.catalogue.stock.out_of_stock}</span> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
