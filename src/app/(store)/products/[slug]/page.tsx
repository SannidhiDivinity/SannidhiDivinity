import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Breadcrumbs, type Crumb } from '@/components/catalogue/breadcrumbs';
import { Gallery } from '@/components/catalogue/gallery';
import { ProductDetails } from '@/components/catalogue/product-details';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import { messages } from '@/lib/i18n/messages/en';
import { Slug } from '@/lib/validation/catalogue';
import { getProductForRequest } from '@/server/services/catalogue';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Unknown, inactive, no active variant, hidden category or malformed slug → null (404, AC-12). */
async function load(props: Props) {
  const { slug } = await props.params;
  if (!Slug.safeParse(slug).success) return null;
  const variant = first((await props.searchParams).variant);
  return getProductForRequest(slug, variant);
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const product = await load(props);
  return product ? { title: product.name } : {};
}

/** /products/<slug> (spec Part B §5; AC-10–AC-12; C7 default variant applied by the service). */
export default async function ProductPage(props: Props) {
  const product = await load(props);
  if (!product) notFound();

  const crumbs: Crumb[] = [
    { label: messages.catalogue.breadcrumb.home, href: '/' },
    { label: messages.catalogue.breadcrumb.shop, href: '/shop' },
    ...product.breadcrumb.map((b) => ({ label: b.name, href: `/shop/${b.slug}` })),
    { label: product.name },
  ];

  return (
    <>
      <SiteHeader currentPath="/shop" />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <div className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 py-4 sm:px-6 lg:py-6">
          <Breadcrumbs items={crumbs} />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)] lg:gap-10">
            <Gallery images={product.images} />
            <ProductDetails product={product} />
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
