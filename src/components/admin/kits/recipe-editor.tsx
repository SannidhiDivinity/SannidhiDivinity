'use client';
// RecipeEditor, the "Contents" of a tier (04a spec Part A AC-4, FR-6; Part B §10.2, §15; A11Y-10, A11Y-11, A11Y-15,
// A11Y-19; plan step 18). Controlled: every change reports the whole next array. Included items and optional extras
// are two lists in the order added (no reordering in 04a). A line's "× quantity" text is display only; every total,
// price and status of the tier comes from the server (PriceCheckPanel).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { AlertIcon, BanIcon } from '@/components/ui/icons';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { AdminTierLine, KitVariantHit } from '@/server/services/admin-kits';
import { ItemSearch } from './item-search';
import { displayOrder, lineKey, validQuantity } from './tier-draft';

const t = messages.adminKits.tier;
const ed = messages.adminKits.editor;

export const KIT_LINES_LIMIT = 40;

export type RecipeLine = {
  variantId: string;
  sku: string;
  productName: string;
  productNameTa: string | null;
  label: string;
  role: 'included' | 'optional';
  quantity: string;
  pricePaise: number;
  mrpPaise: number;
  isActive: boolean;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
};

export function recipeLineFromAdmin(l: AdminTierLine): RecipeLine {
  return {
    variantId: l.variantId,
    sku: l.sku,
    productName: l.productName,
    productNameTa: l.productNameTa,
    label: l.variantLabel,
    role: l.role,
    quantity: String(l.quantity),
    pricePaise: l.pricePaise,
    mrpPaise: l.mrpPaise,
    isActive: l.variantIsActive && l.productIsActive,
    stockStatus: l.lineStatus,
  };
}

export function recipeLineFromHit(h: KitVariantHit): RecipeLine {
  return {
    variantId: h.variantId,
    sku: h.sku,
    productName: h.productName,
    productNameTa: h.productNameTa,
    label: h.label,
    role: 'included',
    quantity: '1',
    pricePaise: h.pricePaise,
    mrpPaise: h.mrpPaise,
    isActive: h.variantIsActive && h.productIsActive,
    stockStatus: h.stockStatus,
  };
}

export const itemText = (l: Pick<RecipeLine, 'productName' | 'label'>) => `${l.productName}, ${l.label}`;

export type RecipeEditorProps = {
  lines: RecipeLine[];
  onLinesChange(next: RecipeLine[]): void;
  quantityErrors?: Record<string, string>;
  linesError?: string | null;
  copiedFrom?: { name: string } | null;
  /** Prefix for element ids (error summary links). */
  idPrefix?: string;
};

type FocusRequest = { kind: 'move'; key: string } | { kind: 'remove'; key: string | null };

const smallButton =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border-[1.5px] border-gold-400 bg-ivory-50 px-4 font-semibold text-maroon-700 hover:bg-ivory-100';

export function RecipeEditor({ lines, onLinesChange, quantityErrors = {}, linesError = null, copiedFrom = null, idPrefix = 'recipe' }: RecipeEditorProps) {
  const [announcement, setAnnouncement] = useState('');
  const counter = useRef<HTMLParagraphElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const focusRequest = useRef<FocusRequest | null>(null);
  const copiedOnMount = useRef(copiedFrom ? { n: lines.length, name: copiedFrom.name } : null);

  // A11Y-11: a ?copy= page announces the copy once and puts focus on the counter line.
  useEffect(() => {
    const copied = copiedOnMount.current;
    if (!copied) return;
    setAnnouncement(t.copied(copied.n, copied.name));
    counter.current?.focus();
  }, []);

  // Part B §15: focus moves after the parent has rendered the next lines.
  useLayoutEffect(() => {
    const req = focusRequest.current;
    if (!req) return;
    focusRequest.current = null;
    const scope = root.current;
    if (!scope) return;
    let el: HTMLElement | null = null;
    if (req.kind === 'move') el = scope.querySelector<HTMLElement>(`[data-move="${req.key}"]`);
    else if (req.key !== null) el = scope.querySelector<HTMLElement>(`[data-remove="${req.key}"]`);
    if (!el) el = scope.querySelector<HTMLElement>('input[type="search"]');
    el?.focus();
  });

  const included = lines.filter((l) => l.role === 'included');
  const optional = lines.filter((l) => l.role === 'optional');
  const shown = displayOrder(lines);
  const inTier = new Set(lines.map((l) => l.variantId));
  const keys = new Set(lines.map(lineKey));

  function setQuantity(key: string, quantity: string) {
    onLinesChange(lines.map((l) => (lineKey(l) === key ? { ...l, quantity } : l)));
  }

  function step(key: string, delta: 1 | -1) {
    const line = lines.find((l) => lineKey(l) === key);
    if (!line) return;
    const q = validQuantity(line.quantity) ? Number(line.quantity.trim()) : null;
    const next = q === null ? 1 : Math.min(999, Math.max(1, q + delta));
    setQuantity(key, String(next));
  }

  function move(key: string) {
    const line = lines.find((l) => lineKey(l) === key);
    if (!line) return;
    const role = line.role === 'included' ? 'optional' : 'included';
    const moved = { ...line, role } as RecipeLine;
    focusRequest.current = { kind: 'move', key: lineKey(moved) };
    onLinesChange([...lines.filter((l) => lineKey(l) !== key), moved]);
    setAnnouncement(role === 'optional' ? t.movedToOptional(itemText(line)) : t.movedToIncluded(itemText(line)));
  }

  function remove(key: string) {
    const idx = shown.findIndex((l) => lineKey(l) === key);
    const line = shown[idx];
    if (!line) return;
    const target = shown[idx + 1] ?? shown[idx - 1] ?? null;
    focusRequest.current = { kind: 'remove', key: target ? lineKey(target) : null };
    onLinesChange(lines.filter((l) => lineKey(l) !== key));
    setAnnouncement(t.removed(itemText(line)));
  }

  function add(hit: KitVariantHit) {
    if (keys.has(`${hit.variantId}:included`) || lines.length >= KIT_LINES_LIMIT) return;
    const next = [...lines, recipeLineFromHit(hit)];
    onLinesChange(next);
    setAnnouncement(t.added(itemText(next[next.length - 1] as RecipeLine), next.filter((l) => l.role === 'included').length));
  }

  function renderLine(line: RecipeLine) {
    const key = lineKey(line);
    const other = `${line.variantId}:${line.role === 'included' ? 'optional' : 'included'}`;
    const qtyId = `${idPrefix}-qty-${key.replace(':', '-')}`;
    const errorId = `${qtyId}-error`;
    const error = quantityErrors[key];
    const q = validQuantity(line.quantity) ? Number(line.quantity.trim()) : null;
    return (
      <li key={key} className="flex flex-col gap-3 rounded-card border border-line-soft bg-white p-3">
        <div className="flex min-w-0 flex-col gap-1 [overflow-wrap:anywhere]">
          <span className="font-semibold text-ink-900">{itemText(line)}</span>
          {line.productNameTa ? (
            <span lang="ta" className="text-small text-ink-600">
              {line.productNameTa}
            </span>
          ) : null}
          <span className="font-mono text-small text-ink-600">{t.skuLine(line.sku)}</span>
          <span className="text-small text-ink-900">
            {q === null ? ed.eachOnly(formatPaise(line.pricePaise)) : t.each(formatPaise(line.pricePaise), formatPaise(line.pricePaise * q), q)}
          </span>
          {!line.isActive || line.stockStatus === 'out_of_stock' ? (
            <span className="flex flex-wrap gap-2">
              {!line.isActive ? <StatusBadge active={false} /> : null}
              {line.stockStatus === 'out_of_stock' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-ivory-100 px-2 py-0.5 text-xs font-semibold text-ink-600">
                  <BanIcon width={16} height={16} />
                  {t.outOfStock}
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={qtyId} className="sr-only">
            {t.quantityFor(line.sku)}
          </label>
          <div className="flex items-center gap-2">
            <button type="button" aria-label={t.decrease(line.sku)} className={smallButton} onClick={() => step(key, -1)}>
              <span aria-hidden="true">−</span>
            </button>
            <input
              id={qtyId}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={line.quantity}
              onChange={(e) => setQuantity(key, e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className="block min-h-11 w-16 rounded-control border border-line-strong bg-white px-2 text-center text-body text-ink-900 aria-invalid:border-2 aria-invalid:border-error"
            />
            <button type="button" aria-label={t.increase(line.sku)} className={smallButton} onClick={() => step(key, 1)}>
              <span aria-hidden="true">+</span>
            </button>
          </div>
          {error ? (
            <p id={errorId} className="flex items-start gap-1 text-small font-medium text-error">
              <AlertIcon width={18} height={18} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {keys.has(other) ? null : (
            <button
              type="button"
              data-move={key}
              aria-label={line.role === 'included' ? t.makeOptionalName(line.sku) : t.includeName(line.sku)}
              className={smallButton}
              onClick={() => move(key)}
            >
              {line.role === 'included' ? t.makeOptional : t.makeIncluded}
            </button>
          )}
          <button type="button" data-remove={key} aria-label={t.removeName(line.sku)} className={cn(smallButton, 'border-line-strong')} onClick={() => remove(key)}>
            {t.remove}
          </button>
        </div>
      </li>
    );
  }

  const includedId = `${idPrefix}-included`;
  const optionalId = `${idPrefix}-optional`;
  return (
    <div ref={root} className="flex flex-col gap-4">
      {linesError ? (
        <p role="alert" className="flex items-start gap-2 rounded-card border-2 border-error bg-error-bg p-3 font-medium text-error">
          <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
          <span>{linesError}</span>
        </p>
      ) : null}
      <p ref={counter} tabIndex={-1} className="text-body font-semibold text-ink-900">
        {t.counter(included.length, optional.length, lines.length)}
      </p>
      {lines.length >= KIT_LINES_LIMIT ? <p className="text-body text-ink-900">{t.atLimit}</p> : <ItemSearch inTier={inTier} onAdd={add} />}
      <p role="status" data-announcer="recipe" className="text-small text-ink-600">
        {announcement}
      </p>
      <h3 id={includedId} className="font-serif text-h3 font-bold text-maroon-700">
        {t.includedHeading}
      </h3>
      <ul aria-labelledby={includedId} className="flex flex-col gap-3">
        {included.map(renderLine)}
      </ul>
      <h3 id={optionalId} className="font-serif text-h3 font-bold text-maroon-700">
        {t.optionalHeading}
      </h3>
      <ul aria-labelledby={optionalId} className="flex flex-col gap-3">
        {optional.map(renderLine)}
      </ul>
    </div>
  );
}
