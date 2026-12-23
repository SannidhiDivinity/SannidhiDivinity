import Link from 'next/link';
import { SectionTitle } from '@/components/catalogue/section-title';
import { ArrowRightIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import type { KitCardDto } from '@/lib/validation/kits';
import { KitCard } from './kit-card';

const RAIL_MAX = 4;

/**
 * Home popular-kits section (04a spec Part B §3): up to four kit cards in the server's order (admin order, out
 * of stock last) and "View all" → /kits. Nothing at all when no kit is visible.
 */
export function KitRail({ kits }: { kits: KitCardDto[] }) {
  if (kits.length === 0) return null;
  return (
    <section aria-labelledby="popular-kits-title" className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 pb-10 sm:px-6">
      <SectionTitle
        id="popular-kits-title"
        align="left"
        action={
          <Link href="/kits" className="inline-flex min-h-11 items-center gap-1 font-semibold text-maroon-700 underline-offset-4 hover:underline">
            {messages.catalogue.viewAll}
            <ArrowRightIcon width={18} height={18} />
          </Link>
        }
      >
        {messages.kits.popularKits}
      </SectionTitle>
      <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {kits.slice(0, RAIL_MAX).map((kit) => (
          <li key={kit.slug}>
            <KitCard kit={kit} />
          </li>
        ))}
      </ul>
    </section>
  );
}
