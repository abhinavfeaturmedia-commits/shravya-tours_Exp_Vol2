/**
 * couponTemplates.ts ─ Single Source of Truth for Shrawello Coupon Designs
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared colors, copy, category badges, trust items, and clean SVG icon markup
 * used by both the live CouponManager React preview and the off-screen PNG/PDF
 * generator in couponDownloader.ts.
 */

export type CouponDesignType = 'ToursOnly' | 'MultiCategory';

export interface CouponCategoryItem {
  id: string;
  line1: string;
  line2: string;
  svgInner: string;
}

export interface CouponTrustItem {
  id: string;
  title: string;
  subtitle: string;
  svgInner: string;
}

export interface CouponTemplateSpec {
  headlineLine1: string;
  headlineLine2: string;
  tagline: string;
  taglineSizePx: number;
  offerHeader: string;
  discountSubtitle: string;
  defaultCode: string;
  categories: CouponCategoryItem[];
  trustItems: CouponTrustItem[];
}

export const COUPON_PALETTE = {
  outerBg: '#fcfcfc',
  outerBorder: '#e2e8f0',
  mistFill: '#edf3f3',
  mistFillSecondary: '#e5eeee',
  emeraldDark: '#0b3c2d',
  emeraldDeep: '#0a3f30',
  emeraldMid: '#14503f',
  emeraldTop: '#0d4b39',
  emeraldIcon: '#0e3f32',
  emeraldPillCode: '#0b3e30',
  emeraldMountainHighlight: 'rgba(255, 255, 255, 0.045)',
  orangeAccent: '#ec6d28',
  slateMuted: '#7c898d',
  dividerLight: '#d3dce0',
  dividerFaint: '#e4eaec',
  mintBadgeBg: '#eaf4f0',
  mintBadgeBorder: '#dfece7',
  pillWhite: '#fdfcfb',
  pillLabelText: '#707d79',
  pillDivider: '#e5e7eb',
  stubTextLight: '#edf5f2',
  stubFooterLight: '#e2eeea',
} as const;

export const COUPON_FONT_STACK =
  "'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";

const SHARED_TRUST_START: CouponTrustItem[] = [
  {
    id: 'best-prices',
    title: 'Best Prices',
    subtitle: 'Guaranteed',
    svgInner:
      '<path stroke-linecap="round" stroke-linejoin="round" d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z"/><path stroke-linecap="round" stroke-linejoin="round" d="M9.5 12l1.8 1.8 3.7-3.8"/>',
  },
  {
    id: 'support-24-7',
    title: '24/7 Support',
    subtitle: "We're Always Here",
    svgInner:
      '<path stroke-linecap="round" stroke-linejoin="round" d="M4 13v-2a8 8 0 0116 0v2"/><rect x="2.5" y="12" width="3.5" height="5" rx="1.5"/><rect x="18" y="12" width="3.5" height="5" rx="1.5"/><path stroke-linecap="round" stroke-linejoin="round" d="M20 17v1a3 3 0 01-3 3h-3"/>',
  },
];

export const COUPON_TEMPLATES: Record<CouponDesignType, CouponTemplateSpec> = {
  ToursOnly: {
    headlineLine1: 'Explore More.',
    headlineLine2: 'Pay Less.',
    tagline: 'Create Memories That Last Forever',
    taglineSizePx: 12.5,
    offerHeader: 'SPECIAL OFFER',
    discountSubtitle: 'ON ALL TOUR PACKAGES',
    defaultCode: 'PREVIEW',
    categories: [
      {
        id: 'customized-tours',
        line1: 'Customized',
        line2: 'Tours',
        svgInner:
          '<path stroke-linecap="round" stroke-linejoin="round" d="M9 19l-5 2V6l5-2m0 15l6 2m-6-2V4m6 17l5-2V4l-5 2m0 15V6m0 0L9 4"/>',
      },
      {
        id: 'family-packages',
        line1: 'Family',
        line2: 'Packages',
        svgInner:
          '<circle cx="7" cy="7.5" r="2"/><path stroke-linecap="round" d="M3.5 17.5v-1.2a3.5 3.5 0 015-3.1"/><circle cx="17" cy="7.5" r="2"/><path stroke-linecap="round" d="M20.5 17.5v-1.2a3.5 3.5 0 00-5-3.1"/><circle cx="12" cy="10" r="1.7"/><path stroke-linecap="round" d="M9 18v-1a3 3 0 016 0v1"/>',
      },
      {
        id: 'honeymoon-packages',
        line1: 'Honeymoon',
        line2: 'Packages',
        svgInner:
          '<path stroke-linecap="round" stroke-linejoin="round" d="M12 20s-7.5-4.7-7.5-10.2A4.3 4.3 0 0112 6.8a4.3 4.3 0 017.5 3C19.5 15.3 12 20 12 20z"/>',
      },
      {
        id: 'group-tours',
        line1: 'Group',
        line2: 'Tours',
        svgInner:
          '<circle cx="9" cy="8" r="2.7"/><path stroke-linecap="round" d="M4 19a5 5 0 0110 0"/><circle cx="16.5" cy="9" r="2.2"/><path stroke-linecap="round" d="M16.5 14a4 4 0 014 4.5"/>',
      },
    ],
    trustItems: [
      ...SHARED_TRUST_START,
      {
        id: 'hassle-free',
        title: 'Hassle Free',
        subtitle: 'Travel Experience',
        svgInner:
          '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path stroke-linecap="round" stroke-linejoin="round" d="M8.5 7V5a2 2 0 012-2h3a2 2 0 012 2v2"/>',
      },
    ],
  },

  MultiCategory: {
    headlineLine1: 'All Our Services.',
    headlineLine2: 'At a Special Price.',
    tagline: 'Travel, Transport, Stays, Events & More \u2014 All in One Place',
    taglineSizePx: 11.2,
    offerHeader: 'SPECIAL OFFER',
    discountSubtitle: 'ON ALL OUR SERVICES',
    defaultCode: 'SHRAWELLO10',
    categories: [
      {
        id: 'tour-packages',
        line1: 'Tour',
        line2: 'Packages',
        svgInner:
          '<path stroke-linecap="round" stroke-linejoin="round" d="M21 16v-2l-8-5V3.5a1.5 1.5 0 00-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" transform="rotate(45 12 12)"/>',
      },
      {
        id: 'car-rentals',
        line1: 'Car',
        line2: 'Rentals',
        svgInner:
          '<path stroke-linecap="round" stroke-linejoin="round" d="M5 11l1.8-4.3A2 2 0 018.6 5.5h6.8a2 2 0 011.8 1.2L19 11"/><rect x="3.5" y="11" width="17" height="5.5" rx="1.8"/><path stroke-linecap="round" d="M6 16.5v2M18 16.5v2"/><circle cx="7" cy="13.8" r="0.9" fill="currentColor" stroke="none"/><circle cx="17" cy="13.8" r="0.9" fill="currentColor" stroke="none"/>',
      },
      {
        id: 'hotel-bookings',
        line1: 'Hotel',
        line2: 'Bookings',
        svgInner:
          '<path stroke-linecap="round" stroke-linejoin="round" d="M3 18V7m0 6h18v5M3 11h6v2M11 10h6.5a3.5 3.5 0 013.5 3v0"/><circle cx="6.5" cy="9" r="1.4"/>',
      },
      {
        id: 'corporate-travel',
        line1: 'Corporate',
        line2: 'Travel',
        svgInner:
          '<circle cx="12" cy="7.5" r="2.3"/><path stroke-linecap="round" d="M7.5 18.5a4.5 4.5 0 019 0"/><circle cx="6" cy="9.5" r="1.8"/><path stroke-linecap="round" d="M2.5 18.5a3.5 3.5 0 014.3-3.4"/><circle cx="18" cy="9.5" r="1.8"/><path stroke-linecap="round" d="M21.5 18.5a3.5 3.5 0 00-4.3-3.4"/>',
      },
      {
        id: 'events-mice',
        line1: 'Events &',
        line2: 'MICE',
        svgInner:
          '<path stroke-linecap="round" stroke-linejoin="round" d="M12.5 18.5H5.5a2 2 0 01-2-2V7a2 2 0 012-2h12a2 2 0 012 2v4"/><path stroke-linecap="round" d="M3.5 9.5h16M7.5 3v3.2M15.5 3v3.2"/><path stroke-linecap="round" stroke-linejoin="round" d="M17.5 13l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3 1-2z"/>',
      },
    ],
    trustItems: [
      ...SHARED_TRUST_START,
      {
        id: 'end-to-end',
        title: 'End-to-End',
        subtitle: 'Travel Services',
        svgInner:
          '<path stroke-linecap="round" stroke-linejoin="round" d="M13 3L5.5 13.5h5.5L10 21l8.5-10.5H13V3z"/>',
      },
    ],
  },
};

export function getCouponCodeFontSizePx(code: string): number {
  if (code.length > 16) return 11.5;
  if (code.length > 13) return 13.5;
  if (code.length > 10) return 15;
  return 17;
}

export function getDiscountNumberFontSizePx(valueStr: string): number {
  if (valueStr.length >= 5) return 38;
  if (valueStr.length === 4) return 44;
  if (valueStr.length === 3) return 54;
  return 66;
}
