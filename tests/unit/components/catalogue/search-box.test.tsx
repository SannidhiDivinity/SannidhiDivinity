// 02 step 12 — SearchBox (spec Part B §2, C2, A11Y-5, A11Y-13).
// Contract: '@/components/layout/search-box' exports `SearchBox({ defaultValue }: { defaultValue?: string })`.
// - <form role="search" action="/shop"> (GET; C2: no /search route), so it works without JS.
// - Input: type="search", name="q", accessible name "Search products" from a visually-hidden <label> (the
//   placeholder "Search for pooja items" is never the only label), enterkeyhint="search". No maxlength is
//   required (the server caps q at 100, C6). Prefilled with defaultValue.
// - Icon-only submit button named "Search"; its icon is aria-hidden.
// - No live suggestions (no listbox / combobox).
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SearchBox } from '@/components/layout/search-box';
import { messages } from '@/lib/i18n/messages/en';

const s = messages.catalogue.search;

describe('SearchBox', () => {
  it('C2 / A11Y-13 is a GET form with role="search" and action="/shop"', () => {
    render(<SearchBox />);
    const form = screen.getByRole('search');
    expect(form.tagName).toBe('FORM');
    expect(form).toHaveAttribute('action', '/shop');
    expect((form.getAttribute('method') ?? 'get').toLowerCase()).toBe('get');
  });

  it('A11Y-5 / A11Y-13 the field is a searchbox named "Search products", type="search", name="q"', () => {
    render(<SearchBox />);
    const input = screen.getByRole('searchbox', { name: s.label }) as HTMLInputElement;
    expect(input.type).toBe('search');
    expect(input.name).toBe('q');
    expect(input.getAttribute('enterkeyhint')).toBe('search');
    expect(input.placeholder).toBe(s.placeholder);
    expect(screen.getByLabelText(s.label)).toBe(input);
    expect(screen.getByRole('search').contains(input)).toBe(true);
  });

  it('A11Y-5 the label is a real <label>, visually hidden (placeholder is not the label)', () => {
    const { container } = render(<SearchBox />);
    const label = container.querySelector('label');
    expect(label).not.toBeNull();
    expect(label!.textContent?.trim()).toBe(s.label);
    expect(label!.className).toMatch(/\bsr-only\b/);
  });

  it('A11Y-5 the icon-only submit button is named "Search"; its icon is decorative', () => {
    render(<SearchBox />);
    const btn = screen.getByRole('button', { name: s.submit });
    expect(btn).toHaveAttribute('type', 'submit');
    for (const svg of Array.from(btn.querySelectorAll('svg'))) expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('Part B §6 prefills the current query', () => {
    render(<SearchBox defaultValue="kuthu vilaku" />);
    expect(screen.getByRole('searchbox')).toHaveValue('kuthu vilaku');
  });

  it('Part B §2 no live suggestions in 02', () => {
    render(<SearchBox />);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
