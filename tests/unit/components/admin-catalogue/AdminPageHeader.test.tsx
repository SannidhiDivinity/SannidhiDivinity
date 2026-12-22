// 03a step 15 — AdminPageHeader (spec Part B §2, §4; A11Y-6 focus to h1, A11Y-15 one h1).
// Contract ('@/components/admin/admin-page-header'):
//   export function AdminPageHeader(props: {
//     title: string; backHref?: string; backLabel?: string; status?: ReactNode; action?: ReactNode; children?: ReactNode })
//   - exactly one <h1> with the title, tabIndex={-1} (focus target after navigation);
//   - with backHref + backLabel: a link to backHref whose visible text is "‹ {backLabel}" (the "‹" may be aria-hidden;
//     the accessible name contains backLabel); without backHref: no back link;
//   - status (e.g. a StatusBadge) and action (e.g. "Add product") are rendered inside the header; children below the h1.
import { render, screen } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { PAGE_HEADER } from '../../../fixtures/admin-catalogue-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { title: string; backHref?: string; backLabel?: string; status?: ReactNode; action?: ReactNode; children?: ReactNode };
let AdminPageHeader: ComponentType<Props>;
beforeAll(async () => {
  AdminPageHeader = await loadExport<ComponentType<Props>>('@/components/admin/admin-page-header', 'AdminPageHeader');
});

describe('Part B §2 AdminPageHeader', () => {
  it('A11Y-15 one h1 with the title; A11Y-6 it can take focus (tabIndex -1)', () => {
    render(<AdminPageHeader title="Brass kuthu vilakku" />);
    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('Brass kuthu vilakku');
    expect(h1s[0]).toHaveAttribute('tabindex', '-1');
    h1s[0].focus();
    expect(h1s[0]).toHaveFocus();
  });

  it('Part B §4 back link "‹ Products" goes to the list; none without backHref', () => {
    const { rerender, container } = render(<AdminPageHeader title="Add product" backHref="/admin/catalogue" backLabel="Products" />);
    const back = screen.getByRole('link', { name: /Products/ });
    expect(back).toHaveAttribute('href', '/admin/catalogue');
    expect(back.textContent?.replace(/\s+/g, ' ').trim()).toBe(`${PAGE_HEADER.backArrow} Products`);
    rerender(<AdminPageHeader title="Add product" />);
    expect(container.querySelector('a')).toBeNull();
  });

  it('Part B §2 status and primary action render in the header, children below', () => {
    // a plain <a> stands in for the page's next/link (no app router in jsdom)
    // eslint-disable-next-line @next/next/no-html-link-for-pages
    const action = <a href="/admin/catalogue/products/new">Add product</a>;
    render(
      <AdminPageHeader title="Catalogue" status={<span>Inactive</span>} action={action}>
        <p>Hidden: category is inactive</p>
      </AdminPageHeader>,
    );
    expect(screen.getByText('Inactive')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add product' })).toHaveAttribute('href', '/admin/catalogue/products/new');
    expect(screen.getByText('Hidden: category is inactive')).toBeInTheDocument();
  });
});
