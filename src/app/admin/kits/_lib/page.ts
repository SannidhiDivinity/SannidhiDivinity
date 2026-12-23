// Shared server helpers for the 04a admin kit pages (spec Part A AC-27, NFR-S1, FR-1, FR-2; Part B §1, §16).
// Every page calls requireKits() FIRST (anon → sign-in, everyone but store_admin → 403), before any id check or read.
// Titles are resolved without throwing (staffViewer): a refused viewer gets the 403 title and no kit read runs.
import 'server-only';
import { cache } from 'react';
import { z } from 'zod';
import { parseLenient, toListHref, type AdminSearchParams } from '@/lib/catalogue/admin-search-params';
import { messages } from '@/lib/i18n/messages/en';
import { KitListQuery } from '@/lib/validation/admin-kits';
import { requireRole, staffViewer, type StaffCtx } from '@/server/auth/session';
import { getKitAdmin, getKitDiscountLimit, getPoojaAdmin, getTierAdmin, listPriceCheck } from '@/server/services/admin-kits';
import type { Db } from '@/server/supabase/server';

export type { AdminSearchParams };

const Uuid = z.uuid();
export const isUuid = (id: unknown): id is string => typeof id === 'string' && Uuid.safeParse(id).success;

/** AC-27: the kits section is store_admin only (permissions.ts); the database re-checks every write. */
export function requireKits(): Promise<StaffCtx> {
  return requireRole('kits');
}

export const pageTitle = (page: string) => messages.adminCatalogue.pageTitle(page);

/** "{page} · Admin" for an allowed viewer, else the 403 title (a refused page names nothing). */
export async function kitsTitle(page: string): Promise<string> {
  const viewer = await staffViewer('kits');
  return viewer ? pageTitle(page) : messages.accessDenied.metaTitle;
}

/** One kit read per request, shared by generateMetadata and the page (same request-scoped client). */
export const loadKit = cache(async (db: Db, id: string) => (isUuid(id) ? getKitAdmin(db, id) : null));
export const loadTier = cache(async (db: Db, kitId: string, tierId: string) => (isUuid(kitId) && isUuid(tierId) ? getTierAdmin(db, kitId, tierId) : null));
export const loadPooja = cache(async (db: Db, id: string) => (isUuid(id) ? getPoojaAdmin(db, id) : null));

/** Titles that name a row: 403 title for a refused viewer, 404 title for a missing or malformed id. */
export async function rowTitle<T>(ids: string[], read: (db: Db) => Promise<T | null>, title: (row: T) => string, fallback: string): Promise<string> {
  const viewer = await staffViewer('kits');
  if (!viewer) return messages.accessDenied.metaTitle;
  if (!ids.every(isUuid)) return messages.notFound.metaTitle;
  try {
    const row = await read(viewer.supabase);
    return row ? pageTitle(title(row)) : messages.notFound.metaTitle;
  } catch {
    return pageTitle(fallback);
  }
}

/**
 * Part B §1: "Price check ({n})" in the sub-nav = the total of the unfiltered first price-check page. A failed read
 * gives null (the sub-nav then shows plain "Price check") and never breaks the page.
 */
export async function attentionCount(db: Db): Promise<number | null> {
  try {
    return (await listPriceCheck(db, {})).total;
  } catch {
    return null;
  }
}

/** The store default discount warning limit (Part A AC-13), used when the setting cannot be read. */
export const DEFAULT_LIMIT_BP = 1500;

/** The store's discount warning limit for the tier editor; a failed read falls back to the default (never throws). */
export async function readLimitBp(db: Db): Promise<number> {
  try {
    return (await getKitDiscountLimit(db)).limitBp;
  } catch {
    return DEFAULT_LIMIT_BP;
  }
}

/** The store's discount warning limit as the price-check rows report it (null when there is no row to read it from). */
export async function attentionSummary(db: Db): Promise<{ count: number | null; limitBp: number | null }> {
  try {
    const res = await listPriceCheck(db, {});
    return { count: res.total, limitBp: res.items[0]?.limitBp ?? null };
  } catch {
    return { count: null, limitBp: null };
  }
}

// ---- /admin/kits list URL state (Part B §1, §8): lenient, an invalid value drops only its key

const KIT_LIST_KEYS = ['q', 'status', 'pooja', 'page'] as const;

export function parseKitListParams(params: AdminSearchParams): KitListQuery {
  return parseLenient<KitListQuery>(params, KitListQuery.shape, KIT_LIST_KEYS);
}

export function toKitListHref(state: KitListQuery, patch?: Partial<KitListQuery>): string {
  return toListHref<KitListQuery>('/admin/kits', KIT_LIST_KEYS, state, patch);
}

export const kitPath = (id: string) => `/admin/kits/${id}`;
export const poojaPath = (id: string) => `/admin/kits/poojas/${id}`;
