// 03b step 16 — VariantSummary, the receive page's product / label / SKU / inactive block, extracted (spec Part B §4
// layout "same block as the receive page", §5, §9 "Receive page … copy and behaviour unchanged"; AC-33; A11Y-18 Tamil
// values carry lang="ta").
// Contract ('@/components/admin/inventory/variant-summary'):
//   export function VariantSummary(props: { variant: { productName: string; productNameTa: string | null; label: string;
//     labelTa: string | null; sku: string; variantIsActive: boolean; productIsActive: boolean } })
//   (the 03a ReceiveVariant from getVariantForReceive fits; extra fields are ignored).
//   Markup is the shipped 03a receive-page block exactly (pinned below, node for node): product name (+ Tamil span
//   lang="ta"), label (+ Tamil span lang="ta"), "SKU: {SKU}", then "Variant inactive" / "Product inactive" lines.
import { render } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadExport } from '../../../fixtures/load-component';

type Variant = {
  productName: string;
  productNameTa: string | null;
  label: string;
  labelTa: string | null;
  sku: string;
  variantIsActive: boolean;
  productIsActive: boolean;
};
let VariantSummary: ComponentType<{ variant: Variant }>;
beforeAll(async () => {
  VariantSummary = await loadExport<ComponentType<{ variant: Variant }>>('@/components/admin/inventory/variant-summary', 'VariantSummary');
});

/** The 03a receive page block (src/app/admin/inventory/variants/[variantId]/receive/page.tsx as shipped in 03a). */
function block03a(v: Variant): string {
  return (
    '<div class="flex flex-col gap-1">' +
    `<p class="font-semibold text-ink-900 [overflow-wrap:anywhere]">${v.productName}` +
    (v.productNameTa ? `<span lang="ta" class="ml-2 font-normal text-ink-600">${v.productNameTa}</span>` : '') +
    '</p>' +
    `<p class="text-ink-900">${v.label}` +
    (v.labelTa ? `<span lang="ta" class="ml-2 text-ink-600">${v.labelTa}</span>` : '') +
    '</p>' +
    `<p class="font-mono text-small text-ink-600">SKU: ${v.sku}</p>` +
    (v.variantIsActive ? '' : '<p class="text-small font-semibold text-ink-600">Variant inactive</p>') +
    (v.productIsActive ? '' : '<p class="text-small font-semibold text-ink-600">Product inactive</p>') +
    '</div>'
  );
}
function nodeOf(html: string): Node {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content.firstChild!;
}

const TAMIL: Variant = {
  productName: 'E2E3B Test Garland',
  productNameTa: 'மல்லிகை மாலை',
  label: '1 m',
  labelTa: 'ஒரு மீட்டர்',
  sku: 'E2E3B-RUN-GRL',
  variantIsActive: true,
  productIsActive: true,
};
const PLAIN_INACTIVE: Variant = { ...TAMIL, productNameTa: null, labelTa: null, variantIsActive: false, productIsActive: false };

describe('Part B §4 VariantSummary (03a receive block, extracted)', () => {
  it.each([
    ['active, Tamil name and label', TAMIL],
    ['inactive variant and product, no Tamil', PLAIN_INACTIVE],
    ['inactive variant only', { ...TAMIL, variantIsActive: false }],
    ['inactive product only', { ...TAMIL, productIsActive: false }],
  ] as const)('AC-33 %s: same nodes as the 03a receive page', (_label, v) => {
    const { container } = render(<VariantSummary variant={v} />);
    expect(container.firstChild).not.toBeNull();
    expect(container.firstChild!.isEqualNode(nodeOf(block03a(v)))).toBe(true);
  });

  it('A11Y-18 Tamil product name and label carry lang="ta"', () => {
    const { container } = render(<VariantSummary variant={TAMIL} />);
    const ta = [...container.querySelectorAll('[lang="ta"]')].map((n) => n.textContent);
    expect(ta).toEqual([TAMIL.productNameTa, TAMIL.labelTa]);
  });
});
