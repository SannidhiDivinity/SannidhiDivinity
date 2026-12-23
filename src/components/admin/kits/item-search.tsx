'use client';
// ItemSearch, the item finder in the tier editor (04a spec Part B §10.2, §15; A11Y-10, A11Y-15, A11Y-19; plan
// step 18, P8). A search landmark, never a <form>: it sits inside the tier form, and Enter never submits the tier.
// Results come from searchKitVariantsAction (any variant, inactive ones included, with the server's price and staff
// stock status). Only the latest search's answer is shown; a pending wait is cancelled on unmount.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { searchKitVariantsAction } from '@/app/admin/kits/actions';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { StockBadge } from '@/components/catalogue/stock-badge';
import { Input } from '@/components/ui/input';
import { formatPaise } from '@/lib/catalogue/money';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { KitVariantHit } from '@/server/services/admin-kits';

const t = messages.adminKits.tier;
const WAIT_MS = 300;

export type ItemSearchProps = { inTier: ReadonlySet<string>; onAdd(hit: KitVariantHit): void };

type Results = { q: string; hits: KitVariantHit[] };

export function ItemSearch({ inTier, onAdd }: ItemSearchProps) {
  const [value, setValue] = useState('');
  const [results, setResults] = useState<Results | null>(null);
  const [summary, setSummary] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, []);

  function cancelWait() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }

  function exactHit(hits: KitVariantHit[], q: string): KitVariantHit | undefined {
    const wanted = q.toLowerCase();
    return hits.find((h) => h.sku.toLowerCase() === wanted && !inTier.has(h.variantId));
  }

  function add(hit: KitVariantHit) {
    onAdd(hit);
    const el = input.current;
    if (el) {
      el.focus();
      el.select();
    }
  }

  async function run(q: string, addExact: boolean) {
    const mine = ++seq.current;
    const fd = new FormData();
    fd.set('q', q);
    let res: Awaited<ReturnType<typeof searchKitVariantsAction>> | null = null;
    try {
      res = await searchKitVariantsAction(null, fd);
    } catch {
      res = null;
    }
    if (!alive.current || mine !== seq.current) return;
    if (!res || !('ok' in res) || !res.ok) {
      setResults(null);
      setSummary(res && 'error' in res && res.error ? res.error.message : messages.adminCatalogue.errors.saveFailed);
      return;
    }
    const hits = Array.isArray(res.data) ? res.data : [];
    setResults({ q, hits });
    setSummary(hits.length === 0 ? t.noItemsMatch(q) : t.itemsFound(hits.length));
    if (addExact) {
      const hit = exactHit(hits, q);
      if (hit) add(hit);
    }
  }

  function onChange(next: string) {
    setValue(next);
    cancelWait();
    const q = next.trim();
    if (q.length < 2) {
      seq.current += 1; // an answer still on its way is no longer wanted
      setResults(null);
      setSummary('');
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      void run(q, false);
    }, WAIT_MS);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = value.trim();
    if (q.length < 2) return;
    if (timer.current === null && results && results.q === q) {
      const hit = exactHit(results.hits, q);
      if (hit) add(hit);
      return;
    }
    cancelWait();
    void run(q, true);
  }

  return (
    <div role="search" aria-label={t.findItems} className="flex flex-col gap-3">
      <Input
        ref={input}
        type="search"
        label={t.findAnItem}
        helper={t.findHelper}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        maxLength={100}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <p role="status" className="text-small text-ink-600">
        {summary}
      </p>
      {results && results.hits.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {results.hits.map((h) => {
            const added = inTier.has(h.variantId);
            const inactive = !h.variantIsActive || !h.productIsActive;
            return (
              <li key={h.variantId} className="flex flex-col gap-2 rounded-card border border-line-soft bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col gap-1 [overflow-wrap:anywhere]">
                  <span className="font-semibold text-ink-900">
                    {h.productName}, {h.label}
                  </span>
                  {h.productNameTa ? (
                    <span lang="ta" className="text-small text-ink-600">
                      {h.productNameTa}
                    </span>
                  ) : null}
                  <span className="font-mono text-small text-ink-600">{t.skuLine(h.sku)}</span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-semibold text-ink-900">{formatPaise(h.pricePaise)}</span>
                    <StockBadge status={h.stockStatus} />
                    {inactive ? <StatusBadge active={false} /> : null}
                  </span>
                </div>
                {added ? (
                  <span className="text-small font-semibold text-ink-600 sm:shrink-0">{t.inThisTier}</span>
                ) : (
                  <button
                    type="button"
                    aria-label={t.addItem(h.productName, h.label, h.sku)}
                    onClick={() => add(h)}
                    className={cn(
                      'inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full border-[1.5px] border-gold-400 bg-ivory-50 px-5 font-semibold text-maroon-700 hover:bg-ivory-100 lg:min-h-11',
                    )}
                  >
                    {t.add}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
