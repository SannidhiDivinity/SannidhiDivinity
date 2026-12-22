// 03a step 15 — ViewOnlyBanner (spec Part B §0: IO catalogue pages; A11Y-13).
// Contract ('@/components/admin/catalogue/view-only-banner'): export function ViewOnlyBanner()
//   One element with role="note" holding exactly the §0 text; no buttons or links.
import { render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { VIEW_ONLY } from '../../../fixtures/admin-catalogue-copy';
import { loadExport } from '../../../fixtures/load-component';

let ViewOnlyBanner: ComponentType;
beforeAll(async () => {
  ViewOnlyBanner = await loadExport<ComponentType>('@/components/admin/catalogue/view-only-banner', 'ViewOnlyBanner');
});

describe('Part B §0 ViewOnlyBanner', () => {
  it('A11Y-13 role="note" with the view-only text, no controls', () => {
    const { container } = render(<ViewOnlyBanner />);
    const note = screen.getByRole('note');
    expect(note.textContent?.replace(/\s+/g, ' ').trim()).toBe(VIEW_ONLY);
    expect(container.querySelector('button, a, input')).toBeNull();
  });
});
