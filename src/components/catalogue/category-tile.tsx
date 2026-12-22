import Image from 'next/image';
import Link from 'next/link';
import { LotusIcon } from '@/components/ui/icons';
import type { CategoryDto } from '@/lib/validation/catalogue';

/** Round category tile with the name below; the whole tile is one link named by the category (Part B §2). */
export function CategoryTile({ category }: { category: CategoryDto }) {
  return (
    <Link
      href={`/shop/${category.slug}`}
      className="group flex w-22 flex-col items-center gap-2 rounded-card p-1 text-center lg:w-26"
    >
      <span className="flex size-20 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-line-soft transition-shadow duration-150 ease-out group-hover:shadow-md motion-reduce:transition-none lg:size-24">
        {category.imageUrl ? (
          <Image src={category.imageUrl} alt="" width={96} height={96} unoptimized className="size-full object-contain p-2" />
        ) : (
          <span aria-hidden="true" className="flex size-full items-center justify-center bg-ivory-100 text-gold-500">
            <LotusIcon width={36} height={36} />
          </span>
        )}
      </span>
      <span className="line-clamp-2 text-small text-ink-900 group-hover:text-maroon-700">{category.name}</span>
    </Link>
  );
}
