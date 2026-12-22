// Spies standing in for '@/app/admin/catalogue/actions' in jsdom component tests (03a step 14). Tester-owned.
// Usage in a test file:
//   vi.mock('@/app/admin/catalogue/actions', async () => (await import('../../../fixtures/admin-actions-mock')).catalogueActionMocks);
//   import { catalogueActionMocks } from '../../../fixtures/admin-actions-mock';
// Every name of the catalogue actions contract (tests/unit/admin/catalogue-actions.test.ts) is a vi.fn that resolves
// to { ok: true, data: null } unless a test scripts it.
import { vi } from 'vitest';

export const CATALOGUE_ACTION_NAMES = [
  'createCategoryAction',
  'updateCategoryAction',
  'setCategoryActiveAction',
  'removeCategoryImageAction',
  'createCategoryImageUploadAction',
  'attachCategoryImageAction',
  'createProductAction',
  'updateProductAction',
  'setProductActiveAction',
  'createVariantAction',
  'updateVariantAction',
  'setVariantActiveAction',
  'createImageUploadAction',
  'attachImageAction',
  'updateImageAltAction',
  'setImageActiveAction',
  'moveImageAction',
] as const;
export type CatalogueActionName = (typeof CATALOGUE_ACTION_NAMES)[number];

export const catalogueActionMocks = Object.fromEntries(
  CATALOGUE_ACTION_NAMES.map((n) => [n, vi.fn<(prev?: unknown, fd?: FormData) => Promise<unknown>>(async () => ({ ok: true, data: null }))]),
) as Record<CatalogueActionName, ReturnType<typeof vi.fn<(prev?: unknown, fd?: FormData) => Promise<unknown>>>>;

/** The FormData a spy was called with (server actions are called as (prev, formData) or (formData)). */
export function formDataOf(call: unknown[] | undefined): FormData {
  const fd = (call ?? []).find((a): a is FormData => a instanceof FormData);
  if (!fd) throw new Error('action was not called with a FormData');
  return fd;
}
