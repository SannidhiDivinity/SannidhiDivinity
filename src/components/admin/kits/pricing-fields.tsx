'use client';
// PricingFields, the tier editor's "Price" section (04a spec Part A AC-6, AC-7, FR-6; Part B §10.3, §10.5; A11Y-15).
// Collects the mode, the fixed price in whole rupees and the discount; the server prices the tier (PriceCheckPanel,
// save_kit_tier). No price, total or percentage is computed or shown here (Part B §0).
import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { RadioGroup } from '@/components/ui/radio-group';
import { messages } from '@/lib/i18n/messages/en';
import type { AdminTier } from '@/server/services/admin-kits';
import { percentText } from './format';

const t = messages.adminKits.tier;

export type PricingDraft = {
  mode: '' | 'fixed' | 'calculated';
  fixedPrice: string;
  discountType: '' | 'none' | 'percent' | 'amount';
  discountValue: string;
};
export type PricingErrors = Partial<Record<'pricingMode' | 'fixedPrice' | 'discountType' | 'discountValue', string>>;

export const EMPTY_PRICING: PricingDraft = { mode: '', fixedPrice: '', discountType: '', discountValue: '' };

const rupeesText = (paise: number) => String(Math.trunc(paise / 100));

/** The saved tier as editable text; a new tier has no mode, so the admin must choose (AC-6). */
export function pricingDraftFromTier(tier: AdminTier | null): PricingDraft {
  if (!tier) return { ...EMPTY_PRICING };
  if (tier.pricingMode === 'fixed') {
    return { mode: 'fixed', fixedPrice: tier.fixedPricePaise === null ? '' : rupeesText(tier.fixedPricePaise), discountType: '', discountValue: '' };
  }
  const value =
    tier.discountType === 'percent' ? percentText(tier.discountValue) : tier.discountType === 'amount' ? rupeesText(tier.discountValue) : '';
  return { mode: 'calculated', fixedPrice: '', discountType: tier.discountType, discountValue: value };
}

function InfoIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true" focusable="false" className="mt-0.5 shrink-0 text-info">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}

export type PricingFieldsProps = {
  value: PricingDraft;
  onChange(next: PricingDraft): void;
  errors?: PricingErrors;
  /** Ids for the error summary links (optional). */
  idPrefix?: string;
};

export function PricingFields({ value, onChange, errors = {}, idPrefix }: PricingFieldsProps) {
  const generated = useId();
  const ids = idPrefix ?? generated;
  const headingId = `${ids}-price-heading`;
  const set = (patch: Partial<PricingDraft>) => onChange({ ...value, ...patch });
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
        {t.price}
      </h2>
      <RadioGroup
        id={`${ids}-pricingMode`}
        name="pricingMode"
        legend={t.pricing}
        required
        value={value.mode === '' ? null : value.mode}
        onChange={(mode) => set({ mode: mode as PricingDraft['mode'] })}
        error={errors.pricingMode}
        options={[
          { value: 'fixed', label: t.fixedPrice, hint: t.fixedHint },
          { value: 'calculated', label: t.calculated, hint: t.calculatedHint },
        ]}
      />
      {value.mode === 'fixed' ? (
        <MoneyInput
          id={`${ids}-fixedPrice`}
          name="fixedPrice"
          label={t.kitPrice}
          helper={t.inclusive}
          inputMode="numeric"
          className="max-w-60"
          value={value.fixedPrice}
          onChange={(e) => set({ fixedPrice: e.target.value })}
          onBlur={(e) => {
            if (e.currentTarget.value !== value.fixedPrice) set({ fixedPrice: e.currentTarget.value });
          }}
          error={errors.fixedPrice}
        />
      ) : null}
      {value.mode === 'calculated' ? (
        <>
          <RadioGroup
            id={`${ids}-discountType`}
            name="discountType"
            legend={t.discount}
            required
            value={value.discountType === '' ? null : value.discountType}
            onChange={(type) => {
              if (type !== value.discountType) set({ discountType: type as PricingDraft['discountType'], discountValue: '' });
            }}
            error={errors.discountType}
            options={[
              { value: 'none', label: t.noDiscount },
              { value: 'percent', label: t.percentOff },
              { value: 'amount', label: t.rupeesOff },
            ]}
          />
          {value.discountType === 'percent' ? (
            <Input
              id={`${ids}-discountValue`}
              name="discountValue"
              label={t.discountPercent}
              inputMode="decimal"
              autoComplete="off"
              className="max-w-40"
              value={value.discountValue}
              onChange={(e) => set({ discountValue: e.target.value })}
              error={errors.discountValue}
            />
          ) : null}
          {value.discountType === 'amount' ? (
            <MoneyInput
              id={`${ids}-discountValue`}
              name="discountValue"
              label={t.discountRupees}
              inputMode="numeric"
              className="max-w-60"
              value={value.discountValue}
              onChange={(e) => set({ discountValue: e.target.value })}
              onBlur={(e) => {
                if (e.currentTarget.value !== value.discountValue) set({ discountValue: e.currentTarget.value });
              }}
              error={errors.discountValue}
            />
          ) : null}
          <p className="flex items-start gap-2 text-small text-ink-600">
            <InfoIcon />
            <span>{t.roundingNote}</span>
          </p>
        </>
      ) : null}
    </section>
  );
}
