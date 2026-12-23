// 03b step 22 — BatchProblems, the list of variants that can't take a bulk price change (spec Part A AC-20, AC-21;
// Part B §2, §8.3, "Refusals at apply time" BULK_PRICE_INVALID row, §10 "BatchProblems link"; A11Y-11, A11Y-15).
// Contract ('@/components/admin/prices/batch-problems'; may be a client component):
//   export function BatchProblems(props: {
//     kind: 'preview' | 'refused';   // before apply (from the preview rows) | after a refused apply (server rows)
//     problems: { variantId: string; sku: string;
//                 code: 'PRICE_NOT_POSITIVE' | 'PRICE_TOO_HIGH' | 'MRP_TOO_HIGH' | 'PRICE_ABOVE_MRP';
//                 newPricePaise: number; newMrpPaise: number }[];   // the preview row's computed values
//   })
//   * Nothing rendered for an empty list.
//   * One role="alert" box with an error icon (svg, aria-hidden) and:
//       kind 'preview' → heading "{n} variants can't take this change" (h3, Part B §8.3);
//       kind 'refused' → heading "No prices were changed" and the line "{n} variants would break the price rules:".
//     Then one link per problem, in the given order, whose text is the Part B reason sentence for its code
//     ("{SKU}: new price ₹2,420 is above its MRP ₹2,199" · "{SKU}: new price would be ₹0 or less" · "{SKU}: new
//     price would be above ₹10,00,000" · "{SKU}: new MRP would be above ₹10,00,000"; rupees en-IN), href
//     "#include-{variantId}"; activating it moves focus to the element with id "include-{variantId}" (the row's
//     "Include {SKU}" checkbox, rendered by PricePreview). Then the Part B footer sentence.
// Copy expectations are literals (tests/fixtures/admin-stock-copy.ts), never imported from src.
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { BULK, BULK_TEXT } from '../../../fixtures/admin-stock-copy';
import { loadExport } from '../../../fixtures/load-component';

type Code = 'PRICE_NOT_POSITIVE' | 'PRICE_TOO_HIGH' | 'MRP_TOO_HIGH' | 'PRICE_ABOVE_MRP';
type Problem = { variantId: string; sku: string; code: Code; newPricePaise: number; newMrpPaise: number };
type Props = { kind: 'preview' | 'refused'; problems: Problem[] };
let BatchProblems: ComponentType<Props>;

beforeAll(async () => {
  BatchProblems = await loadExport<ComponentType<Props>>('@/components/admin/prices/batch-problems', 'BatchProblems');
});

const id = (n: number) => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PROBLEMS: Problem[] = [
  { variantId: id(1), sku: 'BRS-KV-12', code: 'PRICE_ABOVE_MRP', newPricePaise: 242000, newMrpPaise: 219900 },
  { variantId: id(2), sku: 'CMP-TAB-50', code: 'PRICE_NOT_POSITIVE', newPricePaise: 0, newMrpPaise: 200 },
  { variantId: id(3), sku: 'TST-HIGH-1', code: 'PRICE_TOO_HIGH', newPricePaise: 100_001_000, newMrpPaise: 100_500_000 },
  { variantId: id(4), sku: 'TST-MRP-1', code: 'MRP_TOO_HIGH', newPricePaise: 99_000_000, newMrpPaise: 100_100_000 },
];
const SENTENCES = [
  BULK_TEXT.rowError.PRICE_ABOVE_MRP('BRS-KV-12', '₹2,420', '₹2,199'),
  BULK_TEXT.rowError.PRICE_NOT_POSITIVE('CMP-TAB-50'),
  BULK_TEXT.rowError.PRICE_TOO_HIGH('TST-HIGH-1'),
  BULK_TEXT.rowError.MRP_TOO_HIGH('TST-MRP-1'),
];
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Checkboxes standing in for PricePreview's rows, with the ids the links point at. */
function Rows({ problems }: { problems: Problem[] }) {
  return (
    <ul>
      {problems.map((p) => (
        <li key={p.variantId}>
          <input type="checkbox" id={BULK_TEXT.includeId(p.variantId)} aria-label={BULK_TEXT.includeName(p.sku)} defaultChecked />
        </li>
      ))}
    </ul>
  );
}

describe('BatchProblems (AC-20, A11Y-11)', () => {
  it('renders nothing when there are no problems', () => {
    const { container } = render(<BatchProblems kind="preview" problems={[]} />);
    expect(container.textContent).toBe('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('AC-20 preview: role="alert" with "{n} variants can\'t take this change", one link per SKU with its reason, the footer', () => {
    render(<BatchProblems kind="preview" problems={PROBLEMS} />);
    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { name: BULK_TEXT.problemsTitle(4) })).toBeInTheDocument();
    const links = within(alert).getAllByRole('link');
    expect(links.map((l) => norm(l.textContent))).toEqual(SENTENCES);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(PROBLEMS.map((p) => `#${BULK_TEXT.includeId(p.variantId)}`));
    expect(norm(alert.textContent)).toContain(BULK.problemsFooter);
  });

  it('Part B §8.3 the preview heading is an h3 and singular for one variant', () => {
    render(<BatchProblems kind="preview" problems={[PROBLEMS[1]]} />);
    const heading = within(screen.getByRole('alert')).getByRole('heading', { name: BULK_TEXT.problemsTitle(1) });
    expect(heading.tagName).toBe('H3');
  });

  it('A11Y-11 refused: "No prices were changed", "{n} variants would break the price rules:", the SKU links and the footer', () => {
    render(<BatchProblems kind="refused" problems={PROBLEMS.slice(0, 2)} />);
    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { name: BULK.noPricesChanged })).toBeInTheDocument();
    expect(norm(alert.textContent)).toContain(BULK_TEXT.invalidText(2));
    expect(within(alert).getAllByRole('link').map((l) => norm(l.textContent))).toEqual(SENTENCES.slice(0, 2));
    expect(norm(alert.textContent)).toContain(BULK.problemsFooter);
    expect(norm(alert.textContent)).not.toContain(BULK_TEXT.problemsTitle(2));
  });

  it('A11Y-15 the box carries an icon as well as text (svg, aria-hidden)', () => {
    render(<BatchProblems kind="preview" problems={PROBLEMS} />);
    const icon = screen.getByRole('alert').querySelector('svg');
    expect(icon).not.toBeNull();
    expect(icon?.closest('[aria-hidden="true"]') ?? (icon?.getAttribute('aria-hidden') === 'true' ? icon : null)).not.toBeNull();
  });

  it.each([0, 1, 2, 3])('A11Y-11 / Part B §10 link %i moves focus to that row\'s "Include {SKU}" checkbox', (i) => {
    render(
      <>
        <BatchProblems kind="preview" problems={PROBLEMS} />
        <Rows problems={PROBLEMS} />
      </>,
    );
    const link = within(screen.getByRole('alert')).getAllByRole('link')[i];
    fireEvent.click(link);
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: BULK_TEXT.includeName(PROBLEMS[i].sku) }));
  });

  it('A11Y-11 refused links focus the checkboxes too', () => {
    render(
      <>
        <BatchProblems kind="refused" problems={PROBLEMS} />
        <Rows problems={PROBLEMS} />
      </>,
    );
    fireEvent.click(within(screen.getByRole('alert')).getAllByRole('link')[3]);
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: BULK_TEXT.includeName('TST-MRP-1') }));
  });
});
