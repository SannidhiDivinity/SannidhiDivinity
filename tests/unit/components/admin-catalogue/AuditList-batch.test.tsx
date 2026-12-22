// 03b step 23 — AuditList batch line (spec Part B §9 "Product history"; Part A AC-23, D7; plan step 23).
// Contract ('@/components/admin/catalogue/audit-list', builder; 03a AuditList.test.tsx stays unchanged and green):
//   - An entry whose `batchId` is a non-empty string shows ONE extra line inside its <li>, directly after the
//     first line (time + actor) and before the change lines: the text of
//     messages.adminCatalogue.history.batchLine(ref) = "Bulk price update · ref {ref}", where ref = the FIRST 8
//     characters of the batch id, rendered in monospace (inside a <code> element or an element with class
//     `font-mono`), the line in ink-600 (class `text-ink-600`). The full batch id is not shown.
//   - Entries without `batchId` (key absent, as in the 03a fixtures) or with `batchId: null` render exactly as in
//     03a (same DOM, no "Bulk price update" text).
//   - Entries from one batch are not grouped: each entry has its own line.
// Expected red before step 23: no batch line is rendered.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuditList } from "@/components/admin/catalogue/audit-list";
import type { HistoryEntry } from "@/server/services/admin-catalogue";
import { BATCH_LINE } from "../../../fixtures/admin-stock-copy";

type BatchEntry = HistoryEntry & { batchId?: string | null };

const BATCH = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const REF = "7c9e6679";
const BASE: HistoryEntry = {
  id: "b1",
  createdAt: "2026-12-22T10:35:00+00:00",
  action: "product_variant.updated",
  entityType: "product_variants",
  actor: "e2e-store-admin@sannidhi.test",
  sku: "E2E-BATCH-1",
  changes: [{ field: "price", old: "₹100", new: "₹110" }],
};
const withBatch = (over: Partial<BatchEntry> = {}): BatchEntry => ({
  ...BASE,
  batchId: BATCH,
  ...over,
});

const norm = (s: string | null | undefined) =>
  (s ?? "").replace(/\s+/g, " ").trim();
function entryItems(container: HTMLElement): HTMLElement[] {
  const ol = container.querySelector("ol");
  expect(ol).not.toBeNull();
  return [...(ol as HTMLOListElement).children].filter(
    (c): c is HTMLElement => c.tagName === "LI",
  );
}
/** The smallest element inside `root` whose normalised text is exactly `text`. */
function exactTextElement(root: HTMLElement, text: string): HTMLElement | null {
  const all = [...root.querySelectorAll<HTMLElement>("*")].filter(
    (el) => norm(el.textContent) === text,
  );
  return (
    all.find(
      (el) => ![...el.children].some((c) => norm(c.textContent) === text),
    ) ?? null
  );
}

describe("Part B §9 / AC-23 AuditList batch line", () => {
  it('AC-23 a batch entry shows "Bulk price update · ref {first 8}" once', () => {
    const { container } = render(<AuditList entries={[withBatch()]} />);
    const [item] = entryItems(container) as [HTMLElement];
    expect(norm(item.textContent)).toContain(BATCH_LINE(REF));
    expect(norm(item.textContent).split("Bulk price update").length - 1).toBe(
      1,
    );
    expect(norm(item.textContent)).not.toContain(BATCH);
  });

  it("Part B §9 the ref is monospace (<code> or .font-mono) holding exactly the first 8 characters", () => {
    const { container } = render(<AuditList entries={[withBatch()]} />);
    const [item] = entryItems(container) as [HTMLElement];
    const mono = [
      ...item.querySelectorAll<HTMLElement>("code, .font-mono"),
    ].filter((el) => norm(el.textContent) === REF);
    expect(mono).toHaveLength(1);
  });

  it("Part B §9 the line is the second line: after time + actor, before the change lines; ink-600", () => {
    const { container } = render(<AuditList entries={[withBatch()]} />);
    const [item] = entryItems(container) as [HTMLElement];
    const line = exactTextElement(item, BATCH_LINE(REF));
    expect(line, "one element holds exactly the batch line").not.toBeNull();
    const time = item.querySelector("time") as HTMLElement;
    const changes = item.querySelector("ul") as HTMLElement;
    expect(
      time.compareDocumentPosition(line as HTMLElement) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      (line as HTMLElement).compareDocumentPosition(changes) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(changes.contains(line)).toBe(false);
    expect(time.parentElement?.contains(line)).toBe(false);
    expect((line as HTMLElement).closest(".text-ink-600")).not.toBeNull();
  });

  it("AC-23 entries are not grouped: two entries of one batch each show their own line", () => {
    const { container } = render(
      <AuditList
        entries={[
          withBatch({ id: "b1" }),
          withBatch({ id: "b2", sku: "E2E-BATCH-2" }),
        ]}
      />,
    );
    const items = entryItems(container);
    expect(items).toHaveLength(2);
    for (const item of items)
      expect(norm(item.textContent)).toContain(BATCH_LINE(REF));
  });

  it("AC-23 a short ref uses the first 8 characters of whatever id is given", () => {
    const other = "0b1c2d3e-4f50-4617-8899-aabbccddeeff";
    const { container } = render(
      <AuditList entries={[withBatch({ batchId: other })]} />,
    );
    expect(norm(container.textContent)).toContain(BATCH_LINE("0b1c2d3e"));
  });

  it("AC-23 no line for entries without a batch (key absent, or null); mixed lists mark only batch entries", () => {
    const { container } = render(
      <AuditList
        entries={[
          withBatch({ id: "b1" }),
          { ...BASE, id: "n1" },
          withBatch({ id: "n2", batchId: null }),
        ]}
      />,
    );
    const items = entryItems(container);
    expect(norm(items[0]?.textContent)).toContain(BATCH_LINE(REF));
    expect(norm(items[1]?.textContent)).not.toContain("Bulk price update");
    expect(norm(items[2]?.textContent)).not.toContain("Bulk price update");
  });

  it("03a unchanged: an entry with batchId null renders the same DOM as the 03a entry without the key", () => {
    const a = render(<AuditList entries={[{ ...BASE }]} />).container;
    const b = render(
      <AuditList entries={[withBatch({ batchId: null })]} />,
    ).container;
    expect(b.isEqualNode(a)).toBe(true);
  });
});
