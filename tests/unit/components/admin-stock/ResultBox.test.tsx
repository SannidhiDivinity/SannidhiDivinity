// 03b step 15 — ResultBox, the shared success box extracted from the 03a receive form (spec Part B §2 ResultBox, §4
// success, §8 success, §9 "Receive page uses the shared ResultBox; copy and behaviour unchanged"; A11Y-8 focus;
// AC-33 03a unchanged).
// Contract ('@/components/admin/result-box'):
//   export function ResultBox(props: {
//     heading: string;                 // h2, tabIndex={-1}
//     children: ReactNode;             // body slot, rendered as given, right after the h2
//     replayedText?: string;           // when given: one <p>{replayedText}</p> right after the body
//     actions: ReactNode;              // links, inside <div class="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
//     headingRef?: Ref<HTMLHeadingElement>;
//   })
//   Root: <div role="status" class="flex flex-col gap-3 rounded-card border-l-4 border-success bg-success-bg p-4">;
//   h2 class "font-serif text-h2 font-bold text-ink-900 focus:outline-none" — today's receive success markup exactly.
//   ResultBox does not move focus itself: the caller focuses `headingRef` (the 03a ReceiveForm pattern).
// ReceiveForm (03a) renders its success through ResultBox with the DOM unchanged: the last describe pins the shipped
// 03a success box (green before and after the refactor; regression pin).
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef, type ComponentType, type ReactNode, type Ref } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { COPY } from '../../../fixtures/admin-catalogue';
import { loadExport } from '../../../fixtures/load-component';

const receiveStockAction = vi.hoisted(() => vi.fn());
vi.mock('@/app/admin/inventory/actions', () => ({ receiveStockAction, adjustStockAction: vi.fn() }));

type Props = { heading: string; children: ReactNode; replayedText?: string; actions: ReactNode; headingRef?: Ref<HTMLHeadingElement> };
let ResultBox: ComponentType<Props>;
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

const ROOT_CLASS = 'flex flex-col gap-3 rounded-card border-l-4 border-success bg-success-bg p-4';
const H2_CLASS = 'font-serif text-h2 font-bold text-ink-900 focus:outline-none';
const ACTIONS_CLASS = 'flex flex-col gap-2 sm:flex-row sm:flex-wrap';

const actions = (
  <>
    <a href="/again">Adjust again</a>
    <a href="/history">View stock history</a>
  </>
);

describe('Part B §2 ResultBox', () => {
  beforeAll(async () => {
    ResultBox = await loadExport<ComponentType<Props>>('@/components/admin/result-box', 'ResultBox');
  });

  it('A11Y-8 role="status" box with the 03a classes and an h2 that can take focus (tabIndex -1)', () => {
    render(
      <ResultBox heading="Stock adjusted" actions={actions}>
        <p>5 removed from SKU-1 (Expired or spoiled). On hand is now 7, available 7.</p>
      </ResultBox>,
    );
    const box = screen.getByRole('status');
    expect(box.tagName).toBe('DIV');
    expect(box.className).toBe(ROOT_CLASS);
    const h2 = screen.getByRole('heading', { level: 2, name: 'Stock adjusted' });
    expect(box).toContainElement(h2);
    expect(h2).toHaveAttribute('tabindex', '-1');
    expect(h2.className).toBe(H2_CLASS);
    h2.focus();
    expect(h2).toHaveFocus();
  });

  it('Part B §2 order: h2, body, actions; no replayed line when replayedText is absent', () => {
    const { container } = render(
      <ResultBox heading="Prices updated" actions={actions}>
        <p>Body text</p>
      </ResultBox>,
    );
    const kids = [...screen.getByRole('status').children];
    expect(kids.map((k) => k.tagName)).toEqual(['H2', 'P', 'DIV']);
    expect(kids[1].textContent).toBe('Body text');
    expect(kids[2].className).toBe(ACTIONS_CLASS);
    expect([...kids[2].querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Adjust again', 'View stock history']);
    expect(container.textContent).not.toContain('already');
  });

  it('A11Y-10 replayedText adds one <p> right after the body', () => {
    render(
      <ResultBox heading="Stock adjusted" replayedText="This adjustment was already recorded. It was not counted twice." actions={actions}>
        <p>Body text</p>
      </ResultBox>,
    );
    const kids = [...screen.getByRole('status').children];
    expect(kids.map((k) => k.tagName)).toEqual(['H2', 'P', 'P', 'DIV']);
    expect(kids[2].textContent).toBe('This adjustment was already recorded. It was not counted twice.');
  });

  it('A11Y-8 headingRef points at the h2 (the caller moves focus to it)', () => {
    const ref = createRef<HTMLHeadingElement>();
    render(
      <ResultBox heading="Stock adjusted" headingRef={ref} actions={actions}>
        <p>Body</p>
      </ResultBox>,
    );
    expect(ref.current).toBe(screen.getByRole('heading', { level: 2 }));
    expect(screen.getByRole('heading', { level: 2 })).not.toHaveFocus();
  });
});

describe('AC-33 03a ReceiveForm success box is unchanged after the ResultBox refactor (regression pin)', () => {
  it('AC-33 receive success: same element tree, classes, copy and links as shipped in 03a; focus on the h2', async () => {
    receiveStockAction.mockResolvedValue({ ok: true, data: { onHand: 17, reserved: 0, available: 17, replayed: true } });
    const ReceiveForm = await loadExport<ComponentType<Record<string, unknown>>>('@/components/admin/inventory/receive-form', 'ReceiveForm');
    render(
      <ReceiveForm
        variantId="40000000-0000-4000-8000-000000000001"
        sku="SKU-1"
        label="100 g"
        productName="Test Product"
        onHand={12}
        idempotencyKey="k-1"
        receiveHref="/admin/inventory/variants/40000000-0000-4000-8000-000000000001/receive"
        productHref="/admin/catalogue/products/p/variants"
      />,
    );
    fireEvent.change(screen.getByLabelText(COPY.quantity), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText(COPY.note), { target: { value: 'INV test note' } });
    fireEvent.click(screen.getByRole('button', { name: COPY.review }));
    fireEvent.click(await screen.findByRole('button', { name: COPY.addToStock }));
    const box = await screen.findByRole('status');
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: COPY.stockReceived })).toHaveFocus());

    const secondary = cn(buttonBase, buttonVariants.secondary, 'max-sm:w-full');
    const ghost = cn(buttonBase, buttonVariants.ghost, 'max-sm:w-full');
    const expected = document.createElement('template');
    expected.innerHTML =
      `<div role="status" class="${ROOT_CLASS}">` +
      `<h2 tabindex="-1" class="${H2_CLASS}">${COPY.stockReceived}</h2>` +
      `<p>${COPY.receivedText(5, 'SKU-1', 17)}</p>` +
      `<p>${COPY.receiveReplay}</p>` +
      `<div class="${ACTIONS_CLASS}">` +
      `<a class="${secondary}" href="/admin/inventory/variants/40000000-0000-4000-8000-000000000001/receive">${COPY.receiveMore}</a>` +
      `<a class="${secondary}" href="/admin/inventory">${COPY.findAnother}</a>` +
      `<a class="${ghost}" href="/admin/catalogue/products/p/variants">Back to Test Product</a>` +
      `</div></div>`;
    expect(box.isEqualNode(expected.content.firstChild)).toBe(true);
  });
});
