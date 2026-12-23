// Spies standing in for '@/app/admin/kits/actions' in jsdom component tests (04a steps 16–19). Tester-owned.
// Usage in a test file:
//   vi.mock('@/app/admin/kits/actions', async () => (await import('../../../fixtures/kits-actions-mock')).kitsActionMocks);
//   import { kitsActionMocks } from '../../../fixtures/kits-actions-mock';
// Every name of the kit actions contract (tests/unit/admin/kits-actions.test.ts) is a vi.fn that resolves to
// { ok: true, data: null } unless a test scripts it. Actions are called as (prev, formData).
import { vi } from 'vitest';

export const KITS_ACTION_NAMES = [
  'createPoojaTypeAction',
  'updatePoojaTypeAction',
  'setPoojaTypeActiveAction',
  'createPoojaAction',
  'updatePoojaAction',
  'setPoojaActiveAction',
  'createKitAction',
  'updateKitAction',
  'setKitActiveAction',
  'activateKitAction',
  'saveTierAction',
  'setTierActiveAction',
  'previewTierAction',
  'searchKitVariantsAction',
  'setKitDiscountLimitAction',
  'createKitImageUploadAction',
  'attachKitImageAction',
  'removeKitImageAction',
] as const;
export type KitsActionName = (typeof KITS_ACTION_NAMES)[number];

type ActionSpy = ReturnType<typeof vi.fn<(prev?: unknown, fd?: FormData) => Promise<unknown>>>;

export const kitsActionMocks = Object.fromEntries(
  KITS_ACTION_NAMES.map((n) => [n, vi.fn<(prev?: unknown, fd?: FormData) => Promise<unknown>>(async () => ({ ok: true, data: null }))]),
) as Record<KitsActionName, ActionSpy>;

/** Every spy that has been called, by name (for "no action ran" assertions). */
export function calledActions(): KitsActionName[] {
  return KITS_ACTION_NAMES.filter((n) => kitsActionMocks[n].mock.calls.length > 0);
}

/** The FormData a spy was called with (server actions are called as (prev, formData) or (formData)). */
export function formDataOf(call: unknown[] | undefined): FormData {
  const fd = (call ?? []).find((a): a is FormData => a instanceof FormData);
  if (!fd) throw new Error('action was not called with a FormData');
  return fd;
}

/** FormData as a plain object of string arrays (repeated fields keep their order). */
export function fields(fd: FormData): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, v] of fd.entries()) (out[k] ??= []).push(String(v));
  return out;
}
