'use client';
// Grant form (Part B §7): server-validated fields, inline errors linked by aria-describedby, focus on the
// first invalid field; success → toast, form cleared, focus back on the email field; C4 → info note.
import { useRef, useState, useTransition, type FormEvent } from 'react';
import { grantStaffRoleAction } from '@/app/admin/staff/actions';
import type { StaffActionError } from '@/app/admin/staff/types';
import { FormAlert } from '@/components/auth/form-alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { messages } from '@/lib/i18n/messages/en';
import { STAFF_ROLES } from '@/lib/validation/staff-roles';

const t = messages.staff;

export function GrantForm() {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [error, setError] = useState<StaffActionError | null>(null);
  const [pending, startTransition] = useTransition();
  const emailRef = useRef<HTMLInputElement>(null);
  const roleRef = useRef<HTMLSelectElement>(null);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await grantStaffRoleAction(undefined, fd);
      if ('error' in result) {
        setError(result.error);
        if (result.error.fieldErrors?.email) emailRef.current?.focus();
        else if (result.error.fieldErrors?.role) roleRef.current?.focus();
        return;
      }
      setError(null);
      toast.show({ message: result.message, tone: result.created === false ? 'info' : 'success' });
      if (result.created !== false) {
        setEmail('');
        setRole('');
      }
      emailRef.current?.focus();
    });
  }

  const fieldError = (name: 'email' | 'role') => error?.fieldErrors?.[name]?.[0];
  const formError = error && !error.fieldErrors ? error.message : null;

  return (
    <Card>
      <h2 className="mb-4 font-serif text-h3 font-bold text-maroon-700">{t.grantTitle}</h2>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        {formError ? <FormAlert message={formError} /> : null}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div className="min-w-0 lg:flex-1">
          <Input
            ref={emailRef}
            name="email"
            type="email"
            autoComplete="off"
            label={t.emailLabel}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldError('email')}
          />
          </div>
          <div className="min-w-0 lg:w-64">
          <Select
            ref={roleRef}
            name="role"
            label={t.roleLabel}
            value={role}
            onChange={(e) => setRole(e.target.value)}
            error={fieldError('role')}
          >
            <option value="">{t.chooseRole}</option>
            {STAFF_ROLES.map((r) => (
              <option key={r} value={r}>
                {t.roles[r]}
              </option>
            ))}
          </Select>
          </div>
          <Button type="submit" loading={pending} className="w-full lg:mt-7 lg:w-auto lg:shrink-0">
            {t.grant}
          </Button>
        </div>
      </form>
    </Card>
  );
}
