import { jsPDF } from 'jspdf';
import {
    CancellationPolicyTier,
    CancellationTone,
    CurrencyCode,
    ItineraryAddonItem,
    MasterLocation,
    MasterMealPlan,
    MasterRoomType,
    PaymentScheduleStep,
    TaxConfig,
} from '../types';
import { calculateTransitMatrix, TransitMatrixResult } from './transitDistanceEngine';
import { CurrencyRateMap, formatPdfCurrencyAmount } from './currencyUtils';
import {
    isNarrativeHotelFakeName,
    isSupplierNoiseLine,
    MasterItineraryRecord,
    normalizeCleanHotelLabel,
    scrubClicheSlop,
} from '../src/lib/masterItinerarySchema';

export type ItineraryPdfTemplateId = 'portfolio' | 'magazine' | 'express';

export interface PdfTemplateOptionMeta {
    id: ItineraryPdfTemplateId;
    name: string;
    subtitle: string;
    pagesLabel: string;
    bestFor: string;
    accentHex: string;
    primaryHex: string;
    surfaceHex: string;
    highlights: string[];
}

export const PDF_TEMPLATE_OPTIONS: PdfTemplateOptionMeta[] = [
    {
        id: 'portfolio',
        name: 'Executive Portfolio',
        subtitle: 'Coastal Ink & Champagne Gold',
        pagesLabel: '4–5 Pages',
        bestFor: 'VIP & Bespoke Family Tours',
        primaryHex: '#14242E',
        accentHex: '#B8924A',
        surfaceHex: '#FAF8F4',
        highlights: ['Split cover hero & route ribbon', 'Full day-by-day timeline cards', 'Detailed policies & signature block'],
    },
    {
        id: 'magazine',
        name: 'Wanderlust Magazine',
        subtitle: 'Ocean Blue & Sunset Coral',
        pagesLabel: '4–5 Pages',
        bestFor: 'Honeymoons, Leisure & Visual Buyers',
        primaryHex: '#0B4F71',
        accentHex: '#E86A28',
        surfaceHex: '#EFF7FB',
        highlights: ['Full-bleed editorial photo cover', 'Two-column story & photo spreads', 'Boutique property & experience cards'],
    },
    {
        id: 'express',
        name: 'Express Mobile Brief',
        subtitle: 'Shrawello Navy & Action Orange',
        pagesLabel: '2 Pages',
        bestFor: 'WhatsApp Quotes & Quick Decisions',
        primaryHex: '#0F2942',
        accentHex: '#EA580C',
        surfaceHex: '#F4F7FA',
        highlights: ['Price & 1-line daily summary on Page 1', 'Fast phone-friendly scan tables', 'Instant UPI QR & quick sign-off on Page 2'],
    },
];

export interface ItineraryPdfParams {
    tripDetails: any;
    items: any[];
    grandTotal: number;
    finalPrice: number;
    guestCount: number;
    pricePerPax: number;
    accommodations: any[];
    transports: any[];
    destinationName: string;
    masterLocations?: MasterLocation[];
    masterMealPlans?: MasterMealPlan[];
    masterRoomTypes?: MasterRoomType[];
    getMealPlanShortName?: (code?: string) => string;
    getRoomTypeName?: (id?: string) => string;
    itineraryList: { day: number; title: string; desc: string; items: any[] }[];
    // Optional enriched fields from StepReview / Settings / Auth / Master Itinerary
    dayMeta?: Record<number, {
        image?: string;
        notes?: string;
        theme?: string;
        location?: string;
        dayRole?: 'arrival' | 'sightseeing' | 'transfer' | 'leisure' | 'departure';
        startCity?: string;
        endCity?: string;
        overnightCity?: string;
        hotelName?: string;
    }>;
    masterItinerary?: MasterItineraryRecord;
    taxConfig?: TaxConfig;
    taxAmount?: number;
    faqs?: Array<{ q: string; a: string }>;
    validUntilDate?: string;
    currency?: string;
    fxRates?: CurrencyRateMap;
    specialist?: { name?: string; role?: string; phone?: string; email?: string };
    companyInfo?: {
        companyName?: string;
        email?: string;
        phone?: string;
        website?: string;
        bankName?: string;
        bankAccountName?: string;
        bankAccountNumber?: string;
        bankIfsc?: string;
        upiId?: string;
        upiQrImage?: string;
    };
    templateId?: ItineraryPdfTemplateId;
}

export type RGB = [number, number, number];

export const PORTFOLIO_THEME = {
    ink: [20, 36, 46] as RGB,
    inkMid: [51, 65, 85] as RGB,
    inkMuted: [100, 116, 139] as RGB,
    inkSoft: [148, 163, 184] as RGB,
    ivory: [250, 248, 244] as RGB,
    ivoryDeep: [243, 239, 230] as RGB,
    white: [255, 255, 255] as RGB,
    border: [229, 222, 201] as RGB,
    borderSoft: [236, 232, 222] as RGB,
    gold: [184, 146, 74] as RGB,
    goldDeep: [138, 102, 34] as RGB,
    goldTint: [253, 250, 242] as RGB,
    forest: [27, 94, 74] as RGB,
    forestTint: [241, 248, 245] as RGB,
    forestBorder: [187, 224, 210] as RGB,
    amberDeep: [180, 100, 24] as RGB,
    roseDeep: [176, 42, 68] as RGB,
};

export const MAGAZINE_THEME = {
    ocean: [11, 79, 113] as RGB,         // #0B4F71 Shrawello Ocean Blue
    oceanDark: [8, 47, 73] as RGB,       // #082F49 Deep Marine
    oceanTint: [248, 246, 241] as RGB,   // #F8F6F1 Warm Editorial Linen
    coolMist: [239, 247, 251] as RGB,    // #EFF7FB Soft Sea Tint
    sunset: [222, 102, 42] as RGB,       // #DE662A Refined Terracotta Sunset
    sunsetDeep: [176, 68, 18] as RGB,    // #B04412 High-contrast Terracotta
    sunsetTint: [253, 245, 238] as RGB,  // #FDF5EE Warm Sandstone Tint
    goldSoft: [232, 196, 128] as RGB,    // #E8C480 Champagne Gold for dark banners
    ink: [18, 34, 46] as RGB,
    inkMid: [51, 65, 85] as RGB,
    inkMuted: [100, 116, 139] as RGB,
    border: [226, 222, 212] as RGB,
    borderSoft: [238, 235, 228] as RGB,
    forest: [24, 116, 84] as RGB,
    forestTint: [242, 250, 246] as RGB,
    forestBorder: [186, 226, 206] as RGB,
    roseDeep: [159, 18, 57] as RGB,
    roseTint: [255, 245, 246] as RGB,
    roseBorder: [242, 205, 212] as RGB,
    white: [255, 255, 255] as RGB,
};

export const EXPRESS_THEME = {
    navy: [15, 41, 66] as RGB,          // #0F2942 Shrawello Navy
    orange: [234, 88, 12] as RGB,       // #EA580C Action Orange
    orangeDeep: [194, 65, 12] as RGB,   // #C2410C High-contrast Orange
    orangeTint: [255, 247, 237] as RGB, // #FFF7ED
    coolTint: [244, 247, 250] as RGB,   // #F4F7FA
    ink: [15, 23, 42] as RGB,
    inkMid: [51, 65, 85] as RGB,
    inkMuted: [100, 116, 139] as RGB,
    border: [222, 230, 238] as RGB,
    forest: [22, 128, 88] as RGB,
    forestTint: [240, 253, 244] as RGB,
    forestBorder: [182, 232, 206] as RGB,
    roseDeep: [185, 28, 58] as RGB,
    white: [255, 255, 255] as RGB,
};

export const BRAND_DEFAULTS = {
    companyName: 'Shrawello Travel Hub & Events LLP',
    email: 'hello@shrawello.com',
    phone: '+91 94234 15764',
    website: 'shrawello.com',
    bankName: 'KOTAK MAHINDRA BANK',
    bankAccountName: 'SHRAWELLO TRAVEL HUB AND EVENTS LLP',
    bankAccountNumber: '4054789256',
    bankIfsc: 'KKBK0002119',
    upiId: 'shrawello@kotak',
};

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parseIsoPlainDate(dateStr?: string): { year: number; month: number; day: number } | null {
    if (!dateStr) return null;
    const m = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function addDaysCalendar(isoDateStr?: string, offsetDays = 0): { label: string; weekday: string; monthDay: string; shortDay: string } | null {
    const parsed = parseIsoPlainDate(isoDateStr);
    if (!parsed) return null;

    const TemporalApi = (globalThis as any).Temporal;
    if (TemporalApi?.PlainDate) {
        try {
            const plain = TemporalApi.PlainDate.from(parsed).add({ days: offsetDays });
            const weekdayIdx = plain.dayOfWeek === 7 ? 0 : plain.dayOfWeek;
            return {
                label: `${String(plain.day).padStart(2, '0')} ${MONTH_SHORT[plain.month - 1]} ${plain.year}`,
                weekday: WEEKDAY_LONG[weekdayIdx],
                monthDay: `${String(plain.day).padStart(2, '0')} ${MONTH_LONG[plain.month - 1]}`,
                shortDay: `${String(plain.day).padStart(2, '0')} ${MONTH_SHORT[plain.month - 1]}`,
            };
        } catch {
            // Fall through to UTC calendar arithmetic
        }
    }

    const utc = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + offsetDays));
    const y = utc.getUTCFullYear();
    const m = utc.getUTCMonth();
    const d = utc.getUTCDate();
    return {
        label: `${String(d).padStart(2, '0')} ${MONTH_SHORT[m]} ${y}`,
        weekday: WEEKDAY_LONG[utc.getUTCDay()],
        monthDay: `${String(d).padStart(2, '0')} ${MONTH_LONG[m]}`,
        shortDay: `${String(d).padStart(2, '0')} ${MONTH_SHORT[m]}`,
    };
}

export function formatTodayDisplay(): string {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')} ${MONTH_SHORT[now.getMonth()]} ${now.getFullYear()}`;
}

export const cleanText = (str: string): string => {
    if (!str) return '';
    return String(str)
        .replace(/₹/g, 'Rs. ')
        .replace(/[✓✔✗✘✦🏨🏝️🗓️👤🍽️🛏️👥💡🚀•]/g, '')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2013\u2014]/g, '-')
        .replace(/[^\x20-\x7E\t\n\r]/g, '')
        .replace(/\(\s*SUV\s*\(\s*Capacity:\s*([0-9]+)\s*Seats?\s*\)\s*\)/i, '($1-Seater AC SUV)')
        .replace(/\(\s*Capacity:\s*([0-9]+)\s*Seats?\s*\)/i, '($1-Seater AC Vehicle)')
        .replace(/\(\s*\((.*?)\)\s*\)/g, '($1)')
        .replace(/\(\s*\(/g, '(')
        .replace(/\)\s*\)/g, ')')
        .replace(/\s+,/g, ',')
        .replace(/,([^\s0-9])/g, ', $1')
        .replace(/\bTrambakeshwar\b/gi, 'Trimbakeshwar')
        .replace(/\bBhimashanker\b/gi, 'Bhimashankar')
        .replace(/\bGrishneshwar\b/gi, 'Grishneshwar')
        .replace(/\s+/g, ' ')
        .trim();
};

export const cleanTitle = (str: string): string => {
    if (!str) return '';
    return cleanText(str)
        .replace(/[_\s-]*\b\d+\s*Nights?\s*(?:&|and|\/|-)?\s*\d+\s*Days?\b/gi, '')
        .replace(/[_\s]*[0-9]+[ND][\s/-]*[0-9]+[ND]/gi, '')
        .replace(/_[0-9]+[A-Za-z0-9_-]*/g, '')
        .replace(/_/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
};

export const toTitleCase = (str: string): string => {
    const keepUpper = new Set(['AC', 'SUV', 'MPV', 'VIP', 'CP', 'MAP', 'AP', 'EP', 'AI', 'KTDC', 'ID', 'GST', 'UPI', 'II', 'I']);
    return str
        .split(' ')
        .filter(Boolean)
        .map((w, idx) => {
            const upper = w.toUpperCase();
            if (keepUpper.has(upper)) return upper;
            if (idx > 0 && /^(at|to|in|on|of|and|the|for|with|via)$/i.test(w)) return w.toLowerCase();
            return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
        })
        .join(' ');
};

const BOILERPLATE_TITLE_RE = /^(?:total\s*package|package\s*total|grand\s*total|day[\-\s]*by[\-\s]*day\s*itinerary|detailed\s*itinerary|short\s*itinerary|custom(?:\s+(?:itinerary|package|tour|trip))?|untitled(?:\s+itinerary)?|itinerary|tour\s*package|travel\s*proposal|quotation|quote|costing|summary|n\/?a|-+)$/i;
const REF_STOPWORDS = new Set(['THE', 'AND', 'FOR', 'WITH', 'TOUR', 'TRIP', 'PACKAGE', 'CUSTOM', 'TOTAL', 'BESPOKE', 'JOURNEY', 'ITINERARY', 'EDITION', 'CIRCUIT', 'ESCAPE', 'DAYS', 'NIGHTS']);

/**
 * Replaces boilerplate titles (e.g. "TOTAL PACKAGE", "Custom") with a clean destination-led title
 * and generates a meaningful 4-letter reference seed.
 */
export const sanitizeDisplayTitle = (
    rawTitle: string,
    routeString: string,
    totalDays: number,
    totalNights: number
): { title: string; refBase: string } => {
    const cleanedTitle = cleanTitle(rawTitle || '').replace(/^[\s\-–—:|/]+/, '').trim();
    const cleanedRoute = cleanTitle(routeString || '').replace(/^[\s\-–—:|/]+/, '').trim();

    const looksBoilerplate = !cleanedTitle
        || cleanedTitle.length < 3
        || BOILERPLATE_TITLE_RE.test(cleanedTitle)
        || /^(?:total|package|custom)\b/i.test(cleanedTitle) && cleanedTitle.split(/\s+/).length <= 3;

    let finalTitle = cleanedTitle;
    if (looksBoilerplate) {
        const stops = cleanedRoute
            .split(/\s*(?:->|•|\||,|\s-\s)\s*/g)
            .map((s) => cleanText(s))
            .filter((s) => s.length >= 2);
        const uniqueStops = Array.from(new Set(stops));
        if (uniqueStops.length >= 2) {
            finalTitle = `${uniqueStops.slice(0, 3).join(' - ')} Sacred & Heritage Journey`;
            const isSacredGuess = uniqueStops.some((s) => /varanasi|kashi|prayagraj|ayodhya|chitrakoot|shirdi|nashik|tirupati|haridwar|rishikesh|puri|dwarka|ujjain|mathura|vrindavan|bodhgaya|rameswaram|madurai/i.test(s));
            if (!isSacredGuess) {
                finalTitle = `${uniqueStops.slice(0, 3).join(' - ')} Signature Circuit`;
            }
        } else if (uniqueStops.length === 1) {
            const durLabel = totalNights > 0 ? `${totalNights}N/${totalDays}D` : `${totalDays}D`;
            finalTitle = `${uniqueStops[0]} ${durLabel} Escape`;
        } else {
            finalTitle = 'Bespoke Indian Heritage Journey';
        }
    }

    const candidateSource = `${cleanedRoute} ${finalTitle}`.toUpperCase();
    const meaningfulWords = candidateSource
        .replace(/[^A-Z\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !REF_STOPWORDS.has(w));
    const refBase = (meaningfulWords[0] || 'TRIP').slice(0, 4).padEnd(4, 'X');

    return { title: finalTitle, refBase };
};

/**
 * Clamps room count so imported years (e.g. 2027) or outlier integers never leak into accommodation summaries.
 */
export const clampRoomsCount = (
    rawRooms: unknown,
    adults: number,
    totalGuests: number,
    sharingType?: string
): number => {
    const saneAdults = Math.max(1, Number(adults) || Number(totalGuests) || 2);
    const saneGuests = Math.max(saneAdults, Number(totalGuests) || saneAdults);
    const maxSaneRooms = Math.max(10, saneGuests * 2);
    const parsed = Number(rawRooms);

    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= maxSaneRooms) {
        return Math.round(parsed);
    }

    const sharing = String(sharingType || '').toLowerCase();
    if (sharing.includes('single')) return saneGuests;
    if (sharing.includes('triple')) return Math.max(1, Math.ceil(saneGuests / 3));
    if (sharing.includes('quad')) return Math.max(1, Math.ceil(saneGuests / 4));
    return Math.max(1, Math.ceil(saneGuests / 2));
};

/**
 * Normalizes transport vehicle titles and removes duplicated "Dedicated" / "Private" qualifiers.
 */
export const formatFleetTitle = (rawFleet: string): string => {
    const cleaned = cleanText(rawFleet || '').replace(/\s+/g, ' ').trim();
    const core = cleaned
        .replace(/^(?:(?:dedicated|private)\b[\s,-]*)+/i, '')
        .replace(/\b(dedicated|private)\b\s*/gi, '')
        .replace(/\b([a-z]{3,})\s+\1\b/gi, '$1')
        .replace(/\s+/g, ' ')
        .trim();
    return `Dedicated Private ${core || 'AC Vehicle'}`;
};

/**
 * Formats 10-digit or +91 Indian phone numbers cleanly for proposal headers and signature cards.
 */
export const formatPhoneDisplay = (rawPhone: string): string => {
    const cleaned = cleanText(rawPhone || '').trim();
    const digits = cleaned.replace(/\D/g, '');
    if (/^[6-9]\d{9}$/.test(digits)) {
        return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
    }
    if (/^91[6-9]\d{9}$/.test(digits)) {
        return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
    }
    if (/^0[6-9]\d{9}$/.test(digits)) {
        return `+91 ${digits.slice(1, 6)} ${digits.slice(6)}`;
    }
    return cleaned;
};

/**
 * Strips leading punctuation, contradictory time-of-day prefixes (e.g. "Morning -" at 16:30),
 * standalone bare city names, and dummy "Schedule for ..." placeholders from timeline lines.
 */
export const sanitizeTimelineCopy = (
    rawItem: string,
    timeStr = '',
    knownCities: string[] = []
): string => {
    let text = cleanText(rawItem || '')
        .replace(/^[\s\-–—•:|/]+/, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!text) return '';

    if (/^(?:schedule|itinerary|program)\s+for\b/i.test(text)) {
        return '';
    }

    const hourMatch = String(timeStr || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
    if (hourMatch) {
        let hour = parseInt(hourMatch[1], 10);
        const mer = (hourMatch[3] || '').toUpperCase();
        if (mer === 'PM' && hour < 12) hour += 12;
        if (mer === 'AM' && hour === 12) hour = 0;

        if (hour >= 12) {
            text = text.replace(/^(?:early\s+morning|morning|dawn|sunrise)\b[\s\-–—:,/|]*/i, '').trim();
        }
        if (hour >= 17) {
            text = text.replace(/^(?:afternoon|noon|midday)\b[\s\-–—:,/|]*/i, '').trim();
        }
        if (hour < 12) {
            text = text.replace(/^(?:evening|late\s+evening|night)\b[\s\-–—:,/|]*/i, '').trim();
        }
    }

    text = text.replace(/^[\s\-–—•:|/]+/, '').trim();
    if (!text || text.length < 3) return '';

    const normalizedText = text.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
    if (knownCities.some((c) => c.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim() === normalizedText)) {
        return '';
    }

    return text;
};

export interface RegionalClassification {
    isInternational: boolean;
    isKerala: boolean;
    isPilgrimage: boolean;
    isMaharashtra: boolean;
    isKashiCircuit: boolean;
}

/**
 * Classifies the itinerary geography and theme so destination copy matches the booked route.
 */
export const classifyRegionalCircuit = (
    fullSearchText: string,
    destinationNames: string[],
    titleText: string
): RegionalClassification => {
    const search = fullSearchText.toLowerCase();
    const joinedDests = destinationNames.join(' ').toLowerCase();

    const isInternational = /kazakhstan|almaty|astana|dubai|uae|thailand|bangkok|phuket|bali|indonesia|singapore|malaysia|vietnam|baku|azerbaijan|georgia|tbilisi|turkey|istanbul|europe|paris|switzerland|london|maldives|sri lanka|mauritius/i.test(search);
    const isKerala = /kerala|munnar|thekkady|kumarakom|alleppey|alappuzha|kovalam|poovar|kanyakumari|trivandrum|thiruvananthapuram|kochi|cochin|ernakulam|wayanad/i.test(search);
    const isKashiCircuit = !isInternational && /varanasi|kashi|prayagraj|allahabad|ayodhya|chitrakoot|sarnath|vindhyachal|gaya|bodhgaya|haridwar|rishikesh|mathura|vrindavan/i.test(search);
    const isMaharashtra = !isInternational && (
        /shirdi|bhimashankar|trimbak|grishneshwar|ellora|ajanta|pune|nashik|aurangabad/i.test(joinedDests + ' ' + search)
        || (/maharashtra|ashtavinayak/i.test(search) && !isKashiCircuit)
    );
    const isPilgrimage = !isInternational && (
        isKashiCircuit
        || isMaharashtra
        || destinationNames.some((d) => /tirupati|rameshwaram|madurai|puri|jagannath|kedarnath|badrinath|char dham|dwarka|somnath|amritsar|golden temple|vaishno devi|ujjain|mahakaleshwar|omkareshwar/i.test(d))
        || /jyotirlinga|darshan|temple|pilgrimage|sacred|divine|dham|yatra|sangam|aarti/i.test(titleText)
    );

    return {
        isInternational,
        isKerala,
        isPilgrimage,
        isMaharashtra,
        isKashiCircuit,
    };
};

export const DEFAULT_PAYMENT_SCHEDULE: PaymentScheduleStep[] = [
    {
        id: 'pay-token',
        title: '1. Advance Booking Token (25%)',
        description: 'Confirms hotel allocations & dedicated private vehicle immediately.',
    },
    {
        id: 'pay-balance',
        title: '2. Balance Payment (75%)',
        description: 'Payable 15 days prior to departure before final voucher dispatch.',
    },
];

export const PAYMENT_SCHEDULE_PRESETS: Array<{ id: string; label: string; steps: PaymentScheduleStep[] }> = [
    {
        id: 'standard',
        label: '25% / 75% Standard',
        steps: DEFAULT_PAYMENT_SCHEDULE,
    },
    {
        id: 'split_50',
        label: '50% / 50% Equal Split',
        steps: [
            {
                id: 'pay-50a',
                title: '1. Confirmation Deposit (50%)',
                description: 'Locks hotel inventory, transport permits & sightseeing slots immediately.',
            },
            {
                id: 'pay-50b',
                title: '2. Final Balance (50%)',
                description: 'Due 10 days prior to travel before final voucher & chauffeur release.',
            },
        ],
    },
    {
        id: 'three_step',
        label: '30% / 40% / 30% Installments',
        steps: [
            {
                id: 'pay-30a',
                title: '1. Booking Token (30%)',
                description: 'Initiates hotel room blocking and dedicated transport reservation.',
            },
            {
                id: 'pay-40b',
                title: '2. Mid-Milestone (40%)',
                description: 'Payable 25 days before check-in upon hotel confirmation vouchers.',
            },
            {
                id: 'pay-30c',
                title: '3. Final Settlement (30%)',
                description: 'Payable 7 days prior to departure before chauffeur assignment.',
            },
        ],
    },
    {
        id: 'full_advance',
        label: '100% Instant Confirmation',
        steps: [
            {
                id: 'pay-100a',
                title: '1. Full Package Settlement (100%)',
                description: 'Required upon confirmation for peak-season or last-minute travel dates.',
            },
            {
                id: 'pay-100b',
                title: '2. Instant Voucher Guarantee',
                description: 'All hotel confirmations and fleet dispatch details issued within 24 hours.',
            },
        ],
    },
];

export const DEFAULT_CANCELLATION_TIERS: CancellationPolicyTier[] = [
    { id: 'can-1', windowLabel: '30+ Days Before', feeLabel: '10% Fee', subLabel: 'Standard fee', tone: 'emerald' },
    { id: 'can-2', windowLabel: '15 - 29 Days', feeLabel: '25% Cancellation', subLabel: 'Of package value', tone: 'ocean' },
    { id: 'can-3', windowLabel: '7 - 14 Days', feeLabel: '50% Cancellation', subLabel: 'Of package value', tone: 'amber' },
    { id: 'can-4', windowLabel: 'Under 7 Days', feeLabel: '100% Non-refundable', subLabel: 'Or No-show', tone: 'rose' },
];

export const CANCELLATION_POLICY_PRESETS: Array<{ id: string; label: string; tiers: CancellationPolicyTier[] }> = [
    {
        id: 'standard',
        label: 'Standard Tiered',
        tiers: DEFAULT_CANCELLATION_TIERS,
    },
    {
        id: 'flexible',
        label: 'Flexible (Free 30+ Days)',
        tiers: [
            { id: 'can-f1', windowLabel: '30+ Days Before', feeLabel: 'Free Cancellation', subLabel: '100% refundable', tone: 'emerald' },
            { id: 'can-f2', windowLabel: '15 - 29 Days', feeLabel: '20% Cancellation', subLabel: 'Of package value', tone: 'ocean' },
            { id: 'can-f3', windowLabel: '7 - 14 Days', feeLabel: '50% Cancellation', subLabel: 'Of package value', tone: 'amber' },
            { id: 'can-f4', windowLabel: 'Under 7 Days', feeLabel: '100% Non-refundable', subLabel: 'Or No-show', tone: 'rose' },
        ],
    },
    {
        id: 'strict',
        label: 'Peak Season Strict',
        tiers: [
            { id: 'can-s1', windowLabel: '30+ Days Before', feeLabel: '25% Cancellation', subLabel: 'Admin & hold charge', tone: 'ocean' },
            { id: 'can-s2', windowLabel: '15 - 29 Days', feeLabel: '50% Cancellation', subLabel: 'Of package value', tone: 'amber' },
            { id: 'can-s3', windowLabel: 'Under 15 Days', feeLabel: '100% Non-refundable', subLabel: 'Peak hotel commitment', tone: 'rose' },
        ],
    },
];

/**
 * Formats an optional upgrade/addon item into a clean display rate string (e.g. "Rs. 850 / Person" or "On Request").
 */
export const formatAddonRateDisplay = (entry: unknown, currencyPrefix = 'Rs.'): string => {
    if (!entry || typeof entry === 'string') return 'On Request';
    const obj = entry as Record<string, unknown>;
    const customRate = cleanText(String(obj.rateText || ''));
    if (customRate) return customRate;

    const rawPrice = obj.price ?? obj.rate ?? obj.amount;
    const numeric = typeof rawPrice === 'number' ? rawPrice : Number(rawPrice);
    if (Number.isFinite(numeric) && numeric > 0) {
        const unit = cleanText(String(obj.unit || ''));
        return `${currencyPrefix} ${numeric.toLocaleString('en-IN')}${unit ? ` / ${unit}` : ''}`;
    }
    const textPrice = cleanText(String(rawPrice || ''));
    return textPrice || 'On Request';
};

/**
 * Returns structured destination-aware suggested add-ons so Trip Setup and PDF fallback stay in sync.
 */
export const getSuggestedUpgradesForCircuit = (
    classification: RegionalClassification,
    fullSearchText = ''
): ItineraryAddonItem[] => {
    const { isInternational, isKerala, isPilgrimage, isKashiCircuit } = classification;
    const search = fullSearchText.toLowerCase();

    if (isKashiCircuit) {
        return [
            { id: 'upg-k1', label: 'Kashi Vishwanath Sugam Darshan & Ganga Aarti Boat Reserve', price: 850, unit: 'Person' },
            { id: 'upg-k2', label: 'Ganga Pujan & Certified Vedic Pandit Assistance at Sangam', price: 1500, unit: 'Family' },
            { id: 'upg-k3', label: 'Licensed Spiritual Heritage Guide (Varanasi - Prayagraj - Ayodhya)', price: 1800, unit: 'Day' },
            { id: 'upg-k4', label: 'Vehicle Upgrade to Luxury MPV (Innova Crysta / Force Urbania)', price: 0, rateText: 'On Request' },
        ];
    }
    if (isPilgrimage) {
        return [
            { id: 'upg-p1', label: 'Sacred Shrine VIP / Sugam Darshan Fast-Track Pass', price: 500, unit: 'Person' },
            { id: 'upg-p2', label: 'Special Vedic Pooja & Abhishek Priest Assistance', price: 1500, unit: 'Family' },
            { id: 'upg-p3', label: 'Authorized Heritage Guide for Temple Precincts', price: 1800, unit: 'Group' },
            { id: 'upg-p4', label: 'Vehicle Upgrade to Luxury MPV (Innova Crysta / Hycross)', price: 0, rateText: 'On Request' },
        ];
    }
    if (isKerala || /houseboat|munnar|alleppey/i.test(search)) {
        return [
            { id: 'upg-kl1', label: 'Private Kumarakom / Alleppey Deluxe Houseboat Day Cruise (with Lunch)', price: 6500, unit: 'Boat' },
            { id: 'upg-kl2', label: 'Traditional Kathakali & Kalaripayattu Cultural Evening Show', price: 850, unit: 'Guest' },
            { id: 'upg-kl3', label: 'Authentic Kerala Ayurvedic Rejuvenation Spa Session (60 Mins)', price: 2500, unit: 'Guest' },
            { id: 'upg-kl4', label: 'Vehicle Segment Upgrade (Sedan to Toyota Innova Crysta / SUV)', price: 0, rateText: 'On Request' },
        ];
    }
    if (isInternational) {
        return [
            { id: 'upg-i1', label: 'Alpine Cable Car / Gondola Fast-Track VIP Upgrade', price: 1800, unit: 'Person' },
            { id: 'upg-i2', label: 'Scenic Canyon / Mountain 4x4 Guided Excursion', price: 3500, unit: 'Group' },
            { id: 'upg-i3', label: 'Traditional Cultural Dining & Folk Show Experience', price: 2200, unit: 'Person' },
            { id: 'upg-i4', label: 'Dedicated English-Speaking Licensed Destination Guide', price: 2800, unit: 'Day' },
        ];
    }
    return [
        { id: 'upg-d1', label: 'Private Professional Vacation Photographer (Half Day)', price: 4500, unit: 'Session' },
        { id: 'upg-d2', label: 'Special Candlelight Dinner & Bespoke Culinary Setup', price: 3500, unit: 'Couple' },
        { id: 'upg-d3', label: 'Local Certified Heritage Guide for Full-Day Sightseeing', price: 2500, unit: 'Day' },
        { id: 'upg-d4', label: 'Vehicle Segment Upgrade (Sedan to Innova Crysta / SUV)', price: 0, rateText: 'On Request' },
    ];
};

const VALID_TONES = new Set<CancellationTone>(['emerald', 'ocean', 'amber', 'rose']);

/**
 * Sanitizes custom payment schedule milestones or falls back to standard 25% / 75% terms.
 */
export const normalizePaymentSchedule = (raw: unknown): PaymentScheduleStep[] => {
    if (!Array.isArray(raw)) return DEFAULT_PAYMENT_SCHEDULE;
    const cleaned = raw
        .map((entry, idx) => {
            if (!entry || typeof entry !== 'object') return null;
            const obj = entry as Record<string, unknown>;
            const title = cleanText(String(obj.title || ''));
            const description = cleanText(String(obj.description || obj.sub || ''));
            if (!title && !description) return null;
            return {
                id: String(obj.id || `pay-${idx + 1}`),
                title: title || `Payment Stage ${idx + 1}`,
                description: description || 'Due as per booking confirmation schedule.',
            };
        })
        .filter((x): x is PaymentScheduleStep => Boolean(x));

    return cleaned.length > 0 ? cleaned.slice(0, 4) : DEFAULT_PAYMENT_SCHEDULE;
};

/**
 * Sanitizes custom cancellation tiers or falls back to standard 4-tier refund schedule.
 */
export const normalizeCancellationTiers = (raw: unknown): CancellationPolicyTier[] => {
    if (!Array.isArray(raw)) return DEFAULT_CANCELLATION_TIERS;
    const defaultTones: CancellationTone[] = ['emerald', 'ocean', 'amber', 'rose'];
    const cleaned = raw
        .map((entry, idx) => {
            if (!entry || typeof entry !== 'object') return null;
            const obj = entry as Record<string, unknown>;
            const windowLabel = cleanText(String(obj.windowLabel || obj.days || ''));
            const feeLabel = cleanText(String(obj.feeLabel || obj.fee || obj.v || ''));
            const subLabel = cleanText(String(obj.subLabel || obj.sub || ''));
            const rawTone = String(obj.tone || '') as CancellationTone;
            const tone: CancellationTone = VALID_TONES.has(rawTone)
                ? rawTone
                : defaultTones[Math.min(idx, defaultTones.length - 1)];
            if (!windowLabel && !feeLabel) return null;
            return {
                id: String(obj.id || `can-${idx + 1}`),
                windowLabel: windowLabel || `Tier ${idx + 1}`,
                feeLabel: feeLabel || 'As per hotel policy',
                subLabel: subLabel || 'Of package value',
                tone,
            };
        })
        .filter((x): x is CancellationPolicyTier => Boolean(x));

    return cleaned.length > 0 ? cleaned.slice(0, 4) : DEFAULT_CANCELLATION_TIERS;
};

/**
 * Selects destination-accurate highlights, travel advisories, driving tips, and optional add-ons,
 * preferring explicitly saved package highlights/addons when present.
 */
export const buildRegionalCircuitContent = (
    classification: RegionalClassification,
    fullSearchText: string,
    brandPhone: string,
    customHighlights?: unknown[],
    customAddons?: unknown[],
    currencyPrefix = 'Rs.',
    includeOptionalUpgrades = true
): {
    regionalHighlights: Array<{ title: string; note: string }>;
    driveTips: Array<{ lead: string; text: string }>;
    advisoryCards: Array<{ title: string; sub: string; note: string }>;
    optServices: string[][];
} => {
    const { isInternational, isKerala, isPilgrimage, isMaharashtra, isKashiCircuit } = classification;
    const search = fullSearchText.toLowerCase();

    let regionalHighlights: Array<{ title: string; note: string }>;
    const parsedHighlights = Array.isArray(customHighlights)
        ? customHighlights
            .map((entry) => {
                if (typeof entry === 'string') {
                    const c = cleanText(entry);
                    if (!c) return null;
                    const splitIdx = c.search(/\s*[:\-]\s+/);
                    if (splitIdx > 2 && splitIdx <= 38) {
                        return { title: c.slice(0, splitIdx).trim(), note: c.slice(splitIdx).replace(/^[:\-\s]+/, '').trim() };
                    }
                    return { title: c.slice(0, 34), note: c };
                }
                if (entry && typeof entry === 'object') {
                    const obj = entry as Record<string, unknown>;
                    const title = cleanText(String(obj.title || obj.label || ''));
                    const note = cleanText(String(obj.note || obj.description || obj.text || ''));
                    if (title && note) return { title, note };
                }
                return null;
            })
            .filter((x): x is { title: string; note: string } => Boolean(x && x.title && x.note))
        : [];

    if (parsedHighlights.length >= 3) {
        regionalHighlights = parsedHighlights.slice(0, 3);
    } else if (isMaharashtra) {
        regionalHighlights = [
            { title: 'Bhimashankar Jyotirlinga', note: 'Ancient Nagara shrine nestled in the Sahyadri hills, origin of the sacred Bhima river.' },
            { title: 'Ellora Kailasa (Cave 16)', note: 'World-renowned monolithic rock-cut temple sculpted top-down from single basalt rock.' },
            { title: 'Grishneshwar Jyotirlinga', note: 'Revered 12th Jyotirlinga restored by Queen Ahilyabai Holkar in intricate red stone.' },
        ];
    } else if (isKashiCircuit) {
        regionalHighlights = [
            {
                title: 'Kashi Vishwanath & Ganga Aarti',
                note: 'Sacred sunrise ghats, Kashi Vishwanath Corridor darshan & evening Dashashwamedh Maha Aarti.',
            },
            {
                title: /prayagraj|sangam/i.test(search) ? 'Triveni Sangam & Prayagraj' : 'Dedicated Private Mobility',
                note: /prayagraj|sangam/i.test(search)
                    ? 'Holy confluence of Ganga, Yamuna & Saraswati rivers with Bade Hanuman Ji & heritage stops.'
                    : 'Sanitized private AC vehicle with seasoned North India highway chauffeur throughout your yatra.',
            },
            {
                title: /ayodhya/i.test(search) ? 'Ayodhya Shri Ram Janmabhoomi' : 'Senior-Friendly Yatra Pace',
                note: /ayodhya/i.test(search)
                    ? 'Devotional darshan at Shri Ram Mandir, Hanuman Garhi & peaceful Saryu Ghat evening rituals.'
                    : 'Thoughtful temple queue timing, clean highway halts & unrushed evening rest windows.',
            },
        ];
    } else if (isKerala) {
        regionalHighlights = [
            { title: 'Munnar & Periyar Highlands', note: 'Misty emerald tea plantations, Eravikulam viewpoints, spice gardens, and Periyar Lake.' },
            { title: 'Kumarakom & Poovar Waters', note: 'Serene Vembanad backwaters, palm-fringed estuary cruises, and relaxed coastal resorts.' },
            { title: 'Kanyakumari & Heritage Trail', note: 'Triveni Sangam ocean confluence, Vivekananda Rock views, and historic Travancore palaces.' },
        ];
    } else if (isInternational) {
        regionalHighlights = [
            { title: 'Alpine & Canyon Vistas', note: 'Scenic mountain passes, dramatic canyons, cable car ascents, and cultural bazaars.' },
            { title: 'Licensed Chauffeur-Guide', note: 'Private sanitized transport with bilingual local guidance for effortless navigation.' },
            { title: 'Seamless Entry Buffers', note: 'Thoughtfully timed sightseeing windows to enjoy top landmarks without rush.' },
        ];
    } else if (isPilgrimage) {
        regionalHighlights = [
            { title: 'Sacred Temple Darshan', note: 'Timed early morning visits for peaceful sanctum entry and memorable evening aarti rituals.' },
            { title: 'Dedicated Private Mobility', note: 'Sanitized private AC vehicle with seasoned circuit chauffeur throughout your journey.' },
            { title: 'Balanced Senior-Friendly Pace', note: 'Thoughtful refreshment halts, easy drop points & restful accommodation transitions.' },
        ];
    } else {
        regionalHighlights = [
            { title: 'Curated Regional Heritage', note: 'Immersive exploration of celebrated landmarks, scenic viewpoints, and authentic culture.' },
            { title: 'Dedicated Private Mobility', note: 'Sanitized private AC vehicle with seasoned circuit chauffeur throughout your trip.' },
            { title: 'Balanced Sightseeing Pace', note: 'Thoughtful travel buffers with comfort stops and photo breaks for a restful holiday.' },
        ];
    }

    const driveTips = isPilgrimage ? [
        { lead: 'Early Morning Temple Hours:', text: 'We recommend 05:30 AM - 07:00 AM starts to minimize darshan queue wait times.' },
        { lead: 'Highway & Rest Buffers:', text: 'Driving estimates include safe highway speeds and comfortable family refreshment stops.' },
        { lead: 'Departure Punctuality:', text: 'Drop transfer to station or airport includes a 2-hour peak-traffic safety buffer.' },
    ] : isInternational ? [
        { lead: 'Chauffeur Meeting Point:', text: 'Driver-cum-guide greets you at the arrival hall or lobby 15 mins prior to schedule.' },
        { lead: 'Mountain & Excursion Pacing:', text: 'Travel times account for scenic photo halts, weather buffers, and comfort breaks.' },
        { lead: 'International Flight Buffer:', text: 'Airport return transfer is scheduled 3 hours prior to international departure.' },
    ] : [
        { lead: 'Scenic Highway Pacing:', text: 'Driving times include viewpoint stops, tea/coffee halts, and photography breaks.' },
        { lead: 'Punctual Sightseeing Starts:', text: 'Recommended 09:00 AM departure maximizes daylight hours at key attractions.' },
        { lead: 'Departure Transit Buffer:', text: 'Airport or railway drop transfers include a 2-hour traffic safety buffer.' },
    ];

    const advisoryCards = isMaharashtra ? [
        { title: 'Shri Saibaba Sansthan (Shirdi)', sub: 'Darshan: 06:00 AM - 10:00 PM | Kakad Aarti: 04:30 AM', note: 'Sugam Darshan passes bookable online. Deposit mobile phones at designated counters.' },
        { title: 'Bhimashankar Jyotirlinga (Pune Hills)', sub: 'Darshan: 04:30 AM - 12:00 PM & 04:00 PM - 09:30 PM', note: 'Morning Aarti at 04:30 AM. Modest traditional attire recommended inside the sanctum.' },
        { title: 'Trimbakeshwar Jyotirlinga (Nashik)', sub: 'Darshan: 05:30 AM - 09:00 PM | Special Pooja Desk', note: 'Men enter the Garbhagriha in traditional Dhoti / Sovale; sacred Godavari origin site.' },
        { title: 'Grishneshwar & Ellora Caves', sub: 'Temple: 05:30 AM - 09:30 PM | Ellora: 06:00 AM - 06:00 PM', note: 'Traditional dress for inner sanctum. Please note Ellora Caves remain closed on Tuesdays.' },
    ] : isKashiCircuit ? [
        { title: 'Kashi Vishwanath Corridor (Varanasi)', sub: 'Mangala Aarti: 03:00 AM | Darshan: 04:00 AM - 11:00 PM', note: 'Store mobile phones, belts & leather at free corridor lockers; carry original photo ID.' },
        { title: 'Triveni Sangam & Temple (Prayagraj)', sub: 'Boat Hours: 05:30 AM - 06:30 PM | Bade Hanuman Ji', note: 'Sunrise boat rides offer calm waters; confirm boat tariff upfront and keep dry clothes handy.' },
        { title: 'Shri Ram Janmabhoomi (Ayodhya)', sub: 'Darshan Slots: 07:00 AM - 11:30 AM & 02:00 PM - 09:00 PM', note: 'Zero-bag security zone; deposit phones/cameras at free clockrooms and wear modest attire.' },
        { title: 'Ghats & Old-City Access Advisory', sub: 'Dashashwamedh Ganga Aarti: ~06:00 PM Daily', note: 'Arrive 45 mins early for prime ghat seating; e-rickshaws assist seniors inside heritage lanes.' },
    ] : isPilgrimage ? [
        { title: 'Sanctum Attire & Security Rules', sub: 'Modest Traditional Dress Recommended Inside Shrines', note: 'Most major temples restrict leather belts, cameras & phones inside the inner sanctum.' },
        { title: 'Online Darshan & Photo ID Protocol', sub: 'Original Aadhaar / Passport Mandatory for Entry', note: 'Pre-booked Sugam / Special Darshan slots significantly reduce queue waiting time.' },
        { title: 'Senior Comfort & Footwear Storage', sub: 'Early Morning 05:30 AM - 08:00 AM Window Ideal', note: 'Use official temple cloakrooms for footwear; wheelchair / battery cart aid is available on site.' },
        { title: 'Local Transport & Prasad Counters', sub: `24x7 Shrawello Support: ${brandPhone}`, note: 'Purchase offerings from authorized trust counters and follow your chauffeur drop-point pins.' },
    ] : isInternational ? [
        { title: 'Passport & Entry Formalities', sub: 'Minimum 6 Months Passport Validity Required', note: 'Carry printed return flights, hotel vouchers, and 2 blank passport pages for immigration.' },
        { title: 'Currency & International Cards', sub: 'Local Currency & Forex Cards Widely Accepted', note: 'Enable international POS/ATM access before departure; exchange available at arrival hubs.' },
        { title: 'Climate & Layered Packing', sub: 'Mountain & City Temperatures Differ Sharply', note: 'Pack thermal layers, a windproof jacket, UV sunglasses, and comfortable walking footwear.' },
        { title: '24x7 Overseas Liaison Desk', sub: `Direct WhatsApp & Call Helpline: ${brandPhone}`, note: 'Dedicated English-speaking ground liaison active throughout your international journey.' },
    ] : [
        { title: 'Government Identity Protocol', sub: 'Original Photo ID Mandatory at Hotel Check-in', note: 'Original Aadhaar Card, Passport, or Driving License is required for all guests per hospitality regulations.' },
        { title: 'Luggage & Cabin Comfort', sub: 'Standard Soft Bags / Medium Suitcases Recommended', note: 'Right-sized luggage ensures generous trunk fit and relaxed legroom throughout scenic drives.' },
        { title: 'Hill Climate & Ghat Driving', sub: 'Cool Evenings in Hills & Smooth Uphill Pacing', note: 'Carry a light jacket for misty mornings; chauffeur optimizes AC briefly on steep ghat inclines for safety.' },
        { title: 'Hotel Dining & Breakfast Timing', sub: 'Buffet Breakfast Served 07:30 AM - 10:00 AM', note: 'Early packed breakfast can be arranged with one evening prior notice at the hotel front desk.' },
    ];

    const parsedAddons = includeOptionalUpgrades && Array.isArray(customAddons)
        ? customAddons
            .map((entry) => {
                if (typeof entry === 'string') {
                    const c = cleanText(entry);
                    return c ? [c, 'On Request'] : null;
                }
                if (entry && typeof entry === 'object') {
                    const obj = entry as Record<string, unknown>;
                    const name = cleanText(String(obj.title || obj.name || obj.label || ''));
                    if (!name) return null;
                    return [name, formatAddonRateDisplay(obj, currencyPrefix)];
                }
                return null;
            })
            .filter((x): x is string[] => Boolean(x))
        : [];

    const optServices: string[][] = !includeOptionalUpgrades
        ? []
        : parsedAddons.length > 0
            ? parsedAddons.slice(0, 8)
            : getSuggestedUpgradesForCircuit(classification, search).map((item) => [
                item.label,
                formatAddonRateDisplay(item, currencyPrefix),
            ]);

    return { regionalHighlights, driveTips, advisoryCards, optServices };
};

export interface PreparedDayEntry {
    day: number;
    headerText: string;
    shortTitle: string;
    dateLabel: string;
    timeline: Array<{ time: string; text: string }>;
    stayCity: string;
    stayText: string;
    isDepartureDay: boolean;
    tipNote: string;
    photoSplitBase64?: string;
    photoWideBase64?: string;
}

export interface PreparedItineraryContext {
    doc: jsPDF;
    pageW: number;
    pageH: number;
    margin: number;
    contentW: number;
    CONTENT_TOP_Y: number;
    SAFE_BOTTOM_Y: number;
    activeFont: string;
    mediumStyle: 'medium' | 'bold';
    params: ItineraryPdfParams;

    // Brand, Specialist & Bank Info
    brandName: string;
    brandEmail: string;
    brandPhone: string;
    brandWebsite: string;
    bankName: string;
    bankAccountName: string;
    bankAccountNumber: string;
    bankIfsc: string;
    upiId: string;
    specialistName: string;
    specialistRole: string;
    specialistPhone: string;
    specialistEmail: string;
    refCode: string;
    issueDateStr: string;
    clientGreetingName: string;

    // Assets
    emblemBase64: string | null;
    coverPhotoBase64: string | null;
    coverWideBase64: string | null;
    bankQrBase64: string | null;

    // Trip Metadata & Pricing
    currencyCode: CurrencyCode;
    formatPdfMoney: (amountInINR: number) => string;
    destinationNames: string[];
    cleanCircuitNames: string[];
    routeString: string;
    displayTitle: string;
    safeNights: number;
    safeDays: number;
    safeGuests: number;
    roomsCount: number;
    roomSharing: string;
    mealPlanCode: string;
    mealPlanDisplayName: string;
    perPaxAmount: number;
    perDayAmount: number;
    finalPrice: number;
    isTaxIncluded: boolean;
    gstRateLabel: string;
    validUntilDate?: string;

    // Contextual Category Flags
    isInternational: boolean;
    isKerala: boolean;
    isPilgrimage: boolean;
    isMaharashtra: boolean;
    isKashiCircuit: boolean;

    // Structured Data Blocks
    primaryFleetTitle: string;
    fullFleetCircuit: string;
    hotelRows: string[][];
    vehicleRows: string[][];
    preparedDays: PreparedDayEntry[];
    transitMatrix: TransitMatrixResult;
    activeInclusions: string[];
    activeExclusions: string[];
    regionalHighlights: Array<{ title: string; note: string }>;
    driveTips: Array<{ lead: string; text: string }>;
    advisoryCards: Array<{ title: string; sub: string; note: string }>;
    optServices: string[][];
    showOptionalUpgrades: boolean;
    paymentSchedule: PaymentScheduleStep[];
    cancellationTiers: CancellationPolicyTier[];
    faqs: Array<{ q: string; a: string }>;
}

// ─────────────────────────────────────────────────────────────────────────────
// VECTOR DRAWING PRIMITIVES (Shared Across All 3 Templates)
// ─────────────────────────────────────────────────────────────────────────────
export const drawDiamondAccent = (doc: jsPDF, cx: number, cy: number, r = 1.1, col: RGB) => {
    doc.setFillColor(col[0], col[1], col[2]);
    doc.triangle(cx, cy - r, cx + r, cy, cx, cy + r, 'F');
    doc.triangle(cx, cy - r, cx - r, cy, cx, cy + r, 'F');
};

export const drawCheckIcon = (doc: jsPDF, x: number, y: number, col: RGB) => {
    doc.setDrawColor(col[0], col[1], col[2]);
    doc.setLineWidth(0.5);
    doc.line(x, y + 0.8, x + 0.9, y + 1.8);
    doc.line(x + 0.9, y + 1.8, x + 2.5, y - 0.3);
};

export const drawCrossIcon = (doc: jsPDF, x: number, y: number, col: RGB) => {
    doc.setDrawColor(col[0], col[1], col[2]);
    doc.setLineWidth(0.45);
    doc.line(x, y - 0.1, x + 1.9, y + 1.8);
    doc.line(x + 1.9, y - 0.1, x, y + 1.8);
};

export const drawChevron = (doc: jsPDF, x: number, y: number, col: RGB) => {
    doc.setDrawColor(col[0], col[1], col[2]);
    doc.setLineWidth(0.45);
    doc.line(x, y - 1.1, x + 1.2, y);
    doc.line(x + 1.2, y, x, y + 1.1);
};

export const drawBedIcon = (doc: jsPDF, x: number, y: number, col: RGB) => {
    doc.setDrawColor(col[0], col[1], col[2]);
    doc.setLineWidth(0.35);
    doc.line(x, y - 0.8, x, y + 1.2);
    doc.line(x, y + 0.6, x + 3.2, y + 0.6);
    doc.line(x + 3.2, y, x + 3.2, y + 1.2);
    doc.setFillColor(col[0], col[1], col[2]);
    doc.rect(x + 0.3, y - 0.2, 1.0, 0.6, 'F');
};

export const drawCompassPin = (doc: jsPDF, x: number, y: number, col: RGB) => {
    doc.setDrawColor(col[0], col[1], col[2]);
    doc.setLineWidth(0.4);
    doc.circle(x + 1.2, y + 0.2, 1.1, 'S');
    doc.setFillColor(col[0], col[1], col[2]);
    doc.circle(x + 1.2, y + 0.2, 0.4, 'F');
};

export const drawSnapshotIcon = (doc: jsPDF, type: 'clock' | 'users' | 'meal' | 'price', cx: number, cy: number, col: RGB) => {
    doc.setDrawColor(col[0], col[1], col[2]);
    doc.setLineWidth(0.35);
    if (type === 'clock') {
        doc.circle(cx, cy, 1.7, 'S');
        doc.line(cx, cy, cx, cy - 0.9);
        doc.line(cx, cy, cx + 0.8, cy + 0.4);
    } else if (type === 'users') {
        doc.circle(cx - 0.65, cy - 0.75, 0.58, 'S');
        doc.roundedRect(cx - 1.55, cy + 0.2, 1.8, 1.2, 0.45, 0.45, 'S');
        doc.circle(cx + 0.95, cy - 0.55, 0.45, 'S');
        doc.line(cx + 0.45, cy + 0.35, cx + 1.65, cy + 0.35);
        doc.line(cx + 1.65, cy + 0.35, cx + 1.65, cy + 1.25);
    } else if (type === 'meal') {
        doc.circle(cx, cy + 0.1, 1.4, 'S');
        doc.circle(cx, cy + 0.1, 0.7, 'S');
    } else {
        doc.circle(cx, cy, 1.7, 'S');
        doc.setFillColor(col[0], col[1], col[2]);
        doc.circle(cx, cy, 0.55, 'F');
    }
};

export function createTemplatePageTools(
    ctx: PreparedItineraryContext,
    palette: {
        primary: RGB;
        accent: RGB;
        accentText: RGB;
        border: RGB;
        inkMid: RGB;
        inkMuted: RGB;
        headerSubtitle: string;
        rightBadgeTitle: string;
        useCompactContinuationHeader?: boolean;
    }
) {
    const {
        doc,
        pageW,
        pageH,
        margin,
        contentW,
        activeFont,
        mediumStyle,
        emblemBase64,
        refCode,
        issueDateStr,
        brandName,
        brandEmail,
        brandPhone,
        brandWebsite,
        clientGreetingName,
        displayTitle,
        CONTENT_TOP_Y,
        SAFE_BOTTOM_Y,
    } = ctx;

    const drawPageDecorations = (skipTopHeader = false, compactHeader = false) => {
        if (!skipTopHeader && compactHeader) {
            // Sleek thin continuation bookmark on Pages 2+
            doc.setFillColor(...palette.primary);
            doc.roundedRect(margin, 5.2, 6.2, 6.2, 1.1, 1.1, 'F');
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.2);
            doc.setTextColor(...palette.accent);
            doc.text('S', margin + 3.1, 9.4, { align: 'center' });

            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.8);
            doc.setTextColor(...palette.primary);
            const compactTitle = doc.splitTextToSize(displayTitle, contentW * 0.56)[0] || displayTitle;
            doc.text(compactTitle, margin + 8.5, 9.2);

            doc.setFont(activeFont, mediumStyle);
            doc.setFontSize(6.8);
            doc.setTextColor(...palette.inkMuted);
            doc.text(`SHRAWELLO  •  ${refCode}  •  ${issueDateStr}`, pageW - margin, 9.2, { align: 'right' });

            doc.setFillColor(...palette.accent);
            doc.rect(margin, 12.6, 22, 0.5, 'F');
            doc.setDrawColor(...palette.border);
            doc.setLineWidth(0.25);
            doc.line(margin + 22, 12.85, pageW - margin, 12.85);
        } else if (!skipTopHeader) {
            if (emblemBase64) {
                try {
                    doc.addImage(emblemBase64, 'JPEG', margin, 4.2, 8.6, 8.8, undefined, 'FAST');
                } catch { /* fallback below */ }
            } else {
                doc.setFillColor(...palette.primary);
                doc.roundedRect(margin, 4.5, 8.2, 8.2, 1.5, 1.5, 'F');
                doc.setFont(activeFont, 'bold');
                doc.setFontSize(9);
                doc.setTextColor(...palette.accent);
                doc.text('S', margin + 4.1, 10.2, { align: 'center' });
            }

            const textStartX = margin + 10.5;
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(10.5);
            doc.setTextColor(...palette.primary);
            doc.text('SHRAWELLO', textStartX, 8.6);

            doc.setFont(activeFont, mediumStyle);
            doc.setFontSize(6.4);
            doc.setTextColor(...palette.accentText);
            doc.text(palette.headerSubtitle, textStartX, 12.2);

            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.2);
            doc.setTextColor(...palette.accentText);
            doc.text(palette.rightBadgeTitle, pageW - margin, 8.0, { align: 'right' });

            doc.setFont(activeFont, 'normal');
            doc.setFontSize(6.8);
            doc.setTextColor(...palette.inkMuted);
            doc.text(`${refCode}   |   ISSUED: ${issueDateStr}`, pageW - margin, 12.2, { align: 'right' });

            doc.setFillColor(...palette.accent);
            doc.rect(margin, 15.2, 34, 0.55, 'F');
            doc.setDrawColor(...palette.border);
            doc.setLineWidth(0.25);
            doc.line(margin + 34, 15.5, pageW - margin, 15.5);
        }

        // Running Footer
        doc.setDrawColor(...palette.border);
        doc.setLineWidth(0.25);
        doc.line(margin, pageH - 13.5, pageW - margin, pageH - 13.5);

        doc.setFont(activeFont, mediumStyle);
        doc.setFontSize(7.2);
        doc.setTextColor(...palette.inkMid);
        doc.text(`${brandName}   |   ${brandEmail}   |   ${brandPhone}   |   ${brandWebsite}`, margin, pageH - 9.0);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(...palette.inkMuted);
        doc.text(
            `© ${new Date().getFullYear()} ${brandName}. Bespoke travel proposal prepared exclusively for ${clientGreetingName}.`,
            margin,
            pageH - 5.0
        );
    };

    const drawSectionHeading = (title: string, yPos: number, eyebrow?: string): number => {
        let curY = yPos;
        if (eyebrow) {
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(...palette.accentText);
            doc.text(eyebrow.toUpperCase(), margin, curY);
            curY += 4.0;
        }
        drawDiamondAccent(doc, margin + 1.2, curY - 1.1, 1.1, palette.accent);
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(11.0);
        doc.setTextColor(...palette.primary);
        doc.text(title, margin + 4.5, curY);
        curY += 2.2;
        doc.setDrawColor(...palette.border);
        doc.setLineWidth(0.25);
        doc.line(margin, curY, pageW - margin, curY);
        doc.setFillColor(...palette.accent);
        doc.rect(margin, curY - 0.3, 24, 0.6, 'F');
        return curY + 4.2;
    };

    const startNewPage = (skipTopHeader = false) => {
        doc.addPage();
        const useCompact = Boolean(palette.useCompactContinuationHeader);
        drawPageDecorations(skipTopHeader, useCompact);
        return useCompact && !skipTopHeader ? 17.5 : CONTENT_TOP_Y;
    };

    const ensureSpace = (currentY: number, neededH: number, continuationTitle?: string): number => {
        if (currentY + neededH <= SAFE_BOTTOM_Y) return currentY;
        let nextY = startNewPage();
        if (continuationTitle) {
            nextY = drawSectionHeading(continuationTitle, nextY + 1.5);
        }
        return nextY;
    };

    const finalizePageNumbers = () => {
        const totalPages = typeof (doc as any).getNumberOfPages === 'function'
            ? (doc as any).getNumberOfPages()
            : ((doc as any).internal?.getNumberOfPages ? (doc as any).internal.getNumberOfPages() : (doc.internal.pages.length - 1));
        for (let p = 1; p <= totalPages; p++) {
            doc.setPage(p);
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.2);
            doc.setTextColor(...palette.primary);
            doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 9.0, { align: 'right' });
        }
    };

    return { drawPageDecorations, drawSectionHeading, startNewPage, ensureSpace, finalizePageNumbers };
}

export function savePreparedItineraryPdf(ctx: PreparedItineraryContext, suffix?: string) {
    const rawFileTitle = cleanTitle(ctx.displayTitle || ctx.params.tripDetails.title || 'Trip') || 'Trip';
    const safeFileTitle = rawFileTitle.replace(/\s+/g, '_').slice(0, 48);
    const tag = suffix ? `_${suffix}` : '';
    const filename = `Itinerary_${safeFileTitle}${tag}_${ctx.params.tripDetails.startDate || 'draft'}.pdf`;
    ctx.doc.save(filename);
}

// ─────────────────────────────────────────────────────────────────────────────
// UNIFIED PREPARATION ENGINE (Runs Once Across All 3 Templates)
// ─────────────────────────────────────────────────────────────────────────────
export async function prepareItineraryPdfContext(params: ItineraryPdfParams): Promise<PreparedItineraryContext> {
    const {
        tripDetails,
        items,
        finalPrice,
        guestCount,
        pricePerPax,
        accommodations,
        transports,
        destinationName,
        masterLocations,
        getMealPlanShortName,
        getRoomTypeName = (id) => id || 'Deluxe Room',
        itineraryList,
        dayMeta = {},
        taxConfig,
        taxAmount = 0,
        faqs = [],
        validUntilDate,
        specialist,
        companyInfo,
    } = params;

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 14;
    const contentW = pageW - (margin * 2);
    const CONTENT_TOP_Y = 21;
    const SAFE_BOTTOM_Y = pageH - 18.5;

    const brandName = companyInfo?.companyName?.trim() || BRAND_DEFAULTS.companyName;
    const brandEmail = companyInfo?.email?.trim() || BRAND_DEFAULTS.email;
    const brandPhone = companyInfo?.phone?.trim() || BRAND_DEFAULTS.phone;
    const brandWebsite = (companyInfo?.website?.trim() || BRAND_DEFAULTS.website).replace(/^https?:\/\//i, '');
    const bankName = companyInfo?.bankName?.trim() || BRAND_DEFAULTS.bankName;
    const bankAccountName = companyInfo?.bankAccountName?.trim() || BRAND_DEFAULTS.bankAccountName;
    const bankAccountNumber = companyInfo?.bankAccountNumber?.trim() || BRAND_DEFAULTS.bankAccountNumber;
    const bankIfsc = companyInfo?.bankIfsc?.trim() || BRAND_DEFAULTS.bankIfsc;
    const upiId = companyInfo?.upiId?.trim() || BRAND_DEFAULTS.upiId;
    const qrSourceUrl = companyInfo?.upiQrImage?.trim() || '/pdf_assets/bank_qr.jpg';

    // Fetch blob cache so multi-aspect crops of the same image never download twice
    const blobPromiseCache = new Map<string, Promise<Blob | null>>();
    const fetchCachedBlob = (url: string): Promise<Blob | null> => {
        if (!url || typeof window === 'undefined' || typeof fetch !== 'function') return Promise.resolve(null);
        const existing = blobPromiseCache.get(url);
        if (existing) return existing;
        const p = fetch(url, { signal: AbortSignal.timeout(7000) })
            .then(async (res) => {
                if (!res.ok) return null;
                const blob = await res.blob();
                if (!blob || blob.size < 200 || blob.type.includes('html')) return null;
                return blob;
            })
            .catch(() => null);
        blobPromiseCache.set(url, p);
        return p;
    };

    const loadProcessedImage = async (
        url?: string,
        opts?: { targetAspect?: number; maxPx?: number; cropRect?: { sx: number; sy: number; sw: number; sh: number } }
    ): Promise<string | null> => {
        if (!url || typeof window === 'undefined' || typeof document === 'undefined') return null;
        try {
            let blobUrl: string | null = null;
            let srcToLoad = url;
            if (!url.startsWith('data:')) {
                const blob = await fetchCachedBlob(url);
                if (!blob) return null;
                blobUrl = URL.createObjectURL(blob);
                srcToLoad = blobUrl;
            }

            const result = await new Promise<string | null>((resolve) => {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => {
                    try {
                        if (!img.naturalWidth || !img.naturalHeight) {
                            resolve(null);
                            return;
                        }
                        let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
                        if (opts?.cropRect) {
                            sx = Math.round(img.naturalWidth * opts.cropRect.sx);
                            sy = Math.round(img.naturalHeight * opts.cropRect.sy);
                            sw = Math.round(img.naturalWidth * opts.cropRect.sw);
                            sh = Math.round(img.naturalHeight * opts.cropRect.sh);
                        } else if (opts?.targetAspect) {
                            const srcAspect = sw / sh;
                            if (srcAspect > opts.targetAspect) {
                                const nextW = sh * opts.targetAspect;
                                sx = Math.round((sw - nextW) / 2);
                                sw = Math.round(nextW);
                            } else if (srcAspect < opts.targetAspect) {
                                const nextH = sw / opts.targetAspect;
                                sy = Math.round((sh - nextH) / 2);
                                sh = Math.round(nextH);
                            }
                        }

                        const maxDim = opts?.maxPx || 900;
                        const scale = Math.min(1, maxDim / Math.max(sw, sh));
                        const outW = Math.max(1, Math.round(sw * scale));
                        const outH = Math.max(1, Math.round(sh * scale));

                        const canvas = document.createElement('canvas');
                        canvas.width = outW;
                        canvas.height = outH;
                        const ctx2d = canvas.getContext('2d');
                        if (!ctx2d) {
                            resolve(null);
                            return;
                        }
                        ctx2d.fillStyle = '#FFFFFF';
                        ctx2d.fillRect(0, 0, outW, outH);
                        ctx2d.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
                        resolve(canvas.toDataURL('image/jpeg', 0.88));
                    } catch {
                        resolve(null);
                    }
                };
                img.onerror = () => resolve(null);
                img.src = srcToLoad;
            });

            if (blobUrl) URL.revokeObjectURL(blobUrl);
            return result;
        } catch {
            return null;
        }
    };

    const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
        const bytes = new Uint8Array(buffer);
        const chunkSize = 8192;
        const parts: string[] = [];
        for (let i = 0; i < bytes.byteLength; i += chunkSize) {
            const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
            parts.push(String.fromCharCode(...chunk));
        }
        return window.btoa(parts.join(''));
    };

    const loadBinaryBase64 = async (url: string): Promise<string | null> => {
        if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
            if (!res.ok) return null;
            const buf = await res.arrayBuffer();
            return arrayBufferToBase64(buf);
        } catch {
            return null;
        }
    };

    const destinationNames: string[] = (tripDetails.destinations && tripDetails.destinations.length > 0)
        ? tripDetails.destinations
            .map((d: any) => masterLocations?.find((l) => String(l.id) === String(d.locationId))?.name || d.locationId)
            .filter(Boolean)
            .map(cleanText)
        : [cleanText(destinationName)].filter(Boolean);

    const fullSearchText = `${tripDetails.title || ''} ${destinationName || ''} ${destinationNames.join(' ')} ${tripDetails.destination || ''}`.toLowerCase();
    const regional = classifyRegionalCircuit(fullSearchText, destinationNames, tripDetails.title || '');
    const { isInternational, isKerala, isPilgrimage, isMaharashtra, isKashiCircuit } = regional;

    const rawCoverUrl = String(tripDetails.coverImage || '').trim();
    const isUntouchedBoatPlaceholder = /photo-1476514525535-07fb3b4ae5f1/i.test(rawCoverUrl);
    const shouldSkipCoverPhoto = !rawCoverUrl
        || rawCoverUrl.includes('circuit_banner.jpg')
        || (isUntouchedBoatPlaceholder && !isInternational && (
            isPilgrimage
            || isKashiCircuit
            || isMaharashtra
            || /varanasi|kashi|ayodhya|prayagraj|shirdi|nashik|jaipur|udaipur|rajasthan|temple|heritage|desert/i.test(fullSearchText)
        ));
    const coverImageUrl = shouldSkipCoverPhoto ? '' : rawCoverUrl;

    const dayNumbers = itineraryList.map((d) => d.day);
    const galleryUrls: string[] = Array.isArray(tripDetails.gallery) ? tripDetails.gallery.filter(Boolean) : [];
    const dayImageUrls = dayNumbers.map((dNum, idx) => {
        const explicit = dayMeta?.[dNum]?.image;
        if (explicit) return explicit;
        if (galleryUrls.length > 0 && idx < galleryUrls.length) return galleryUrls[idx];
        return '';
    });

    // Skip expensive wide-cover/wide-day crops when building Express Brief (fast 2-page mode)
    const needMagazineCrops = params.templateId === 'magazine';

    const [
        emblemBase64,
        coverPhotoBase64,
        coverWideBase64,
        bankQrBase64,
        fontRegularBase64,
        fontBoldBase64,
        fontMediumBase64,
        ...dayPhotoResults
    ] = await Promise.all([
        loadProcessedImage('/logo.png', { cropRect: { sx: 0.25, sy: 0.04, sw: 0.50, sh: 0.65 }, maxPx: 260 }).catch(() => null),
        coverImageUrl && params.templateId !== 'express'
            ? loadProcessedImage(coverImageUrl, { targetAspect: 74 / 52, maxPx: 920 }).catch(() => null)
            : Promise.resolve(null),
        coverImageUrl && needMagazineCrops
            ? loadProcessedImage(coverImageUrl, { targetAspect: 182 / 104, maxPx: 1100 }).catch(() => null)
            : Promise.resolve(null),
        loadProcessedImage(qrSourceUrl, { cropRect: { sx: 0.04, sy: 0.02, sw: 0.92, sh: 0.80 }, maxPx: 420 }).catch(() => null),
        loadBinaryBase64('/fonts/GoogleSans-Regular.ttf').catch(() => null),
        loadBinaryBase64('/fonts/GoogleSans-Bold.ttf').catch(() => null),
        loadBinaryBase64('/fonts/GoogleSans-Medium.ttf').catch(() => null),
        ...dayImageUrls.map((u) => {
            if (!u || params.templateId === 'express') return Promise.resolve({ split: null, wide: null });
            if (needMagazineCrops) {
                return Promise.all([
                    loadProcessedImage(u, { targetAspect: 44 / 28, maxPx: 480 }).catch(() => null),
                    loadProcessedImage(u, { targetAspect: 62 / 42, maxPx: 620 }).catch(() => null),
                ]).then(([split, wide]) => ({ split, wide }));
            }
            return loadProcessedImage(u, { targetAspect: 44 / 28, maxPx: 480 })
                .then((split) => ({ split, wide: null }))
                .catch(() => ({ split: null, wide: null }));
        }),
    ]);

    const daySplitMap = new Map<number, string>();
    const dayWideMap = new Map<number, string>();
    dayNumbers.forEach((dNum, idx) => {
        const res = dayPhotoResults[idx] as { split: string | null; wide: string | null } | undefined;
        if (res?.split) daySplitMap.set(dNum, res.split);
        if (res?.wide) dayWideMap.set(dNum, res.wide);
    });

    if (fontRegularBase64) {
        try {
            doc.addFileToVFS('GoogleSans-Regular.ttf', fontRegularBase64);
            doc.addFont('GoogleSans-Regular.ttf', 'GoogleSans', 'normal');
        } catch { /* fallback to helvetica */ }
    }
    if (fontBoldBase64) {
        try {
            doc.addFileToVFS('GoogleSans-Bold.ttf', fontBoldBase64);
            doc.addFont('GoogleSans-Bold.ttf', 'GoogleSans', 'bold');
        } catch { /* fallback to helvetica */ }
    }
    if (fontMediumBase64) {
        try {
            doc.addFileToVFS('GoogleSans-Medium.ttf', fontMediumBase64);
            doc.addFont('GoogleSans-Medium.ttf', 'GoogleSans', 'medium');
        } catch { /* fallback to helvetica */ }
    }

    const activeFont = (fontRegularBase64 || fontBoldBase64) ? 'GoogleSans' : 'helvetica';
    const mediumStyle: 'medium' | 'bold' = (fontMediumBase64 || activeFont === 'GoogleSans') ? 'medium' : 'bold';

    const mealPlanCode = String(tripDetails.mealPlanCode || 'CP').trim().toUpperCase();
    const resolveMealPlanName = (code?: string): string => {
        const c = String(code || 'CP').trim().toUpperCase();
        const fallbackMap: Record<string, string> = {
            EP: 'Room Only',
            CP: 'Breakfast Included',
            MAP: 'Breakfast & Dinner',
            AP: 'All Meals Included',
            AI: 'All Inclusive',
        };
        const provided = getMealPlanShortName ? cleanText(getMealPlanShortName(code)) : '';
        if (provided && provided.toUpperCase() !== c) return provided;
        return fallbackMap[c] || provided || 'Breakfast Included';
    };
    const mealPlanDisplayName = resolveMealPlanName(tripDetails.mealPlanCode);

    const normalizeDayHeaderTitle = (rawTitle: string): string => {
        let t = cleanText(rawTitle)
            .replace(/^DAY\s*0?\d+\s*[-:|]*\s*/i, '')
            .replace(/^[\s\-–—•:|/]+/, '')
            .replace(/[\s\-–—•:|/]+$/, '')
            .trim();
        const knownLocWords = [
            ...destinationNames.map((n) => n.split(/[\s(]+/)[0]).filter((w) => w.length >= 4),
            'Ernakulam', 'Kochi', 'Cochin', 'Munnar', 'Thekkady', 'Kumarakom', 'Alleppey',
            'Kovalam', 'Poovar', 'Kanyakumari', 'Thiruvananthapuram', 'Trivandrum',
            'Varanasi', 'Prayagraj', 'Ayodhya', 'Chitrakoot', 'Jaipur', 'Udaipur', 'Jodhpur',
            'Srinagar', 'Gulmarg', 'Pahalgam', 'Shimla', 'Manali', 'Shirdi', 'Nashik', 'Pune', 'Mumbai',
        ];
        const uniqueWords = Array.from(new Set(knownLocWords));
        uniqueWords.forEach((cityA) => {
            uniqueWords.forEach((cityB) => {
                if (cityA.toLowerCase() === cityB.toLowerCase()) return;
                const pairRe = new RegExp(`\\b(${cityA})\\s+(${cityB})\\b`, 'gi');
                t = t.replace(pairRe, '$1 - $2');
            });
        });
        t = t.replace(/\s*-\s*/g, ' - ');
        return toTitleCase(t);
    };

    const routeString = destinationNames.length > 0
        ? destinationNames.join(' - ')
        : cleanTitle(tripDetails.title || 'Curated Holiday Circuit');
    const cleanCircuitNames = destinationNames.map((n) => n.replace(/\s*\([^)]*\)/g, '').trim());

    const safeNights = Math.max(0, Number(tripDetails.nights ?? Math.max(0, (Number(tripDetails.days) || 1) - 1)));
    const safeDays = Math.max(1, Number(tripDetails.days || safeNights + 1));
    const safeGuests = Math.max(1, Number(guestCount) || 1);
    const roomSharing = tripDetails.roomSharing || 'Double';
    const roomsCount = clampRoomsCount(tripDetails.roomsCount, Number(tripDetails.adults) || safeGuests, safeGuests, roomSharing);

    const sanitizedTitleInfo = sanitizeDisplayTitle(tripDetails.title || '', routeString, safeDays, safeNights);
    const displayTitle = sanitizedTitleInfo.title.toUpperCase();

    const perPaxAmount = pricePerPax || Math.round(finalPrice / safeGuests);
    const perDayAmount = Math.round(perPaxAmount / safeDays);
    const supportedPdfCurrencies: CurrencyCode[] = ['INR', 'USD', 'AED', 'EUR', 'GBP'];
    const rawCurr = String(params.currency || 'INR').toUpperCase();
    const currencyCode: CurrencyCode = supportedPdfCurrencies.includes(rawCurr as CurrencyCode)
        ? (rawCurr as CurrencyCode)
        : 'INR';
    const formatPdfMoney = (amountInINR: number) =>
        formatPdfCurrencyAmount(amountInINR, currencyCode, params.fxRates);

    const totalGstPct = (Number(taxConfig?.cgstPercent) || 0) + (Number(taxConfig?.sgstPercent) || 0) + (Number(taxConfig?.igstPercent) || 0);
    const effectiveTaxMode = taxConfig?.taxMode || (taxConfig?.gstOnTotal === false ? 'markup' : 'total');
    const isTaxIncluded = effectiveTaxMode === 'total'
        ? (taxAmount > 0 || totalGstPct > 0)
        : effectiveTaxMode === 'markup'
            ? taxAmount > 0
            : false;
    const gstRateLabel = effectiveTaxMode === 'none'
        ? 'Taxes Excluded'
        : effectiveTaxMode === 'markup'
            ? 'GST on Service Markup'
            : (totalGstPct > 0 ? `${totalGstPct}% GST` : '5% GST');

    // Transportation fleet
    const transportList = items.filter((i) => i.type === 'transport' || i.type === 'flight');
    const isTransferActivity = (str: string) => /transfer|pickup|drop|drive to|return drive|lunch break|lunch stop|excursion to|walking tour/i.test(str);
    const explicitVehicles = transportList.map((t) => t.transportDetails?.vehicleType).filter(Boolean).map(cleanText);
    const vehicleMatches = transportList
        .map((t) => {
            const m = (t.title || '').match(/\b(sedan|suv|innova\s*crysta|innova|ertiga|tempo\s*traveller|coach|mini\s*bus|swift\s*dzire|etios|hycross|luxury\s*van|private\s*ac\s*vehicle)\b/i);
            return m ? cleanText(m[0]) : null;
        })
        .filter(Boolean) as string[];

    let rawFleetName = 'Private AC Vehicle';
    if (explicitVehicles.length > 0) {
        rawFleetName = explicitVehicles[0];
    } else if (vehicleMatches.length > 0) {
        const cleanMatch = vehicleMatches[0].replace(/^(?:private\s+ac|dedicated|private)\s+/i, '').trim();
        rawFleetName = `Private AC ${toTitleCase(cleanMatch || 'Vehicle')}`;
    } else {
        const nonTransfer = Array.from(new Set(transportList.map((t) => cleanText(t.title)).filter((t) => !isTransferActivity(t))));
        if (nonTransfer.length > 0) rawFleetName = nonTransfer[0];
        else if (safeGuests <= 3) rawFleetName = 'Private AC Sedan (Comfort 4-Seater)';
        else if (safeGuests <= 6) rawFleetName = 'Private AC SUV / Innova Crysta (6-7 Seater)';
        else rawFleetName = 'Private AC Tempo Traveller / Luxury Coach';
    }
    const primaryFleetTitle = formatFleetTitle(rawFleetName);

    const fullFleetCircuit = (() => {
        const parts = [...cleanCircuitNames];
        if (isKerala) {
            if (!parts.some((p) => /kochi|cochin|ernakulam/i.test(p))) parts.unshift('Kochi');
            if (/kanyakumari/i.test(fullSearchText) && !parts.some((p) => /kanyakumari/i.test(p))) {
                const tvIdx = parts.findIndex((p) => /trivandrum|thiruvananthapuram/i.test(p));
                if (tvIdx >= 0) parts.splice(tvIdx, 0, 'Kanyakumari');
                else parts.push('Kanyakumari');
            }
            if (!/kochi|cochin|ernakulam/i.test(parts[parts.length - 1] || '')) parts.push('Kochi Departure');
        }
        return parts.join(' - ');
    })();

    // Hotels table rows (Single Source of Truth: Master stays / validated hotels, never narrative sentences)
    const validHotels = accommodations.filter((a) => {
        const t = (a.title || '').toLowerCase();
        return !/^(breakfast|lunch|dinner|meal|check-out|early breakfast)/i.test(t) && !t.includes('drop-off') && !isNarrativeHotelFakeName(a.hotelDetails?.hotelName || a.title);
    });

    const hotelRows: string[][] = [];
    const ensureSimilarSuffix = (name: string) => (/\s*\/\s*Similar$/i.test(name) ? name : `${name} / Similar`);
    const masterLegs = Array.isArray(params.masterItinerary?.hotelsByStayLeg) ? params.masterItinerary!.hotelsByStayLeg : [];

    if (tripDetails.destinations && tripDetails.destinations.length > 0) {
        let currentDayCounter = 1;
        tripDetails.destinations.forEach((leg: any, legIdx: number) => {
            const locName = cleanText(masterLocations?.find((l) => String(l.id) === String(leg.locationId))?.name || leg.locationId);
            const masterLeg = masterLegs.find((ml) => ml.city && ml.city.toLowerCase() === locName.toLowerCase()) || masterLegs[legIdx];
            const legHotel = validHotels.find((i) => i.day === currentDayCounter)
                || validHotels.find((i) => cleanText(i.title).toLowerCase().includes(locName.toLowerCase()))
                || validHotels[legIdx]
                || null;
            const candidateHotel = masterLeg?.hotelName
                || legHotel?.hotelDetails?.hotelName
                || (legHotel ? cleanText(legHotel.title) : '');
            const normalizedHotel = normalizeCleanHotelLabel(candidateHotel, locName);
            const roomTypeDesc = (legHotel?.roomTypeId ? getRoomTypeName(legHotel.roomTypeId) : '') || masterLeg?.roomCategory || 'Deluxe Room';
            const roomWord = roomsCount === 1
                ? roomTypeDesc.replace(/\bRooms$/i, 'Room')
                : roomTypeDesc.replace(/\bRoom$/i, 'Rooms');
            hotelRows.push([
                locName,
                `${leg.nights} Night${leg.nights > 1 ? 's' : ''}`,
                ensureSimilarSuffix(normalizedHotel.hotelName),
                `${roomsCount} ${roomWord} (${roomSharing} Sharing)`,
            ]);
            currentDayCounter += leg.nights || 1;
        });
    } else if (masterLegs.length > 0) {
        masterLegs.forEach((ml) => {
            const normalizedHotel = normalizeCleanHotelLabel(ml.hotelName, ml.city);
            hotelRows.push([
                ml.city || cleanText(destinationName),
                `${ml.nights} Night${ml.nights > 1 ? 's' : ''}`,
                ensureSimilarSuffix(normalizedHotel.hotelName),
                `${roomsCount} ${ml.roomCategory || (roomsCount === 1 ? 'Deluxe Room' : 'Deluxe Rooms')} (${roomSharing} Sharing)`,
            ]);
        });
    } else if (validHotels.length > 0) {
        const uniqueHotels = Array.from(new Set(validHotels.map((h) => normalizeCleanHotelLabel(h.hotelDetails?.hotelName || cleanText(h.title), cleanText(destinationName)).hotelName)));
        uniqueHotels.forEach((hTitle) => {
            hotelRows.push([
                cleanText(destinationName),
                `${safeNights} Nights`,
                ensureSimilarSuffix(hTitle),
                `${roomsCount} Deluxe ${roomsCount === 1 ? 'Room' : 'Rooms'} (${roomSharing} Sharing)`,
            ]);
        });
    } else {
        hotelRows.push([
            cleanText(destinationName),
            `${safeNights} Nights`,
            'Handpicked 3/4-Star Hotel / Similar',
            `${roomsCount} Deluxe ${roomsCount === 1 ? 'Room' : 'Rooms'} (${roomSharing} Sharing)`,
        ]);
    }

    const vehicleRows: string[][] = [
        [
            '1',
            `${primaryFleetTitle} (${safeGuests <= 3 ? 'Max 3-4 Pax + Luggage' : safeGuests <= 6 ? 'Max 6 Pax + Luggage' : 'Group Coach'})`,
            `${safeDays} Days`,
            `${fullFleetCircuit} - Complete airport/station pickups, drops, sightseeing transfers, tolls, parking & chauffeur allowance included.`,
        ],
    ];
    if (transportList.some((t) => /luggage/i.test(t.title || ''))) {
        vehicleRows.push([
            '2',
            'Dedicated Luggage Support Vehicle',
            'As Scheduled',
            'Dedicated baggage escort between arrival hub, hotels & departure point.',
        ]);
    }

    // Prepare Day Cards
    const isHotelMetadataNoise = (str: string) => /^\d+(?:\.\d+)?\s+Hotel\b/i.test(str.trim()) || /\bHotel\s+\d+\s+(Single|Double|Triple|Quad)\s+Sharing\b/i.test(str);
    const visitedHotels = new Set<string>();
    const knownCityTokens = Array.from(new Set([
        ...cleanCircuitNames,
        ...destinationNames,
        'Varanasi', 'Prayagraj', 'Ayodhya', 'Chitrakoot', 'Kochi', 'Munnar', 'Thekkady',
        'Kumarakom', 'Alleppey', 'Kovalam', 'Poovar', 'Kanyakumari', 'Shirdi', 'Nashik', 'Pune', 'Mumbai',
    ].filter(Boolean)));

    // Map each night number -> destination city cleanly so stayCity never prints a hotel sentence or hotel name
    const nightCityByDay = new Map<number, string>();
    if (Array.isArray(tripDetails.destinations) && tripDetails.destinations.length > 0) {
        let dayPtr = 1;
        tripDetails.destinations.forEach((leg: any) => {
            const locName = cleanText(masterLocations?.find((l) => String(l.id) === String(leg.locationId))?.name || leg.locationId);
            const nightsCount = Math.max(1, Number(leg.nights) || 1);
            for (let k = 0; k < nightsCount; k++) {
                if (locName) nightCityByDay.set(dayPtr, locName);
                dayPtr++;
            }
        });
    }

    const preparedDays: PreparedDayEntry[] = itineraryList.map((dayObj) => {
        const metaDay = dayMeta?.[dayObj.day];
        const masterDay = params.masterItinerary?.daysPlan?.find((d) => d.dayNumber === dayObj.day);
        // CRITICAL: Never match middle-trip intercity "Departure & Sangam Darshan" as tour-ending Departure Day!
        const isLastDay = Boolean(
            metaDay?.dayRole === 'departure'
            || masterDay?.dayRole === 'departure'
            || (safeDays > 1 && dayObj.day === safeDays)
            || (safeDays === 1 && /tour\s*concludes|airport\s*drop/i.test(dayObj.title || ''))
        );
        const stayCityRaw = cleanText(
            metaDay?.overnightCity
            || metaDay?.location
            || masterDay?.overnightCity
            || nightCityByDay.get(dayObj.day)
            || destinationNames[Math.min(dayObj.day - 1, Math.max(0, destinationNames.length - 1))]
            || cleanText(destinationName)
        ).replace(/^stay\s+at\s+/i, '').trim();
        const stayCity = stayCityRaw || cleanText(destinationName);

        const normalizedHeader = normalizeDayHeaderTitle(dayObj.title || '');
        const calendarDate = addDaysCalendar(tripDetails.startDate, dayObj.day - 1);
        const dateSegment = calendarDate && !/monday|tuesday|wednesday|thursday|friday|saturday|sunday/i.test(normalizedHeader)
            ? `${calendarDate.weekday}, ${calendarDate.monthDay}: `
            : '';
        const headerText = `DAY ${String(dayObj.day).padStart(2, '0')}  |  ${(dateSegment + normalizedHeader).toUpperCase()}`;
        const shortTitle = normalizedHeader.replace(/^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)[^:]*:\s*/i, '').trim() || `Day ${dayObj.day}`;

        const timelineEntries: Array<{ time: string; text: string }> = [];
        const seenTexts = new Set<string>();
        const strippedCompareHeader = shortTitle.toLowerCase().replace(/[^a-z0-9]/g, '');

        const isRedundant = (str: string, hasExtraDetail: boolean, totalCandidateCount: number): boolean => {
            const s = str.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (!s || s.length < 3) return true;
            if (/^day0?\d+$/.test(s)) return true;
            if (/^(overnightstay|placescovered|shrawelloview|whythisworks|importantplan)/.test(s)) return true;
            if (!hasExtraDetail && s === strippedCompareHeader && totalCandidateCount > 1) return true;
            return false;
        };

        if (dayObj.items && dayObj.items.length > 0) {
            dayObj.items.forEach((item) => {
                const time = item.time ? cleanText(item.time) : '';
                const rawTitlePre = sanitizeTimelineCopy(item.title || '', time, knownCityTokens);
                if (!rawTitlePre || isSupplierNoiseLine(rawTitlePre, displayTitle)) return;
                const rawTitle = rawTitlePre;
                const rawDescScrubbed = scrubClicheSlop(item.description || '', rawTitle, stayCity);
                const rawDesc = sanitizeTimelineCopy(rawDescScrubbed, time, knownCityTokens);
                if (!rawTitle && !rawDesc) return;
                if (item.type === 'hotel' && (/overnight|restful night/i.test(rawTitle) || isNarrativeHotelFakeName(rawTitle))) return;

                let displayText = rawTitle || rawDesc;

                if (item.type === 'hotel') {
                    const cleanHotelObj = normalizeCleanHotelLabel(item.hotelDetails?.hotelName || rawTitle, stayCity);
                    const hotelKey = cleanHotelObj.hotelName.toLowerCase().replace(/[^a-z0-9]/g, '');
                    const isRepeatStay = visitedHotels.has(hotelKey);
                    visitedHotels.add(hotelKey);
                    const prefix = isRepeatStay ? 'Stay at' : 'Check-in at';
                    const roomLabel = item.roomTypeId ? getRoomTypeName(item.roomTypeId) : (item.hotelDetails?.roomType || 'Deluxe Room');
                    const sharingLabel = item.roomSharing || roomSharing;
                    if (!rawDesc || isHotelMetadataNoise(rawDesc)) {
                        displayText = `${prefix} ${cleanHotelObj.hotelName} (${roomLabel}, ${sharingLabel} Sharing)`;
                    } else {
                        displayText = `${prefix} ${cleanHotelObj.hotelName} - ${rawDesc}`;
                    }
                } else if (rawDesc && rawTitle && rawDesc !== rawTitle && !rawDesc.toLowerCase().includes(rawTitle.toLowerCase())) {
                    displayText = `${rawTitle} - ${rawDesc}`;
                } else if (rawDesc && rawDesc.length > rawTitle.length) {
                    displayText = rawDesc;
                }

                displayText = sanitizeTimelineCopy(displayText, time, knownCityTokens);
                if (!displayText || isRedundant(displayText, Boolean(rawDesc), dayObj.items.length)) return;
                const dedupKey = displayText.toLowerCase().replace(/[^a-z0-9]/g, '');
                if (seenTexts.has(dedupKey)) return;
                seenTexts.add(dedupKey);
                timelineEntries.push({ time, text: displayText });
            });
        }

        if (timelineEntries.length === 0 && dayObj.desc) {
            const lines = cleanText(dayObj.desc).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            lines.forEach((rawLine) => {
                const line = rawLine.replace(/^[-*\s]+/, '').trim();
                const timeMatch = line.match(/^(\d{1,2}:\d{2}\s*(?:AM|PM)?(?:\s*[-]\s*\d{1,2}:\d{2}\s*(?:AM|PM)?)?)\s*[-:]*\s*(.*)$/i);
                const time = timeMatch ? timeMatch[1].trim() : '';
                const text = sanitizeTimelineCopy(timeMatch ? timeMatch[2].trim() : line, time, knownCityTokens);
                if (!text || /^subject\s+to\b/i.test(text) || isRedundant(text, Boolean(time), lines.length)) return;
                const dedupKey = text.toLowerCase().replace(/[^a-z0-9]/g, '');
                if (seenTexts.has(dedupKey)) return;
                seenTexts.add(dedupKey);
                timelineEntries.push({ time, text });
            });
        }

        if (timelineEntries.length === 0) {
            if (isLastDay) {
                timelineEntries.push({
                    time: 'Morning',
                    text: 'Enjoy breakfast at the hotel, complete check-out formalities, and proceed for your private departure transfer to the airport or railway station.',
                });
            } else if (dayObj.day === 1) {
                timelineEntries.push({
                    time: 'Arrival',
                    text: 'Meet your dedicated chauffeur upon arrival, enjoy scenic highway vistas en route, check in to your hotel, and unwind.',
                });
            } else {
                timelineEntries.push({
                    time: 'Full Day',
                    text: `Explore key local highlights, scenic viewpoints, and cultural attractions in and around ${stayCity} with your private chauffeur.`,
                });
            }
        }

        const sanitizedTip = sanitizeTimelineCopy(dayMeta?.[dayObj.day]?.notes || '', '', knownCityTokens);

        return {
            day: dayObj.day,
            headerText,
            shortTitle,
            dateLabel: calendarDate?.shortDay || `Day ${dayObj.day}`,
            timeline: timelineEntries.slice(0, 6),
            stayCity,
            stayText: isLastDay
                ? 'Departure Day: Return Transfer & Tour Concludes with Fond Memories'
                : `Overnight Stay: ${stayCity}   •   ${mealPlanDisplayName}`,
            isDepartureDay: isLastDay,
            tipNote: sanitizedTip,
            photoSplitBase64: daySplitMap.get(dayObj.day),
            photoWideBase64: dayWideMap.get(dayObj.day),
        };
    });

    const transitMatrix = calculateTransitMatrix(itineraryList, tripDetails, destinationNames, {
        dayMeta,
        masterItinerary: params.masterItinerary,
    });

    const baseInclusions = [
        `${String(safeNights).padStart(2, '0')} ${safeNights === 1 ? 'Night' : 'Nights'} stay in verified 3/4-Star category hotels.`,
        `${String(roomsCount).padStart(2, '0')} Deluxe ${roomsCount === 1 ? 'Room' : 'Rooms'} on ${roomSharing} Sharing for ${safeGuests} ${safeGuests === 1 ? 'guest' : 'guests'}.`,
        `Daily ${mealPlanDisplayName} (${mealPlanCode}) as per hotel plan.`,
        `${primaryFleetTitle} for all confirmed tour days.`,
        'Airport / railway station arrival pickup and departure transfers.',
        'Intercity highway transfers and scheduled sightseeing per itinerary.',
        'Driver allowance, fuel, highway tolls & commercial parking.',
        'All applicable commercial transport permits and hotel taxes.',
    ];
    const userIncluded = Array.isArray(tripDetails.included) ? tripDetails.included.map(cleanText).filter(Boolean) : [];
    const activeInclusions = userIncluded.length >= 3
        ? Array.from(new Set(userIncluded))
        : userIncluded.length > 0
            ? Array.from(new Set([...userIncluded, ...baseInclusions]))
            : baseInclusions;

    const baseExclusions = [
        ...(isTaxIncluded ? [] : [`${gstRateLabel} / statutory taxes as per government regulations.`]),
        isPilgrimage
            ? 'Temple VIP / Sugam Darshan passes & special Pooja fees.'
            : 'Entry tickets to monuments, boating, parks & cable cars unless listed.',
        'Flight tickets and train reservations unless explicitly added.',
        'Camera / videography charges and personal guide tips.',
        'Personal expenses (laundry, room service, phone calls, minibar).',
        'Optional adventure sports or excursions not in the itinerary.',
        'Extra vehicle usage outside the confirmed route circuit.',
        'Personal travel / medical insurance or unforeseen exigencies.',
        ...(isTaxIncluded ? ['Early check-in, late check-out & optional room upgrades.'] : []),
    ];
    const userExcluded = Array.isArray(tripDetails.notIncluded) ? tripDetails.notIncluded.map(cleanText).filter(Boolean) : [];
    const activeExclusions = userExcluded.length >= 3
        ? Array.from(new Set(userExcluded))
        : userExcluded.length > 0
            ? Array.from(new Set([...userExcluded, ...baseExclusions]))
            : baseExclusions;

    const includeOptionalUpgrades = (tripDetails as any).includeOptionalUpgrades !== false;
    const { regionalHighlights, driveTips, advisoryCards, optServices } = buildRegionalCircuitContent(
        regional,
        fullSearchText,
        formatPhoneDisplay(brandPhone),
        (tripDetails as any).highlights,
        (tripDetails as any).addons,
        currencyCode === 'INR' ? 'Rs.' : currencyCode,
        includeOptionalUpgrades
    );
    const paymentSchedule = normalizePaymentSchedule((tripDetails as any).paymentSchedule);
    const cancellationTiers = normalizeCancellationTiers((tripDetails as any).cancellationTiers);
    const showOptionalUpgrades = includeOptionalUpgrades && optServices.length > 0;

    const rawIdTail = tripDetails.id
        ? String(tripDetails.id).replace(/[^A-Z0-9]/gi, '').slice(-6).toUpperCase()
        : '';
    const refSeed = rawIdTail && rawIdTail.length >= 3 && !/^TOTA|^CUST/i.test(rawIdTail)
        ? rawIdTail
        : sanitizedTitleInfo.refBase;
    const rawClientName = cleanText(tripDetails.clientName || '');
    const clientGreetingName = (!rawClientName || /^valued\s+client$/i.test(rawClientName))
        ? 'Our Esteemed Guest'
        : rawClientName;

    const rawSpecEmail = cleanText(specialist?.email || '').trim();
    const isPersonalWebmail = /@(gmail\.com|yahoo\.|hotmail\.|outlook\.|rediffmail\.|icloud\.com)$/i.test(rawSpecEmail);
    const resolvedSpecialistEmail = (!rawSpecEmail || isPersonalWebmail) ? brandEmail : rawSpecEmail;
    const resolvedSpecialistPhone = formatPhoneDisplay(specialist?.phone || brandPhone) || formatPhoneDisplay(brandPhone);

    return {
        doc,
        pageW,
        pageH,
        margin,
        contentW,
        CONTENT_TOP_Y,
        SAFE_BOTTOM_Y,
        activeFont,
        mediumStyle,
        params,
        brandName,
        brandEmail,
        brandPhone: formatPhoneDisplay(brandPhone) || brandPhone,
        brandWebsite,
        bankName,
        bankAccountName,
        bankAccountNumber,
        bankIfsc,
        upiId,
        specialistName: cleanText(specialist?.name || 'Shrawello Holiday Desk'),
        specialistRole: cleanText(specialist?.role || 'Dedicated Travel Specialist'),
        specialistPhone: resolvedSpecialistPhone,
        specialistEmail: resolvedSpecialistEmail,
        refCode: `REF: #SHR-${refSeed}`,
        issueDateStr: formatTodayDisplay(),
        clientGreetingName,
        emblemBase64,
        coverPhotoBase64,
        coverWideBase64,
        bankQrBase64,
        destinationNames,
        cleanCircuitNames,
        routeString,
        displayTitle,
        safeNights,
        safeDays,
        safeGuests,
        roomsCount,
        roomSharing,
        mealPlanCode,
        mealPlanDisplayName,
        currencyCode,
        formatPdfMoney,
        perPaxAmount,
        perDayAmount,
        finalPrice,
        isTaxIncluded,
        gstRateLabel,
        validUntilDate,
        isInternational,
        isKerala,
        isPilgrimage,
        isMaharashtra,
        isKashiCircuit,
        primaryFleetTitle,
        fullFleetCircuit,
        hotelRows,
        vehicleRows,
        preparedDays,
        transitMatrix,
        activeInclusions,
        activeExclusions,
        regionalHighlights,
        driveTips,
        advisoryCards,
        optServices,
        showOptionalUpgrades,
        paymentSchedule,
        cancellationTiers,
        faqs: (faqs || []).filter((f) => f?.q && f?.a),
    };
}
