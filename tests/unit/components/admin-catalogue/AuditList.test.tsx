// 03a step 14 — AuditList (spec Part A AC-14, Part B §8; Part C row AC-14).
// Contract ('@/components/admin/catalogue/audit-list'):
//   export function AuditList({ entries, error? }: { entries: HistoryEntry[]; error?: boolean })
//     HistoryEntry from '@/server/services/admin-catalogue' (step 10): { id, createdAt, action, entityType, actor,
//     sku, changes: ({ field: 'price' | 'mrp'; old: string | null; new: string } | { field: 'isActive'; old; new: boolean })[] }
//   - an <ol> with one <li> per entry, newest first as given;
//   - each entry: <time dateTime={createdAt}> "22 Dec 2026, 4:05 pm" (Asia/Kolkata), the actor text, and one line
//     per change:
//       price: "{sku} price: {old} → {new}"   mrp: "{sku} MRP: {old} → {new}"   (old/new are already rupee text)
//       variant isActive: "{sku} variant activated" / "{sku} variant deactivated"
//       product isActive: "Product activated" / "Product deactivated"
//     The arrow "→" is aria-hidden and followed by visually hidden text "changed to" (class sr-only).
//   - no entries → "No changes recorded yet. Price, MRP and active changes will appear here." (no list);
//   - error → "We couldn't load the history. Please try again." and a "Try again" control.
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AuditList } from '@/components/admin/catalogue/audit-list';
import type { HistoryEntry } from '@/server/services/admin-catalogue';
import { AUDIT } from '../../../fixtures/admin-catalogue-copy';

const AT = '2026-12-22T10:35:00.123456+00:00'; // 22 Dec 2026, 4:05 pm IST
const ENTRIES: HistoryEntry[] = [
  {
    id: 'e1',
    createdAt: AT,
    action: 'product_variant.updated',
    entityType: 'product_variants',
    actor: 'e2e-store-admin@sannidhi.test',
    sku: 'BRS-KV-12',
    changes: [
      { field: 'price', old: '₹1,799', new: '₹1,899' },
      { field: 'mrp', old: '₹2,199', new: '₹2,299' },
    ],
  },
  {
    id: 'e2',
    createdAt: '2026-12-22T09:00:00+00:00',
    action: 'product_variant.updated',
    entityType: 'product_variants',
    actor: 'System',
    sku: 'BRS-KV-12',
    changes: [{ field: 'isActive', old: false, new: true }],
  },
  {
    id: 'e3',
    createdAt: '2026-12-21T09:00:00+00:00',
    action: 'product.deactivated',
    entityType: 'products',
    actor: 'Former staff member',
    sku: null,
    changes: [{ field: 'isActive', old: true, new: false }],
  },
  {
    id: 'e4',
    createdAt: '2026-12-20T09:00:00+00:00',
    action: 'product.activated',
    entityType: 'products',
    actor: 'e2e-store-admin@sannidhi.test',
    sku: null,
    changes: [{ field: 'isActive', old: false, new: true }],
  },
];

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
/** The entries: direct <li> children of the one <ol> (an entry may hold its own inner list of change lines). */
function entryItems(container: HTMLElement): HTMLElement[] {
  const ols = container.querySelectorAll('ol');
  expect(ols.length).toBeGreaterThanOrEqual(1);
  return [...(ols[0] as HTMLOListElement).children].filter((c): c is HTMLElement => c.tagName === 'LI');
}

describe('AC-14 AuditList', () => {
  it('AC-14 one list item per entry, in the given (newest-first) order', () => {
    const { container } = render(<AuditList entries={ENTRIES} />);
    const items = entryItems(container);
    expect(items).toHaveLength(4);
    expect(norm(items[0]?.textContent)).toContain('e2e-store-admin@sannidhi.test');
    expect(norm(items[2]?.textContent)).toContain('Former staff member');
  });

  it('AC-14 <time datetime> with "22 Dec 2026, 4:05 pm" in Asia/Kolkata', () => {
    const { container } = render(<AuditList entries={ENTRIES.slice(0, 1)} />);
    const time = container.querySelector('time');
    expect(time).toHaveAttribute('datetime', AT);
    expect(norm(time?.textContent)).toBe('22 Dec 2026, 4:05 pm');
  });

  it('AC-14 price and MRP lines with the SKU, old → new, and an sr-only "changed to"', () => {
    const { container } = render(<AuditList entries={ENTRIES.slice(0, 1)} />);
    const [item] = entryItems(container) as [HTMLElement];
    const text = norm(item.textContent);
    expect(text).toMatch(new RegExp(`${AUDIT.price('BRS-KV-12')} ₹1,799 ?→ ?${AUDIT.changedTo} ?₹1,899`));
    expect(text).toMatch(new RegExp(`${AUDIT.mrp('BRS-KV-12')} ₹2,199 ?→ ?${AUDIT.changedTo} ?₹2,299`));
    const arrows = [...item.querySelectorAll('[aria-hidden="true"]')].filter((el) => el.textContent?.trim() === '→');
    expect(arrows).toHaveLength(2);
    const hidden = [...item.querySelectorAll('.sr-only')].filter((el) => el.textContent?.trim() === AUDIT.changedTo);
    expect(hidden).toHaveLength(2);
  });

  it('AC-14 variant and product activation lines', () => {
    const { container } = render(<AuditList entries={ENTRIES} />);
    const items = entryItems(container);
    expect(norm(items[1]?.textContent)).toContain(AUDIT.variantActivated('BRS-KV-12'));
    expect(norm(items[2]?.textContent)).toContain(AUDIT.productDeactivated);
    expect(norm(items[3]?.textContent)).toContain(AUDIT.productActivated);
    expect(norm(items[1]?.textContent)).toContain('System');
  });

  it('AC-14 a variant deactivation line', () => {
    const e: HistoryEntry = { ...(ENTRIES[1] as HistoryEntry), changes: [{ field: 'isActive', old: true, new: false }] };
    const { container } = render(<AuditList entries={[e]} />);
    expect(norm(entryItems(container)[0]?.textContent)).toContain(AUDIT.variantDeactivated('BRS-KV-12'));
  });

  it('AC-14 empty → the empty text, no list', () => {
    render(<AuditList entries={[]} />);
    expect(screen.getByText(AUDIT.empty)).toBeInTheDocument();
    expect(document.querySelector('ol')).toBeNull();
  });

  it('AC-14 error → the error text and a "Try again" control', () => {
    render(<AuditList entries={[]} error />);
    expect(screen.getByText(AUDIT.error)).toBeInTheDocument();
    const retry = screen.queryByRole('button', { name: AUDIT.retry }) ?? screen.queryByRole('link', { name: AUDIT.retry });
    expect(retry).not.toBeNull();
    expect(screen.queryByText(AUDIT.empty)).toBeNull();
  });
});
