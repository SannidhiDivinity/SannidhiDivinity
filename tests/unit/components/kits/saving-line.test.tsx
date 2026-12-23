// 04a step 23 — SavingLine (spec Part B §2 "Rendered only when saving > 0; never negative, never a percentage of an
// MRP", §7.3, §7.5 "No saving"; Part A AC-24 saving > 0 only; S4; FR-6 the server's numbers only).
// Contract: '@/components/kits/saving-line' exports `SavingLine(props)` (server-safe, no hooks):
//   { savingPaise: number; itemsTotalPaise: number }      // both straight from KitTierDto (Postgres numbers)
// - savingPaise > 0 → one <p> whose whole text is
//     messages.kits.youSave(formatPaise(savingPaise), formatPaise(itemsTotalPaise))
//     e.g. "You save ₹186 compared with buying these items separately (₹1,685)."
// - savingPaise ≤ 0 → renders nothing (null): no empty element, nothing negative.
// - Never a percentage, never an MRP; no arithmetic on the figures (the text uses exactly the two props).
import { render } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { K } from '../../../fixtures/kits-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { savingPaise: number; itemsTotalPaise: number };
let SavingLine: ComponentType<Props>;
beforeAll(async () => {
  SavingLine = await loadExport<ComponentType<Props>>('@/components/kits/saving-line', 'SavingLine');
});

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('SavingLine', () => {
  it('Part B §2 the approved sentence with the server saving and items total', () => {
    const { container } = render(<SavingLine savingPaise={18600} itemsTotalPaise={168500} />);
    expect(text(container)).toBe(K.youSave('₹186', '₹1,685'));
    expect(container.querySelectorAll('p')).toHaveLength(1);
  });

  it('AC-24 fixture kit A Standard: ₹79 saving on ₹795 of items', () => {
    const { container } = render(<SavingLine savingPaise={7900} itemsTotalPaise={79500} />);
    expect(text(container)).toBe(K.youSave('₹79', '₹795'));
  });

  it('FR-6 paise are shown as the server sent them (₹0.50 saving on ₹49.50)', () => {
    const { container } = render(<SavingLine savingPaise={50} itemsTotalPaise={4950} />);
    expect(text(container)).toBe(K.youSave('₹0.50', '₹49.50'));
  });

  it.each([0, -5100])('§7.5 saving %i → nothing rendered (never negative, no empty element)', (saving) => {
    const { container } = render(<SavingLine savingPaise={saving} itemsTotalPaise={44800} />);
    expect(container.innerHTML).toBe('');
  });

  it('S4 never a percentage or an MRP', () => {
    const { container } = render(<SavingLine savingPaise={29900} itemsTotalPaise={149400} />);
    expect(text(container)).not.toMatch(/%|MRP/);
  });
});
