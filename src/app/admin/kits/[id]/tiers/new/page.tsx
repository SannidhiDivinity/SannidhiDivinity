// Add tier /admin/kits/<id>/tiers/new (`?copy=<tier id>`) (04a spec Part A AC-27, FR-2, FR-4; Part B §1, §10, §10.2,
// §16; A11Y-8, A11Y-11; plan steps 15, 18). requireRole('kits') first. `?copy=` naming a tier of this kit reads that
// tier (its lines fill the editor; nothing is saved until Save); an unknown, foreign or malformed value is ignored.
import type { Metadata } from 'next';
import { randomUUID } from 'node:crypto';
import { notFound } from 'next/navigation';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { KitsSubnav } from '@/components/admin/kits/kits-subnav';
import { TierEditor, type TierEditorProps } from '@/components/admin/kits/tier-editor';
import { messages } from '@/lib/i18n/messages/en';
import { attentionCount, isUuid, kitPath, loadKit, loadTier, readLimitBp, requireKits, rowTitle, type AdminSearchParams } from '../../../_lib/page';

const h1 = messages.adminKits.h1;

type Props = { params: Promise<{ id: string }>; searchParams?: Promise<AdminSearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: await rowTitle([id], (db) => loadKit(db, id), (found) => `${h1.tierNew} · ${found.kit.name}`, h1.tierNew) };
}

export default async function NewTierPage({ params, searchParams }: Props) {
  const { supabase } = await requireKits();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const raw = ((await searchParams) ?? {}).copy;
  const copy = Array.isArray(raw) ? raw[0] : raw;

  const [source, count, limitBp] = await Promise.all([
    isUuid(copy) ? loadTier(supabase, id, copy) : Promise.resolve(null),
    attentionCount(supabase),
    readLimitBp(supabase),
  ]);
  let editor: Pick<TierEditorProps, 'kit' | 'tiers' | 'lines' | 'copiedFrom'>;
  if (source) {
    editor = { kit: source.kit, tiers: source.tiers, lines: source.lines, copiedFrom: { id: source.tier.id, name: source.tier.name } };
  } else {
    const found = await loadKit(supabase, id);
    if (!found) notFound();
    editor = { kit: found.kit, tiers: found.tiers, lines: [], copiedFrom: null };
  }
  const { kit } = editor;
  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader title={h1.tierNew} backHref={kitPath(kit.id)} backLabel={kit.name} />
      <KitsSubnav current="kits" attentionCount={count} />
      <TierEditor
        key={editor.copiedFrom?.id ?? 'empty'}
        kit={{ id: kit.id, name: kit.name, slug: kit.slug }}
        tier={null}
        lines={editor.lines}
        tiers={editor.tiers}
        copiedFrom={editor.copiedFrom}
        limitBp={limitBp}
        idempotencyKey={randomUUID()}
      />
    </div>
  );
}
