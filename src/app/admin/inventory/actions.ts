'use server';
// Inventory server action (03a spec Part A AC-21–AC-23, AC-25, FR-1, FR-3, FR-4, §5.2 ReceiveInput; C7, C16).
// requireActionRole('write.stock') (store_admin, inventory_operator) → ReceiveInput → one receiveStock call with
// the caller's user-scoped client → the server's figures. Never throws, never redirects.
import { ReceiveInput } from '@/lib/validation/admin-catalogue';
import { receiveStock } from '@/server/services/stock';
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
