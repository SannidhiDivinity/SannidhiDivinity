'use client';
// TierEditor, the whole tier form (04a spec Part A AC-4, AC-5, AC-7, AC-8, AC-9, FR-4, FR-5, FR-6; Part B §10.1–§10.5,
// §15; A11Y-8, A11Y-11, A11Y-13, A11Y-14, A11Y-15, A11Y-18; plan steps 18–19, P8).
// One save writes the details, the whole recipe and the price (saveTierAction). The browser checks only the input
// format; the server prices the tier (PriceCheckPanel, save_kit_tier) and decides replays, conflicts and price rules.
// Without JavaScript the same form posts to the same action (React progressive enhancement): the recipe is then a
// read-only list with hidden line fields, so a no-JS save keeps it; `?copy=` is a separate GET form.
import Link from 'next/link';
import { useActionState, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { saveTierAction, searchKitVariantsAction } from '@/app/admin/kits/actions';
import type { ActionError } from '@/app/admin/_shared/action-result';
import { useFocusWhenReady, useNotify, usePush, useRefresh } from '@/components/admin/catalogue/client-hooks';
import { SlugInput } from '@/components/admin/catalogue/slug-input';
import { UnsavedGuard } from '@/components/admin/catalogue/unsaved-guard';
import { FormAlert } from '@/components/auth/form-alert';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { ConflictAlert, type ConflictDifference } from '@/components/ui/conflict-alert';
import { ErrorSummary, type SummaryError } from '@/components/ui/error-summary';
import { AlertIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { formatIstTime } from '@/lib/catalogue/ist-time';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { AdminTier, AdminTierLine, KitVariantHit, TierQuote } from '@/server/services/admin-kits';
import { PriceCheckPanel } from './price-check-panel';
import { PricingFields, pricingDraftFromTier, type PricingDraft, type PricingErrors } from './pricing-fields';
import { RecipeEditor, itemText, recipeLineFromAdmin, type RecipeLine } from './recipe-editor';
import { displayOrder, lineFields, lineKey, percentBp, validQuantity, wholeRupees } from './tier-draft';

const t = messages.adminKits.tier;
const ed = messages.adminKits.editor;
const c = messages.adminCatalogue;

export type TierEditorProps = {
  kit: { id: string; name: string; slug: string };
  tier: AdminTier | null;
  lines: AdminTierLine[];
  tiers: AdminTier[];
  copiedFrom: { id: string; name: string } | null;
  limitBp: number;
  idempotencyKey: string;
};

type Details = { name: string; nameTa: string; description: string; sortOrder: string; isPopular: boolean };
type Draft = { details: Details; pricing: PricingDraft; lines: RecipeLine[] };
type SaveData = { tierId: string; updatedAt: string };

const PRICING_FIELDS = ['pricingMode', 'fixedPrice', 'discountType', 'discountValue'] as const;
const DETAIL_FIELDS = ['name', 'nameTa', 'slug', 'description', 'sortOrder'] as const;
type FieldName = (typeof PRICING_FIELDS)[number] | (typeof DETAIL_FIELDS)[number];

function draftFromProps(tier: AdminTier | null, lines: AdminTierLine[], tiers: AdminTier[]): Draft {
  const nextOrder = Math.max(0, ...tiers.map((x) => x.sortOrder)) + 10;
  return {
    details: {
      name: tier?.name ?? '',
      nameTa: tier?.nameTa ?? '',
      description: tier?.description ?? '',
      sortOrder: String(tier ? tier.sortOrder : nextOrder),
      isPopular: tier?.isPopular ?? false,
    },
    pricing: pricingDraftFromTier(tier),
    lines: lines.map(recipeLineFromAdmin),
  };
}

function quoteOf(tier: AdminTier | null): TierQuote | null {
  if (!tier) return null;
  const { includedCount, optionalCount, itemsTotalPaise, mrpTotalPaise, pricePaise, savingPaise, discountBp, priceCheck, availableKits, stockStatus } = tier;
  return { includedCount, optionalCount, itemsTotalPaise, mrpTotalPaise, pricePaise, savingPaise, discountBp, priceCheck, availableKits, stockStatus };
}

const samePricing = (a: PricingDraft, b: PricingDraft) =>
  a.mode === b.mode && a.fixedPrice === b.fixedPrice && a.discountType === b.discountType && a.discountValue === b.discountValue;

const sameDetails = (a: Details, b: Details) =>
  a.name === b.name && a.nameTa === b.nameTa && a.description === b.description && a.sortOrder === b.sortOrder && a.isPopular === b.isPopular;

/** "Not saved: …" parts in the Part B §10.5 order (lines compared by variant + role). */
function unsavedParts(draft: Draft, base: Draft, slugEdited: boolean): string[] {
  const before = new Map(base.lines.map((l) => [lineKey(l), l.quantity.trim()]));
  const after = new Map(draft.lines.map((l) => [lineKey(l), l.quantity.trim()]));
  const added = [...after.keys()].filter((k) => !before.has(k)).length;
  const removed = [...before.keys()].filter((k) => !after.has(k)).length;
  const quantities = [...after.entries()].some(([k, q]) => before.has(k) && before.get(k) !== q);
  const parts: string[] = [];
  if (added > 0) parts.push(ed.addedPart(added));
  if (removed > 0) parts.push(ed.removedPart(removed));
  if (quantities) parts.push(ed.quantitiesPart);
  if (!samePricing(draft.pricing, base.pricing)) parts.push(ed.pricePart);
  if (!sameDetails(draft.details, base.details) || slugEdited) parts.push(ed.detailsPart);
  return parts;
}

const recipeSignature = (lines: { variantId: string; role: string; quantity: string | number }[]) =>
  lines
    .map((l) => `${l.variantId}:${l.role}:${String(l.quantity).trim()}`)
    .sort()
    .join('|');

type Problems = { fields: Partial<Record<FieldName, string>>; quantities: Record<string, string> };

function checkDraft(d: Draft): Problems {
  const fields: Problems['fields'] = {};
  const quantities: Record<string, string> = {};
  if (d.details.name.trim() === '') fields.name = t.enterTierName;
  for (const l of d.lines) if (!validQuantity(l.quantity)) quantities[lineKey(l)] = t.quantityRange;
  const p = d.pricing;
  if (p.mode === '') fields.pricingMode = t.choosePricing;
  else if (p.mode === 'fixed') {
    if (wholeRupees(p.fixedPrice) === null) fields.fixedPrice = t.enterKitPrice;
  } else if (p.discountType === '') fields.discountType = t.chooseDiscount;
  else if (p.discountType === 'percent' && percentBp(p.discountValue) === null) fields.discountValue = t.percentRange;
  else if (p.discountType === 'amount' && wholeRupees(p.discountValue) === null) fields.discountValue = t.wholeRupees;
  return { fields, quantities };
}

function actionMessage(error: ActionError): string {
  switch (error.code) {
    case 'FORBIDDEN':
      return messages.adminKits.kit.forbidden;
    case 'UNAUTHENTICATED':
      return c.sessionEnded;
    case 'INTERNAL':
      return t.saveFailed;
    case 'IDEMPOTENCY_CONFLICT':
    case 'NOT_FOUND':
      return c.staleToken;
    default:
      return error.message || t.saveFailed;
  }
}

const subscribeNever = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function TierEditor({ kit, tier, lines, tiers, copiedFrom, limitBp, idempotencyKey }: TierEditorProps) {
  const uid = useId();
  const ids = (f: string) => `${uid}-${f}`;
  const copyFormId = ids('copy-form');
  const creating = tier === null;
  const notify = useNotify();
  const push = usePush();
  const refresh = useRefresh();
  const focusWhenReady = useFocusWhenReady();

  const [draft, setDraft] = useState<Draft>(() => draftFromProps(tier, lines, tiers));
  const [base, setBase] = useState<Draft>(() => draftFromProps(tier, lines, tiers));
  const [slugEdited, setSlugEdited] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [token, setToken] = useState(tier?.updatedAt ?? '');
  const tokenRef = useRef(tier?.updatedAt ?? '');
  // A11Y-8: the live recipe editor replaces the read-only list once JavaScript runs (false on the server and while
  // hydrating, true after).
  const hydrated = useSyncExternalStore(subscribeNever, clientSnapshot, serverSnapshot);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [quantityErrors, setQuantityErrors] = useState<Record<string, string>>({});
  const [linesError, setLinesError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pricesNotice, setPricesNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ updatedAt: string } | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [latestPrice, setLatestPrice] = useState<number | null>(tier?.pricePaise ?? null);
  const [focusTick, setFocusTick] = useState<{ target: 'invalid' | 'save'; n: number }>({ target: 'invalid', n: 0 });
  const busy = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const conflictRef = useRef(conflict);
  useEffect(() => {
    conflictRef.current = conflict;
  }, [conflict]);

  // The same action as a plain form post without JavaScript; with JavaScript onSubmit prevents the default.
  const [noJs, noJsAction] = useActionState(saveTierAction as (state: unknown, fd: FormData) => Promise<unknown>, null);
  const noJsResult = noJs as { ok?: boolean; error?: ActionError } | null;

  const parts = unsavedParts(draft, base, slugEdited);
  const dirty = parts.length > 0;
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  // Any tier write (this page's own save or activation included) moves the token: adopt the refreshed props, unless a
  // conflict is being resolved (then the new props are "theirs").
  const propsToken = tier?.updatedAt ?? null;
  const seenProps = useRef(propsToken);
  useEffect(() => {
    if (propsToken === seenProps.current) return;
    seenProps.current = propsToken;
    if (conflictRef.current || propsToken === null) return;
    const fresh = draftFromProps(tier, lines, tiers);
    tokenRef.current = propsToken;
    setToken(propsToken);
    setBase(fresh);
    if (!dirtyRef.current) {
      setDraft(fresh);
      setSlugEdited(false);
      setFormKey((k) => k + 1);
    }
  }, [propsToken, tier, lines, tiers]);

  useLayoutEffect(() => {
    if (focusTick.n === 0) return;
    if (focusTick.target === 'save') saveRef.current?.focus();
    else formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusTick]);

  const otherPopular = tiers.find((x) => x.isPopular && x.id !== tier?.id) ?? null;

  function setDetails(patch: Partial<Details>) {
    setDraft((d) => ({ ...d, details: { ...d.details, ...patch } }));
  }

  function clearMessages() {
    setFormError(null);
    setPricesNotice(null);
    setLinesError(null);
  }

  function setToken2(next: string) {
    tokenRef.current = next;
    setToken(next);
  }

  /** AC-8: re-read today's price and MRP of the named variants (by SKU) into the lines; nothing else changes. */
  async function refreshPrices(variantIds: string[], sent: RecipeLine[]) {
    const ordered = displayOrder(sent).filter((l, i, all) => variantIds.includes(l.variantId) && all.findIndex((x) => x.variantId === l.variantId) === i);
    setPricesNotice(ed.pricesChanged(ordered.map((l) => l.sku).join(', ')));
    for (const line of ordered) {
      const fd = new FormData();
      fd.set('q', line.sku);
      let hit: KitVariantHit | undefined;
      try {
        const res = await searchKitVariantsAction(null, fd);
        hit = res && 'ok' in res && res.ok && Array.isArray(res.data) ? res.data.find((h) => h.variantId === line.variantId) : undefined;
      } catch {
        hit = undefined;
      }
      if (!hit) continue;
      const found = hit;
      setDraft((d) => ({
        ...d,
        lines: d.lines.map((l) => (l.variantId === found.variantId ? { ...l, pricePaise: found.pricePaise, mrpPaise: found.mrpPaise } : l)),
      }));
    }
  }

  async function send() {
    const form = formRef.current;
    if (!form || busy.current) return;
    const fd = new FormData(form);
    fd.set('expectedUpdatedAt', tokenRef.current);
    const sent = draft;
    busy.current = true;
    clearMessages();
    let res: Awaited<ReturnType<typeof saveTierAction>> | null = null;
    try {
      res = await saveTierAction(null, fd);
    } catch {
      res = null;
    } finally {
      busy.current = false;
    }
    if (!res) {
      setFormError(t.saveFailed);
      return;
    }
    if ('ok' in res && res.ok) {
      const data = res.data as SaveData;
      const name = sent.details.name.trim();
      setFieldErrors({});
      setQuantityErrors({});
      setConflict(null);
      setBase(sent);
      setSlugEdited(false);
      if (creating) {
        notify(t.tierCreated(name));
        const path = `/admin/kits/${kit.id}/tiers/${data.tierId}`;
        push(path);
        focusWhenReady('[data-page-heading]', path);
        return;
      }
      setToken2(data.updatedAt);
      notify(t.tierSaved(name));
      setSavedName(name);
      refresh();
      setFocusTick((f) => ({ target: 'save', n: f.n + 1 }));
      return;
    }
    const error = (res as { error: ActionError }).error;
    const details = (error.details ?? {}) as { variantIds?: unknown; updatedAt?: unknown };
    if (error.code === 'CONFLICT' && Array.isArray(details.variantIds)) {
      await refreshPrices(details.variantIds.filter((v): v is string => typeof v === 'string'), sent.lines);
      return;
    }
    if (error.code === 'CONFLICT') {
      setConflict({ updatedAt: typeof details.updatedAt === 'string' ? details.updatedAt : new Date().toISOString() });
      refresh();
      return;
    }
    const fe = error.fieldErrors ?? {};
    const next: Partial<Record<FieldName, string>> = {};
    let other: string | null = null;
    for (const [field, list] of Object.entries(fe)) {
      const msg = list[0] ?? error.message;
      if (field === 'lines') setLinesError(msg);
      else if ((PRICING_FIELDS as readonly string[]).includes(field) || (DETAIL_FIELDS as readonly string[]).includes(field)) next[field as FieldName] = msg;
      else other = msg;
    }
    if (Object.keys(fe).length === 0) {
      setFormError(actionMessage(error));
      return;
    }
    setFieldErrors(next);
    if (other) setFormError(other);
    if (Object.keys(next).length > 0) setFocusTick((f) => ({ target: 'invalid', n: f.n + 1 }));
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current) return;
    const problems = checkDraft(draft);
    setFieldErrors(problems.fields);
    setQuantityErrors(problems.quantities);
    if (Object.keys(problems.fields).length > 0 || Object.keys(problems.quantities).length > 0) {
      clearMessages();
      setFocusTick((f) => ({ target: 'invalid', n: f.n + 1 }));
      return;
    }
    void send();
  }

  function loadTheirs() {
    const fresh = draftFromProps(tier, lines, tiers);
    setToken2(tier?.updatedAt ?? '');
    setDraft(fresh);
    setBase(fresh);
    setSlugEdited(false);
    setConflict(null);
    setFieldErrors({});
    setQuantityErrors({});
    clearMessages();
    setFormKey((k) => k + 1);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-page-heading]')?.focus());
  }

  function saveMine() {
    setToken2(tier?.updatedAt ?? tokenRef.current);
    setConflict(null);
    void send();
  }

  function differences(): ConflictDifference[] {
    const out: ConflictDifference[] = [];
    if (recipeSignature(lines) !== recipeSignature(draft.lines)) {
      out.push({ label: t.contents, theirs: ed.itemsCount(lines.length), yours: ed.itemsCount(draft.lines.length) });
    }
    const theirs = tier?.pricePaise ?? null;
    if (theirs !== null && latestPrice !== null && theirs !== latestPrice) {
      out.push({ label: t.kitPriceLabel, theirs: formatPaise(theirs), yours: formatPaise(latestPrice) });
    }
    return out;
  }

  // Error summary (2+ problems): field label and message, in form order, each linking to its control.
  const shown = displayOrder(draft.lines);
  const summary: SummaryError[] = [];
  if (fieldErrors.name) summary.push({ fieldId: ids('name'), message: ed.summaryItem(t.tierName, fieldErrors.name) });
  if (fieldErrors.slug) summary.push({ fieldId: ids('slug'), message: ed.summaryItem(messages.adminKits.kit.slug, fieldErrors.slug) });
  for (const l of shown) {
    const msg = quantityErrors[lineKey(l)];
    if (msg) summary.push({ fieldId: `${ids('recipe')}-qty-${lineKey(l).replace(':', '-')}`, message: ed.summaryItem(t.quantityFor(l.sku), msg) });
  }
  if (fieldErrors.pricingMode) summary.push({ fieldId: `${ids('pricing')}-pricingMode-0`, message: ed.summaryItem(t.pricing, fieldErrors.pricingMode) });
  if (fieldErrors.fixedPrice) summary.push({ fieldId: `${ids('pricing')}-fixedPrice`, message: ed.summaryItem(t.kitPrice, fieldErrors.fixedPrice) });
  if (fieldErrors.discountType) summary.push({ fieldId: `${ids('pricing')}-discountType-0`, message: ed.summaryItem(t.discount, fieldErrors.discountType) });
  if (fieldErrors.discountValue) {
    const label = draft.pricing.discountType === 'amount' ? t.discountRupees : t.discountPercent;
    summary.push({ fieldId: `${ids('pricing')}-discountValue`, message: ed.summaryItem(label, fieldErrors.discountValue) });
  }

  const pricingErrors: PricingErrors = {
    pricingMode: fieldErrors.pricingMode,
    fixedPrice: fieldErrors.fixedPrice,
    discountType: fieldErrors.discountType,
    discountValue: fieldErrors.discountValue,
  };

  const noJsError = noJsResult && noJsResult.error ? actionMessage(noJsResult.error) : null;
  const sectionHeading = 'font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg';

  return (
    <div className="flex flex-col gap-6">
      <UnsavedGuard dirty={dirty && hydrated} />
      {conflict ? (
        <ConflictAlert
          entity="tier"
          updatedBy={null}
          updatedAt={conflict.updatedAt}
          message={t.conflictSaved(c.conflict.someone, formatIstTime(conflict.updatedAt))}
          differences={differences()}
          onLoadTheirs={loadTheirs}
          onSaveMine={saveMine}
        />
      ) : null}
      <FormAlert message={formError ?? noJsError ?? undefined} />
      {pricesNotice ? (
        <p role="alert" className="flex items-start gap-2 rounded-control border-l-4 border-error bg-error-bg p-3 text-body text-ink-900">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-error" />
          <span>{pricesNotice}</span>
        </p>
      ) : null}
      {noJsResult?.ok ? (
        <p role="status" className="font-semibold text-success">
          {creating ? t.tierCreated(draft.details.name) : t.tierSaved(draft.details.name)}
        </p>
      ) : null}
      <ErrorSummary errors={summary} />
      {creating ? <form id={copyFormId} method="get" action={`/admin/kits/${kit.id}/tiers/new`} /> : null}
      <form
        ref={formRef}
        noValidate
        action={noJsAction as unknown as (fd: FormData) => void}
        onSubmit={onSubmit}
        className="flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,640px)_360px] lg:items-start lg:gap-10"
      >
        <div className="flex min-w-0 flex-col gap-8">
          <section aria-labelledby={ids('details-h')} className="flex flex-col gap-4">
            <h2 id={ids('details-h')} className={sectionHeading}>
              {t.tierDetails}
            </h2>
            <Input
              id={ids('name')}
              name="name"
              label={t.tierName}
              helper={t.tierNameHelper}
              required
              maxLength={40}
              value={draft.details.name}
              onChange={(e) => setDetails({ name: e.target.value })}
              error={fieldErrors.name}
            />
            <Input
              id={ids('nameTa')}
              name="nameTa"
              label={messages.adminKits.kit.tamilName}
              lang="ta"
              maxLength={40}
              value={draft.details.nameTa}
              onChange={(e) => setDetails({ nameTa: e.target.value })}
              error={fieldErrors.nameTa}
            />
            <SlugInput
              key={`slug-${formKey}`}
              id={ids('slug')}
              label={messages.adminKits.kit.slug}
              pathPrefix={`/kits/${kit.slug}?tier=`}
              defaultValue={creating ? undefined : (tier?.slug ?? undefined)}
              source={draft.details.name}
              error={fieldErrors.slug}
              onEdit={() => setSlugEdited(true)}
            />
            <Input
              id={ids('description')}
              name="description"
              label={t.shortDescription}
              helper={t.shortDescriptionHelper}
              maxLength={80}
              value={draft.details.description}
              onChange={(e) => setDetails({ description: e.target.value })}
              error={fieldErrors.description}
            />
            <div className="flex items-start gap-3">
              <input
                id={ids('popular')}
                type="checkbox"
                name="isPopular"
                value="true"
                checked={draft.details.isPopular}
                onChange={(e) => setDetails({ isPopular: e.target.checked })}
                aria-describedby={otherPopular ? ids('popular-help') : undefined}
                className="mt-3 size-5 shrink-0 accent-maroon-700"
              />
              <div className="flex flex-col gap-1">
                <label htmlFor={ids('popular')} className="inline-flex min-h-11 items-center text-body text-ink-900">
                  {t.popularCheckbox}
                </label>
                {otherPopular ? (
                  <p id={ids('popular-help')} className="text-small text-ink-600">
                    {t.popularHelper(otherPopular.name)}
                  </p>
                ) : null}
              </div>
            </div>
            <Input
              id={ids('sortOrder')}
              name="sortOrder"
              type="number"
              inputMode="numeric"
              step={1}
              label={c.sortOrderLabel}
              helper={c.sortOrderHelper}
              className="max-w-40"
              value={draft.details.sortOrder}
              onChange={(e) => setDetails({ sortOrder: e.target.value })}
              error={fieldErrors.sortOrder}
            />
          </section>

          <section aria-labelledby={ids('contents-h')} className="flex flex-col gap-4">
            <h2 id={ids('contents-h')} className={sectionHeading}>
              {t.contents}
            </h2>
            {creating ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <Select form={copyFormId} name="copy" label={t.startWith} helper={t.copyHelper} defaultValue={copiedFrom?.id ?? ''} className="sm:min-w-64">
                  <option value="">{t.nothing}</option>
                  {tiers.map((x) => (
                    <option key={x.id} value={x.id}>
                      {t.copyOption(x.name, x.includedCount + x.optionalCount)}
                    </option>
                  ))}
                </Select>
                <button type="submit" form={copyFormId} className={cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full')}>
                  {t.copy}
                </button>
              </div>
            ) : null}
            {hydrated ? (
              <RecipeEditor
                lines={draft.lines}
                onLinesChange={(next) => setDraft((d) => ({ ...d, lines: next }))}
                quantityErrors={quantityErrors}
                linesError={linesError}
                copiedFrom={copiedFrom ? { name: copiedFrom.name } : null}
                idPrefix={ids('recipe')}
              />
            ) : (
              <div className="flex flex-col gap-3">
                <p className="text-body font-semibold text-ink-900">
                  {t.counter(draft.lines.filter((l) => l.role === 'included').length, draft.lines.filter((l) => l.role === 'optional').length, draft.lines.length)}
                </p>
                <ul className="flex flex-col gap-2">
                  {shown.map((l) => (
                    <li key={lineKey(l)} className="flex flex-col rounded-card border border-line-soft bg-white p-3">
                      <span className="font-semibold text-ink-900 [overflow-wrap:anywhere]">{itemText(l)}</span>
                      <span className="text-small text-ink-600">
                        {ed.qty(l.quantity)} · {l.role === 'included' ? t.includedHeading : t.optionalHeading}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-small text-ink-600">{t.needsJs}</p>
              </div>
            )}
            {lineFields(draft.lines).map(([name, value], i) => (
              <input key={`${name}-${i}`} type="hidden" name={name} value={value} />
            ))}
          </section>

          <PricingFields value={draft.pricing} onChange={(pricing) => setDraft((d) => ({ ...d, pricing }))} errors={pricingErrors} idPrefix={ids('pricing')} />
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4">
          <PriceCheckPanel
            tierId={tier?.id ?? null}
            pricing={draft.pricing}
            lines={draft.lines}
            limitBp={limitBp}
            initialQuote={quoteOf(tier)}
            onQuote={(q) => setLatestPrice(q ? q.pricePaise : null)}
          />
          <div className="flex flex-col gap-3">
            {dirty && hydrated ? <p className="text-body font-semibold text-ink-900">{ed.unsaved(parts)}</p> : null}
            <button ref={saveRef} type="submit" data-save-button="" className={cn(buttonBase, buttonVariants.primary, 'w-full')}>
              {creating ? t.createTier : t.saveTier}
            </button>
            <Link href={`/admin/kits/${kit.id}`} className={cn(buttonBase, buttonVariants.ghost, 'w-full')}>
              {c.cancel}
            </Link>
            {savedName && tier ? (
              <Link
                href={`/admin/kits/${kit.id}/tiers/new?copy=${tier.id}`}
                className="inline-flex min-h-11 items-center self-start font-semibold text-maroon-700 underline underline-offset-2"
              >
                {t.addAnotherCopying(savedName)}
              </Link>
            ) : null}
          </div>
        </div>

        <input type="hidden" name="kitId" value={kit.id} />
        <input type="hidden" name="tierId" value={tier?.id ?? ''} />
        <input type="hidden" name="expectedUpdatedAt" value={token} />
        <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      </form>
    </div>
  );
}
