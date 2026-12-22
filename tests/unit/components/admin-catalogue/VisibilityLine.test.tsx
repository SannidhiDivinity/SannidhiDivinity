// 03a step 14 — VisibilityLine (spec Part B §2, AC-36 `visibility`, A11Y-10; Part C row A11Y-10).
// Contract ('@/components/admin/catalogue/visibility-line'):
//   export function VisibilityLine({ visibility, className? }:
//     { visibility: 'live' | 'product_inactive' | 'category_inactive' | 'no_active_variant'; className?: string })
//   One line: the Part B text for the state plus a decorative icon (<svg aria-hidden="true">); live and hidden
//   states use different icons; never colour alone.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VisibilityLine } from '@/components/admin/catalogue/visibility-line';
import { VISIBILITY } from '../../../fixtures/admin-catalogue-copy';

describe('A11Y-10 / AC-36 VisibilityLine', () => {
  it.each(Object.entries(VISIBILITY) as [keyof typeof VISIBILITY, string][])('AC-36 %s → "%s" with a decorative icon', (visibility, text) => {
    const { container } = render(<VisibilityLine visibility={visibility} />);
    expect(container.textContent?.trim()).toBe(text);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('A11Y-10 "live" and a hidden state use different icons', () => {
    const live = render(<VisibilityLine visibility="live" />).container.querySelector('svg')?.innerHTML;
    const hidden = render(<VisibilityLine visibility="product_inactive" />).container.querySelector('svg')?.innerHTML;
    expect(live).toBeTruthy();
    expect(live).not.toBe(hidden);
  });
});
