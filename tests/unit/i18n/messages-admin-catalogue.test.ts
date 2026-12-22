// 03a step 14 — admin catalogue / inventory copy (spec Part A FR-10, C17; Part B §0, §2–§9, §13; Part C row FR-10).
// Plan step 14 names an "appended block" in tests/unit/i18n/messages.test.ts; it lives in this new file instead so
// no existing approved test file is edited (logged in plan.md). Same intent, same assertions.
// Contract (src/lib/i18n/messages/en.ts):
//   - copy lives under messages.adminCatalogue.* and messages.adminInventory.* (C17); there is NO messages.inventory;
//   - every leaf there is a non-empty trimmed string or a formatter function;
//   - every Part B static string the shared components and §13 name exists as a value in those two namespaces
//     (key names are the builder's choice); "Catalogue" / "Inventory" stay messages.admin.sections.* (01, C4);
//   - formatters, where the builder makes them, return the exact Part B text (checked through the components).
import { describe, expect, it } from 'vitest';
import { messages } from '@/lib/i18n/messages/en';
import { ACTIVATION, AUDIT, CONFLICT, IMAGE_LIST, SECTION_COPY, SPEC_LIST, STATUS, VISIBILITY } from '../../fixtures/admin-catalogue-copy';

type Leaf = [path: string, value: unknown];
function leaves(o: unknown, prefix = ''): Leaf[] {
  if (o !== null && typeof o === 'object' && !Array.isArray(o)) {
    return Object.entries(o).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
  }
  if (Array.isArray(o)) return o.flatMap((v, i) => leaves(v, `${prefix}[${i}]`));
  return [[prefix, o]];
}

const m = messages as unknown as Record<string, unknown>;
const adminLeaves = (): Leaf[] => [...leaves(m.adminCatalogue, 'adminCatalogue'), ...leaves(m.adminInventory, 'adminInventory')];
const adminStrings = (): Set<string> => new Set(adminLeaves().map(([, v]) => v).filter((v): v is string => typeof v === 'string'));

/** Static strings (no placeholders) the step-14 components render. */
const COMPONENT_STATIC = [
  ...Object.values(STATUS),
  ...Object.values(VISIBILITY),
  CONFLICT.reload,
  CONFLICT.loadTheirs,
  CONFLICT.saveMine,
  SPEC_LIST.label,
  SPEC_LIST.value,
  SPEC_LIST.add,
  SPEC_LIST.max,
  ACTIVATION.heading,
  ACTIVATION.checklist,
  ACTIVATION.activate,
  ACTIVATION.deactivate,
  ACTIVATION.blocker,
  ACTIVATION.variantMet,
  ACTIVATION.variantNotMet,
  ACTIVATION.goToVariants,
  ACTIVATION.imageMet,
  ACTIVATION.imageNotMet,
  ACTIVATION.addImage,
  ACTIVATION.stockMet,
  ACTIVATION.stockNotMet,
  ACTIVATION.activateBody,
  ACTIVATION.warnNoImage,
  ACTIVATION.warnCategory,
  ACTIVATION.warnNoStock,
  ACTIVATION.confirmActivate,
  ACTIVATION.deactivateBody,
  IMAGE_LIST.listLabel,
  IMAGE_LIST.main,
  IMAGE_LIST.editAlt,
  IMAGE_LIST.hide,
  AUDIT.empty,
  AUDIT.error,
  AUDIT.changedTo,
  AUDIT.productActivated,
  AUDIT.productDeactivated,
];

describe('FR-10 adminCatalogue / adminInventory copy (C17)', () => {
  it('FR-10 both namespaces exist as objects', () => {
    expect(typeof m.adminCatalogue).toBe('object');
    expect(typeof m.adminInventory).toBe('object');
  });

  it('C17 there is no messages.inventory namespace', () => {
    expect(Object.hasOwn(messages, 'inventory')).toBe(false);
  });

  it('FR-10 every leaf is a non-empty trimmed string or a formatter', () => {
    const bad = adminLeaves().filter(([, v]) => !(typeof v === 'function' || (typeof v === 'string' && v.length > 0 && v === v.trim())));
    expect(bad.map(([p]) => p)).toEqual([]);
  });

  it('FR-10 "Catalogue" and "Inventory" stay the section labels (C4)', () => {
    expect(messages.admin.sections.catalogue).toBe('Catalogue');
    expect(messages.admin.sections.inventory).toBe('Inventory');
  });

  it.each([...SECTION_COPY])('Part B §0/§13 "%s" exists in adminCatalogue / adminInventory', (s) => {
    expect(adminStrings().has(s)).toBe(true);
  });

  it.each([...new Set(COMPONENT_STATIC)])('Part B §2–§9 "%s" exists in adminCatalogue / adminInventory', (s) => {
    expect(adminStrings().has(s)).toBe(true);
  });
});
