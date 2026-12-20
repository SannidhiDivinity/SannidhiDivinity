// Step 3 — Input, Select, Textarea (A11Y-5 labels, A11Y-10 error announcements, NFR-A2).
// Contract (each its own file under '@/components/ui/'):
//   Input(props: native <input> props & { label: string; helper?: string; error?: string })
//   Select(props: native <select> props & { label: string; helper?: string; error?: string; children })
//   Textarea(props: native <textarea> props & { label: string; helper?: string; error?: string })
// The id is generated (useId) when not given. Helper and error are linked via aria-describedby;
// an error sets aria-invalid="true" and is shown as text (never colour alone).
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { messages } from '@/lib/i18n/messages/en';

function describedByText(el: HTMLElement): string {
  const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent ?? `<missing #${id}>`).join(' | ');
}

describe('Input', () => {
  it('A11Y-5 resolves by its visible label', () => {
    render(<Input label={messages.signIn.emailLabel} type="email" name="email" />);
    const input = screen.getByLabelText(messages.signIn.emailLabel);
    expect(input.tagName).toBe('INPUT');
    expect(input).toHaveAttribute('type', 'email');
    expect(screen.getByText(messages.signIn.emailLabel)).toBeVisible();
  });

  it('A11Y-5 two inputs on one page get distinct ids', () => {
    render(
      <>
        <Input label="First" />
        <Input label="Second" />
      </>,
    );
    expect(screen.getByLabelText('First').id).not.toBe(screen.getByLabelText('Second').id);
  });

  it('A11Y-10 helper text is linked via aria-describedby', () => {
    render(<Input label={messages.signIn.emailLabel} helper={messages.signIn.emailHelper} />);
    const input = screen.getByLabelText(messages.signIn.emailLabel);
    expect(describedByText(input)).toContain(messages.signIn.emailHelper);
    expect(input.getAttribute('aria-invalid') ?? 'false').toBe('false');
  });

  it('A11Y-10 an error sets aria-invalid and is linked via aria-describedby', () => {
    render(
      <Input
        label={messages.signIn.emailLabel}
        helper={messages.signIn.emailHelper}
        error={messages.signIn.errors.invalidEmail}
      />,
    );
    const input = screen.getByLabelText(messages.signIn.emailLabel);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(describedByText(input)).toContain(messages.signIn.errors.invalidEmail);
    expect(screen.getByText(messages.signIn.errors.invalidEmail)).toBeVisible();
  });

  it('A11Y-10 keeps a caller aria-describedby alongside its own', () => {
    render(<Input label="Code" aria-describedby="extra" error="Bad" />);
    const ids = screen.getByLabelText('Code').getAttribute('aria-describedby')!.split(/\s+/);
    expect(ids).toContain('extra');
    expect(ids.length).toBeGreaterThanOrEqual(2);
  });

  it('NFR-A2 passes through autocomplete, inputmode and maxLength for the code field', () => {
    render(
      <Input label={messages.signIn.codeLabel} autoComplete="one-time-code" inputMode="numeric" maxLength={6} />,
    );
    const input = screen.getByLabelText(messages.signIn.codeLabel);
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveAttribute('maxlength', '6');
  });
});

describe('Select', () => {
  it('A11Y-5 resolves by label and lists its options', () => {
    render(
      <Select label={messages.staff.roleLabel} defaultValue="">
        <option value="">Choose…</option>
        <option value="store_admin">{messages.staff.roles.store_admin}</option>
      </Select>,
    );
    const select = screen.getByLabelText(messages.staff.roleLabel);
    expect(select.tagName).toBe('SELECT');
    expect(screen.getByRole('option', { name: messages.staff.roles.store_admin })).toBeInTheDocument();
  });

  it('A11Y-10 an error sets aria-invalid and is described', () => {
    render(
      <Select label={messages.staff.roleLabel} error={messages.staff.errors.chooseRole}>
        <option value="">Choose…</option>
      </Select>,
    );
    const select = screen.getByLabelText(messages.staff.roleLabel);
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(describedByText(select)).toContain(messages.staff.errors.chooseRole);
  });
});

describe('Textarea', () => {
  it('A11Y-5 resolves by label, with helper described', () => {
    render(<Textarea label={messages.staff.reasonLabel} helper={messages.staff.reasonHelper} />);
    const ta = screen.getByLabelText(messages.staff.reasonLabel);
    expect(ta.tagName).toBe('TEXTAREA');
    expect(describedByText(ta)).toContain(messages.staff.reasonHelper);
  });

  it('A11Y-10 an error sets aria-invalid and is described', () => {
    render(<Textarea label={messages.staff.reasonLabel} error={messages.staff.errors.reasonTooShort} />);
    const ta = screen.getByLabelText(messages.staff.reasonLabel);
    expect(ta).toHaveAttribute('aria-invalid', 'true');
    expect(describedByText(ta)).toContain(messages.staff.errors.reasonTooShort);
  });
});
