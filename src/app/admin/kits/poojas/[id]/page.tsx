// Pooja page /admin/kits/poojas/<id> (04a spec Part A AC-2, AC-27, FR-1, FR-5; Part B §12, §15, §16).
// requireRole('kits') first; a malformed id → 404 with no read; ONE getPoojaAdmin (unknown → 404). The type select
// reads listPoojaTypesAdmin and the status panel's kit counts come from listPoojasAdmin (either may fail softly).
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { StatusBadge } from '@/components/admin/catalogue/status-badge';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { PoojaForm } from '@/components/admin/kits/pooja-form';
import { PoojaStatusPanel } from '@/components/admin/kits/pooja-status-panel';
import { SingleImageSection } from '@/components/admin/kits/single-image-section';
import { messages } from '@/lib/i18n/messages/en';
import { listPoojasAdmin, listPoojaTypesAdmin } from '@/server/services/admin-kits';
import { attentionCount, isUuid, loadPooja, requireKits, rowTitle } from '../../_lib/page';

const pj = messages.adminKits.pooja;

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: await rowTitle([id], (db) => loadPooja(db, id), (p) => p.name, messages.adminKits.h1.poojas) };
}

export default async function PoojaPage({ params }: Props) {
  const { supabase } = await requireKits();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [pooja, types, listed, count] = await Promise.all([
    loadPooja(supabase, id),
    listPoojaTypesAdmin(supabase).then(
      (rows) => rows,
      () => [],
    ),
    listPoojasAdmin(supabase).then(
      (rows) => rows,
      () => null,
    ),
    attentionCount(supabase),
  ]);
  if (!pooja) notFound();
  const row = listed?.find((p) => p.id === pooja.id);

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={pooja.name} backHref="/admin/kits/poojas" backLabel={messages.adminKits.subnav.poojas} status={<StatusBadge active={pooja.isActive} />} />
      <KitsSubnav current="poojas" attentionCount={count} />
      <PoojaStatusPanel id={pooja.id} name={pooja.name} isActive={pooja.isActive} updatedAt={pooja.updatedAt} activeKitCount={row ? row.activeKitCount : null} />
      <PoojaForm
        mode="edit"
        id={pooja.id}
        updatedAt={pooja.updatedAt}
        values={{
          poojaTypeId: pooja.poojaTypeId,
          name: pooja.name,
          nameTa: pooja.nameTa,
          slug: pooja.slug,
          description: pooja.description,
          sortOrder: pooja.sortOrder,
        }}
        types={types.map((t) => ({ id: t.id, name: t.name, isActive: t.isActive }))}
      />
      <SingleImageSection
        entity="poojas"
        id={pooja.id}
        name={pooja.name}
        heading={pj.imageLabel}
        imagePath={pooja.imagePath}
        updatedAt={pooja.updatedAt}
        idempotencyKey={randomUUID()}
      />
    </div>
  );
}
