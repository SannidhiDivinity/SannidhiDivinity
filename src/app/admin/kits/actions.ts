'use server';
// Kit, tier, pooja, pooja type, image and setting server actions (04a spec Part A AC-28, FR-1, FR-3, FR-4, FR-5,
// NFR-S1, §3, §5.1, §5.2; plan P5). Each action: requireActionRole('write.catalogue') before the form is read → Zod
// (the §5.1 schemas) → one service call with the caller's user-scoped client → ActionResult; on success it
// revalidates /admin/kits paths only (storefront kit pages are dynamic and /api/v1 keeps its 60 s cache). Never
// throws, never redirects. The submitted idempotency key is passed on as it is: the page makes a fresh one after a
// success (03a lifecycle). No price or stock maths here: the services pass the database's numbers through.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { messages } from '@/lib/i18n/messages/en';
import { ExpectedUpdatedAt, ListQ } from '@/lib/validation/admin-catalogue';
import {
  AttachKitImageInput,
  KIT_LINES_MAX,
  KitDiscountLimitInput,
  KitImageUploadRequest,
  KitInput,
  KitLine,
  KitPricing,
  PoojaInput,
  PoojaTypeInput,
  RemoveKitImageInput,
  TierActiveInput,
  TierInput,
  type KitImageEntity,
} from '@/lib/validation/admin-kits';
import { IdempotencyKey } from '@/lib/validation/staff-roles';
import { AppError } from '@/server/http/errors';
import * as images from '@/server/services/admin-images';
import * as kits from '@/server/services/admin-kits';
import { toActionError, type ActionError, type ActionResult } from '../_shared/action-result';
import { ActiveFlag, list, optional, parseBoth, parseWith, runAction, text } from '../_shared/run-action';

const KITS = '/admin/kits';
const PRICE_CHECK = '/admin/kits/price-check';
const TYPES = '/admin/kits/types';
const POOJAS = '/admin/kits/poojas';
const kitPath = (id: string) => `${KITS}/${id}`;
const tierPath = (kitId: string, tierId: string) => `${KITS}/${kitId}/tiers/${tierId}`;
const poojaPath = (id: string) => `${POOJAS}/${id}`;
const imagePaths = (entity: KitImageEntity, id: string) => (entity === 'kits' ? [KITS, kitPath(id)] : [POOJAS, poojaPath(id)]);

/** "Also activate n tiers" (P5): at most this many tiers in one activation. */
const MAX_ACTIVATE_TIERS = 20;

const Id = z.uuid();
const Token = z.object({ expectedUpdatedAt: ExpectedUpdatedAt });
const WithKey = z.object({ idempotencyKey: IdempotencyKey });
const UpdateMeta = z.object({ id: Id }).extend(Token.shape);
const ToggleInput = z.object({ id: Id, active: ActiveFlag }).extend(Token.shape);

type Parsed<P> = { ok: true; value: P } | { ok: false; error: ActionError };

function invalid(fields: string[]): ActionError {
  const copy = messages.adminCatalogue.fields.invalid;
  return { code: 'VALIDATION_FAILED', message: messages.api.errors.validation, fieldErrors: Object.fromEntries(fields.map((f) => [f, [copy]])) };
}

// ---------------------------------------------------------------- form → schema input

const tokenField = (fd: FormData) => ({ expectedUpdatedAt: text(fd, 'expectedUpdatedAt') });

const poojaTypeFields = (fd: FormData) => ({
  name: text(fd, 'name'),
  nameTa: optional(fd, 'nameTa'),
  slug: text(fd, 'slug'),
  sortOrder: text(fd, 'sortOrder') || '0',
});

const poojaFields = (fd: FormData) => ({
  poojaTypeId: optional(fd, 'poojaTypeId'),
  name: text(fd, 'name'),
  nameTa: optional(fd, 'nameTa'),
  slug: text(fd, 'slug'),
  description: optional(fd, 'description'),
  sortOrder: text(fd, 'sortOrder') || '0',
});

const kitFields = (fd: FormData) => ({
  poojaId: optional(fd, 'poojaId'),
  name: text(fd, 'name'),
  nameTa: optional(fd, 'nameTa'),
  slug: text(fd, 'slug'),
  description: optional(fd, 'description'),
  sortOrder: text(fd, 'sortOrder') || '0',
  defaultTierId: optional(fd, 'defaultTierId'),
});

/** 'true' / 'false' → boolean; anything else is left as is so the schema refuses it on its own field. */
const flag = (v: string): boolean | string => (v === 'true' ? true : v === 'false' ? false : v);

/** Only the chosen mode's fields are read (Part B §10.3). */
function pricingFields(fd: FormData): unknown {
  const mode = text(fd, 'pricingMode');
  if (mode === 'fixed') return { mode, price: text(fd, 'fixedPrice') };
  if (mode !== 'calculated') return { mode };
  const type = text(fd, 'discountType');
  if (type === 'none') return { mode, discount: { type } };
  if (type === 'percent' || type === 'amount') return { mode, discount: { type, value: text(fd, 'discountValue') } };
  return { mode, discount: { type } };
}

/** Paise digit strings from the editor → numbers; blank or anything else → NaN so the schema refuses it (03b C22). */
const paise = (v: string): number => (/^\d{1,12}$/.test(v.trim()) ? Number(v.trim()) : Number.NaN);

/** lineVariantId[] / lineRole[] / lineQuantity[] / lineSeenPrice[] / lineSeenMrp[] in order; null when the lengths differ. */
function lineFields(fd: FormData): unknown[] | null {
  const ids = list(fd, 'lineVariantId');
  const roles = list(fd, 'lineRole');
  const quantities = list(fd, 'lineQuantity');
  const prices = list(fd, 'lineSeenPrice');
  const mrps = list(fd, 'lineSeenMrp');
  if (![roles, quantities, prices, mrps].every((l) => l.length === ids.length)) return null;
  return ids.map((variantId, i) => {
    const quantity = quantities[i] ?? '';
    return {
      variantId,
      role: roles[i] ?? '',
      quantity: quantity.trim() === '' ? Number.NaN : quantity, // blank is never read as 0 or 1
      seenPricePaise: paise(prices[i] ?? ''),
      seenMrpPaise: paise(mrps[i] ?? ''),
    };
  });
}

/** §3 field names for the tier editor: pricing and line issues are reported on the form fields the admin sees. */
function tierField(path: readonly PropertyKey[]): string {
  const [head, second, third] = path.map(String);
  if (head === 'pricing') {
    if (second === 'price') return 'fixedPrice';
    if (second === 'discount') return third === 'value' ? 'discountValue' : 'discountType';
    return 'pricingMode';
  }
  if (head === 'lines') return 'lines';
  return head ?? 'form';
}

function parseTierForm<S extends z.ZodType>(schema: S, values: unknown): Parsed<z.output<S>> {
  const res = schema.safeParse(values);
  if (res.success) return { ok: true, value: res.data };
  const fields = [...new Set(res.error.issues.map((i) => tierField(i.path)))];
  return { ok: false, error: invalid(fields) };
}

function parseTier(fd: FormData): Parsed<z.output<typeof TierInput>> {
  const lines = lineFields(fd);
  if (lines === null) return { ok: false, error: invalid(['lines']) };
  return parseTierForm(TierInput, {
    kitId: text(fd, 'kitId'),
    tierId: optional(fd, 'tierId'),
    name: text(fd, 'name'),
    nameTa: optional(fd, 'nameTa'),
    slug: text(fd, 'slug'),
    description: optional(fd, 'description'),
    sortOrder: text(fd, 'sortOrder') || '0',
    isPopular: text(fd, 'isPopular') === 'true',
    pricing: pricingFields(fd),
    lines,
    expectedUpdatedAt: optional(fd, 'expectedUpdatedAt'),
    idempotencyKey: text(fd, 'idempotencyKey'),
  });
}

const PreviewInput = z.object({ tierId: z.uuid().nullable(), pricing: KitPricing, lines: z.array(KitLine).max(KIT_LINES_MAX) });

function parsePreview(fd: FormData): Parsed<z.output<typeof PreviewInput>> {
  const lines = lineFields(fd);
  if (lines === null) return { ok: false, error: invalid(['lines']) };
  return parseTierForm(PreviewInput, { tierId: optional(fd, 'tierId'), pricing: pricingFields(fd), lines });
}

/** P5: tierId[] / tierUpdatedAt[] pairs in display order; any problem is reported on the field `tiers`. */
const ActivateTiers = z.array(z.object({ tierId: Id, expectedUpdatedAt: ExpectedUpdatedAt })).max(MAX_ACTIVATE_TIERS);

function parseActivate(fd: FormData): Parsed<[z.output<typeof UpdateMeta>, z.output<typeof ActivateTiers>]> {
  const meta = parseWith(UpdateMeta, { id: text(fd, 'id'), ...tokenField(fd) });
  const ids = list(fd, 'tierId');
  const tokens = list(fd, 'tierUpdatedAt');
  const pairs = ActivateTiers.safeParse(ids.map((tierId, i) => ({ tierId, expectedUpdatedAt: tokens[i] ?? '' })));
  const tiers: Parsed<z.output<typeof ActivateTiers>> =
    ids.length === tokens.length && pairs.success ? { ok: true, value: pairs.data } : { ok: false, error: invalid(['tiers']) };
  return parseBoth(meta, tiers);
}

/** P5: a refusal keeps its own code, copy and details, and adds what was already done. */
function refusal(e: unknown, extra: Record<string, unknown>): AppError {
  const ae = toActionError(e);
  const own = typeof ae.details === 'object' && ae.details !== null && !Array.isArray(ae.details) ? (ae.details as Record<string, unknown>) : {};
  const details: Record<string, unknown> = { ...own, ...extra };
  if (ae.fieldErrors) details.fieldErrors = ae.fieldErrors;
  return new AppError(ae.code, 409, ae.message, details);
}

// ---------------------------------------------------------------- pooja types (AC-1)

export async function createPoojaTypeAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.createPoojaType>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(PoojaTypeInput.extend(WithKey.shape), { ...poojaTypeFields(fd), idempotencyKey: text(fd, 'idempotencyKey') }),
    ({ db, userId }, { idempotencyKey, ...input }) => kits.createPoojaType(db, userId, input, idempotencyKey),
    () => [TYPES, POOJAS],
  );
}

export async function updatePoojaTypeAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.updatePoojaType>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(PoojaTypeInput.extend(UpdateMeta.shape), { ...poojaTypeFields(fd), id: text(fd, 'id'), ...tokenField(fd) }),
    ({ db }, { id, expectedUpdatedAt, ...input }) => kits.updatePoojaType(db, id, input, expectedUpdatedAt),
    () => [TYPES, POOJAS],
  );
}

export async function setPoojaTypeActiveAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.setPoojaTypeActive>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(ToggleInput, { id: text(fd, 'id'), active: text(fd, 'active'), ...tokenField(fd) }),
    ({ db }, { id, active, expectedUpdatedAt }) => kits.setPoojaTypeActive(db, id, active, expectedUpdatedAt),
    () => [TYPES, POOJAS],
  );
}

// ---------------------------------------------------------------- poojas (AC-2)

export async function createPoojaAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.createPooja>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(PoojaInput.extend(WithKey.shape), { ...poojaFields(fd), idempotencyKey: text(fd, 'idempotencyKey') }),
    ({ db, userId }, { idempotencyKey, ...input }) => kits.createPooja(db, userId, input, idempotencyKey),
    (_i, r) => [POOJAS, poojaPath(r.pooja.id), KITS],
  );
}

export async function updatePoojaAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.updatePooja>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(PoojaInput.extend(UpdateMeta.shape), { ...poojaFields(fd), id: text(fd, 'id'), ...tokenField(fd) }),
    ({ db }, { id, expectedUpdatedAt, ...input }) => kits.updatePooja(db, id, input, expectedUpdatedAt),
    ({ id }) => [POOJAS, poojaPath(id), KITS],
  );
}

export async function setPoojaActiveAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.setPoojaActive>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(ToggleInput, { id: text(fd, 'id'), active: text(fd, 'active'), ...tokenField(fd) }),
    ({ db }, { id, active, expectedUpdatedAt }) => kits.setPoojaActive(db, id, active, expectedUpdatedAt),
    ({ id }) => [POOJAS, poojaPath(id), KITS],
  );
}

// ---------------------------------------------------------------- kits (AC-3, AC-10)

export async function createKitAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.createKit>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(KitInput.extend(WithKey.shape), { ...kitFields(fd), idempotencyKey: text(fd, 'idempotencyKey') }),
    ({ db, userId }, { idempotencyKey, ...input }) => kits.createKit(db, userId, input, idempotencyKey),
    (_i, r) => [KITS, kitPath(r.kit.id), PRICE_CHECK],
  );
}

/** AC-3: also sets "Shown first" (defaultTierId); FR-3 "set default tier" is this action. */
export async function updateKitAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.updateKit>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(KitInput.extend(UpdateMeta.shape), { ...kitFields(fd), id: text(fd, 'id'), ...tokenField(fd) }),
    ({ db }, { id, expectedUpdatedAt, ...input }) => kits.updateKit(db, id, input, expectedUpdatedAt),
    ({ id }) => [KITS, kitPath(id), PRICE_CHECK],
  );
}

export async function setKitActiveAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.setKitActive>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(ToggleInput, { id: text(fd, 'id'), active: text(fd, 'active'), ...tokenField(fd) }),
    ({ db }, { id, active, expectedUpdatedAt }) => kits.setKitActive(db, id, active, expectedUpdatedAt),
    ({ id }) => [KITS, kitPath(id), PRICE_CHECK],
  );
}

type ActivateKitResult = Awaited<ReturnType<typeof kits.setKitActive>> & { tiers: Awaited<ReturnType<typeof kits.setTierActive>>[] };

/**
 * Microsecond-exact comparison of two `updated_at` strings as PostgREST returns them (P5 token order). Both come from
 * the same column, so equal instants normally give equal strings; this also accepts differences in trailing zeros or
 * the offset spelling. Unparseable → only exact string equality counts.
 */
function sameInstant(a: string, b: string): boolean {
  if (a === b) return true;
  const parse = (v: string): [number, string] | null => {
    const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(v.trim());
    if (!m) return null;
    const off = m[4] === 'Z' ? 'Z' : m[4].length === 3 ? `${m[4]}:00` : m[4].includes(':') ? m[4] : `${m[4].slice(0, 3)}:${m[4].slice(3)}`;
    const seconds = Date.parse(`${m[1]}T${m[2]}${off}`);
    return Number.isNaN(seconds) ? null : [seconds, (m[3] ?? '').padEnd(6, '0')];
  };
  const pa = parse(a);
  const pb = parse(b);
  return pa !== null && pb !== null && pa[0] === pb[0] && pa[1] === pb[1];
}

/**
 * P5 "Also activate n tiers" (plan "P5 token order"): activating a tier can hand the kit its default tier, which moves
 * the kit's token, so the page's kit token cannot be used after the tiers. When tiers are ticked: (1) read the kit and
 * refuse CONFLICT before any write if its token is not the submitted one; (2) each ticked tier with its own token, in
 * display order; (3) re-read the kit's token and activate the kit with it. Not one transaction (spec C9): the first
 * refusal stops the sequence, the kit is not activated and the error names the refused tier and the tiers already
 * activated; (4) after any tier refusal or a kit refusal after its tiers, the kit pages are revalidated so a retry
 * carries fresh tokens. A stale kit token on a kit that is already active, with every ticked tier active too, is a retry after a lost response: a replay.
 */
export async function activateKitAction(_prev: unknown, formData: FormData): Promise<ActionResult<ActivateKitResult>> {
  return runAction(
    'write.catalogue',
    formData,
    parseActivate,
    async ({ db }, [{ id, expectedUpdatedAt }, tiers]) => {
      if (tiers.length === 0) {
        try {
          return { ...(await kits.setKitActive(db, id, true, expectedUpdatedAt)), tiers: [] };
        } catch (e) {
          throw refusal(e, { activatedTierIds: [] });
        }
      }

      const before = await kits.getKitAdmin(db, id);
      if (!before) throw new AppError('NOT_FOUND', 404, messages.api.errors.notFound, { activatedTierIds: [] });
      if (!sameInstant(before.kit.updatedAt, expectedUpdatedAt)) {
        // A retry after a lost response: the first attempt already activated the kit and every ticked tier (review
        // 2026-12-24). An active kit whose ticked tiers are not all active was activated by someone else: CONFLICT.
        const activeTierIds = new Set(before.tiers.filter((t) => t.isActive).map((t) => t.id));
        if (before.kit.isActive && tiers.every((t) => activeTierIds.has(t.tierId))) {
          return { kit: before.kit, replayed: true, tiers: [] };
        }
        throw new AppError('CONFLICT', 409, messages.adminCatalogue.errors.conflict, { updatedAt: before.kit.updatedAt, activatedTierIds: [] });
      }

      const done: Awaited<ReturnType<typeof kits.setTierActive>>[] = [];
      const activatedTierIds: string[] = [];
      // P5 (4): any tier refusal, or the kit refused after its tiers, reloads the kit pages so the retry carries fresh
      // tokens and a refused tier drops out of the eligible list.
      const stale = () => {
        for (const p of [KITS, kitPath(id), PRICE_CHECK]) revalidatePath(p);
      };
      for (const t of tiers) {
        try {
          done.push(await kits.setTierActive(db, { tierId: t.tierId, active: true, expectedUpdatedAt: t.expectedUpdatedAt }));
        } catch (e) {
          stale();
          throw refusal(e, { tierId: t.tierId, activatedTierIds });
        }
        activatedTierIds.push(t.tierId);
      }
      try {
        const after = await kits.getKitAdmin(db, id);
        if (!after) throw new AppError('NOT_FOUND', 404, messages.api.errors.notFound);
        return { ...(await kits.setKitActive(db, id, true, after.kit.updatedAt)), tiers: done };
      } catch (e) {
        stale();
        throw refusal(e, { activatedTierIds });
      }
    },
    ([{ id }]) => [KITS, kitPath(id), PRICE_CHECK],
  );
}

// ---------------------------------------------------------------- tiers (AC-4, AC-5, AC-10, AC-11)

/** AC-4: tier details, pricing and the whole recipe in one save; a blank tierId is a new tier. */
export async function saveTierAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.saveTier>>>> {
  return runAction(
    'write.catalogue',
    formData,
    parseTier,
    ({ db, userId }, input) => kits.saveTier(db, userId, { ...input, tierId: input.tierId ?? null }),
    (input, r) => [KITS, kitPath(input.kitId), tierPath(input.kitId, r.tierId), PRICE_CHECK],
  );
}

const TierKit = z.object({ kitId: Id });

export async function setTierActiveAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.setTierActive>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) =>
      parseBoth(
        parseWith(TierKit, { kitId: text(fd, 'kitId') }),
        parseWith(TierActiveInput, { tierId: text(fd, 'tierId'), active: flag(text(fd, 'active')), ...tokenField(fd) }),
      ),
    ({ db }, [, input]) => kits.setTierActive(db, input),
    ([{ kitId }, { tierId }]) => [KITS, kitPath(kitId), tierPath(kitId, tierId), PRICE_CHECK],
  );
}

/** AC-11 live price check: a read with the write role; the quote is the server's, as it is; revalidates nothing. */
export async function previewTierAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.previewTier>>>> {
  return runAction(
    'write.catalogue',
    formData,
    parsePreview,
    ({ db }, { tierId, pricing, lines }) => kits.previewTier(db, tierId, pricing, lines),
    () => [],
  );
}

/** Part B §10.2 ItemSearch: 2–100 characters; revalidates nothing. */
export async function searchKitVariantsAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.searchKitVariants>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(z.object({ q: ListQ }), { q: text(fd, 'q') }),
    ({ db }, { q }) => kits.searchKitVariants(db, q, 10),
    () => [],
  );
}

// ---------------------------------------------------------------- price check setting (AC-13)

export async function setKitDiscountLimitAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof kits.setKitDiscountLimit>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(KitDiscountLimitInput, { limit: text(fd, 'limit'), ...tokenField(fd) }),
    ({ db }, input) => kits.setKitDiscountLimit(db, input),
    () => [PRICE_CHECK, KITS],
  );
}

// ---------------------------------------------------------------- kit and pooja images (FR-9)

export async function createKitImageUploadAction(
  _prev: unknown,
  formData: FormData,
): Promise<ActionResult<Awaited<ReturnType<typeof images.createSingleImageUpload>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) =>
      parseWith(KitImageUploadRequest, {
        entity: text(fd, 'entity'),
        id: text(fd, 'id'),
        contentType: text(fd, 'contentType'),
        size: Number(text(fd, 'size') || Number.NaN),
        idempotencyKey: text(fd, 'idempotencyKey'),
      }),
    ({ db, userId }, req) => images.createSingleImageUpload(db, userId, req),
    () => [],
  );
}

export async function attachKitImageAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof images.attachSingleImage>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) =>
      parseWith(AttachKitImageInput, {
        entity: text(fd, 'entity'),
        id: text(fd, 'id'),
        imageId: text(fd, 'imageId'),
        ext: text(fd, 'ext'),
        ...tokenField(fd),
      }),
    ({ db }, input) => images.attachSingleImage(db, input),
    ({ entity, id }) => imagePaths(entity, id),
  );
}

/** Part B §9: the row stops showing the image; the Storage object is kept. */
export async function removeKitImageAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof images.removeSingleImage>>>> {
  return runAction(
    'write.catalogue',
    formData,
    (fd) => parseWith(RemoveKitImageInput, { entity: text(fd, 'entity'), id: text(fd, 'id'), ...tokenField(fd) }),
    ({ db }, input) => images.removeSingleImage(db, input),
    ({ entity, id }) => imagePaths(entity, id),
  );
}
