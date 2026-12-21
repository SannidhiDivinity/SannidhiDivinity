'use client';
// Staff list + revoke dialog (Part B §7, A11Y-6, C3, AC-21). One row per person-role pair: a table
// from 1024 px, the same rows as stacked cards below. The revoke dialog needs a reason (≥ 5 characters);
// on success focus moves to the next Revoke button, or to the list heading if none remain.
import { useEffect, useRef, useState, useTransition } from 'react';
import { revokeStaffRoleAction } from '@/app/admin/staff/actions';
import { FormAlert } from '@/components/auth/form-alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { messages } from '@/lib/i18n/messages/en';
import type { StaffRow } from './types';

const t = messages.staff;
const MIN_REASON = 5;
const MAX_REASON = 500;

type PendingFocus = { revokedId: string; nextId: string | null };

/** Visible Revoke buttons in DOM order (one per revocable row). */
function visibleRevokeIds(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-revoke-id]'))
    .filter((el) => el.offsetParent !== null)
    .map((el) => el.dataset.revokeId ?? '');
}

export function StaffList({ rows, peopleCount }: { rows: StaffRow[]; peopleCount: number }) {
  const toast = useToast();
  const [target, setTarget] = useState<StaffRow | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const pendingFocus = useRef<PendingFocus | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The dialog's own effect (a child, so it runs first) has called showModal(): start in the reason field.
  useEffect(() => {
    if (open) reasonRef.current?.focus();
  }, [open, target]);

  // After a confirmed revoke, once the dialog is closed and the list no longer holds the row, move focus
  // on (A11Y-6). Runs after the dialog's own focus return (child effects run first).
  useEffect(() => {
    const p = pendingFocus.current;
    if (!p || open || rows.some((r) => r.id === p.revokedId)) return;
    pendingFocus.current = null;
    const next = p.nextId ? document.querySelector<HTMLElement>(`[data-revoke-id="${p.nextId}"]`) : null;
    if (next && next.offsetParent !== null) next.focus();
    else headingRef.current?.focus();
  }, [rows, open]);

  function openFor(row: StaffRow) {
    setTarget(row);
    setReason('');
    setReasonError(undefined);
    setAlert(null);
    setOpen(true);
  }

  function close() {
    if (pending) return;
    setOpen(false);
  }

  function confirm() {
    if (!target || pending) return;
    const trimmed = reason.trim();
    if (trimmed.length < MIN_REASON || trimmed.length > MAX_REASON) {
      setReasonError(t.errors.reasonTooShort);
      reasonRef.current?.focus();
      return;
    }
    const ids = visibleRevokeIds();
    const at = ids.indexOf(target.id);
    const nextId = at >= 0 ? (ids[at + 1] ?? null) : null;

    const fd = new FormData();
    fd.set('id', target.id);
    fd.set('reason', reason);
    fd.set('role', target.role);
    fd.set('email', target.email);
    startTransition(async () => {
      const result = await revokeStaffRoleAction(undefined, fd);
      if ('error' in result) {
        if (result.error.fieldErrors?.reason) {
          setReasonError(result.error.fieldErrors.reason[0]);
          setAlert(null);
          reasonRef.current?.focus();
        } else {
          // Dialog stays open with the reason kept (Part B §7): last admin, already removed, server error.
          setReasonError(undefined);
          setAlert(result.error.message);
        }
        return;
      }
      toast.show({ message: result.message });
      pendingFocus.current = { revokedId: target.id, nextId };
      setOpen(false);
    });
  }

  const roleLabel = (row: StaffRow) => t.roles[row.role];

  return (
    <section aria-labelledby="current-staff-heading" className="flex flex-col gap-4">
      <h2
        id="current-staff-heading"
        ref={headingRef}
        tabIndex={-1}
        className="font-serif text-h2 font-bold text-maroon-700 focus:outline-none focus-visible:outline-2 lg:text-h2-lg"
      >
        {t.currentStaffCount(peopleCount)}
      </h2>
      {peopleCount <= 1 ? <p className="text-ink-600">{t.onlyStaff}</p> : null}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left max-lg:block">
          <caption className="sr-only">{t.currentStaff}</caption>
          <thead className="max-lg:sr-only">
            <tr className="border-b border-line-strong">
              <th scope="col" className="px-3 py-2 font-semibold">
                {t.table.email}
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                {t.table.roles}
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                {t.table.granted}
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                {t.table.actions}
              </th>
            </tr>
          </thead>
          <tbody className="max-lg:flex max-lg:flex-col max-lg:gap-3">
            {rows.map((row) => (
              <tr
                key={row.id}
                className="border-b border-line-soft align-top max-lg:flex max-lg:flex-col max-lg:gap-2 max-lg:rounded-card max-lg:border-0 max-lg:bg-ivory-100 max-lg:p-4"
              >
                <td className="px-3 py-3 [overflow-wrap:anywhere] max-lg:p-0">
                  <span className="block font-medium text-ink-900">{row.email}</span>
                  {row.displayName ? <span className="block text-small text-ink-600">{row.displayName}</span> : null}
                </td>
                <td className="px-3 py-3 max-lg:p-0">
                  <Badge tone="maroon">{roleLabel(row)}</Badge>
                </td>
                <td className="px-3 py-3 text-small text-ink-600 [overflow-wrap:anywhere] max-lg:p-0">{row.grantedText}</td>
                <td className="px-3 py-3 max-lg:p-0">
                  {row.lastAdmin ? (
                    <span className="text-small font-medium text-ink-900">{t.errors.lastAdmin}</span>
                  ) : (
                    <Button
                      variant="secondary"
                      data-revoke-id={row.id}
                      aria-label={t.revokeLabel(roleLabel(row), row.email)}
                      onClick={() => openFor(row)}
                      className="max-lg:w-full"
                    >
                      {t.revoke}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={open}
        title={target ? t.revokeTitle(roleLabel(target), target.email) : t.confirmRevoke}
        description={t.revokeBody}
        confirmLabel={t.confirmRevoke}
        cancelLabel={t.cancel}
        destructive
        confirmLoading={pending}
        onConfirm={confirm}
        onCancel={close}
      >
        {target?.selfAdmin ? <p className="font-medium text-ink-900">{t.selfRevoke}</p> : null}
        {alert ? <FormAlert message={alert} /> : null}
        <Textarea
          ref={reasonRef}
          name="reason"
          label={t.reasonLabel}
          helper={t.reasonHelper}
          error={reasonError}
          value={reason}
          maxLength={MAX_REASON}
          onChange={(e) => setReason(e.target.value)}
        />
      </ConfirmDialog>
    </section>
  );
}
