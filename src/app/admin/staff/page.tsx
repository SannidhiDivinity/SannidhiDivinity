// Staff-roles page (Part B §7, AC-15–AC-21): grant form, current staff (one row per person-role pair) and the
// last 20 role changes. requireRole('staff') runs before any read (AC-14); the service reads through the
// viewer's user-scoped client, so RLS is the final check.
import type { Metadata } from 'next';
import { GrantForm } from '@/components/admin/staff/grant-form';
import { StaffList } from '@/components/admin/staff/staff-list';
import type { StaffRow } from '@/components/admin/staff/types';
import { messages } from '@/lib/i18n/messages/en';
import { adminPageTitle, requireRole } from '@/server/auth/session';
import { listRecentRoleAudit, listStaffRoles, type AuditEntryDto } from '@/server/services/staff-roles';

const t = messages.staff;

// The section's name is the title only for viewers who may open it (a 403 page names nothing).
export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('staff', messages.admin.sections.staff) };
}

const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const dateTimeFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

function auditText(e: AuditEntryDto): string {
  const role = e.role ? t.roles[e.role] : '';
  const subject = e.subjectEmail ?? t.unknownUser;
  return e.action === 'staff_role.revoked' ? t.auditRevoked(role, subject, e.actorEmail) : t.auditGranted(role, subject, e.actorEmail);
}

export default async function AdminStaffPage() {
  const { supabase, user } = await requireRole('staff');
  const [roles, audit] = await Promise.all([listStaffRoles(supabase), listRecentRoleAudit(supabase, 20)]);

  const adminCount = roles.filter((r) => r.role === 'store_admin').length;
  const rows: StaffRow[] = roles.map((r) => ({
    id: r.id,
    userId: r.userId,
    email: r.email ?? t.unknownUser,
    displayName: r.displayName,
    role: r.role,
    grantedText: t.grantedOn(dateFormat.format(new Date(r.grantedAt)), r.grantedByEmail),
    lastAdmin: r.role === 'store_admin' && adminCount <= 1,
    selfAdmin: r.role === 'store_admin' && r.userId === user.id,
  }));
  const peopleCount = new Set(roles.map((r) => r.userId)).size;

  return (
    <div className="flex flex-col gap-8">
      <h1 className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">{t.title}</h1>
      <GrantForm />
      <StaffList rows={rows} peopleCount={peopleCount} />
      <section aria-labelledby="role-audit-heading" className="flex flex-col gap-3">
        <h2 id="role-audit-heading" className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
          {t.auditTitle}
        </h2>
        {audit.length === 0 ? (
          <p className="text-ink-600">{t.auditEmpty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line-soft">
            {audit.map((e) => (
              <li key={e.id} className="flex flex-col gap-0.5 py-3 [overflow-wrap:anywhere]">
                <span className="text-ink-900">{auditText(e)}</span>
                {e.reason ? <span className="text-small text-ink-900">{t.auditReason(e.reason)}</span> : null}
                <time dateTime={e.createdAt} className="text-small text-ink-600">
                  {dateTimeFormat.format(new Date(e.createdAt))}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
