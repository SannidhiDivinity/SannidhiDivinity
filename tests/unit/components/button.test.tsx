// Step 3 — Button (ui-reference.md "Shared components"; A11Y-14 "Loading…"; A11Y-11 busy state).
// Contract: `export function Button(props)` from '@/components/ui/button'.
// Props: native <button> props + `variant?: 'primary' | 'secondary' | 'gold' | 'destructive' | 'ghost'`
// (default 'primary'), `loading?: boolean`, `loadingText?: string`.
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '@/components/ui/button';
import { messages } from '@/lib/i18n/messages/en';

describe('Button', () => {
  it('A11Y-5 renders a native button with its label as the accessible name', () => {
    render(<Button>Send code</Button>);
    const btn = screen.getByRole('button', { name: 'Send code' });
    expect(btn.tagName).toBe('BUTTON');
  });

  it('A11Y-5 defaults to type="button" so it never submits a form by accident', () => {
    render(<Button>Open</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
  });

  it('A11Y-5 keeps an explicit type="submit"', () => {
    render(<Button type="submit">Send code</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'submit');
  });

  it('A11Y-5 calls onClick when idle', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Grant role</Button>);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('A11Y-11 is not busy when idle', () => {
    render(<Button>Grant role</Button>);
    const btn = screen.getByRole('button');
    expect(btn.getAttribute('aria-busy') ?? 'false').toBe('false');
    expect(btn).toBeEnabled();
  });

  it('A11Y-11 loading sets aria-busy, disables only itself and shows loadingText', () => {
    const onClick = vi.fn();
    render(
      <>
        <Button loading loadingText={messages.signIn.sending} onClick={onClick}>
          {messages.signIn.sendCode}
        </Button>
        <Button>Other</Button>
      </>,
    );
    const [busy, other] = screen.getAllByRole('button');
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(busy).toBeDisabled();
    expect(busy).toHaveTextContent(messages.signIn.sending);
    fireEvent.click(busy);
    expect(onClick).not.toHaveBeenCalled();
    expect(other).toBeEnabled();
  });

  it('A11Y-14 loading without loadingText shows the static "Loading…" label', () => {
    render(<Button loading>Grant role</Button>);
    expect(screen.getByRole('button')).toHaveTextContent(messages.common.loading);
  });

  it('A11Y-14 any spinner graphic is hidden from assistive tech', () => {
    const { container } = render(<Button loading>Grant role</Button>);
    for (const svg of container.querySelectorAll('svg')) {
      expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it('A11Y-11 loading keeps the idle label in the DOM so the width does not jump', () => {
    render(<Button loading loadingText="Signing in…">Sign in</Button>);
    const btn = screen.getByRole('button');
    expect(btn.textContent).toContain('Sign in');
  });

  it('A11Y-9 variants render with different styles', () => {
    render(
      <>
        <Button variant="primary">A</Button>
        <Button variant="secondary">B</Button>
        <Button variant="destructive">C</Button>
        <Button variant="ghost">D</Button>
        <Button variant="gold">E</Button>
      </>,
    );
    const classes = screen.getAllByRole('button').map((b) => b.className);
    expect(new Set(classes).size).toBe(5);
  });

  it('A11Y-5 passes through native attributes (aria-describedby, name, form)', () => {
    render(
      <Button aria-describedby="h" name="intent" value="grant">
        Grant role
      </Button>,
    );
    const btn = screen.getByRole('button');
    expect(btn).toHaveAttribute('aria-describedby', 'h');
    expect(btn).toHaveAttribute('name', 'intent');
  });
});
