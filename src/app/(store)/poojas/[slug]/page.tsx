import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/catalogue/breadcrumbs';
import { KitCard } from '@/components/kits/kit-card';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import { LotusIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import { getOfferingsForRequest } from '@/server/services/catalogue-kits';
import { getPoojaForRequest } from '../load';

type Props = { params: Promise<{ slug: string }> };

const k = messages.kits;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const pooja = await getPoojaForRequest((await params).slug);
  return pooja ? { title: pooja.name } : {};
}

/** /poojas/<slug> (04a spec Part B §5; AC-22): the pooja, its type and its visible kits. No priest booking (06). */
export default async function PoojaPage({ params }: Props) {
  const [pooja, offerings] = await Promise.all([getPoojaForRequest((await params).slug), getOfferingsForRequest()]);
  if (!pooja) notFound();

  return (
    <>
      <SiteHeader currentPath="/poojas" />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-4 py-4 sm:px-6 lg:py-6">
          <Breadcrumbs
            items={[
              { label: messages.catalogue.breadcrumb.home, href: '/' },
              { label: k.poojasTitle, href: '/poojas' },
              { label: pooja.name },
            ]}
          />
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-10">
            <span className="flex size-[120px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-ivory-100 lg:size-[240px]">
              {pooja.image ? (
                <Image src={pooja.image.url} alt="" width={pooja.image.width || 480} height={pooja.image.height || 480} unoptimized priority className="size-full object-contain p-3" />
              ) : (
                <span aria-hidden="true" className="text-gold-500">
                  <LotusIcon width={56} height={56} />
                </span>
              )}
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <h1 className="font-serif text-h1 font-bold text-maroon-700 lg:text-h1-lg">{pooja.name}</h1>
              {pooja.type ? <p className="text-ink-600">{pooja.type.name}</p> : null}
              {pooja.description ? <p className="max-w-prose whitespace-pre-line text-ink-900">{pooja.description}</p> : null}
            </div>
          </div>
          <section aria-labelledby="pooja-kits-title" className="flex flex-col gap-4">
            <h2 id="pooja-kits-title" className="font-serif text-h2 font-bold text-maroon-700 lg:text-h2-lg">
              {k.kitsFor(pooja.name)}
            </h2>
            {pooja.kits.length > 0 ? (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
                {pooja.kits.map((kit) => (
                  <li key={kit.slug}>
                    <KitCard kit={kit} />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-start gap-2 rounded-card bg-ivory-100 p-4">
                <p className="text-ink-900">{k.pooja.kitsEmpty}</p>
                {offerings.hasKits ? (
                  <Link href="/kits" className="inline-flex min-h-11 items-center font-semibold text-maroon-700 underline underline-offset-4">
                    {k.pooja.seeAllKits}
                  </Link>
                ) : null}
              </div>
            )}
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
