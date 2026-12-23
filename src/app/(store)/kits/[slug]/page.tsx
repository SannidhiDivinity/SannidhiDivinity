import type { Metadata } from 'next';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/catalogue/breadcrumbs';
import { KitDetails } from '@/components/kits/kit-details';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import { LotusIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { parseKitPageParams, type PageParams } from '@/lib/validation/kits';
import { getKitForRequest } from '../load';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<PageParams> };

async function load(props: Props) {
  const { slug } = await props.params;
  const { tier } = parseKitPageParams(await props.searchParams);
  return getKitForRequest(slug, tier);
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const kit = await load(props);
  return kit ? { title: kit.name } : {};
}

/** /kits/<slug> (04a spec Part B §7; AC-24): the selected tier (?tier= or Part B §7.2, chosen by the service). */
export default async function KitPage(props: Props) {
  const kit = await load(props);
  if (!kit) notFound();

  return (
    <>
      <SiteHeader currentPath="/kits" />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <div className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 py-4 sm:px-6 lg:py-6">
          <Breadcrumbs
            items={[
              { label: messages.catalogue.breadcrumb.home, href: '/' },
              { label: messages.kits.kitsTitle, href: '/kits' },
              { label: kit.name },
            ]}
          />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,45fr)_minmax(0,55fr)] lg:gap-10">
            <div className="lg:sticky lg:top-4 lg:self-start">
              <div className="aspect-square w-full overflow-hidden rounded-card bg-white ring-1 ring-line-soft">
                {kit.image ? (
                  <Image
                    src={kit.image.url}
                    alt=""
                    width={kit.image.width || 800}
                    height={kit.image.height || 800}
                    sizes="(min-width: 1024px) 45vw, 100vw"
                    unoptimized
                    priority
                    className="size-full object-contain p-4"
                  />
                ) : (
                  <span className="flex size-full flex-col items-center justify-center gap-2">
                    <span aria-hidden="true" className="text-gold-500">
                      <LotusIcon width={64} height={64} />
                    </span>
                    <span className="text-small text-ink-600">{messages.catalogue.product.imageComingSoon}</span>
                  </span>
                )}
              </div>
            </div>
            <KitDetails key={`${kit.slug}:${kit.selectedTierSlug}`} kit={kit} />
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
