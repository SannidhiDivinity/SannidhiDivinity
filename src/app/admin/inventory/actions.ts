'use server';
// Inventory server actions (03a spec Part A AC-21–AC-23, AC-25, FR-1, FR-3, FR-4, §5.2 ReceiveInput; C7, C16).
// requireActionRole('write.stock') (store_admin, inventory_operator) → ReceiveInput → one receiveStock call with
// the caller's user-scoped client → the server's figures. Never throws, never redirects.
import { ReceiveInput } from '@/lib/validation/admin-catalogue';
import { AdjustInput } from '@/lib/validation/admin-stock';
import { adjustStock, receiveStock } from '@/server/services/stock';
import type { ActionResult } from '../_shared/action-result';
import { optional, parseWith, runAction, text } from '../_shared/run-action';

export async function receiveStockAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof receiveStock>>>> {
  return runAction(
    'write.stock',
    formData,
    (fd) =>
      parseWith(ReceiveInput, {
        variantId: text(fd, 'variantId'),
        quantity: text(fd, 'quantity').trim() === '' ? Number.NaN : text(fd, 'quantity'),
        note: text(fd, 'note'),
        reference: optional(fd, 'reference'),
        idempotencyKey: text(fd, 'idempotencyKey'),
      }),
    ({ db }, input) => receiveStock(db, input),
    (input) => ['/admin/inventory', `/admin/inventory/variants/${input.variantId}/receive`, '/admin/catalogue'],
  );
}

/** A blank number field ('' / whitespace / absent) → NaN so Zod refuses it on that field, never as 0 (C22). */
const numberField = (fd: FormData, key: string): string | number => (text(fd, key).trim() === '' ? Number.NaN : text(fd, key));

const variantPath = (id: string) => `/admin/inventory/variants/${id}`;

// 03b AC-1–AC-7, FR-3, FR-5: adjust with a fixed reason and the on-hand figure the page showed (D2).
export async function adjustStockAction(_prev: unknown, formData: FormData): Promise<ActionResult<Awaited<ReturnType<typeof adjustStock>>>> {
  return runAction(
    'write.stock',
    formData,
    (fd) =>
      parseWith(AdjustInput, {
        variantId: text(fd, 'variantId'),
        direction: text(fd, 'direction'),
        quantity: numberField(fd, 'quantity'),
        reasonCode: text(fd, 'reasonCode'),
        note: text(fd, 'note'),
        expectedOnHand: numberField(fd, 'expectedOnHand'),
        idempotencyKey: text(fd, 'idempotencyKey'),
      }),
    ({ db }, input) =>
      adjustStock(db, {
        variantId: input.variantId,
        delta: input.direction === 'up' ? input.quantity : -input.quantity,
        reasonCode: input.reasonCode,
        note: input.note,
        expectedOnHand: input.expectedOnHand,
        idempotencyKey: input.idempotencyKey,
      }),
    ({ variantId }) => [
      '/admin/inventory',
      '/admin/inventory/low-stock',
      `${variantPath(variantId)}/adjust`,
      `${variantPath(variantId)}/history`,
      `${variantPath(variantId)}/receive`,
      '/admin/catalogue',
    ],
  );
}
