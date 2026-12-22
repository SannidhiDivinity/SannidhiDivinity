// 03b step 23 — 03a screen touch-ups, rendered server pages (spec Part B §9 "Variants list" and "Receive page", §3
// row-link layout, §1 "Back links and from" and "Variant stock nav"; Part A AC-37, FR-10; plan P6, step 23).
// The pages run for real; the session, the two service reads and three leaf components are mocked (the 03a
// VariantToggle and ProductPageHeader, and ReceiveForm, whose props are pinned through a stub). The e2e side is in
// e2e/admin/inventory-adjust.spec.ts ("step 23" describe).
//
// Contract (builder):
//   Variants list '@/app/admin/catalogue/products/[id]/variants/page' (SA and IO alike):
//     - every variant row (`tbody > tr`) holds, besides the unchanged 03a "Receive stock for {SKU}" link
//       (href /admin/inventory/variants/<id>/receive?from=product), a link named exactly "Adjust stock for {SKU}"
//       → /admin/inventory/variants/<id>/adjust?from=product and one named exactly "Stock history for {SKU}"
//       → /admin/inventory/variants/<id>/history?from=product (inactive variants too). Exactly one
//       /^Receive stock for / link per variant (AC-37: the new names never match it).
//     - SA: the 03a "Edit {SKU}" link and the activation toggle come BEFORE the three stock links in the row
//       (Part B §9 "SA's Edit and Activate stay above them"); IO: no edit link, no toggle, the three stock links.
//     - Part B §3 stacking (mobile Receive full width on its own line, then Adjust + History side by side; a row on
//       desktop) is checked on screen by the e2e layout case; the shared StockRowLinks already does it.
//   Receive page '@/app/admin/inventory/variants/[variantId]/receive/page' (P6):
//     - h1 "Receive stock" (03a, unchanged) and generateMetadata title unchanged: "Receive stock · Admin".
//     - the variant stock nav <nav aria-label="Stock actions for {SKU}"> with Receive (aria-current="page") ·
//       Adjust · History, hrefs carrying `from` (none for inventory), after the header and before the form.
//     - back link per `from` (P6 backLink): inventory (default, and any invalid value) → "Inventory"
//       /admin/inventory; low-stock → "Low stock" /admin/inventory/low-stock; product → "{product name}"
//       /admin/catalogue/products/<productId>/variants (03a).
//     - ReceiveForm props: receiveHref = the receive page with the same `from` (03a: ?from=product kept);
//       productHref = the product's variants list (03a, unchanged); other props as 03a.
// Expected red before step 23: variants list has no adjust/history links and the toggle sits after Receive; the
// receive page has no stock nav and no low-stock back link.
import { render, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/lib/i18n/messages/en";
import { LINKS, STOCK_NAV } from "../../fixtures/admin-stock-copy";

const state = vi.hoisted(() => ({
  roles: ["store_admin"] as string[],
  detail: null as unknown,
  variant: null as unknown,
  receiveProps: [] as Record<string, unknown>[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => {
  const thrower = (digest: string) =>
    vi.fn(() => {
      throw Object.assign(new Error(digest), { digest });
    });
  return {
    redirect: thrower("NEXT_REDIRECT"),
    permanentRedirect: thrower("NEXT_REDIRECT"),
    forbidden: thrower("NEXT_HTTP_ERROR_FALLBACK;403"),
    notFound: thrower("NEXT_HTTP_ERROR_FALLBACK;404"),
    unauthorized: thrower("NEXT_HTTP_ERROR_FALLBACK;401"),
    usePathname: () => "/admin",
    useRouter: () => ({
      push: vi.fn(),
      replace: vi.fn(),
      refresh: vi.fn(),
      back: vi.fn(),
      prefetch: vi.fn(),
    }),
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("@/server/auth/session", () => {
  const ctx = () => ({
    supabase: {},
    user: {
      id: "10000000-0000-4000-8000-000000000001",
      email: "e2e-store-admin@sannidhi.test",
    },
    roles: [...state.roles],
  });
  return {
    requireRole: vi.fn(async () => ctx()),
    requirePageAction: vi.fn(async () => ctx()),
    staffViewer: vi.fn(async () => ctx()),
    staffContext: vi.fn(async () => ctx()),
  };
});
vi.mock("@/server/services/admin-catalogue", () => ({
  getProductAdmin: vi.fn(async () => state.detail),
  listCategoryTreeAdmin: vi.fn(async () => []),
}));
vi.mock("@/server/services/stock", () => ({
  getVariantForReceive: vi.fn(async () => state.variant),
  getVariantForStock: vi.fn(async () => state.variant),
}));
vi.mock("@/components/admin/catalogue/product-page-header", () => ({
  ProductPageHeader: ({
    detail,
  }: {
    detail: { product: { name: string } };
  }) => <h1>{detail.product.name}</h1>,
}));
vi.mock("@/components/admin/catalogue/variant-toggle", () => ({
  VariantToggle: ({ sku, isActive }: { sku: string; isActive: boolean }) => (
    <button type="button" data-testid="variant-toggle">
      {isActive ? `Deactivate ${sku}` : `Activate ${sku}`}
    </button>
  ),
}));
vi.mock("@/components/admin/inventory/receive-form", () => ({
  ReceiveForm: (props: Record<string, unknown>) => {
    state.receiveProps.push(props);
    return <form data-testid="receive-form" aria-label="receive form stub" />;
  },
}));

const PID = "30000000-0000-4000-8000-000000000023";
const V1 = "40000000-0000-4000-8000-000000000231";
const V2 = "40000000-0000-4000-8000-000000000232";
const PRODUCT = "Test Jasmine Garland";

function variantDetail(
  id: string,
  sku: string,
  sortOrder: number,
  isActive: boolean,
) {
  return {
    id,
    productId: PID,
    sku,
    label: `Label ${sku}`,
    labelTa: null,
    pricePaise: 10_000,
    mrpPaise: 12_000,
    weightGrams: null,
    lowStockThreshold: 5,
    sortOrder,
    isActive,
    updatedAt: "2026-12-22T10:00:00.000000+00:00",
    onHand: 8,
    reserved: 1,
    available: 7,
    hasStockHistory: true,
    isLastActiveVariant: false,
  };
}
const DETAIL = {
  product: {
    id: PID,
    categoryId: "20000000-0000-4000-8000-000000000001",
    slug: "jasmine",
    name: PRODUCT,
    nameTa: null,
    description: null,
    specifications: [],
    sortOrder: 0,
    isActive: true,
    updatedAt: "2026-12-22T10:00:00.000000+00:00",
  },
  category: {
    id: "20000000-0000-4000-8000-000000000001",
    name: "Garlands",
    isActive: true,
    parent: null,
  },
  variants: [
    variantDetail(V1, "TST-23-A", 1, true),
    variantDetail(V2, "TST-23-B", 2, false),
  ],
  images: [],
  readiness: {
    activeVariantCount: 1,
    activeImageCount: 0,
    categoryActive: true,
    parentActive: true,
    availableUnits: 7,
  },
  visibility: "live",
};
const RECEIVE_VARIANT = {
  variantId: V1,
  sku: "TST-23-A",
  label: "Label TST-23-A",
  labelTa: null,
  variantIsActive: true,
  productId: PID,
  productName: PRODUCT,
  productNameTa: null,
  productIsActive: true,
  onHand: 8,
  reserved: 1,
  lowStockThreshold: 5,
};

type PageFn = (props: {
  params: Promise<Record<string, string>>;
  searchParams?: Promise<Record<string, string | undefined>>;
}) => Promise<ReactNode>;
type MetaFn = (props: {
  params: Promise<Record<string, string>>;
  searchParams?: Promise<Record<string, string | undefined>>;
}) => Promise<{ title?: unknown }>;

async function renderPage(
  module: string,
  params: Record<string, string>,
  search: Record<string, string> = {},
) {
  const mod = (await import(/* @vite-ignore */ module)) as {
    default: PageFn;
    generateMetadata?: MetaFn;
  };
  const tree = await mod.default({
    params: Promise.resolve(params),
    searchParams: Promise.resolve(search),
  });
  return { ...render(tree as ReactElement), mod };
}

const stockHref = (
  id: string,
  page: "receive" | "adjust" | "history",
  from?: "low-stock" | "product",
) => `/admin/inventory/variants/${id}/${page}${from ? `?from=${from}` : ""}`;

beforeEach(() => {
  state.roles = ["store_admin"];
  state.detail = structuredClone(DETAIL);
  state.variant = { ...RECEIVE_VARIANT };
  state.receiveProps = [];
});

// ------------------------------------------------------------------------------------------- variants list
const VARIANTS_PAGE = "@/app/admin/catalogue/products/[id]/variants/page";

describe('Part B §9 variants list: "Adjust stock for {SKU}" and "Stock history for {SKU}" next to Receive (from=product)', () => {
  for (const role of ["store_admin", "inventory_operator"] as const) {
    it(`Part B §9 / AC-37 ${role}: each row has the three stock links with from=product; one /^Receive stock for / per variant`, async () => {
      state.roles = [role];
      const { container } = await renderPage(VARIANTS_PAGE, { id: PID });
      const rows = [...container.querySelectorAll<HTMLElement>("tbody > tr")];
      expect(rows).toHaveLength(2);
      for (const [i, v] of DETAIL.variants.entries()) {
        const row = within(rows[i] as HTMLElement);
        expect(
          row.getByRole("link", { name: LINKS.receiveName(v.sku) }),
        ).toHaveAttribute("href", stockHref(v.id, "receive", "product"));
        expect(
          row.getByRole("link", { name: LINKS.adjustName(v.sku) }),
        ).toHaveAttribute("href", stockHref(v.id, "adjust", "product"));
        expect(
          row.getByRole("link", { name: LINKS.historyName(v.sku) }),
        ).toHaveAttribute("href", stockHref(v.id, "history", "product"));
      }
      const all = within(container);
      expect(
        all.getAllByRole("link", { name: /^Receive stock for / }),
      ).toHaveLength(2);
      expect(
        all.getAllByRole("link", { name: /^Adjust stock for / }),
      ).toHaveLength(2);
      expect(
        all.getAllByRole("link", { name: /^Stock history for / }),
      ).toHaveLength(2);
    });
  }

  it('Part B §9 store_admin: "Edit {SKU}" and the activation toggle stay above (before) the stock links', async () => {
    const { container } = await renderPage(VARIANTS_PAGE, { id: PID });
    const rows = [...container.querySelectorAll<HTMLElement>("tbody > tr")];
    for (const [i, v] of DETAIL.variants.entries()) {
      const row = within(rows[i] as HTMLElement);
      const edit = row.getByRole("link", {
        name: messages.adminCatalogue.variant.editName(v.sku),
      });
      const toggle = row.getByTestId("variant-toggle");
      const stock = [
        LINKS.receiveName(v.sku),
        LINKS.adjustName(v.sku),
        LINKS.historyName(v.sku),
      ].map((n) => row.getByRole("link", { name: n }));
      for (const link of stock) {
        expect(
          edit.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
          `Edit before ${link.getAttribute("aria-label")}`,
        ).toBeTruthy();
        expect(
          toggle.compareDocumentPosition(link) &
            Node.DOCUMENT_POSITION_FOLLOWING,
          `toggle before ${link.getAttribute("aria-label")}`,
        ).toBeTruthy();
      }
      // receive → adjust → history, in that order (Part B §3)
      expect(
        stock[0]!.compareDocumentPosition(stock[1]!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        stock[1]!.compareDocumentPosition(stock[2]!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("Part B §9 inventory_operator: no edit link and no toggle, the stock links only", async () => {
    state.roles = ["inventory_operator"];
    const { container } = await renderPage(VARIANTS_PAGE, { id: PID });
    const all = within(container);
    expect(all.queryAllByRole("link", { name: /^Edit\b/ })).toHaveLength(0);
    expect(all.queryAllByTestId("variant-toggle")).toHaveLength(0);
    expect(
      all.getAllByRole("link", { name: /^Adjust stock for / }),
    ).toHaveLength(2);
  });
});

// ------------------------------------------------------------------------------------------- receive page
const RECEIVE_PAGE = "@/app/admin/inventory/variants/[variantId]/receive/page";

describe("Part B §9 receive page: variant stock nav (Receive current), back link per from (P6), 03a copy unchanged", () => {
  const CASES = [
    {
      from: undefined,
      back: {
        label: messages.admin.sections.inventory,
        href: "/admin/inventory",
      },
      navFrom: undefined,
    },
    {
      from: "bogus",
      back: {
        label: messages.admin.sections.inventory,
        href: "/admin/inventory",
      },
      navFrom: undefined,
    },
    {
      from: "low-stock",
      back: {
        label: messages.adminInventory.lowStock.h1,
        href: "/admin/inventory/low-stock",
      },
      navFrom: "low-stock",
    },
    {
      from: "product",
      back: {
        label: PRODUCT,
        href: `/admin/catalogue/products/${PID}/variants`,
      },
      navFrom: "product",
    },
  ] as const;

  for (const c of CASES) {
    it(`P6 from=${c.from ?? "(none)"}: back link "${c.back.label}", stock nav hrefs ${c.navFrom ? `?from=${c.navFrom}` : "without from"}`, async () => {
      const { container } = await renderPage(
        RECEIVE_PAGE,
        { variantId: V1 },
        c.from ? { from: c.from } : {},
      );
      const page = within(container);
      expect(page.getByRole("heading", { level: 1 })).toHaveTextContent(
        messages.adminInventory.receiveStock,
      );
      const back = page
        .getAllByRole("link")
        .filter(
          (a) =>
            (a.textContent ?? "").replace(/\s+/g, " ").includes(c.back.label) &&
            a.closest("header"),
        );
      expect(back, "one back link in the header").toHaveLength(1);
      expect(back[0]).toHaveAttribute("href", c.back.href);

      const nav = page.getByRole("navigation", {
        name: STOCK_NAV.label(RECEIVE_VARIANT.sku),
      });
      const links = within(nav).getAllByRole("link");
      expect(links.map((a) => (a.textContent ?? "").trim())).toEqual([
        STOCK_NAV.receive,
        STOCK_NAV.adjust,
        STOCK_NAV.history,
      ]);
      expect(links.map((a) => a.getAttribute("href"))).toEqual([
        stockHref(V1, "receive", c.navFrom),
        stockHref(V1, "adjust", c.navFrom),
        stockHref(V1, "history", c.navFrom),
      ]);
      expect(links[0]).toHaveAttribute("aria-current", "page");
      expect(links[1]).not.toHaveAttribute("aria-current");
      expect(links[2]).not.toHaveAttribute("aria-current");
      // the nav sits between the header and the form
      const form = page.getByTestId("receive-form");
      expect(
        nav.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        (back[0] as HTMLElement).compareDocumentPosition(nav) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      // AC-37: the nav's short names never match the 03a receive-link counters
      expect(
        page.queryAllByRole("link", { name: /^Receive stock for / }),
      ).toHaveLength(0);

      expect(state.receiveProps).toHaveLength(1);
      expect(state.receiveProps[0]).toMatchObject({
        variantId: V1,
        sku: RECEIVE_VARIANT.sku,
        label: RECEIVE_VARIANT.label,
        productName: PRODUCT,
        onHand: 8,
        receiveHref: stockHref(V1, "receive", c.navFrom),
        productHref: `/admin/catalogue/products/${PID}/variants`,
      });
      expect(String(state.receiveProps[0]?.idempotencyKey)).toMatch(
        /^[0-9a-f-]{36}$/,
      );
    });
  }

  it('03a title unchanged: generateMetadata → "Receive stock · Admin" (no SKU added)', async () => {
    const mod = (await import(/* @vite-ignore */ RECEIVE_PAGE)) as {
      generateMetadata: MetaFn;
    };
    const meta = await mod.generateMetadata({
      params: Promise.resolve({ variantId: V1 }),
      searchParams: Promise.resolve({}),
    });
    expect(meta.title).toBe(
      messages.adminCatalogue.pageTitle(messages.adminInventory.receiveStock),
    );
  });
});
