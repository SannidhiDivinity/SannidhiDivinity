// 03a step 14 — StatusBadge (spec Part B §2, A11Y-10; Part C row A11Y-10).
// Contract ('@/components/admin/catalogue/status-badge'):
//   export function StatusBadge({ active, className? }: { active: boolean; className?: string })
//   Text "Active" / "Inactive" (from en.ts) plus a decorative icon (<svg aria-hidden="true">); the text carries the
//   meaning, never colour alone; the two states use different icons. No role/button: it is plain text.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { STATUS } from '../../../fixtures/admin-catalogue-copy';

describe('A11Y-10 StatusBadge: text plus icon', () => {
  it.each([
    [true, STATUS.active],
    [false, STATUS.inactive],
  ] as const)('A11Y-10 active=%s → "%s" with a decorative icon', (active, text) => {
    const { container } = render(<StatusBadge active={active} />);
    expect(container.textContent?.trim()).toBe(text);
    const svgs = container.querySelectorAll('svg');
    expect(svgs.length).toBe(1);
    expect(svgs[0]).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelector('button, a, [role="button"]')).toBeNull();
  });

  it('A11Y-10 Active and Inactive use different icons (shape, not only colour)', () => {
    const a = render(<StatusBadge active />).container.querySelector('svg')?.innerHTML;
    const b = render(<StatusBadge active={false} />).container.querySelector('svg')?.innerHTML;
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(a).not.toBe(b);
  });
});
