import Image from 'next/image';
import Link from 'next/link';
import { LotusIcon } from '@/components/ui/icons';
import { messages } from '@/lib/i18n/messages/en';
import type { PoojaCardDto } from '@/lib/validation/kits';

/**
 * Pooja card (04a spec Part B §2, §4): one link to the pooja page with a round decorative image (alt=""), the name and
 * the number of visible kits, or the no-kits line (a pooja without kits is still listed).
 */
export function PoojaCard({ pooja }: { pooja: PoojaCardDto }) {
  return (
    <article className="h-full">
      <Link
        href={`/poojas/${pooja.slug}`}
        className="group flex h-full min-h-11 flex-col items-center gap-2 rounded-card bg-white px-3 pt-4 pb-4 text-center ring-1 ring-line-soft transition-shadow duration-150 ease-out hover:shadow-md motion-reduce:transition-none"
      >
        <span className="relative flex size-[88px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-ivory-100">
          {pooja.image ? (
            <Image src={pooja.image.url} alt="" width={pooja.image.width || 176} height={pooja.image.height || 176} unoptimized className="size-full object-contain p-2" />
          ) : (
            <span aria-hidden="true" className="text-gold-500">
              <LotusIcon width={44} height={44} />
            </span>
          )}
        </span>
        <span className="line-clamp-2 font-serif font-bold text-maroon-700 group-hover:underline">{pooja.name}</span>
        <span className="text-small text-ink-600">{pooja.kitCount > 0 ? messages.kits.kitCount(pooja.kitCount) : messages.kits.kitsComingSoon}</span>
      </Link>
    </article>
  );
}
