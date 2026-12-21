// DTO builders for the 02 catalogue component tests (plan step 12). Tester-owned, invented data only.
// Shapes follow src/lib/validation/catalogue.ts (spec Part A §5.2); declared here as local types so a DTO
// rename shows up as a type error in the tests, not as a silently matching fixture.
// Image URLs are the committed local placeholders (FR-9 `fixtures/<name>.svg` → `/catalogue-placeholders/…`).
import type {
  CategoryDto,
  ImageDto,
  ListMeta,
  ProductCardDto,
  ProductDetailDto,
  VariantDto,
} from '@/lib/validation/catalogue';

let seq = 0;
const id = (prefix: string) => `00000000-0000-4000-8000-${prefix}${String(++seq).padStart(12 - prefix.length, '0')}`;

export function image(name: string, alt: string): ImageDto {
  return { url: `/catalogue-placeholders/${name}.svg`, alt, width: 800, height: 800 };
}

export function card(overrides: Partial<ProductCardDto> = {}): ProductCardDto {
  return {
    id: id('c'),
    slug: 'brass-kuthu-vilakku',
    name: 'Brass Kuthu Vilakku',
    nameTa: 'பித்தளை குத்து விளக்கு',
    category: { slug: 'brass-lamps', name: 'Brass Lamps' },
    pricePaise: 89900,
    mrpPaise: 99900,
    discountPercent: 10,
    variantCount: 3,
    stockStatus: 'in_stock',
    image: image('lamp', 'Brass kuthu vilakku with five wicks'),
    ...overrides,
  };
}

export function variant(overrides: Partial<VariantDto> = {}): VariantDto {
  return {
    id: id('b'),
    sku: 'LMP-KUTHU-6IN',
    label: '6 inch',
    labelTa: null,
    pricePaise: 89900,
    mrpPaise: 99900,
    discountPercent: 10,
    weightGrams: null,
    stockStatus: 'in_stock',
    ...overrides,
  };
}

/** Three variants, different prices, the middle one out of stock (A11Y-7 / C7 shape). */
export function lampVariants(): VariantDto[] {
  return [
    variant({ sku: 'LMP-KUTHU-6IN', label: '6 inch', pricePaise: 89900, mrpPaise: 99900, discountPercent: 10, stockStatus: 'in_stock' }),
    variant({ sku: 'LMP-KUTHU-9IN', label: '9 inch', pricePaise: 129900, mrpPaise: 149900, discountPercent: 13, stockStatus: 'out_of_stock' }),
    variant({ sku: 'LMP-KUTHU-12IN', label: '12 inch', pricePaise: 179900, mrpPaise: 219900, discountPercent: 18, stockStatus: 'low_stock' }),
  ];
}

export function detail(overrides: Partial<ProductDetailDto> = {}): ProductDetailDto {
  const variants = overrides.variants ?? lampVariants();
  return {
    id: id('d'),
    slug: 'brass-kuthu-vilakku',
    name: 'Brass Kuthu Vilakku',
    nameTa: 'பித்தளை குத்து விளக்கு',
    description: 'A traditional brass lamp for the home shrine.',
    specifications: [
      { label: 'Material', value: 'Brass' },
      { label: 'Height', value: '12 inch' },
      { label: 'Weight', value: 'Approx. 1.2 kg' },
    ],
    breadcrumb: [
      { slug: 'lamps-diyas', name: 'Lamps & Diyas' },
      { slug: 'brass-lamps', name: 'Brass Lamps' },
    ],
    images: [
      image('lamp', 'Brass kuthu vilakku, front view'),
      image('lamp-top', 'Top of the lamp with five wick holders'),
      image('lamp-base', 'Round base of the lamp'),
    ],
    variants,
    defaultVariantId: variants[0].id,
    ...overrides,
  };
}

export function category(overrides: Partial<CategoryDto> = {}): CategoryDto {
  return {
    id: id('a'),
    slug: 'lamps-diyas',
    name: 'Lamps & Diyas',
    nameTa: null,
    imageUrl: '/catalogue-placeholders/diya.svg',
    productCount: 5,
    children: [],
    ...overrides,
  };
}

export function facets(overrides: Partial<ListMeta['facets']> = {}): ListMeta['facets'] {
  return {
    categories: [
      { slug: 'lamps-diyas', name: 'Lamps & Diyas', parentSlug: null, count: 5 },
      { slug: 'brass-lamps', name: 'Brass Lamps', parentSlug: 'lamps-diyas', count: 2 },
      { slug: 'pooja-samagri', name: 'Pooja Samagri', parentSlug: null, count: 26 },
    ],
    price: { minPaise: 2000, maxPaise: 500000 },
    ...overrides,
  };
}

/** Text that must never appear on a storefront component (A11Y-17, spec Part B §0). */
export const OUT_OF_SCOPE = {
  names: [/add to cart/i, /wishlist/i, /\bcart\b/i],
  text: [/review/i, /rating/i, /ships in/i],
} as const;
