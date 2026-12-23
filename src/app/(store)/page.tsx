import type { Metadata } from 'next';
import Link from 'next/link';
import type { ComponentType, ReactNode, SVGProps } from 'react';
import { CategoryRail } from '@/components/catalogue/category-rail';
import { ProductGrid } from '@/components/catalogue/product-grid';
import { SectionTitle } from '@/components/catalogue/section-title';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { KitRail } from '@/components/kits/kit-rail';
import { AlertIcon, ArrowRightIcon, CalendarIcon, DeepamIcon, KitIcon, LotusIcon, TruckIcon } from '@/components/ui/icons';
import { Kolam } from '@/components/layout/decor';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';
import type { CategoryDto, ProductCardDto } from '@/lib/validation/catalogue';
import type { KitCardDto, OfferingsDto } from '@/lib/validation/kits';
import { getCategoryTreeForRequest, listNewArrivals } from '@/server/services/catalogue';
import { getOfferingsForRequest, listKitRail } from '@/server/services/catalogue-kits';
import { createPublicClient } from '@/server/supabase/public';

export const metadata: Metadata = {
  title: messages.home.metaTitle,
};

const TRUST: Array<{ label: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }> = [
  { label: messages.home.trust.range, Icon: LotusIcon },
  { label: messages.home.trust.kits, Icon: KitIcon },
  { label: messages.home.trust.priests, Icon: CalendarIcon },
  { label: messages.home.trust.delivery, Icon: TruckIcon },
];

const c = messages.catalogue;
const o = c.home.offerings;

type Offering = { title: string; text: string; Icon: ComponentType<SVGProps<SVGSVGElement>>; action: ReactNode };

/** Offerings cards (mockup). "Pooja Kits" links only when a kit is visible (04a AC-20); Prohithar waits for 06. */
function offeringCards(offerings: OfferingsDto): Offering[] {
  return [
    {
      title: o.shopTitle,
      text: o.shopText,
      Icon: LotusIcon,
      action: (
        <Link href="/shop" className={cn(buttonBase, buttonVariants.secondary)}>
          {o.shopCta}
          <ArrowRightIcon width={20} height={20} />
        </Link>
      ),
    },
    {
      title: o.kitsTitle,
      text: o.kitsText,
      Icon: KitIcon,
      action: offerings.hasKits ? (
        <Link href="/kits" className={cn(buttonBase, buttonVariants.secondary)}>
          {messages.kits.exploreKits}
          <ArrowRightIcon width={20} height={20} />
        </Link>
      ) : (
        <Badge>{messages.common.comingSoon}</Badge>
      ),
    },
    { title: o.priestTitle, text: o.priestText, Icon: CalendarIcon, action: <Badge>{messages.common.comingSoon}</Badge> },
  ];
}

type Catalogue = { categories: CategoryDto[]; arrivals: ProductCardDto[] } | null;

/** Home catalogue reads; a failure keeps the rest of the page (Part B §3 error state). */
async function loadCatalogue(): Promise<Catalogue> {
  try {
    const [categories, arrivals] = await Promise.all([getCategoryTreeForRequest(), listNewArrivals(createPublicClient(), 8)]);
    return { categories, arrivals };
  } catch {
    return null;
  }
}

/** Home kit rail (04a Part B §3): read only when a kit is visible; a failure hides the rail, not the page. */
async function loadKitRail(offerings: OfferingsDto): Promise<KitCardDto[]> {
  if (!offerings.hasKits) return [];
  try {
    return await listKitRail(createPublicClient(), 4);
  } catch (e) {
    const code = typeof e === 'object' && e !== null && typeof (e as { code?: unknown }).code === 'string' ? (e as { code: string }).code : 'unknown';
    console.error(`[home] kit rail unavailable, not shown code=${code}`);
    return [];
  }
}

async function loadKits(): Promise<{ offerings: OfferingsDto; rail: KitCardDto[] }> {
  const offerings = await getOfferingsForRequest();
  return { offerings, rail: await loadKitRail(offerings) };
}

export default async function HomePage() {
  const [catalogue, kits] = await Promise.all([loadCatalogue(), loadKits()]);
  const rail = <KitRail kits={kits.rail} />;
  return (
    <>
      <SiteHeader currentPath="/" />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        {/* Hero (mockup pattern 4): ivory with decorative kolam until real photography (02). */}
        <section aria-labelledby="hero-title" className="relative overflow-hidden border-b border-line-soft bg-ivory-50">
          <div className="mx-auto grid max-w-content items-center gap-8 px-4 py-10 sm:px-6 lg:grid-cols-2 lg:py-16">
            <div className="flex flex-col items-start gap-4">
              <h1 id="hero-title" className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">
                {messages.home.heroTitle}
              </h1>
              <p className="max-w-prose text-body text-ink-900 lg:text-[1.125rem]">{messages.home.heroText}</p>
              <Link href="/shop" className={cn(buttonBase, buttonVariants.primary, 'mt-2')}>
                {c.shopProducts}
                <ArrowRightIcon width={20} height={20} />
              </Link>
            </div>
            <div aria-hidden="true" className="hidden justify-center text-gold-500 lg:flex">
              <Kolam className="size-72" />
            </div>
          </div>
        </section>

        {/* Trust strip (mockup pattern 5). */}
        <section aria-label={messages.home.trustLabel} className="bg-ivory-50">
          <ul className="mx-auto grid max-w-content grid-cols-2 gap-4 px-4 py-8 sm:px-6 lg:grid-cols-4">
            {TRUST.map(({ label, Icon }) => (
              <li key={label} className="flex items-center gap-3">
                <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-full bg-ivory-100 text-gold-500">
                  <Icon width={28} height={28} />
                </span>
                <span className="text-small font-medium text-ink-900 sm:text-body">{label}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Offerings (mockup): Prohithar is not shipped, and Kits only links once a kit is visible; otherwise a badge, no link. */}
        <section aria-labelledby="offerings-title" className="mx-auto w-full max-w-content px-4 pb-10 sm:px-6">
          <SectionTitle id="offerings-title" className="mb-6">
            {o.title}
          </SectionTitle>
          <ul className="grid gap-4 sm:grid-cols-3">
            {offeringCards(kits.offerings).map(({ title, text, Icon, action }) => (
              <li key={title}>
                <Card className="flex h-full flex-col items-center gap-3 text-center">
                  <span aria-hidden="true" className="flex size-16 items-center justify-center rounded-full bg-ivory-50 text-gold-500">
                    <Icon width={32} height={32} />
                  </span>
                  <h3 className="font-serif text-h3 font-bold text-maroon-700 lg:text-[1.5rem]">{title}</h3>
                  <p className="text-ink-600">{text}</p>
                  <div className="mt-auto pt-1">{action}</div>
                </Card>
              </li>
            ))}
          </ul>
        </section>

        {catalogue === null ? (
          <>
            <div className="mx-auto w-full max-w-content px-4 pb-12 sm:px-6">
              <p role="status" className="flex items-center gap-2 rounded-card bg-ivory-100 p-4 text-ink-900">
                <AlertIcon width={20} height={20} className="shrink-0 text-error" />
                <span>{c.home.loadError}</span>
              </p>
            </div>
            {rail}
          </>
        ) : (
          <>
            {catalogue.categories.length > 0 ? (
              <section aria-labelledby="shop-by-category-title" className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 pb-10 sm:px-6">
                <SectionTitle id="shop-by-category-title">{c.shopByCategory}</SectionTitle>
                <CategoryRail categories={catalogue.categories} />
                <Link
                  href="/shop"
                  className="inline-flex min-h-11 items-center gap-1 self-center font-semibold text-maroon-700 underline-offset-4 hover:underline"
                >
                  {c.viewAllProducts}
                  <ArrowRightIcon width={18} height={18} />
                </Link>
              </section>
            ) : null}

            {rail}

            {catalogue.arrivals.length > 0 ? (
              <section aria-labelledby="new-arrivals-title" className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 pb-12 sm:px-6">
                <SectionTitle
                  id="new-arrivals-title"
                  align="left"
                  action={
                    <Link
                      href="/shop?sort=newest"
                      className="inline-flex min-h-11 items-center gap-1 font-semibold text-maroon-700 underline-offset-4 hover:underline"
                    >
                      {c.viewAll}
                      <ArrowRightIcon width={18} height={18} />
                    </Link>
                  }
                >
                  {c.newArrivals}
                </SectionTitle>
                <ProductGrid products={catalogue.arrivals} mobileLimit={4} />
              </section>
            ) : (
              <section aria-labelledby="new-arrivals-empty" className="mx-auto w-full max-w-content px-4 pb-12 sm:px-6">
                <Card className="py-10">
                  <EmptyState
                    icon={<DeepamIcon width={32} height={32} />}
                    title={c.home.newArrivalsEmptyTitle}
                    titleId="new-arrivals-empty"
                    text={c.home.newArrivalsEmptyText}
                  />
                </Card>
              </section>
            )}
          </>
        )}
      </main>
      <Footer />
    </>
  );
}
