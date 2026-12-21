import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { messages } from '@/lib/i18n/messages/en';
import { adminPageTitle, requireStaff } from '@/server/auth/session';

export async function generateMetadata(): Promise<Metadata> {
  return { title: await adminPageTitle('dashboard', messages.notFound.metaTitle) };
}

/** Unknown /admin/* paths: staff get the admin 404 inside the shell (Part B §9); others never get this far. */
export default async function AdminUnknownPage() {
  await requireStaff();
  notFound();
}
