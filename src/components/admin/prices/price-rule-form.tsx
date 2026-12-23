'use client';
// PriceRuleForm, step 2 (the rule) of /admin/catalogue/prices (03b spec Part A AC-18, AC-19, FR-4, FR-7;
// Part B §8.2, "Preview-time states" Validation row, §10; A11Y-5, A11Y-6; D4, D5; C7; plan P2, P4).
// One GET form carrying the step 1 filters as hidden fields, so its submit puts the rule into the URL next to
// the selection on screen (works without JavaScript). Field names are the URL keys: mode, direction, value, mrp.
// `errors` are the server's (no-JS) Part B messages; with JavaScript the submit is checked first, in the capture
// phase so a page-level navigation listener sees a prevented submit, with the same rules and copy
// (parseBulkPriceParams). Mode "set" never shows Direction or the MRP checkbox (D4).
import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { ErrorSummary } from '@/components/ui/error-summary';
import { AlertIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { RadioGroup } from '@/components/ui/radio-group';
import { parseBulkPriceParams } from '@/lib/catalogue/bulk-price-params';
import { messages } from '@/lib/i18n/messages/en';
import type { BulkPriceFilter } from '@/lib/validation/admin-stock';

const t = messages.adminCatalogue.bulkPrice;
const r = t.rule;

export const PREVIEW_BUTTON_ID = 'preview-changes';
export const RULE_FORM_ID = 'bulk-price-rule';

type Mode = 'percent' | 'amount' | 'set';
type Dir = 'up' | 'down';
type RuleField = 'mode' | 'direction' | 'value' | 'applyToMrp';
type Errors = Partial<Record<RuleField, string>>;

export type PriceRuleFormProps = {
  filter: BulkPriceFilter;
  raw: { mode?: string; direction?: string; value?: string; mrp?: string };
  errors?: Errors;
  onEdit?: () => void;
  /** A preview navigation is in flight: the submit shows its busy label. */
  busy?: boolean;
};

const asMode = (v: string | undefined): Mode | null => (v === 'percent' || v === 'amount' || v === 'set' ? v : null);
const asDir = (v: string | undefined): Dir | null => (v === 'up' || v === 'down' ? v : null);

export function PriceRuleForm({ filter, raw, errors: serverErrors, onEdit, busy = false }: PriceRuleFormProps) {
  const base = useId();
  const modeId = `${base}-mode`;
  const dirId = `${base}-direction`;
  const valueId = `${base}-value`;
  const mrpId = `${base}-mrp`;
  const mrpHelperId = `${base}-mrp-helper`;
  const formRef = useRef<HTMLFormElement>(null);

  const [mode, setMode] = useState<Mode | null>(asMode(raw.mode));
  const [direction, setDirection] = useState<Dir | null>(asDir(raw.direction));
  const [value, setValue] = useState(raw.value ?? '');
  const [mrp, setMrp] = useState(raw.mrp === '1');
  const [errors, setErrors] = useState<Errors>(serverErrors ?? {});

  function edited() {
    onEdit?.();
  }

  function validate(): Errors {
    if (mode === null) return { mode: t.errors.chooseType };
    const params: Record<string, string> = { mode, value };
    if (mode !== 'set' && direction !== null) params.direction = direction;
    if (mode !== 'set' && mrp) params.mrp = '1';
    return parseBulkPriceParams(params).ruleErrors;
  }

  function focusFirst(found: Errors) {
    const form = formRef.current;
    if (!form) return;
    const order: [RuleField, string][] = [
      ['mode', `${modeId}-0`],
      ['direction', `${dirId}-0`],
      ['value', valueId],
      ['applyToMrp', mrpId],
    ];
    const first = order.find(([field]) => found[field]);
    if (first) document.getElementById(first[1])?.focus();
  }

  function onSubmitCapture(e: FormEvent<HTMLFormElement>) {
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length === 0) return; // valid: the GET goes ahead
    e.preventDefault();
    focusFirst(found);
  }

  const valueLabel = mode === 'percent' ? r.percent : mode === 'amount' ? r.amount : mode === 'set' ? r.newPrice : r.percent;
  const valueHelper = mode === 'set' ? `${r.inclusiveTaxes} ${r.setKeepsMrp}` : undefined;
  const summary = (
    [
      ['mode', `${modeId}-0`],
      ['direction', `${dirId}-0`],
      ['value', valueId],
      ['applyToMrp', mrpId],
    ] as const
  )
    .filter(([field]) => errors[field])
    .map(([field, fieldId]) => ({ fieldId, message: errors[field] as string }));

  const valueProps = {
    id: valueId,
    name: 'value',
    label: valueLabel,
    helper: valueHelper,
    // D4: a stale `mrp=1` with "Set to" has no checkbox to sit on, so its message shows on the price.
    error: errors.value ?? (mode === 'set' ? errors.applyToMrp : undefined),
    value,
    autoComplete: 'off',
    onChange: (e: { currentTarget: HTMLInputElement }) => {
      setValue(e.currentTarget.value);
      edited();
    },
  };

  return (
    <form
      id={RULE_FORM_ID}
      ref={formRef}
      method="get"
      action="/admin/catalogue/prices"
      noValidate
      onSubmitCapture={onSubmitCapture}
      className="flex flex-col gap-5"
    >
      {filter.q ? <input type="hidden" name="q" value={filter.q} /> : null}
      {filter.category ? <input type="hidden" name="category" value={filter.category} /> : null}
      {filter.status ? <input type="hidden" name="status" value={filter.status} /> : null}

      <ErrorSummary errors={summary} title={r.errorSummary} />

      <RadioGroup
        id={modeId}
        name="mode"
        legend={r.changeType}
        required
        options={[
          { value: 'percent', label: r.byPercent },
          { value: 'amount', label: r.byRupees },
          { value: 'set', label: r.setTo },
        ]}
        value={mode}
        onChange={(v) => {
          setMode(asMode(v));
          edited();
        }}
        error={errors.mode}
      />

      {mode !== 'set' ? (
        <RadioGroup
          id={dirId}
          name="direction"
          legend={r.direction}
          required
          options={[
            { value: 'up', label: r.increase },
            { value: 'down', label: r.decrease },
          ]}
          value={direction}
          onChange={(v) => {
            setDirection(asDir(v));
            edited();
          }}
          error={errors.direction}
        />
      ) : null}

      {mode === 'percent' || mode === null ? (
        <Input {...valueProps} type="text" inputMode="decimal" className="max-w-xs" />
      ) : (
        <MoneyInput {...valueProps} className="max-w-xs" />
      )}

      {mode !== 'set' ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={mrpId} className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              id={mrpId}
              name="mrp"
              value="1"
              checked={mrp}
              onChange={(e) => {
                setMrp(e.currentTarget.checked);
                edited();
              }}
              aria-describedby={errors.applyToMrp ? `${mrpHelperId} ${mrpId}-error` : mrpHelperId}
              aria-invalid={errors.applyToMrp ? true : undefined}
              className="size-5 shrink-0 accent-maroon-700"
            />
            <span className="text-body text-ink-900">{r.applyToMrp}</span>
          </label>
          <p id={mrpHelperId} className="text-small text-ink-600">
            {r.mrpHelper}
          </p>
          {errors.applyToMrp ? (
            <p id={`${mrpId}-error`} className="flex items-start gap-1 text-small font-medium text-error">
              <AlertIcon width={18} height={18} className="mt-0.5 shrink-0" />
              <span>{errors.applyToMrp}</span>
            </p>
          ) : null}
        </div>
      ) : null}

      <p className="flex items-start gap-2 text-small text-ink-600">
        <AlertIcon width={18} height={18} className="mt-0.5 shrink-0" />
        <span>{r.rounding}</span>
      </p>

      <Button id={PREVIEW_BUTTON_ID} type="submit" loading={busy} loadingText={r.buildingPreview} className="max-sm:w-full sm:self-start">
        {r.previewChanges}
      </Button>
    </form>
  );
}
