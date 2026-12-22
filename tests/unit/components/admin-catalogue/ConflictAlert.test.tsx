// 03a step 14 — ConflictAlert (spec Part B §9, AC-34, A11Y-12; Part C rows AC-34, A11Y-12).
// Contract ('@/components/ui/conflict-alert'):
//   export function ConflictAlert(props: {
//     entity: 'product' | 'variant' | 'category';
//     updatedBy: { email: string } | null;            // details.updatedBy from the CONFLICT result
//     updatedAt: string;                              // details.updatedAt (PostgREST timestamptz string)
//     differences?: { label: string; theirs: string; yours: string }[];
//     onLoadTheirs?: () => void;
//     onSaveMine?: () => void;                        // absent = reload mode (toggles, hide/show, alt text)
//   })
//   - role="alert"; an h2 "Someone else changed this {entity}" that receives focus on mount (tabIndex -1);
//   - edit mode (onSaveMine given): "{email} saved changes at {h:mm am/pm Asia/Kolkata}, after you opened this page.
//     Your changes are not saved yet." + one list item per difference "{label} — theirs: {x} · yours: {y}" +
//     buttons "Load their version" (onLoadTheirs) and "Save my version" (onSaveMine);
//   - reload mode (no onSaveMine): the text "We've loaded the latest version. Check it, then try again." and NO
//     "Save my version" button; never the text "null" when updatedBy is unknown.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConflictAlert } from '@/components/ui/conflict-alert';
import { CONFLICT } from '../../../fixtures/admin-catalogue-copy';

const AT = '2026-12-22T10:35:00.123456+00:00'; // 4:05 pm in Asia/Kolkata
const BY = { email: 'e2e-store-admin-b@sannidhi.test' };

describe('AC-34 / A11Y-12 ConflictAlert', () => {
  it('A11Y-12 edit mode: alert, focused heading, who and when, differences, both buttons', () => {
    const load = vi.fn();
    const save = vi.fn();
    render(
      <ConflictAlert
        entity="variant"
        updatedBy={BY}
        updatedAt={AT}
        differences={[{ label: 'Price', theirs: '₹1,899', yours: '₹1,849' }]}
        onLoadTheirs={load}
        onSaveMine={save}
      />,
    );
    const alert = screen.getByRole('alert');
    const heading = within(alert).getByRole('heading', { level: 2, name: CONFLICT.heading('variant') });
    expect(heading).toHaveFocus();
    expect(alert.textContent).toContain(CONFLICT.saved(BY.email, '4:05 pm'));
    expect(within(alert).getByText(CONFLICT.difference('Price', '₹1,899', '₹1,849'))).toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: CONFLICT.loadTheirs }));
    fireEvent.click(within(alert).getByRole('button', { name: CONFLICT.saveMine }));
    expect(load).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each(['product', 'category'] as const)('AC-34 heading names the %s', (entity) => {
    render(<ConflictAlert entity={entity} updatedBy={BY} updatedAt={AT} onLoadTheirs={vi.fn()} onSaveMine={vi.fn()} />);
    expect(screen.getByRole('heading', { name: CONFLICT.heading(entity) })).toBeInTheDocument();
  });

  it('AC-34 reload mode (toggle / hide / alt text): reload text, no "Save my version"', () => {
    render(<ConflictAlert entity="product" updatedBy={BY} updatedAt={AT} onLoadTheirs={vi.fn()} />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain(CONFLICT.reload);
    expect(within(alert).queryByRole('button', { name: CONFLICT.saveMine })).toBeNull();
    expect(within(alert).getByRole('heading', { name: CONFLICT.heading('product') })).toHaveFocus();
  });

  it('AC-34 unknown actor (updatedBy null) renders without "null" or "undefined"', () => {
    render(<ConflictAlert entity="variant" updatedBy={null} updatedAt={AT} onLoadTheirs={vi.fn()} onSaveMine={vi.fn()} />);
    const text = screen.getByRole('alert').textContent ?? '';
    expect(text).not.toMatch(/null|undefined/);
    expect(text).toContain('4:05 pm');
  });

  it('A11Y-12 several differences → one item each, in order', () => {
    render(
      <ConflictAlert
        entity="variant"
        updatedBy={BY}
        updatedAt={AT}
        differences={[
          { label: 'Price', theirs: '₹1,899', yours: '₹1,849' },
          { label: 'MRP', theirs: '₹2,299', yours: '₹2,199' },
        ]}
        onLoadTheirs={vi.fn()}
        onSaveMine={vi.fn()}
      />,
    );
    const items = within(screen.getByRole('alert')).getAllByRole('listitem');
    expect(items.map((i) => i.textContent?.trim())).toEqual([
      CONFLICT.difference('Price', '₹1,899', '₹1,849'),
      CONFLICT.difference('MRP', '₹2,299', '₹2,199'),
    ]);
  });
});
