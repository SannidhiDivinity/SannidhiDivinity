import type { Metadata } from 'next';
import Link from 'next/link';
import type { ComponentType, SVGProps } from 'react';
import { Footer } from '@/components/layout/footer';
import { SiteHeader } from '@/components/layout/site-header';
import { buttonBase, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ArrowRightIcon, CalendarIcon, DeepamIcon, KitIcon, LotusIcon, TruckIcon } from '@/components/ui/icons';
import { Kolam } from '@/components/layout/decor';
import { messages } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/cn';

export const metadata: Metadata = {
  title: messages.home.metaTitle,
};

const TRUST: Array<{ label: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }> = [
  { label: messages.home.trust.range, Icon: LotusIcon },
  { label: messages.home.trust.kits, Icon: KitIcon },
  { label: messages.home.trust.priests, Icon: CalendarIcon },
  { label: messages.home.trust.delivery, Icon: TruckIcon },
];

export default function HomePage() {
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
              <Link href="/sign-in" prefetch={false} className={cn(buttonBase, buttonVariants.primary, 'mt-2')}>
                {messages.home.heroCta}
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

        {/* Catalogue placeholder (Part B §3.3) until 02. */}
        <section aria-labelledby="catalogue-title" className="mx-auto w-full max-w-content px-4 pb-12 sm:px-6">
          <Card className="py-10">
            <EmptyState
              icon={<DeepamIcon width={32} height={32} />}
              title={messages.home.catalogueTitle}
              titleId="catalogue-title"
              ruled
              text={messages.home.catalogueText}
            />
          </Card>
        </section>
      </main>
      <Footer />
    </>
  );
}
