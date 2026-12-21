// Step 3 — ConfirmDialog (A11Y-6): native <dialog> opened with showModal(); Escape (the dialog's
// native "cancel" event) cancels; focus returns to the element that opened it.
// Contract: '@/components/ui/confirm-dialog' exports `ConfirmDialog` with props
//   { open: boolean; title: string; description?: string; confirmLabel: string; cancelLabel: string;
//     destructive?: boolean; confirmLoading?: boolean; onConfirm(): void; onCancel(): void; children?: ReactNode }
// Real-browser focus trap / inert background / initial focus are covered in e2e/a11y/focus.spec.ts.
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { messages } from '@/lib/i18n/messages/en';

// jsdom's <dialog> support is partial; emulate the browser's open attribute and close event so the
// test does not depend on the jsdom version.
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

// Closed = not rendered, or rendered without the open attribute.
function expectClosed() {
  const d = document.querySelector('dialog');
  expect(d === null || !d.hasAttribute('open')).toBe(true);
}

// Real showModal moves focus into the dialog; do the same so focus return is really tested.
function focusInside() {
  screen.getByLabelText(messages.staff.reasonLabel).focus();
  expect(screen.getByLabelText(messages.staff.reasonLabel)).toHaveFocus();
}

const TITLE = 'Revoke Store admin from x@example.test?';

function Harness({ onConfirm = vi.fn(), onCancelSpy = vi.fn() }: { onConfirm?: () => void; onCancelSpy?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Revoke
      </button>
      <button type="button">Elsewhere</button>
      <ConfirmDialog
        open={open}
        title={TITLE}
        description={messages.staff.revokeBody}
        confirmLabel={messages.staff.confirmRevoke}
        cancelLabel={messages.staff.cancel}
        destructive
        onConfirm={() => {
          onConfirm();
          setOpen(false);
        }}
        onCancel={() => {
          onCancelSpy();
          setOpen(false);
        }}
      >
        <label>
          {messages.staff.reasonLabel}
          <textarea />
        </label>
      </ConfirmDialog>
    </>
  );
}

function openFromTrigger() {
  const trigger = screen.getByRole('button', { name: 'Revoke' });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

describe('ConfirmDialog', () => {
  it('A11Y-6 is a native <dialog> opened modally, named by its title and described by its body', () => {
    render(<Harness />);
    openFromTrigger();
    const dialog = screen.getByRole('dialog', { name: TITLE });
    expect(dialog.tagName).toBe('DIALOG');
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveAccessibleDescription(messages.staff.revokeBody);
  });

  it('A11Y-6 renders children (the reason field) inside the dialog', () => {
    render(<Harness />);
    openFromTrigger();
    const dialog = screen.getByRole('dialog', { name: TITLE });
    expect(dialog).toContainElement(screen.getByLabelText(messages.staff.reasonLabel));
  });

  it('A11Y-6 is closed (not open) until requested', () => {
    render(<Harness />);
    expectClosed();
  });

  it('A11Y-6 Cancel calls onCancel and returns focus to the trigger', () => {
    const onCancelSpy = vi.fn();
    render(<Harness onCancelSpy={onCancelSpy} />);
    const trigger = openFromTrigger();
    focusInside();
    fireEvent.click(screen.getByRole('button', { name: messages.staff.cancel }));
    expect(onCancelSpy).toHaveBeenCalledTimes(1);
    expectClosed();
    expect(trigger).toHaveFocus();
  });

  it('A11Y-6 Escape (native cancel event) calls onCancel and returns focus to the trigger', () => {
    const onCancelSpy = vi.fn();
    render(<Harness onCancelSpy={onCancelSpy} />);
    const trigger = openFromTrigger();
    focusInside();
    const dialog = screen.getByRole('dialog', { name: TITLE });
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(onCancelSpy).toHaveBeenCalledTimes(1);
    expectClosed();
    expect(trigger).toHaveFocus();
  });

  it('A11Y-6 the confirm button calls onConfirm', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    openFromTrigger();
    fireEvent.click(screen.getByRole('button', { name: messages.staff.confirmRevoke }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('A11Y-6 confirmLoading marks the confirm button busy and keeps Cancel usable', () => {
    render(
      <ConfirmDialog
        open
        title={TITLE}
        confirmLabel={messages.staff.confirmRevoke}
        cancelLabel={messages.staff.cancel}
        confirmLoading
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const confirm = screen.getByRole('button', { name: new RegExp(messages.staff.confirmRevoke) });
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: messages.staff.cancel })).toBeEnabled();
  });
});
