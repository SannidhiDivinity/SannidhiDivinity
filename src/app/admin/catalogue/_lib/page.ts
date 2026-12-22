// Shared server helpers for the 03a catalogue pages (spec Part B §0, §1; AC-24, AC-41; D3, C2). Every page calls
// requireCatalogue() FIRST: anon → sign-in, no catalogue section → 403, and store-admin-only routes refuse an
// inventory_operator before any catalogue read. Titles are resolved without throwing (staffViewer).
import 'server-only';
import { forbidden } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { messages } from '@/lib/i18n/messages/en';
import { requireRole, staffViewer, type StaffCtx } from '@/server/auth/session';
import { getProductAdmin, listCategoryTreeAdmin, type AdminCategoryNode, type AdminProductDetail } from '@/server/services/admin-catalogue';
import type { Db } from '@/server/supabase/server';

export type CatalogueCtx = StaffCtx & { canEdit: boolean };

const Uuid = z.uuid();
export const isUuid = (id: string | undefined): id is string => typeof id === 'string' && Uuid.safeParse(id).success;

export async function requireCatalogue(opts: { storeAdminOnly?: boolean } = {}): Promise<CatalogueCtx> {
  const ctx = await requireRole('catalogue');
  const canEdit = ctx.roles.includes('store_admin');
  if (opts.storeAdminOnly && !canEdit) forbidden();
  return { ...ctx, canEdit };
}

/** "{page} · Admin" for an allowed viewer, else the 403 title (a refused page names nothing). */
export async function catalogueTitle(page: string, opts: { storeAdminOnly?: boolean; section?: 'catalogue' | 'inventory' } = {}): Promise<string> {
  const viewer = await staffViewer(opts.section ?? 'catalogue', opts.storeAdminOnly ? ['store_admin'] : undefined);
  return viewer ? messages.adminCatalogue.pageTitle(page) : messages.accessDenied.metaTitle;
}

/** One product read per request, shared by generateMetadata and the page (same request-scoped client). */
export const loadProduct = cache(async (db: Db, id: string): Promise<AdminProductDetail | null> => {
  if (!isUuid(id)) return null;
  return getProductAdmin(db, id);
});

/** One category-tree read per request (metadata and page). */
export const loadCategoryTree = cache(async (db: Db): Promise<AdminCategoryNode[]> => listCategoryTreeAdmin(db));

export function findCategory(tree: AdminCategoryNode[], id: string): { node: AdminCategoryNode; parent: AdminCategoryNode | null } | null {
  for (const top of tree) {
    if (top.id === id) return { node: top, parent: null };
    const child = top.children.find((c) => c.id === id);
    if (child) return { node: child, parent: top };
  }
  return null;
}

/** AC-41: the category's name as "{Name} · Admin"; 403 / 404 titles otherwise. */
export async function categoryTitle(id: string): Promise<string> {
  const viewer = await staffViewer('catalogue');
  if (!viewer) return messages.accessDenied.metaTitle;
  if (!isUuid(id)) return messages.notFound.metaTitle;
  try {
    const found = findCategory(await loadCategoryTree(viewer.supabase), id);
    return found ? messages.adminCatalogue.pageTitle(found.node.name) : messages.notFound.metaTitle;
  } catch {
    return messages.adminCatalogue.pageTitle(messages.adminCatalogue.nav.categories);
  }
}

/** AC-41: "{Product} · {Tab} · Admin" for an allowed viewer; 403 / 404 titles otherwise. */
export async function productTitle(id: string, tab: string, opts: { storeAdminOnly?: boolean } = {}): Promise<string> {
  const viewer = await staffViewer('catalogue', opts.storeAdminOnly ? ['store_admin'] : undefined);
  if (!viewer) return messages.accessDenied.metaTitle;
  try {
    const detail = await loadProduct(viewer.supabase, id);
    return detail ? messages.adminCatalogue.productPageTitle(detail.product.name, tab) : messages.notFound.metaTitle;
  } catch {
    return messages.adminCatalogue.pageTitle(tab);
  }
}

export const productBase = (id: string) => `/admin/catalogue/products/${id}`;

/**
 * Part B §4 item 4: the Category select's options, parents then their indented children in tree order. Inactive
 * ones are labelled "(inactive)" and stay selectable; `hidden` marks a choice that keeps the product off the shop
 * (it or its parent is inactive), so the form can warn.
 */
export function categoryChoices(tree: AdminCategoryNode[]): { id: string; label: string; hidden: boolean }[] {
  const label = (n: AdminCategoryNode) => (n.isActive ? n.name : messages.adminCatalogue.product.inactiveOption(n.name));
  const out: { id: string; label: string; hidden: boolean }[] = [];
  for (const top of tree) {
    out.push({ id: top.id, label: label(top), hidden: !top.isActive });
    for (const child of top.children) out.push({ id: child.id, label: `\u00a0\u00a0\u00a0${label(child)}`, hidden: !child.isActive || !top.isActive });
  }
  return out;
}
