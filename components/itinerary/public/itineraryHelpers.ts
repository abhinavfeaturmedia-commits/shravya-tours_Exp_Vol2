import { Coupon, CurrencyCode, MasterLocation } from '../../../types';
import { formatPrice, getLocationName } from '../../../utils/packageUtils';
import { CurrencyRateMap, formatCurrencyAmount } from '../../../utils/currencyUtils';
import { COMPANY_WHATSAPP } from '../../../src/lib/constants';

export interface PublicCouponItem {
    id: string;
    code: string;
    type: 'ToursOnly' | 'MultiCategory' | string;
    discountType: 'Percentage' | 'Price' | string;
    discountValue: number;
    minBookingAmount?: number;
    validTo?: string;
}

export interface AppliedCouponResult {
    coupon: PublicCouponItem | null;
    discountAmount: number;
    finalAmount: number;
}

export const FALLBACK_PUBLIC_COUPONS: PublicCouponItem[] = [
    {
        id: 'fallback-tours',
        code: 'TOUR15',
        type: 'ToursOnly',
        discountType: 'Percentage',
        discountValue: 15,
        validTo: '2026-12-31',
    },
    {
        id: 'fallback-multi',
        code: 'SHRAVELLO015',
        type: 'MultiCategory',
        discountType: 'Percentage',
        discountValue: 15,
        validTo: '2026-12-31',
    },
];

/**
 * Formats an itinerary title by removing raw underscores and redundant duration suffixes
 * (since duration is already shown prominently in the hero metadata strip).
 */
export function cleanItineraryTitle(rawTitle: string): string {
    if (!rawTitle) return 'Custom Travel Itinerary';
    let cleaned = rawTitle
        .replace(/_/g, ' ')
        .replace(/\s*[-–|•]\s*\d+\s*Nights?\s*(&|and|\/)?\s*\d+\s*Days?\s*$/i, '')
        .replace(/\s+\d+\s*Nights?\s*(&|and|\/)?\s*\d+\s*Days?\s*$/i, '')
        .replace(/\s{2,}/g, ' ')
        .trim();

    if (!cleaned) cleaned = rawTitle.replace(/_/g, ' ').trim();

    // Soften shouting ALL-CAPS strings into readable Title Case while keeping short acronyms
    const letters = cleaned.replace(/[^a-zA-Z]/g, '');
    const upperLetters = letters.replace(/[^A-Z]/g, '');
    if (letters.length > 6 && upperLetters.length / letters.length > 0.75) {
        const smallWords = new Set(['and', 'of', 'the', 'to', 'in', 'with', 'for', 'at', 'by']);
        cleaned = cleaned
            .toLowerCase()
            .split(' ')
            .map((word, idx) => {
                if (!word) return word;
                if (idx > 0 && smallWords.has(word)) return word;
                if (['mice', 'vip', 'ac', 'nr', 'ncr'].includes(word)) return word.toUpperCase();
                return word.charAt(0).toUpperCase() + word.slice(1);
            })
            .join(' ');
    }
    return cleaned;
}

/**
 * Formats an INR base amount in the package's selected currency (preserving decimals for foreign currencies).
 */
export function formatItineraryAmount(
    amountInINR: number,
    currency?: string,
    customFxRates?: CurrencyRateMap
): string {
    const safeInr = Number(amountInINR) || 0;
    if (!currency || currency === 'INR') {
        return formatPrice(Math.round(safeInr));
    }
    const supported: CurrencyCode[] = ['INR', 'USD', 'AED', 'EUR', 'GBP'];
    if (supported.includes(currency as CurrencyCode)) {
        return formatCurrencyAmount(safeInr, currency as CurrencyCode, customFxRates);
    }
    return formatPrice(Math.round(safeInr));
}

/**
 * Computes discount and final payable quote for an active coupon.
 */
export function computeCouponDiscount(
    coupon: PublicCouponItem | null,
    basePrice: number
): AppliedCouponResult {
    const safeBase = Math.max(0, Math.round(Number(basePrice) || 0));
    if (!coupon || safeBase <= 0) {
        return { coupon: null, discountAmount: 0, finalAmount: safeBase };
    }
    const minReq = Number(coupon.minBookingAmount) || 0;
    if (safeBase < minReq) {
        return { coupon: null, discountAmount: 0, finalAmount: safeBase };
    }
    const val = Number(coupon.discountValue) || 0;
    const isPct = String(coupon.discountType || '').toLowerCase() === 'percentage';
    const rawDiscount = isPct ? (safeBase * val) / 100 : val;
    const discountAmount = Math.min(safeBase, Math.max(0, Math.round(rawDiscount)));
    return {
        coupon,
        discountAmount,
        finalAmount: Math.max(0, safeBase - discountAmount),
    };
}

/**
 * Resolves a human-friendly meal plan description from code or master list.
 */
export function getMealPlanDisplay(
    mealCode?: string,
    masterMealPlans?: any[],
    mealPlanId?: string
): { code: string; name: string; full: string } {
    const code = mealCode || 'CP';
    const matched = masterMealPlans?.find(
        (m: any) => (mealPlanId && m.id === mealPlanId) || m.code === code
    );
    const defaultNames: Record<string, string> = {
        EP: 'Room Only',
        CP: 'Daily Breakfast Included',
        MAP: 'Breakfast & Dinner',
        AP: 'All Meals Included',
        AI: 'All Inclusive Meals',
    };
    const name = matched?.name || defaultNames[code] || 'Meals as per plan';
    return { code, name, full: `${code} (${name})` };
}

export interface CategoryStyleConfig {
    label: string;
    cardBg: string;
    accentBar: string;
    badge: string;
    iconBg: string;
}

const CATEGORY_STYLE_MAP: Record<string, CategoryStyleConfig> = {
    hotel: {
        label: 'Stay & Check-in',
        cardBg: 'bg-[#FFF8F4] border-[#F3DFD3]',
        accentBar: 'bg-[#C9732A]',
        badge: 'bg-[#FBECE2] text-[#9A4E12]',
        iconBg: 'bg-[#FBECE2] text-[#C9732A]',
    },
    flight: {
        label: 'Flight',
        cardBg: 'bg-sky-50/70 border-sky-200/80',
        accentBar: 'bg-sky-500',
        badge: 'bg-sky-100 text-sky-800',
        iconBg: 'bg-sky-100 text-sky-600',
    },
    transport: {
        label: 'Private Transfer',
        cardBg: 'bg-amber-50/50 border-amber-200/80',
        accentBar: 'bg-amber-500',
        badge: 'bg-amber-100 text-amber-800',
        iconBg: 'bg-amber-100 text-amber-700',
    },
    activity: {
        label: 'Sightseeing & Experience',
        cardBg: 'bg-white border-[#EDE8DF]',
        accentBar: 'bg-[#2D6A4F]',
        badge: 'bg-emerald-50 text-[#2D6A4F]',
        iconBg: 'bg-emerald-50 text-[#2D6A4F]',
    },
    guide: {
        label: 'Guided Tour',
        cardBg: 'bg-white border-[#EDE8DF]',
        accentBar: 'bg-teal-600',
        badge: 'bg-teal-50 text-teal-800',
        iconBg: 'bg-teal-50 text-teal-700',
    },
    visa: {
        label: 'Documentation & Visa',
        cardBg: 'bg-indigo-50/40 border-indigo-200/70',
        accentBar: 'bg-indigo-500',
        badge: 'bg-indigo-100 text-indigo-800',
        iconBg: 'bg-indigo-100 text-indigo-600',
    },
    note: {
        label: 'Travel Note',
        cardBg: 'bg-stone-50 border-stone-200',
        accentBar: 'bg-stone-400',
        badge: 'bg-stone-200/70 text-stone-700',
        iconBg: 'bg-stone-200/70 text-stone-600',
    },
};

export function getItemCategoryConfig(type?: string): CategoryStyleConfig {
    const key = String(type || 'activity').toLowerCase();
    return CATEGORY_STYLE_MAP[key] || CATEGORY_STYLE_MAP.activity;
}

/**
 * Extracts multi-stop route segments (e.g., Munnar 2N -> Thekkady 1N) for quick hero scanning.
 */
export function buildRouteStops(
    tripDetails: any,
    fallbackLocation: string,
    masterLocations: MasterLocation[]
): Array<{ name: string; nights?: number }> {
    const dests = Array.isArray(tripDetails?.destinations) ? tripDetails.destinations : [];
    const mapped = dests
        .map((d: any) => ({
            name: getLocationName(d.locationId, masterLocations),
            nights: Number(d.nights) || 0,
        }))
        .filter((d: { name: string }) => Boolean(d.name));

    if (mapped.length > 0) return mapped;
    const single = getLocationName(fallbackLocation, masterLocations);
    return single ? [{ name: single }] : [];
}

/**
 * Computes human-friendly validity wording and urgency badge.
 */
export function getValidityBadgeInfo(
    validityDate?: string | null,
    validityDays?: number
): { label: string; isUrgent: boolean } | null {
    let targetDate: Date | null = null;
    if (validityDate) {
        const parsed = new Date(validityDate);
        if (!isNaN(parsed.getTime())) targetDate = parsed;
    } else if (validityDays && validityDays > 0) {
        const d = new Date();
        d.setDate(d.getDate() + validityDays);
        targetDate = d;
    }
    if (!targetDate) return null;

    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const compare = new Date(targetDate);
    compare.setHours(0, 0, 0, 0);
    const diffDays = Math.round((compare.getTime() - now.getTime()) / 86400000);
    const formatted = targetDate.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });

    if (diffDays < 0) {
        return { label: `Rates refreshable — check availability`, isUrgent: false };
    }
    if (diffDays <= 3) {
        return {
            label: `Price locked until ${formatted} (${diffDays === 0 ? 'Ends today' : `${diffDays}d left`})`,
            isUrgent: true,
        };
    }
    return { label: `Quote valid until ${formatted}`, isUrgent: false };
}

/**
 * Builds a pre-filled WhatsApp expert chat URL with trip context.
 */
export function buildWhatsAppExpertUrl(opts: {
    title: string;
    priceFormatted: string;
    durationLabel: string;
    referenceId?: string;
    customMessage?: string;
}): string {
    const baseMsg = opts.customMessage
        ? opts.customMessage
        : `Hi SHRAWELLO Team! I'm reviewing the itinerary *${opts.title}* (${opts.durationLabel}, ${opts.priceFormatted})${opts.referenceId ? ` [Ref: ${opts.referenceId}]` : ''}. Can you help me with a quick question / booking?`;
    const pageUrl = typeof window !== 'undefined' ? `\n${window.location.href}` : '';
    return `https://wa.me/${COMPANY_WHATSAPP}?text=${encodeURIComponent(`${baseMsg}${pageUrl}`)}`;
}

/**
 * Normalizes active coupons list from API + fallback public codes without duplicates.
 */
export function mergePublicCoupons(
    apiCoupons: PublicCouponItem[],
    contextCoupons: Coupon[]
): PublicCouponItem[] {
    const activeCtx: PublicCouponItem[] = (contextCoupons || [])
        .filter((c) => c.status === 'Active')
        .map((c) => ({
            id: c.id,
            code: c.code,
            type: c.type,
            discountType: c.discountType,
            discountValue: c.discountValue,
            minBookingAmount: c.minBookingAmount,
            validTo: c.validTo,
        }));

    const combined: PublicCouponItem[] = [...(apiCoupons || [])];
    for (const c of activeCtx) {
        if (!combined.some((x) => x.code.toUpperCase() === c.code.toUpperCase())) {
            combined.push(c);
        }
    }
    for (const fb of FALLBACK_PUBLIC_COUPONS) {
        if (!combined.some((x) => x.code.toUpperCase() === fb.code.toUpperCase())) {
            combined.push(fb);
        }
    }
    return combined.slice(0, 4);
}
