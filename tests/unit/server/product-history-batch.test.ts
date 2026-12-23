// 03b step 23 — product History entries carry the bulk batch reference (spec Part A AC-23, D7; Part B §9 "Product
// history"; plan step 23). Fake: tests/fixtures/fake-admin-db.ts (PostgREST + RLS, as the 03a service tests).
//
// Contract ('@/server/services/admin-catalogue', builder):
//   HistoryEntry gains `batchId` = `details.batch_id` when it is a uuid string (lower-case 8-4-4-4-12 hex, the
//   form `bulk_price_apply` writes), else null. Every entry returned by productHistory / categoryHistory carries the
//   key (null for single edits, activation, creation, products and categories). Nothing else in the mapping
//   changes: the batch entry's change lines, actor and SKU are exactly those of a single edit (03a AC-14), and the
//   batch id comes from the audit row itself (no extra read: only `audit_log` and `profiles` are queried).
//   Typing: declare it as `batchId?: string | null` (optional) so the approved 03a AuditList.test.tsx, whose entry
//   literals have no batchId, keeps typechecking unchanged; the service always sets it (string or null).
// Expected red before step 23: every `batchId` assertion (the key is missing: undefined).
import { describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/supabase/server";
import {
  audit,
  category,
  createFakeAdminDb,
  product,
  profileRow,
  variant,
  type Caller,
  type Row,
  type Tables,
} from "../../fixtures/fake-admin-db";

vi.mock("server-only", () => ({}));

const svc = await import("@/server/services/admin-catalogue");

type Change = { field: string; old: unknown; new: unknown };
type Entry = {
  id: string;
  action: string;
  entityType: string;
  actor: string;
  sku: string | null;
  changes: Change[];
  batchId?: string | null;
};
type HistoryApi = {
  productHistory(
    db: Db,
    productId: string,
    page: number,
  ): Promise<{ items: Entry[]; total: number }>;
  categoryHistory(db: Db, categoryId: string, limit?: number): Promise<Entry[]>;
};
const h = svc as unknown as HistoryApi;

const SA = "10000000-0000-4000-8000-000000000001";
const SA_EMAIL = "e2e-store-admin@sannidhi.test";
const AS_SA: Caller = { userId: SA, roles: ["store_admin"] };
const BATCH = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const BATCH2 = "0b1c2d3e-4f50-4617-8899-aabbccddeeff";

function setup(seed: Partial<Tables>) {
  const fake = createFakeAdminDb(
    { ...seed, profiles: [profileRow(SA, SA_EMAIL)] },
    { caller: AS_SA },
  );
  return { fake, db: fake.client as unknown as Db };
}

function scene() {
  const c = category({ slug: "garlands" });
  const p = product(String(c.id), { slug: "jasmine" });
  const v = variant(String(p.id), { sku: "E2E-BATCH-1" });
  const vDetails = (extra: Row = {}): Row => ({
    changes: { price_paise: { old: 10_000, new: 11_000 } },
    source: "app",
    sku: "E2E-BATCH-1",
    product_id: p.id,
    ...extra,
  });
  const priceEntry = (extra: Row = {}) =>
    audit({
      actor_id: SA,
      action: "product_variant.updated",
      entity_type: "product_variants",
      entity_id: v.id,
      details: vDetails(extra),
    });
  return { c, p, v, priceEntry };
}

const RULE = { mode: "percent", value: 1000, apply_to_mrp: false };

describe("AC-23 / Part B §9 productHistory maps details.batch_id to HistoryEntry.batchId", () => {
  it("AC-23 a batch entry carries its batch id; its lines, SKU and actor are those of a single edit", async () => {
    const t = scene();
    const batch = t.priceEntry({ batch_id: BATCH, batch_rule: RULE });
    const single = t.priceEntry();
    const { db } = setup({
      categories: [t.c],
      products: [t.p],
      product_variants: [t.v],
      audit_log: [batch, single],
    });
    const { items } = await h.productHistory(db, String(t.p.id), 1);
    const byId = new Map(items.map((e) => [e.id, e]));
    const b = byId.get(String(batch.id));
    const s = byId.get(String(single.id));
    expect(b).toHaveProperty("batchId", BATCH);
    expect(s).toHaveProperty("batchId", null);
    // the rest of the mapping is unchanged (03a AC-14): same lines, SKU and actor as the single edit
    expect(b?.changes).toEqual([{ field: "price", old: "₹100", new: "₹110" }]);
    expect(b?.changes).toEqual(s?.changes);
    expect(b).toMatchObject({
      action: "product_variant.updated",
      entityType: "product_variants",
      sku: "E2E-BATCH-1",
      actor: SA_EMAIL,
    });
  });

  it("AC-23 entries of different batches keep their own ids (entries are not grouped)", async () => {
    const t = scene();
    const a = t.priceEntry({ batch_id: BATCH, batch_rule: RULE });
    const b = t.priceEntry({
      batch_id: BATCH2,
      batch_rule: { mode: "amount", value: 500, apply_to_mrp: true },
    });
    const { db } = setup({
      categories: [t.c],
      products: [t.p],
      product_variants: [t.v],
      audit_log: [a, b],
    });
    const { items } = await h.productHistory(db, String(t.p.id), 1);
    expect(items.map((e) => [e.id, e.batchId])).toEqual([
      [b.id, BATCH2],
      [a.id, BATCH],
    ]);
  });

  const NOT_UUIDS: [string, unknown][] = [
    ["empty string", ""],
    ["plain text", "batch-1"],
    ["markup", "<b>7c9e6679</b>"],
    ["uuid with trailing text", `${BATCH} x`],
    ["uuid without dashes", BATCH.replace(/-/g, "")],
    ["a number", 12345678],
    ["an object", { id: BATCH }],
    ["an array", [BATCH]],
    ["null", null],
    ["a boolean", true],
  ];
  for (const [name, value] of NOT_UUIDS) {
    it(`AC-23 a batch_id that is not a uuid (${name}) is dropped: batchId null, the entry still listed`, async () => {
      const t = scene();
      const e = t.priceEntry({ batch_id: value, batch_rule: RULE });
      const { db } = setup({
        categories: [t.c],
        products: [t.p],
        product_variants: [t.v],
        audit_log: [e],
      });
      const { items } = await h.productHistory(db, String(t.p.id), 1);
      expect(items).toHaveLength(1);
      expect(items[0]).toHaveProperty("batchId", null);
      expect(items[0]?.changes).toEqual([
        { field: "price", old: "₹100", new: "₹110" },
      ]);
    });
  }

  it("AC-23 non-batch entries (creation, activation, product toggle) all carry batchId null", async () => {
    const t = scene();
    const created = audit({
      actor_id: SA,
      action: "product_variant.created",
      entity_type: "product_variants",
      entity_id: t.v.id,
      details: {
        changes: {
          price_paise: { old: null, new: 10_000 },
          is_active: { old: null, new: false },
        },
        source: "app",
        sku: "E2E-BATCH-1",
        product_id: t.p.id,
      },
    });
    const activated = audit({
      actor_id: SA,
      action: "product_variant.updated",
      entity_type: "product_variants",
      entity_id: t.v.id,
      details: {
        changes: { is_active: { old: false, new: true } },
        source: "app",
        sku: "E2E-BATCH-1",
        product_id: t.p.id,
      },
    });
    const toggled = audit({
      actor_id: SA,
      action: "product.activated",
      entity_type: "products",
      entity_id: t.p.id,
      details: {
        changes: { is_active: { old: false, new: true } },
        source: "app",
        slug: "jasmine",
      },
    });
    const system = audit({
      actor_id: null,
      action: "product_variant.updated",
      entity_type: "product_variants",
      entity_id: t.v.id,
      details: {
        changes: { price_paise: { old: 11_000, new: 12_000 } },
        source: "database",
        sku: "E2E-BATCH-1",
        product_id: t.p.id,
      },
    });
    const { db } = setup({
      categories: [t.c],
      products: [t.p],
      product_variants: [t.v],
      audit_log: [created, activated, toggled, system],
    });
    const { items } = await h.productHistory(db, String(t.p.id), 1);
    expect(items).toHaveLength(4);
    for (const e of items) expect(e, e.action).toHaveProperty("batchId", null);
  });

  it("AC-23 categoryHistory entries carry batchId null too (same mapping)", async () => {
    const t = scene();
    const e = audit({
      actor_id: SA,
      action: "category.activated",
      entity_type: "categories",
      entity_id: t.c.id,
      details: {
        changes: { is_active: { old: false, new: true } },
        source: "app",
        slug: "garlands",
      },
    });
    const { db } = setup({ categories: [t.c], audit_log: [e] });
    const items = await h.categoryHistory(db, String(t.c.id));
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveProperty("batchId", null);
  });

  it("AC-23 the batch id needs no extra read: only audit_log and profiles are queried, nothing is written", async () => {
    const t = scene();
    const batch = t.priceEntry({ batch_id: BATCH, batch_rule: RULE });
    const { fake, db } = setup({
      categories: [t.c],
      products: [t.p],
      product_variants: [t.v],
      audit_log: [batch],
    });
    const { items } = await h.productHistory(db, String(t.p.id), 1);
    expect(items[0]).toHaveProperty("batchId", BATCH);
    expect([...new Set(fake.calls.map((c) => c.table))].sort()).toEqual([
      "audit_log",
      "profiles",
    ]);
    expect(fake.writes()).toEqual([]);
  });
});
