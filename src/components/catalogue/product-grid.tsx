import type { ProductCardDto } from '@/lib/validation/catalogue';
import { cn } from '@/lib/cn';
import { ProductCard } from './product-card';

type ProductGridProps = {
  products: ProductCardDto[];
  /** Show the Tamil name on cards whose Tamil name matched this search (A11Y-13). */
  query?: string;
  /** Cards from this index on are hidden below 1024 px (the home rail shows 4 on phones). */
  mobileLimit?: number;
};

function tamilMatch(nameTa: string | null, q: string | undefined): boolean {
  if (!q || !nameTa) return false;
  return nameTa.toLocaleLowerCase().includes(q.toLocaleLowerCase());
}

/** Grid of product cards: 2 columns at 360 px, 3 from 640 px, 4 from 1024 px (Part B §2). */
export function ProductGrid({ products, query, mobileLimit }: ProductGridProps) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
      {products.map((p, i) => (
        <li key={p.id} className={cn(mobileLimit !== undefined && i >= mobileLimit && 'hidden lg:block')}>
          <ProductCard product={p} showNameTa={tamilMatch(p.nameTa, query)} priority={i < 2} />
        </li>
      ))}
    </ul>
  );
}
