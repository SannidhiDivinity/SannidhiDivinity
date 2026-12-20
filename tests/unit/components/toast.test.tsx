// Step 3 — Toast (A11Y-11): one polite live region; success/info toasts stay ≥ 5 s and pause while
// hovered or focused; error toasts stay until dismissed.
// Contract: '@/components/ui/toast' exports `ToastProvider` and `useToast()`, which returns
// `{ show(toast: { message: string; tone?: 'success' | 'info' | 'error' }): void }` (default tone 'success').
// Each toast has a "Dismiss" button (messages.common.dismiss).
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast } from '@/components/ui/toast';
import { messages } from '@/lib/i18n/messages/en';

function Trigger({ message, tone }: { message: string; tone?: 'success' | 'info' | 'error' }) {
  const toast = useToast();
  return (
    <button type="button" onClick={() => toast.show({ message, tone })}>
      fire
    </button>
  );
}

function setup(message: string, tone?: 'success' | 'info' | 'error') {
  render(
    <ToastProvider>
      <Trigger message={message} tone={tone} />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'fire' }));
}

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

// The element that holds one toast: the closest ancestor of its text that also holds its Dismiss button.
function toastEl(message: string): HTMLElement {
  let el: HTMLElement | null = screen.getByText(message);
  while (el && !within(el).queryByRole('button', { name: messages.common.dismiss })) el = el.parentElement;
  if (!el) throw new Error('toast has no Dismiss button');
  return el;
}

describe('Toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('A11Y-11 a polite status region exists before any toast is shown', () => {
    render(
      <ToastProvider>
        <p>page</p>
      </ToastProvider>,
    );
    const region = screen.getByRole('status');
    expect(region.getAttribute('aria-live') ?? 'polite').toBe('polite');
  });

  it('A11Y-11 a success toast is announced inside the status region', () => {
    setup(messages.toast.signedIn);
    expect(within(screen.getByRole('status')).getByText(messages.toast.signedIn)).toBeInTheDocument();
  });

  it('A11Y-11 a success toast stays at least 5 s, then goes away by itself', () => {
    setup(messages.toast.signedOut);
    advance(4_999);
    expect(screen.getByText(messages.toast.signedOut)).toBeInTheDocument();
    advance(20_000);
    expect(screen.queryByText(messages.toast.signedOut)).not.toBeInTheDocument();
  });

  it('A11Y-11 hovering pauses the timer; leaving resumes it', () => {
    setup(messages.signIn.codeResent);
    advance(2_000);
    fireEvent.mouseEnter(toastEl(messages.signIn.codeResent));
    advance(60_000);
    expect(screen.getByText(messages.signIn.codeResent)).toBeInTheDocument();
    fireEvent.mouseLeave(toastEl(messages.signIn.codeResent));
    advance(25_000);
    expect(screen.queryByText(messages.signIn.codeResent)).not.toBeInTheDocument();
  });

  it('A11Y-11 focus inside the toast pauses the timer; blur resumes it', () => {
    setup(messages.toast.signedIn);
    const dismiss = within(toastEl(messages.toast.signedIn)).getByRole('button', { name: messages.common.dismiss });
    act(() => dismiss.focus());
    fireEvent.focusIn(dismiss);
    advance(60_000);
    expect(screen.getByText(messages.toast.signedIn)).toBeInTheDocument();
    act(() => dismiss.blur());
    fireEvent.focusOut(dismiss);
    advance(25_000);
    expect(screen.queryByText(messages.toast.signedIn)).not.toBeInTheDocument();
  });

  it('A11Y-11 an error toast stays until dismissed', () => {
    setup(messages.toast.signOutFailed, 'error');
    advance(120_000);
    const el = toastEl(messages.toast.signOutFailed);
    expect(el).toBeInTheDocument();
    fireEvent.click(within(el).getByRole('button', { name: messages.common.dismiss }));
    expect(screen.queryByText(messages.toast.signOutFailed)).not.toBeInTheDocument();
  });

  it('A11Y-11 Dismiss removes a success toast immediately', () => {
    setup(messages.toast.signedIn);
    fireEvent.click(within(toastEl(messages.toast.signedIn)).getByRole('button', { name: messages.common.dismiss }));
    expect(screen.queryByText(messages.toast.signedIn)).not.toBeInTheDocument();
  });

  it('A11Y-11 useToast outside a ToastProvider fails loudly', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Trigger message="x" />)).toThrow();
    spy.mockRestore();
  });
});
