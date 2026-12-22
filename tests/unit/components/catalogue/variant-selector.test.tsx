// 02 step 12 — VariantSelector (spec Part B §2, A11Y-5, A11Y-7, A11Y-14 sizes are e2e).
// Contract: '@/components/catalogue/variant-selector' exports `VariantSelector(props)` (client component):
//   { variants: VariantDto[]; selectedId: string; onSelect(id: string): void; legend?: string }
// - A <fieldset> whose <legend> is `legend` or, by default, messages.catalogue.product.chooseOption.
// - One native radio per variant (same `name`), accessible name starting with the variant label; exactly one
//   checked (= selectedId). Arrow-key movement is the browser's native radio behaviour (checked in e2e).
// - The variant price is shown under each label when the variants' prices differ.
// - Out-of-stock variants stay selectable (not disabled) and show the text "Out of stock".
// - Choosing a radio calls onSelect(variant.id). Never a number of units; no quantity input (A11Y-17).
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VariantSelector } from '@/components/catalogue/variant-selector';
import { messages } from '@/lib/i18n/messages/en';
import { lampVariants, variant } from '../../../fixtures/catalogue-dtos';

const radioFor = (label: string) => screen.getByRole('radio', { name: new RegExp(`^${label}`) });

describe('VariantSelector', () => {
  it('A11Y-5 radios sit in a fieldset with the default legend "Choose an option"', () => {
    const vs = lampVariants();
    const { container } = render(<VariantSelector variants={vs} selectedId={vs[0].id} onSelect={vi.fn()} />);
    const fieldset = container.querySelector('fieldset');
    expect(fieldset).not.toBeNull();
    expect(fieldset!.querySelector('legend')?.textContent?.trim()).toBe(messages.catalogue.product.chooseOption);
    expect(within(fieldset as HTMLElement).getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('group', { name: messages.catalogue.product.chooseOption })).toBe(fieldset);
  });

  it('A11Y-5 uses a given legend', () => {
    const vs = lampVariants();
    render(<VariantSelector variants={vs} selectedId={vs[0].id} onSelect={vi.fn()} legend="Size" />);
    expect(screen.getByRole('group', { name: 'Size' })).toBeInTheDocument();
  });

  it('A11Y-7 one native radio per variant, sharing one name, exactly one checked', () => {
    const vs = lampVariants();
    render(<VariantSelector variants={vs} selectedId={vs[2].id} onSelect={vi.fn()} />);
    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios.every((r) => r.tagName === 'INPUT' && r.type === 'radio')).toBe(true);
    expect(new Set(radios.map((r) => r.name)).size).toBe(1);
    expect(radios.filter((r) => r.checked)).toHaveLength(1);
    expect(radioFor('12 inch')).toBeChecked();
  });

  it('A11Y-7 choosing another variant calls onSelect with its id', () => {
    const vs = lampVariants();
    const onSelect = vi.fn();
    render(<VariantSelector variants={vs} selectedId={vs[0].id} onSelect={onSelect} />);
    fireEvent.click(radioFor('12 inch'));
    expect(onSelect).toHaveBeenCalledWith(vs[2].id);
  });

  it('Part B §2 an out-of-stock variant stays selectable and says "Out of stock"', () => {
    const vs = lampVariants();
    const onSelect = vi.fn();
    render(<VariantSelector variants={vs} selectedId={vs[0].id} onSelect={onSelect} />);
    const oos = radioFor('9 inch');
    expect(oos).toBeEnabled();
    const option = oos.closest('label') ?? oos.parentElement!;
    expect(option.textContent).toContain(messages.catalogue.stock.out_of_stock);
    fireEvent.click(oos);
    expect(onSelect).toHaveBeenCalledWith(vs[1].id);
  });

  it('Part B §2 shows each price when variant prices differ', () => {
    const vs = lampVariants();
    const { container } = render(<VariantSelector variants={vs} selectedId={vs[0].id} onSelect={vi.fn()} />);
    for (const p of ['₹899', '₹1,299', '₹1,799']) expect(container.textContent).toContain(p);
  });

  it('A11Y-17 no quantity control', () => {
    const vs = [variant({ sku: 'SAM-GHEE-200ML', label: '200 ml' }), variant({ sku: 'SAM-GHEE-500ML', label: '500 ml', pricePaise: 45000, mrpPaise: 45000 })];
    render(<VariantSelector variants={vs} selectedId={vs[0].id} onSelect={vi.fn()} />);
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});
