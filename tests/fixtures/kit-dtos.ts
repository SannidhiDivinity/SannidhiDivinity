// DTO builders for the 04a storefront kit component tests (plan step 23). Tester-owned, invented data only. Shapes are
// the §5.1 public DTOs from '@/lib/validation/kits' (types only), so a DTO rename shows up as a type error here.
// Figures mirror fixture kit A (tests/fixtures/kits.ts): Basic ₹244 in stock, Standard ₹716 (items ₹795, saving ₹79)
// default + Popular, Complete ₹1,195 (items ₹1,494) out of stock. No stock number anywhere (AC-19: DTOs carry none).
import type { ImageDto } from '@/lib/validation/catalogue';
import type { KitCardDto, KitDetailDto, KitLineDto, KitTierDto, PoojaCardDto, PoojaTypeDto } from '@/lib/validation/kits';

export function kitImage(name = 'camphor'): ImageDto {
  return { url: `/catalogue-placeholders/${name}.svg`, alt: '', width: 0, height: 0 };
}

export function kitCard(overrides: Partial<KitCardDto> = {}): KitCardDto {
  return {
    slug: 'ganapathy-homam-kit',
    name: 'Ganapathy Homam Kit',
    nameTa: 'கணபதி ஹோமம் பொருட்கள்',
    image: kitImage(),
    pooja: { slug: 'ganapathy-homam', name: 'Ganapathy Homam' },
    tierCount: 3,
    pricePaise: 24400,
    priceVaries: true,
    stockStatus: 'in_stock',
    ...overrides,
  };
}

export function poojaCard(overrides: Partial<PoojaCardDto> = {}): PoojaCardDto {
  return {
    slug: 'ganapathy-homam',
    name: 'Ganapathy Homam',
    nameTa: 'கணபதி ஹோமம்',
    image: kitImage('lotus'),
    type: { slug: 'homam', name: 'Homam' },
    kitCount: 3,
    ...overrides,
  };
}

export function poojaType(overrides: Partial<PoojaTypeDto> = {}): PoojaTypeDto {
  return { slug: 'homam', name: 'Homam', nameTa: null, poojaCount: 1, ...overrides };
}

export function kitLine(overrides: Partial<KitLineDto> = {}): KitLineDto {
  return {
    productName: 'Camphor Tablets',
    productNameTa: 'கற்பூரம்',
    productSlug: 'camphor-tablets',
    variantLabel: '10 g',
    variantLabelTa: null,
    sku: 'SAM-CAMPHOR-10G',
    quantity: 1,
    pricePaise: 9900,
    image: kitImage(),
    stockStatus: 'in_stock',
    ...overrides,
  };
}

/** A line of a product that is not visible on the shop: name, label, quantity and status only (AC-24). */
export function hiddenLine(overrides: Partial<KitLineDto> = {}): KitLineDto {
  return kitLine({
    productName: 'Fixture Seasonal Lamp',
    productNameTa: null,
    productSlug: null,
    variantLabel: '1 piece',
    sku: null,
    pricePaise: null,
    image: null,
    ...overrides,
  });
}

const BASIC_LINES: KitLineDto[] = [
  kitLine(),
  kitLine({ productName: 'Kumkum', productNameTa: null, productSlug: 'kumkum', variantLabel: '100 g', sku: 'SAM-KUM-100G', pricePaise: 6000 }),
  kitLine({ productName: 'Cotton Wicks', productNameTa: null, productSlug: 'cotton-wicks', variantLabel: '100 pcs', sku: 'SAM-WICK-100', quantity: 2, pricePaise: 2000 }),
  kitLine({ productName: 'Vibhuti', productNameTa: null, productSlug: 'vibhuti', variantLabel: '100 g', sku: 'SAM-VIBHUTI-100G', pricePaise: 4500 }),
];
const MORE_LINES: KitLineDto[] = [
  ['Sandal Incense', 'sandal-incense', '50 g', 'INC-SANDAL-50G'],
  ['Sambrani Cups', 'sambrani-cups', '12 pcs', 'INC-SAMBRANI-12PC'],
  ['Jasmine String', 'jasmine-string', '1 m', 'FLW-JASMINE-1M'],
  ['Sacred Thread', 'sacred-thread', '1 roll', 'SAM-THREAD-1ROLL'],
  ['Poonal', 'poonal', '3 pcs', 'SAM-POONAL-3PC'],
  ['Copra', 'copra', '2 pcs', 'SAM-COPRA-2PC'],
  ['Akshata', 'akshata', '250 g', 'SAM-AKSHATA-250G'],
  ['Panneer', 'panneer', '100 ml', 'SAM-PANNEER-100ML'],
].map(([productName, productSlug, variantLabel, sku]) => kitLine({ productName, productNameTa: null, productSlug, variantLabel, sku, pricePaise: 5000 }));

export function kitTier(overrides: Partial<KitTierDto> = {}): KitTierDto {
  return {
    slug: 'standard',
    name: 'Standard',
    nameTa: 'நடுத்தர தொகுப்பு',
    description: 'For a family homam',
    isDefault: true,
    isPopular: true,
    pricePaise: 71600,
    itemsTotalPaise: 79500,
    savingPaise: 7900,
    stockStatus: 'in_stock',
    included: [...BASIC_LINES, ...MORE_LINES],
    optional: [
      kitLine({ productName: 'Kumkum', productNameTa: null, productSlug: 'kumkum', variantLabel: '100 g', sku: 'SAM-KUM-100G', pricePaise: 6000 }),
      kitLine({
        productName: 'Panchapatra',
        productNameTa: null,
        productSlug: 'panchapatra',
        variantLabel: 'Small',
        sku: 'UTN-PANCHA-SMALL',
        pricePaise: 8000,
        stockStatus: 'out_of_stock',
      }),
    ],
    ...overrides,
  };
}

/** Kit A as the service returns it: Basic, Standard (default, Popular), Complete (out of stock). */
export function kitDetail(overrides: Partial<KitDetailDto> = {}): KitDetailDto {
  return {
    slug: 'ganapathy-homam-kit',
    name: 'Ganapathy Homam Kit',
    nameTa: 'கணபதி ஹோமம் பொருட்கள்',
    description: 'Everything for a Ganapathy Homam at home.',
    image: kitImage(),
    pooja: { slug: 'ganapathy-homam', name: 'Ganapathy Homam', nameTa: 'கணபதி ஹோமம்' },
    tiers: [
      kitTier({
        slug: 'basic',
        name: 'Basic',
        nameTa: null,
        description: null,
        isDefault: false,
        isPopular: false,
        pricePaise: 24400,
        itemsTotalPaise: 24400,
        savingPaise: 0,
        included: BASIC_LINES,
        optional: [],
      }),
      kitTier(),
      kitTier({
        slug: 'complete',
        name: 'Complete',
        nameTa: null,
        description: 'With a brass panchapatra',
        isDefault: false,
        isPopular: false,
        pricePaise: 119500,
        itemsTotalPaise: 149400,
        savingPaise: 29900,
        stockStatus: 'out_of_stock',
        included: [
          ...BASIC_LINES,
          ...MORE_LINES,
          kitLine({ productName: 'Panchapatra', productNameTa: null, productSlug: 'panchapatra', variantLabel: 'Large', sku: 'UTN-PANCHA-LARGE', pricePaise: 70000, stockStatus: 'out_of_stock' }),
        ],
        optional: [],
      }),
    ],
    selectedTierSlug: 'standard',
    ...overrides,
  };
}

/** Kit B: one fixed tier, low stock, a hidden item, no saving. */
export function singleTierKit(overrides: Partial<KitDetailDto> = {}): KitDetailDto {
  return {
    slug: 'navagraha-shanti-kit',
    name: 'Navagraha Shanti Kit',
    nameTa: null,
    description: null,
    image: null,
    pooja: null,
    tiers: [
      kitTier({
        slug: 'standard',
        name: 'Standard',
        nameTa: null,
        description: null,
        isDefault: true,
        isPopular: false,
        pricePaise: 49900,
        itemsTotalPaise: 44800,
        savingPaise: 0,
        stockStatus: 'low_stock',
        included: [
          kitLine({ productName: 'Rose Water', productNameTa: null, productSlug: 'rose-water', variantLabel: '200 ml', sku: 'SAM-ROSE-200ML', stockStatus: 'low_stock' }),
          hiddenLine(),
          kitLine(),
        ],
        optional: [],
      }),
    ],
    selectedTierSlug: 'standard',
    ...overrides,
  };
}

/** Out-of-scope names and words (A11Y-7, Part B §0.1) for component tests. */
export const KIT_OUT_OF_SCOPE = {
  names: [/add to cart/i, /wishlist/i, /\bcart\b/i, /customi[sz]e/i],
  text: [/review/i, /rating/i, /customi[sz]/i, /festival/i, /ships in/i],
} as const;
