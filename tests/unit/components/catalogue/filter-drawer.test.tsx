// 02 step 12 — FilterDrawer (spec Part B §2/§4, A11Y-4, A11Y-5, C10: drawer below 1024 px).
// Contract: '@/components/catalogue/filter-drawer' exports `FilterDrawer(props)` (client component):
//   { activeCount: number; total: number; children: ReactNode }   (children = the FilterPanel)
// - Trigger: a button named "Filters" (activeCount 0) or "Filters (n)"; aria-expanded reflects the state;
//   aria-haspopup="dialog".
// - Opens a native <dialog> with showModal() (focus trap + inert page in real browsers; checked in
//   e2e/a11y/catalogue-drawer.spec.ts). The dialog has a heading "Filters" that receives focus on open, an
//   icon button named "Close filters", the children, and a "Show N products" button
//   (messages.catalogue.filters.showProducts(total)).
// - Escape (native "cancel"/"close") or "Close filters" closes it, focus returns to the trigger, aria-expanded
//   becomes "false". "Show N products" also closes it and returns focus to the trigger.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => nav,
  usePathname: () => '/shop',
  useSearchParams: () => new URLSearchParams(),
}));

import { FilterDrawer } from '@/components/catalogue/filter-drawer';

const f = messages.catalogue.filters;

// jsdom's <dialog> is partial: emulate showModal/close as the browser does (same approach as 01 ConfirmDialog test).
beforeAll(() => {
  const proto = HTMLDialogElement.prototype;
  proto.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  proto.close = vi.fn(function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  });
});

function renderDrawer(activeCount = 0, total = 32) {
  return render(
    <FilterDrawer activeCount={activeCount} total={total}>
      <label>
        <input type="checkbox" name="in_stock" value="1" /> {f.inStockOnly}
      </label>
    </FilterDrawer>,
  );
}
const trigger = (name: string | RegExp = f.title) => screen.getByRole('button', { name });
const dialog = () => document.querySelector('dialog') as HTMLDialogElement;
const isOpen = () => !!dialog() && dialog().hasAttribute('open');

describe('FilterDrawer', () => {
  it('A11Y-4 the trigger is named "Filters", collapsed, and announces a dialog', () => {
    renderDrawer();
    const t = trigger();
    expect(t).toHaveAttribute('aria-expanded', 'false');
    expect(t).toHaveAttribute('aria-haspopup', 'dialog');
    expect(isOpen()).toBe(false);
  });

  it('Part B §2 the trigger shows the active filter count: "Filters (2)"', () => {
    renderDrawer(2);
    expect(trigger(f.withCount(2))).toBeInTheDocument();
  });

  it('A11Y-4 opening uses showModal, sets aria-expanded and focuses the "Filters" heading', () => {
    renderDrawer();
    fireEvent.click(trigger());
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
    expect(isOpen()).toBe(true);
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    const heading = within(dialog()).getByRole('heading', { name: f.title });
    expect(heading).toHaveFocus();
  });

  it('A11Y-5 the dialog has a "Close filters" button, the children and "Show 32 products"', () => {
    renderDrawer();
    fireEvent.click(trigger());
    const d = dialog();
    expect(within(d).getByRole('button', { name: f.close })).toBeInTheDocument();
    expect(within(d).getByLabelText(f.inStockOnly)).toBeInTheDocument();
    expect(within(d).getByRole('button', { name: f.showProducts(32) })).toBeInTheDocument();
  });

  it('A11Y-4 "Close filters" closes, returns focus to "Filters", aria-expanded false', () => {
    renderDrawer();
    fireEvent.click(trigger());
    fireEvent.click(within(dialog()).getByRole('button', { name: f.close }));
    expect(isOpen()).toBe(false);
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('A11Y-4 Escape (native cancel + close) closes and returns focus', () => {
    renderDrawer();
    fireEvent.click(trigger());
    const d = dialog();
    act(() => {
      const cancel = new Event('cancel', { cancelable: true });
      d.dispatchEvent(cancel);
      if (!cancel.defaultPrevented) d.close();
    });
    expect(isOpen()).toBe(false);
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('A11Y-4 "Show N products" closes the drawer and returns focus to "Filters"', () => {
    renderDrawer();
    fireEvent.click(trigger());
    fireEvent.click(within(dialog()).getByRole('button', { name: f.showProducts(32) }));
    expect(isOpen()).toBe(false);
    expect(trigger()).toHaveFocus();
  });

  it('Part B §7 "Show 1 product" uses the singular', () => {
    renderDrawer(0, 1);
    fireEvent.click(trigger());
    expect(within(dialog()).getByRole('button', { name: 'Show 1 product' })).toBeInTheDocument();
  });
});
