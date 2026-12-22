// Catalogue sub-nav (03a spec Part B §1; A11Y-15; 03b C14): links, not tabs; the current one has aria-current="page".
// Renders through the shared SubNav; the default (two links) markup is the 03a markup unchanged. "Bulk prices" is
// added only when the page passes showBulkPrices (store_admin); the server page check is the control.
import { SubNav, subnavLink, type SubNavItem } from '@/components/admin/sub-nav';
import { messages } from '@/lib/i18n/messages/en';

export { subnavLink };

export function CatalogueSubnav({
  current,
  showBulkPrices = false,
}: {
  current: 'products' | 'categories' | 'prices';
  showBulkPrices?: boolean;
}) {
  const t = messages.adminCatalogue;
  const items: SubNavItem[] = [
    { key: 'products', href: '/admin/catalogue', label: t.nav.products },
    { key: 'categories', href: '/admin/catalogue/categories', label: t.nav.categories },
  ];
  if (showBulkPrices) items.push({ key: 'prices', href: '/admin/catalogue/prices', label: t.bulkPrice.navLabel });
  return <SubNav label={t.catalogueSections} items={items} current={current} columns={showBulkPrices ? 3 : 2} />;
}
