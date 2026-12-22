// 03a step 14 — ErrorSummary (spec Part B §2, A11Y-5; Part C row A11Y-5).
// Contract ('@/components/ui/error-summary'):
//   export function ErrorSummary({ errors }: { errors: { fieldId: string; message: string }[] })
//   - Renders NOTHING for fewer than 2 errors (a single error is shown inline only).
//   - For 2+: a role="alert" box with a heading "Fix {n} problems to save" and a list of links, one per error in
//     the given order, link text = the error message, href="#<fieldId>". Activating a link moves focus to the
//     element with that id (and does not leave focus on the link).
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ErrorSummary } from '@/components/ui/error-summary';
import { ERROR_SUMMARY } from '../../../fixtures/admin-catalogue-copy';

const TWO = [
  { fieldId: 'product-name', message: 'Enter a product name.' },
  { fieldId: 'product-category', message: 'Choose a category.' },
];

function Form({ errors }: { errors: { fieldId: string; message: string }[] }) {
  return (
    <form>
      <ErrorSummary errors={errors} />
      <label htmlFor="product-name">Product name</label>
      <input id="product-name" />
      <label htmlFor="product-category">Category</label>
      <select id="product-category">
        <option value="">Choose</option>
      </select>
    </form>
  );
}

describe('A11Y-5 ErrorSummary', () => {
  it('A11Y-5 two errors → role=alert, heading "Fix 2 problems to save", one link per error in order', () => {
    render(<Form errors={TWO} />);
    const alert = screen.getByRole('alert');
    expect(within(alert).getByRole('heading', { name: ERROR_SUMMARY.title(2) })).toBeInTheDocument();
    const links = within(alert).getAllByRole('link');
    expect(links.map((l) => l.textContent?.trim())).toEqual(['Enter a product name.', 'Choose a category.']);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['#product-name', '#product-category']);
  });

  it('A11Y-5 activating a summary link focuses its field', () => {
    render(<Form errors={TWO} />);
    const link = screen.getByRole('link', { name: 'Choose a category.' });
    link.focus();
    fireEvent.click(link);
    expect(screen.getByLabelText('Category')).toHaveFocus();
    fireEvent.click(screen.getByRole('link', { name: 'Enter a product name.' }));
    expect(screen.getByLabelText('Product name')).toHaveFocus();
  });

  it('A11Y-5 the count follows the number of errors', () => {
    render(<Form errors={[...TWO, { fieldId: 'product-name', message: 'Keep the name to 120 characters or fewer.' }]} />);
    expect(screen.getByRole('heading', { name: ERROR_SUMMARY.title(3) })).toBeInTheDocument();
  });

  it.each([[[]], [[TWO[0]]]] as const)('A11Y-5 fewer than 2 errors (%j) → nothing rendered', (errors) => {
    render(<Form errors={[...errors] as { fieldId: string; message: string }[]} />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
