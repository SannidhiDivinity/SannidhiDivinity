// 03a step 17 — UnsavedGuard (spec Part B §0 "Unsaved changes", A11Y-19; focus on "Stay" is proven in the
// step-23 e2e admin-catalogue-forms spec, a real browser's showModal).
// Contract ('@/components/admin/catalogue/unsaved-guard'), a client component:
//   export function UnsavedGuard({ dirty }: { dirty: boolean })
//   - dirty: a `beforeunload` listener calls event.preventDefault(); clean: it does not (listener removed);
//   - dirty: a click on any same-origin <a href> in the document (capture phase, plain left click) is stopped and a
//     ConfirmDialog opens: title "Leave without saving?", text "Your changes to this page will be lost.", buttons
//     "Stay" and "Leave". "Stay" closes it and nothing navigates; "Leave" navigates with useRouter().push(href)
//     (next/navigation). Clean: link clicks are left alone (no dialog, no push).
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNSAVED } from '../../../fixtures/admin-catalogue-copy';
import { loadExport } from '../../../fixtures/load-component';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/admin/catalogue/products/p1',
  useSearchParams: () => new URLSearchParams(),
}));

type Props = { dirty: boolean };
let UnsavedGuard: ComponentType<Props>;
beforeAll(async () => {
  const proto = HTMLDialogElement.prototype;
  proto.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  proto.close = vi.fn(function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  });
  UnsavedGuard = await loadExport<ComponentType<Props>>('@/components/admin/catalogue/unsaved-guard', 'UnsavedGuard');
});
beforeEach(() => {
  push.mockClear();
});

const TARGET = '/admin/catalogue/products/p1/variants';
function Page({ dirty }: { dirty: boolean }) {
  return (
    <div>
      <UnsavedGuard dirty={dirty} />
      {/* a plain <a> stands in for next/link, which renders one (no app router in jsdom) */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href={TARGET}>Variants (3)</a>
    </div>
  );
}

const beforeUnload = () => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};
const dialogOpen = () => screen.queryByRole('dialog') !== null && screen.getByRole('dialog').hasAttribute('open');

describe('A11Y-19 UnsavedGuard', () => {
  it('Part B §0 clean form: no beforeunload prompt, links work normally', () => {
    render(<Page dirty={false} />);
    expect(beforeUnload()).toBe(false);
    fireEvent.click(screen.getByRole('link', { name: 'Variants (3)' }));
    expect(dialogOpen()).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it('Part B §0 dirty form: beforeunload is prevented', () => {
    const { rerender } = render(<Page dirty />);
    expect(beforeUnload()).toBe(true);
    rerender(<Page dirty={false} />);
    expect(beforeUnload()).toBe(false);
  });

  it('A11Y-19 dirty form: an in-app link opens "Leave without saving?"; Stay keeps the page', () => {
    render(<Page dirty />);
    fireEvent.click(screen.getByRole('link', { name: 'Variants (3)' }));
    const dialog = screen.getByRole('dialog', { name: UNSAVED.title });
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveTextContent(UNSAVED.body);
    fireEvent.click(screen.getByRole('button', { name: UNSAVED.stay }));
    expect(dialogOpen()).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it('A11Y-19 Leave navigates to the link target', () => {
    render(<Page dirty />);
    fireEvent.click(screen.getByRole('link', { name: 'Variants (3)' }));
    fireEvent.click(screen.getByRole('button', { name: UNSAVED.leave }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(String(push.mock.calls[0][0])).toMatch(new RegExp(`${TARGET.replace(/\//g, '\\/')}$`));
  });
});
