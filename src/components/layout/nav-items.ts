import { messages } from '@/lib/i18n/messages/en';
import type { OfferingsDto } from '@/lib/validation/kits';

export type NavItem = { label: string; href?: string };

/** No kit or pooja is visible: what the client error pages use (nothing links to a kit page from there). */
export const NO_OFFERINGS: OfferingsDto = { hasKits: false, hasPoojas: false };

/**
 * Main nav (mockup order). Items without an href have not shipped yet, or have nothing to show: they render with a
 * "Coming soon" badge and no link, so the nav never has a dead link. "Pooja Kits" and "Poojas" link only when the
 * server says a kit / pooja is visible (04a AC-20, FR-8).
 */
export function mainNavItems(offerings: OfferingsDto): NavItem[] {
  return [
    { label: messages.nav.home, href: '/' },
    { label: messages.nav.shop, href: '/shop' },
    offerings.hasKits ? { label: messages.nav.kits, href: '/kits' } : { label: messages.nav.kits },
    { label: messages.nav.priest },
    offerings.hasPoojas ? { label: messages.nav.poojas, href: '/poojas' } : { label: messages.nav.poojas },
    { label: messages.nav.festivals },
    { label: messages.nav.offers },
  ];
}
