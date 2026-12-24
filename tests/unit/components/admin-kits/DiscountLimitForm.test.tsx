// 04a step 20 — DiscountLimitForm, the "Discount warning" card of /admin/kits/price-check (spec Part A AC-13 "limit
// edit as SA, token, 0.1–90 one decimal", FR-5; Part B §11 limit form, toast, "Limit validation"; A11Y-15 label;
// plan step 20).
// Contract ('@/components/admin/kits/discount-limit-form', 'use client'):
//   export function DiscountLimitForm(props: { limitBp: number; updatedAt: string; attentionCount: number })
//     limitBp / updatedAt = getKitDiscountLimit(); attentionCount = the page's unfiltered price-check total.
//   * A card <section aria-labelledby> with <h2>"Discount warning"</h2>; Input "Warn when a kit's discount is more than
//     (%)" (name="limit", inputmode="decimal", initial value = limitBp as percent text: 1500 → "15", 1250 → "12.5");
//     submit "Save limit".
//   * Browser check: the trimmed value must be 0.1–90 with at most one decimal, else "Enter a percentage from 0.1 to
//     90." on the field (aria-invalid, description), focus there, nothing sent.
//   * Else ONE setKitDiscountLimitAction(null, fd) with exactly limit (the trimmed text) and expectedUpdatedAt
//     (= updatedAt prop, then each saved one). While pending a second submit sends nothing.
//   * Success → router.refresh(); when the refreshed props arrive (updatedAt prop changes), ONE toast "Limit saved. {n}
//     tiers need attention." with n = the NEW attentionCount.
//   * { error } with fieldErrors.limit → that message on the field; CONFLICT → role="alert" "We've loaded the latest
//     version. Check it, then try again." and router.refresh(); any other error → role="alert" with its message.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ComponentType, ReactNode } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui/toast';
import { CONFLICT } from '../../../fixtures/admin-catalogue-copy';
import { PRICE_CHECK, TIER } from '../../../fixtures/admin-kits-copy';
import { T_KIT, T_TIER2 } from '../../../fixtures/admin-kits-editor';
import { calledActions, fields, formDataOf, kitsActionMocks } from '../../../fixtures/kits-actions-mock';
import { loadExport } from '../../../fixtures/load-component';

vi.mock('@/app/admin/kits/actions', async () => (await import('../../../fixtures/kits-actions-mock')).kitsActionMocks);
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/kits/price-check',
  useSearchParams: () => new URLSearchParams(),
}));

type Props = { limitBp: number; updatedAt: string; attentionCount: number };
let Form: ComponentType<Props>;
beforeAll(async () => {
  Form = await loadExport<ComponentType<Props>>('@/components/admin/kits/discount-limit-form', 'DiscountLimitForm');
});
const setLimit = vi.mocked(kitsActionMocks.setKitDiscountLimitAction);
beforeEach(() => {
  vi.clearAllMocks();
  for (const f of Object.values(kitsActionMocks)) f.mockImplementation(async () => ({ ok: true, data: null }));
  setLimit.mockImplementation(async () => ({ ok: true, data: { limitBp: 2500, updatedAt: T_TIER2, replayed: false }, replayed: false }));
});

function Wrap({ children }: { children: ReactNode }) {
  return (
    <AppRouterContext.Provider value={router as never}>
      <ToastProvider>{children}</ToastProvider>
    </AppRouterContext.Provider>
  );
}
const mount = (p: Partial<Props> = {}) => render(<Form limitBp={1500} updatedAt={T_KIT} attentionCount={3} {...p} />, { wrapper: Wrap });
const field = () => screen.getByRole('textbox', { name: PRICE_CHECK.limitLabel });
async function submit() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: PRICE_CHECK.saveLimit }));
  });
}

describe('Part B §11 DiscountLimitForm', () => {
  it('A11Y-15 the card: h2 "Discount warning", the labelled decimal field with the current limit', () => {
    mount({ limitBp: 1250 });
    expect(screen.getByRole('region', { name: PRICE_CHECK.discountWarning })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: PRICE_CHECK.discountWarning })).toBeInTheDocument();
    expect(field()).toHaveAttribute('name', 'limit');
    expect(field()).toHaveAttribute('inputmode', 'decimal');
    expect(field()).toHaveValue('12.5');
  });

  it.each(['0', '0.05', '90.1', '12.55', 'abc', ''])('AC-13 %j is refused in the browser: message, focus, nothing sent', async (v) => {
    mount();
    fireEvent.change(field(), { target: { value: v } });
    await submit();
    expect(calledActions()).toEqual([]);
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(field()).toHaveAccessibleDescription(expect.stringContaining(TIER.percentRange));
    expect(field()).toHaveFocus();
  });

  it('AC-13 a valid limit → ONE action with limit and the token; refresh; toast with the NEW count once the page refreshed', async () => {
    const view = mount();
    fireEvent.change(field(), { target: { value: ' 25 ' } });
    await submit();
    expect(setLimit).toHaveBeenCalledTimes(1);
    expect(fields(formDataOf(setLimit.mock.calls[0]))).toEqual({ limit: ['25'], expectedUpdatedAt: [T_KIT] });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(screen.queryByText(/^Limit saved\./)).toBeNull();
    view.rerender(<Form limitBp={2500} updatedAt={T_TIER2} attentionCount={2} />);
    await waitFor(() => expect(screen.getByText(PRICE_CHECK.limitSaved(2))).toBeInTheDocument());
    expect(screen.getAllByText(/^Limit saved\./)).toHaveLength(1);
  });

  it('FR-5 the next save carries the token from the save result', async () => {
    mount();
    fireEvent.change(field(), { target: { value: '25' } });
    await submit();
    fireEvent.change(field(), { target: { value: '30' } });
    await submit();
    expect(fields(formDataOf(setLimit.mock.calls[1]))).toEqual({ limit: ['30'], expectedUpdatedAt: [T_TIER2] });
  });

  it('FR-5 a second submit while the first is pending sends nothing', async () => {
    let release: (v: unknown) => void = () => {};
    setLimit.mockImplementationOnce(() => new Promise((res) => (release = res)));
    mount();
    fireEvent.change(field(), { target: { value: '25' } });
    await submit();
    await submit();
    expect(setLimit).toHaveBeenCalledTimes(1);
    await act(async () => release({ ok: true, data: { limitBp: 2500, updatedAt: T_TIER2, replayed: false } }));
  });

  it('FR-5 CONFLICT → the 03a reload message as an alert, and a refresh', async () => {
    setLimit.mockImplementationOnce(async () => ({ error: { code: 'CONFLICT', message: CONFLICT.reload, details: { updatedAt: T_TIER2 } } }));
    mount();
    fireEvent.change(field(), { target: { value: '25' } });
    await submit();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(CONFLICT.reload));
    expect(router.refresh).toHaveBeenCalled();
  });

  it('AC-13 a server field error lands on the field', async () => {
    setLimit.mockImplementationOnce(async () => ({ error: { code: 'VALIDATION_FAILED', message: 'x', fieldErrors: { limit: [TIER.percentRange] } } }));
    mount();
    fireEvent.change(field(), { target: { value: '25' } });
    await submit();
    await waitFor(() => expect(field()).toHaveAttribute('aria-invalid', 'true'));
    expect(field()).toHaveAccessibleDescription(expect.stringContaining(TIER.percentRange));
  });
});
