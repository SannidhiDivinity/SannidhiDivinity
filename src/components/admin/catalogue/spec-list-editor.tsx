'use client';
// SpecListEditor (03a spec Part B §2, §4 item 6, A11Y-4; AC-6 at most 20 pairs). Each row posts `specLabel` and
// `specValue` in row order (the catalogue actions read them with getAll). No drag: per-row move and remove buttons.
import { useEffect, useRef, useState } from 'react';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from '@/components/ui/icons';
import { controlClass } from '@/components/ui/field';

const t = messages.adminCatalogue.specList;
export const MAX_SPECIFICATIONS = 20;

type Row = { key: number; label: string; value: string };
type Focus = { kind: 'label'; index: number } | { kind: 'add' } | null;

const iconButton = cn(buttonBase, buttonVariants.ghost, 'min-h-11 min-w-11 px-2');

export function SpecListEditor({ defaultValue, error }: { defaultValue: { label: string; value: string }[]; error?: string }) {
  const nextKey = useRef(defaultValue.length);
  const [rows, setRows] = useState<Row[]>(() => defaultValue.map((s, i) => ({ key: i, ...s })));
  const pendingFocus = useRef<Focus>(null);
  const container = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  // After an add or remove re-renders the rows, move focus (A11Y-4).
  useEffect(() => {
    const focus = pendingFocus.current;
    if (!focus) return;
    pendingFocus.current = null;
    if (focus.kind === 'add') addRef.current?.focus();
    else container.current?.querySelectorAll<HTMLInputElement>('input[name="specLabel"]')[focus.index]?.focus();
  }, [rows]);

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function add() {
    const key = nextKey.current++;
    setRows((rs) => [...rs, { key, label: '', value: '' }]);
    pendingFocus.current = { kind: 'label', index: rows.length };
  }

  function remove(index: number) {
    setRows((rs) => rs.filter((_, i) => i !== index));
    pendingFocus.current = index < rows.length - 1 ? { kind: 'label', index } : { kind: 'add' };
  }

  function move(index: number, to: number) {
    setRows((rs) => {
      const next = [...rs];
      [next[index], next[to]] = [next[to] as Row, next[index] as Row];
      return next;
    });
  }

  const errorId = 'specifications-error';
  return (
    <div ref={container} id="specifications" className="flex flex-col gap-3">
      {rows.map((row, i) => {
        const n = i + 1;
        const labelId = `spec-${row.key}-label`;
        const valueId = `spec-${row.key}-value`;
        return (
          <fieldset key={row.key} className="flex flex-col gap-2 rounded-card border border-line-soft p-3">
            <legend className="px-1 text-small font-semibold text-ink-900">{t.legend(n)}</legend>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="flex flex-1 flex-col gap-1">
                <label htmlFor={labelId} className="text-body font-medium">
                  {t.label}
                </label>
                <input
                  id={labelId}
                  name="specLabel"
                  maxLength={40}
                  value={row.label}
                  onChange={(e) => update(row.key, { label: e.target.value })}
                  aria-describedby={error ? errorId : undefined}
                  className={controlClass}
                />
              </div>
              <div className="flex flex-[2] flex-col gap-1">
                <label htmlFor={valueId} className="text-body font-medium">
                  {t.value}
                </label>
                <input
                  id={valueId}
                  name="specValue"
                  maxLength={120}
                  value={row.value}
                  onChange={(e) => update(row.key, { value: e.target.value })}
                  aria-describedby={error ? errorId : undefined}
                  className={controlClass}
                />
              </div>
            </div>
            <div className="flex gap-1">
              {i > 0 ? (
                <button type="button" aria-label={t.up(n)} className={iconButton} onClick={() => move(i, i - 1)}>
                  <ChevronUpIcon width={20} height={20} />
                </button>
              ) : null}
              {i < rows.length - 1 ? (
                <button type="button" aria-label={t.down(n)} className={iconButton} onClick={() => move(i, i + 1)}>
                  <ChevronDownIcon width={20} height={20} />
                </button>
              ) : null}
              <button type="button" aria-label={t.remove(n)} className={iconButton} onClick={() => remove(i)}>
                <CloseIcon width={20} height={20} />
              </button>
            </div>
          </fieldset>
        );
      })}
      {error ? (
        <p id={errorId} className="text-small font-medium text-error">
          {error}
        </p>
      ) : null}
      {rows.length < MAX_SPECIFICATIONS ? (
        <button ref={addRef} type="button" className={cn(buttonBase, buttonVariants.secondary, 'self-start')} onClick={add}>
          {t.add}
        </button>
      ) : (
        <p className="text-small text-ink-600">{t.max}</p>
      )}
    </div>
  );
}
