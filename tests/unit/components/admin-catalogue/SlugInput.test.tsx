// 03a step 16 — SlugInput (spec Part B §2, §4, §12; AC-2/AC-6 slug rule ^[a-z0-9]+(-[a-z0-9]+)*$ ≤ 80; AC-7 warning).
// Contract ('@/components/admin/catalogue/slug-input'), a client component:
//   export function SlugInput(props: { label: string; pathPrefix: string; name?: string; defaultValue?: string;
//     source?: string; showLiveWarning?: boolean; error?: string })
//   - text input labelled `label`, name defaults to "slug";
//   - while the user has not edited it and defaultValue is empty, its value follows slugify(source): lower-case
//     ASCII letters and digits, every other run of characters → one "-", no leading/trailing "-", max 80 chars;
//   - once the user types in it (or a defaultValue was given, i.e. an edit form), `source` no longer changes it;
//   - what the user types is lower-cased (spaces become "-");
//   - helper "Used in the web address: {pathPrefix}{current value}" linked by aria-describedby;
//   - showLiveWarning (active product) adds "Changing this breaks links people have shared." to the description;
//   - error → aria-invalid="true" and the error text in aria-describedby.
import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { SLUG } from '../../../fixtures/admin-catalogue-copy';
import { loadExport } from '../../../fixtures/load-component';

type Props = { label: string; pathPrefix: string; name?: string; defaultValue?: string; source?: string; showLiveWarning?: boolean; error?: string };
let SlugInput: ComponentType<Props>;
beforeAll(async () => {
  SlugInput = await loadExport<ComponentType<Props>>('@/components/admin/catalogue/slug-input', 'SlugInput');
});

const LABEL = 'Web address name';
const input = () => screen.getByLabelText(LABEL) as HTMLInputElement;
const described = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');

describe('Part B §2 SlugInput', () => {
  it('AC-6 name "slug"; empty with no source', () => {
    render(<SlugInput label={LABEL} pathPrefix="/products/" />);
    expect(input().name).toBe('slug');
    expect(input().value).toBe('');
  });

  it.each([
    ['Brass Kuthu Vilakku', 'brass-kuthu-vilakku'],
    ['Clay Agal Diya (Set of 12)', 'clay-agal-diya-set-of-12'],
    ['  Pooja & Gifts!! ', 'pooja-gifts'],
    ['Kumkum (100 g)', 'kumkum-100-g'],
    ['குங்குமம் Kumkum', 'kumkum'],
  ])('AC-6 prefilled from the name: "%s" → "%s"', (source, slug) => {
    render(<SlugInput label={LABEL} pathPrefix="/products/" source={source} />);
    expect(input().value).toBe(slug);
    expect(input().value).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('AC-6 at most 80 characters', () => {
    render(<SlugInput label={LABEL} pathPrefix="/products/" source={'a'.repeat(50) + ' ' + 'b'.repeat(50)} />);
    expect(input().value.length).toBeLessThanOrEqual(80);
    expect(input().value).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('Part B §2 follows the name until the user edits the slug, then stops', () => {
    const { rerender } = render(<SlugInput label={LABEL} pathPrefix="/products/" source="Brass Diya" />);
    expect(input().value).toBe('brass-diya');
    rerender(<SlugInput label={LABEL} pathPrefix="/products/" source="Brass Diya Small" />);
    expect(input().value).toBe('brass-diya-small');
    fireEvent.change(input(), { target: { value: 'My Diya' } });
    expect(input().value).toBe('my-diya');
    rerender(<SlugInput label={LABEL} pathPrefix="/products/" source="Something Else" />);
    expect(input().value).toBe('my-diya');
  });

  it('AC-7 an edit form (defaultValue) is never overwritten by the name', () => {
    const { rerender } = render(<SlugInput label={LABEL} pathPrefix="/products/" defaultValue="brass-diya" source="Brass Diya" />);
    rerender(<SlugInput label={LABEL} pathPrefix="/products/" defaultValue="brass-diya" source="Brass Diya Large" />);
    expect(input().value).toBe('brass-diya');
  });

  it('Part B §2 / §12 helper shows the web address with the given prefix', () => {
    const { unmount } = render(<SlugInput label={LABEL} pathPrefix="/products/" source="Brass Diya" />);
    expect(described(input())).toContain(SLUG.helper('/products/', 'brass-diya'));
    unmount();
    render(<SlugInput label={LABEL} pathPrefix="/shop/" defaultValue="lamps-diyas" />);
    expect(described(input())).toContain(SLUG.helper('/shop/', 'lamps-diyas'));
  });

  it('AC-7 showLiveWarning adds the broken-links warning; absent otherwise', () => {
    const { rerender } = render(<SlugInput label={LABEL} pathPrefix="/products/" defaultValue="brass-diya" />);
    expect(described(input())).not.toContain(SLUG.liveWarning);
    rerender(<SlugInput label={LABEL} pathPrefix="/products/" defaultValue="brass-diya" showLiveWarning />);
    expect(described(input())).toContain(SLUG.liveWarning);
  });

  it('A11Y-5 error → aria-invalid and described', () => {
    render(<SlugInput label={LABEL} pathPrefix="/products/" defaultValue="taken" error="Another product already uses this web address." />);
    expect(input()).toHaveAttribute('aria-invalid', 'true');
    expect(described(input())).toContain('Another product already uses this web address.');
  });
});
