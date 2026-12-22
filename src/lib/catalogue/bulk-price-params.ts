// /admin/catalogue/prices URL state (03b spec Part A FR-4, AC-17–AC-19; C7, G6; plan P2, P4). Pure, never throws.
// The filter is lenient (an invalid key is dropped silently). A preview needs a complete, valid rule; when `mode` is
// present but the rule is invalid, ruleErrors carries Part B §8.2 copy per field so the no-JS page can show it.
import { parseLenient, type AdminSearchParams } from '@/lib/catalogue/admin-search-params';
import { messages } from '@/lib/i18n/messages/en';
import { BulkPriceFilter, BulkPriceRule } from '@/lib/validation/admin-stock';

type RuleField = 'mode' | 'direction' | 'value' | 'applyToMrp';

export type BulkPriceParams = {
  filter: BulkPriceFilter;
  rule: BulkPriceRule | null;
  raw: { mode?: string; direction?: string; value?: string; mrp?: string };
  ruleErrors: Partial<Record<RuleField, string>>;
};

const FILTER_KEYS = ['q', 'category', 'status'] as const;
const RULE_FIELDS: readonly RuleField[] = ['mode', 'direction', 'value', 'applyToMrp'];
const copy = messages.adminCatalogue.bulkPrice.errors;

const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

function valueMessage(mode: string | undefined, direction: string | undefined): string {
  if (mode === 'percent') return direction === 'down' ? copy.percentDown : copy.percentUp;
  if (mode === 'set') return copy.setPrice;
  return copy.wholeRupees;
}

function ruleMessage(field: RuleField, raw: BulkPriceParams['raw']): string {
  switch (field) {
    case 'mode':
      return copy.chooseType;
    case 'direction':
      return copy.chooseDirection;
    case 'applyToMrp':
      return copy.setKeepsMrp;
    default:
      return valueMessage(raw.mode, raw.direction);
  }
}

export function parseBulkPriceParams(params: AdminSearchParams): BulkPriceParams {
  const filter = parseLenient<BulkPriceFilter>(params, BulkPriceFilter.shape, FILTER_KEYS);
  const raw: BulkPriceParams['raw'] = {};
  for (const key of ['mode', 'direction', 'value', 'mrp'] as const) {
    const v = first(params[key]);
    if (v !== undefined) raw[key] = v;
  }
  if (raw.mode === undefined) return { filter, rule: null, raw, ruleErrors: {} };

  const parsed = BulkPriceRule.safeParse({
    mode: raw.mode,
    direction: raw.direction === undefined || raw.direction === '' ? undefined : raw.direction,
    value: raw.value ?? '',
    applyToMrp: raw.mrp === '1', // P2: only '1' is true
  });
  if (parsed.success) return { filter, rule: parsed.data, raw, ruleErrors: {} };

  const ruleErrors: Partial<Record<RuleField, string>> = {};
  for (const issue of parsed.error.issues) {
    const field = String(issue.path[0] ?? '');
    const key = RULE_FIELDS.find((f) => f === field) ?? 'value';
    ruleErrors[key] ??= ruleMessage(key, raw);
  }
  return { filter, rule: null, raw, ruleErrors };
}

/** '/admin/catalogue/prices' + q, category, status, then mode, direction, value and mrp=1 (only when ticked). */
export function toBulkPriceHref(filter: BulkPriceFilter, rule?: BulkPriceRule | null): string {
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const v = filter[key];
    if (v !== undefined && v !== '') params.set(key, v);
  }
  if (rule) {
    params.set('mode', rule.mode);
    if (rule.direction !== undefined) params.set('direction', rule.direction);
    params.set('value', rule.value);
    if (rule.applyToMrp) params.set('mrp', '1');
  }
  const query = params.toString();
  return query ? `/admin/catalogue/prices?${query}` : '/admin/catalogue/prices';
}
