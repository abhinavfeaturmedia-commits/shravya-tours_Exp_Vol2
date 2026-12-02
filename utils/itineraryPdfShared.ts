import { jsPDF } from 'jspdf';
import { CurrencyCode, MasterLocation, MasterMealPlan, MasterRoomType, TaxConfig } from '../types';
import { calculateTransitMatrix, TransitMatrixResult } from './transitDistanceEngine';
import { CurrencyRateMap, formatPdfCurrencyAmount } from './currencyUtils';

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
    // Optional enriched fields from StepReview / Settings / Auth
    dayMeta?: Record<number, { image?: string; notes?: string; theme?: string }>;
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
    ocean: [11, 79, 113] as RGB,        // #0B4F71 Shrawello Ocean Blue
    oceanDark: [8, 47, 73] as RGB,      // #082F49 Deep Marine
    oceanTint: [239, 247, 251] as RGB,  // #EFF7FB Coastal Mist
    sunset: [232, 106, 40] as RGB,      // #E86A28 Shrawello Sunset Coral
    sunsetDeep: [194, 75, 18] as RGB,   // #C24B12 Readable Orange
    sunsetTint: [255, 244, 237] as RGB, // #FFF4ED Soft Apricot
    ink: [15, 33, 46] as RGB,
    inkMid: [51, 65, 85] as RGB,
    inkMuted: [100, 116, 139] as RGB,
    border: [214, 230, 239] as RGB,
    borderSoft: [230, 238, 244] as RGB,
    forest: [16, 128, 92] as RGB,
    forestTint: [238, 250, 245] as RGB,
    forestBorder: [178, 226, 208] as RGB,
    roseDeep: [180, 42, 68] as RGB,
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
    }
) {
    const { doc, pageW, pageH, margin, activeFont, mediumStyle, emblemBase64, refCode, issueDateStr, brandName, brandEmail, brandPhone, brandWebsite, CONTENT_TOP_Y, SAFE_BOTTOM_Y } = ctx;

    const drawPageDecorations = (skipTopHeader = false) => {
        if (!skipTopHeader) {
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
            doc.setFontSize(6.2);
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
        doc.setFontSize(7.0);
        doc.setTextColor(...palette.inkMid);
        doc.text(`${brandName}   |   ${brandEmail}   |   ${brandPhone}   |   ${brandWebsite}`, margin, pageH - 9.0);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(6.3);
        doc.setTextColor(...palette.inkMuted);
        doc.text(`© ${new Date().getFullYear()} ${brandName}. Confidential bespoke proposal prepared exclusively for our guest.`, margin, pageH - 5.2);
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
        drawPageDecorations(skipTopHeader);
        return CONTENT_TOP_Y;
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
    const safeFileTitle = (cleanTitle(ctx.params.tripDetails.title || 'Trip') || 'Trip').replace(/\s+/g, '_');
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

    const coverImageUrl = tripDetails.coverImage || '/pdf_assets/circuit_banner.jpg';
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
        primaryCoverSplit,
        fallbackCoverSplit,
        primaryCoverWide,
        fallbackCoverWide,
        bankQrBase64,
        fontRegularBase64,
        fontBoldBase64,
        fontMediumBase64,
        ...dayPhotoResults
    ] = await Promise.all([
        loadProcessedImage('/logo.png', { cropRect: { sx: 0.25, sy: 0.04, sw: 0.50, sh: 0.65 }, maxPx: 260 }).catch(() => null),
        params.templateId !== 'express' ? loadProcessedImage(coverImageUrl, { targetAspect: 74 / 52, maxPx: 920 }).catch(() => null) : Promise.resolve(null),
        params.templateId !== 'express' && coverImageUrl !== '/pdf_assets/circuit_banner.jpg'
            ? loadProcessedImage('/pdf_assets/circuit_banner.jpg', { targetAspect: 74 / 52, maxPx: 920 }).catch(() => null)
            : Promise.resolve(null),
        needMagazineCrops ? loadProcessedImage(coverImageUrl, { targetAspect: 182 / 104, maxPx: 1100 }).catch(() => null) : Promise.resolve(null),
        needMagazineCrops && coverImageUrl !== '/pdf_assets/circuit_banner.jpg'
            ? loadProcessedImage('/pdf_assets/circuit_banner.jpg', { targetAspect: 182 / 104, maxPx: 1100 }).catch(() => null)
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

    const coverPhotoBase64 = primaryCoverSplit || fallbackCoverSplit;
    const coverWideBase64 = primaryCoverWide || fallbackCoverWide;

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

    const destinationNames: string[] = (tripDetails.destinations && tripDetails.destinations.length > 0)
        ? tripDetails.destinations
            .map((d: any) => masterLocations?.find((l) => String(l.id) === String(d.locationId))?.name || d.locationId)
            .filter(Boolean)
            .map(cleanText)
        : [cleanText(destinationName)].filter(Boolean);

    const normalizeDayHeaderTitle = (rawTitle: string): string => {
        let t = cleanText(rawTitle).replace(/^DAY\s*0?\d+\s*[-:|]*\s*/i, '').trim();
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
    const displayTitle = (cleanTitle(tripDetails.title || routeString) || routeString).toUpperCase();

    const safeNights = Math.max(0, Number(tripDetails.nights ?? Math.max(0, (Number(tripDetails.days) || 1) - 1)));
    const safeDays = Math.max(1, Number(tripDetails.days || safeNights + 1));
    const safeGuests = Math.max(1, Number(guestCount) || 1);
    const roomsCount = Math.max(1, Number(tripDetails.roomsCount) || Math.ceil((Number(tripDetails.adults) || 2) / 2));
    const roomSharing = tripDetails.roomSharing || 'Double';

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

    const fullSearchText = `${tripDetails.title || ''} ${destinationName || ''} ${destinationNames.join(' ')} ${tripDetails.destination || ''}`.toLowerCase();
    const isInternational = /kazakhstan|almaty|astana|dubai|uae|thailand|bangkok|phuket|bali|indonesia|singapore|malaysia|vietnam|baku|azerbaijan|georgia|tbilisi|turkey|istanbul|europe|paris|switzerland|london|maldives|sri lanka|mauritius/i.test(fullSearchText);
    const isKerala = /kerala|munnar|thekkady|kumarakom|alleppey|alappuzha|kovalam|poovar|kanyakumari|trivandrum|thiruvananthapuram|kochi|cochin|ernakulam|wayanad/i.test(fullSearchText);
    const isPilgrimage = !isInternational && (
        destinationNames.some((d) => /shirdi|bhimashankar|trimbak|grishneshwar|ellora|varanasi|kashi|prayagraj|chitrakoot|ayodhya|tirupati|rameshwaram|madurai|puri|jagannath|haridwar|rishikesh|kedarnath|badrinath|char dham|dwarka|somnath|amritsar|golden temple|vaishno devi|ujjain|mahakaleshwar|omkareshwar/i.test(d))
        || /jyotirlinga|darshan|temple|pilgrimage|sacred|divine|dham|yatra/i.test(tripDetails.title || '')
    );
    const isMaharashtra = isPilgrimage && (
        destinationNames.some((d) => /shirdi|bhimashankar|trimbak|grishneshwar|ellora|ajanta|mumbai|pune|nashik|aurangabad/i.test(d))
        || /maharashtra|jyotirlinga/i.test(tripDetails.title || '')
    );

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
        const vName = vehicleMatches[0].toLowerCase();
        rawFleetName = `Private AC ${vName.charAt(0).toUpperCase() + vName.slice(1)}`;
    } else {
        const nonTransfer = Array.from(new Set(transportList.map((t) => cleanText(t.title)).filter((t) => !isTransferActivity(t))));
        if (nonTransfer.length > 0) rawFleetName = nonTransfer[0];
        else if (safeGuests <= 3) rawFleetName = 'Private AC Sedan (Comfort 4-Seater)';
        else if (safeGuests <= 6) rawFleetName = 'Private AC SUV / Innova Crysta (6-7 Seater)';
        else rawFleetName = 'Private AC Tempo Traveller / Luxury Coach';
    }
    const cleanFleetCore = rawFleetName.replace(/^Dedicated\s+/i, '').replace(/^Private\s+/i, '').trim();
    const primaryFleetTitle = `Dedicated Private ${cleanFleetCore}`;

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

    // Hotels table rows
    const validHotels = accommodations.filter((a) => {
        const t = (a.title || '').toLowerCase();
        return !/^(breakfast|lunch|dinner|meal|check-out|early breakfast)/i.test(t) && !t.includes('drop-off');
    });

    const hotelRows: string[][] = [];
    if (tripDetails.destinations && tripDetails.destinations.length > 0) {
        let currentDayCounter = 1;
        tripDetails.destinations.forEach((leg: any, legIdx: number) => {
            const locName = cleanText(masterLocations?.find((l) => String(l.id) === String(leg.locationId))?.name || leg.locationId);
            const legHotel = validHotels.find((i) => i.day === currentDayCounter)
                || validHotels.find((i) => cleanText(i.title).toLowerCase().includes(locName.toLowerCase()))
                || validHotels[legIdx]
                || null;
            const rawHotelName = legHotel
                ? cleanText(legHotel.title).replace(/^Check-in\s*(?:at|to)\s*/i, '')
                : '3/4-Star Deluxe Hotel';
            const roomTypeDesc = legHotel?.roomTypeId ? getRoomTypeName(legHotel.roomTypeId) : 'Deluxe Room';
            const roomWord = roomsCount === 1 ? roomTypeDesc.replace(/Rooms$/i, 'Room') : roomTypeDesc;
            hotelRows.push([
                locName,
                `${leg.nights} Night${leg.nights > 1 ? 's' : ''}`,
                `${rawHotelName} / Similar`,
                `${roomsCount} ${roomWord} (${roomSharing} Sharing)`,
            ]);
            currentDayCounter += leg.nights || 1;
        });
    } else if (validHotels.length > 0) {
        const uniqueHotels = Array.from(new Set(validHotels.map((h) => cleanText(h.title).replace(/^Check-in\s*(?:at|to)\s*/i, ''))));
        uniqueHotels.forEach((hTitle) => {
            hotelRows.push([
                cleanText(destinationName),
                `${safeNights} Nights`,
                `${hTitle} / Similar`,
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

    const preparedDays: PreparedDayEntry[] = itineraryList.map((dayObj) => {
        const isLastDay = dayObj.day === safeDays || /departure|airport\s*drop|tour\s*concludes/i.test(dayObj.title || '');
        const dayHotel = (dayObj.items || []).find((i) => i.type === 'hotel' && !/breakfast|lunch|dinner|meal|check-out/i.test(i.title || ''));
        const stayCity = dayHotel
            ? cleanText(dayHotel.title).replace(/^Check-in\s*(?:at|to)\s*/i, '').replace(/\s*\/\s*Similar$/i, '')
            : (destinationNames[Math.min(dayObj.day - 1, Math.max(0, destinationNames.length - 1))] || cleanText(destinationName));

        const normalizedHeader = normalizeDayHeaderTitle(dayObj.title || '');
        const calendarDate = addDaysCalendar(tripDetails.startDate, dayObj.day - 1);
        const dateSegment = calendarDate && !/monday|tuesday|wednesday|thursday|friday|saturday|sunday/i.test(normalizedHeader)
            ? `${calendarDate.weekday}, ${calendarDate.monthDay}: `
            : '';
        const headerText = `DAY ${String(dayObj.day).padStart(2, '0')}  |  ${(dateSegment + normalizedHeader).toUpperCase()}`;
        const shortTitle = normalizedHeader.replace(/^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)[^:]*:\s*/i, '').trim() || `Day ${dayObj.day}`;

        const timelineEntries: Array<{ time: string; text: string }> = [];
        const seenTexts = new Set<string>();
        const strippedCompareHeader = normalizedHeader.toLowerCase().replace(/[^a-z0-9]/g, '');

        const isRedundant = (str: string, hasDetails: boolean): boolean => {
            const s = str.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (!s || s.length < 3) return true;
            if (/^day0?\d+$/.test(s)) return true;
            if (/^(overnightstay|placescovered|shrawelloview|whythisworks|importantplan)/.test(s)) return true;
            if (!hasDetails && s === strippedCompareHeader) return true;
            return false;
        };

        if (dayObj.items && dayObj.items.length > 0) {
            dayObj.items.forEach((item) => {
                const rawTitle = cleanText(item.title || '');
                const rawDesc = cleanText(item.description || '');
                if (item.type === 'hotel' && /overnight|restful night/i.test(rawTitle)) return;

                const time = item.time ? cleanText(item.time) : '';
                let displayText = rawTitle;

                if (item.type === 'hotel') {
                    const cleanHotelTitle = rawTitle.replace(/^Check-in\s*(?:at|to)\s*/i, '');
                    const hotelKey = cleanHotelTitle.toLowerCase().replace(/[^a-z0-9]/g, '');
                    const isRepeatStay = visitedHotels.has(hotelKey);
                    visitedHotels.add(hotelKey);
                    const prefix = isRepeatStay ? 'Stay at' : 'Check-in at';
                    const roomLabel = item.roomTypeId ? getRoomTypeName(item.roomTypeId) : 'Deluxe Room';
                    const sharingLabel = item.roomSharing || roomSharing;
                    if (!rawDesc || isHotelMetadataNoise(rawDesc)) {
                        displayText = `${prefix} ${cleanHotelTitle} (${roomLabel}, ${sharingLabel} Sharing)`;
                    } else {
                        displayText = `${prefix} ${cleanHotelTitle} - ${rawDesc}`;
                    }
                } else if (rawDesc && rawDesc !== rawTitle && !rawDesc.toLowerCase().includes(rawTitle.toLowerCase())) {
                    displayText = `${rawTitle} - ${rawDesc}`;
                } else if (rawDesc && rawDesc.length > rawTitle.length) {
                    displayText = rawDesc;
                }

                if (isRedundant(displayText, Boolean(time || rawDesc))) return;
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
                const text = timeMatch ? timeMatch[2].trim() : line;
                if (!text || /^subject\s+to\b/i.test(text) || isRedundant(text, Boolean(time))) return;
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
            tipNote: cleanText(dayMeta?.[dayObj.day]?.notes || ''),
            photoSplitBase64: daySplitMap.get(dayObj.day),
            photoWideBase64: dayWideMap.get(dayObj.day),
        };
    });

    const transitMatrix = calculateTransitMatrix(itineraryList, tripDetails, destinationNames);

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
    const activeInclusions = (tripDetails.included && tripDetails.included.length > 0)
        ? Array.from(new Set([...baseInclusions, ...tripDetails.included.map(cleanText)]))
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
    const activeExclusions = (tripDetails.notIncluded && tripDetails.notIncluded.length > 0)
        ? Array.from(new Set([...baseExclusions, ...tripDetails.notIncluded.map(cleanText)]))
        : baseExclusions;

    const regionalHighlights = isMaharashtra ? [
        { title: 'Bhimashankar Jyotirlinga', note: 'Ancient Nagara shrine nestled in the Sahyadri hills, origin of the sacred Bhima river.' },
        { title: 'Ellora Kailasa (Cave 16)', note: 'World-renowned monolithic rock-cut temple sculpted top-down from single basalt rock.' },
        { title: 'Grishneshwar Jyotirlinga', note: 'Revered 12th Jyotirlinga restored by Queen Ahilyabai Holkar in intricate red stone.' },
    ] : isKerala ? [
        { title: 'Munnar & Periyar Highlands', note: 'Misty emerald tea plantations, Eravikulam viewpoints, spice gardens, and Periyar Lake.' },
        { title: 'Kumarakom & Poovar Waters', note: 'Serene Vembanad backwaters, palm-fringed estuary cruises, and relaxed coastal resorts.' },
        { title: 'Kanyakumari & Heritage Trail', note: 'Triveni Sangam ocean confluence, Vivekananda Rock views, and historic Travancore palaces.' },
    ] : isInternational ? [
        { title: 'Alpine & Canyon Vistas', note: 'Scenic mountain passes, dramatic canyons, cable car ascents, and cultural bazaars.' },
        { title: 'Licensed Chauffeur-Guide', note: 'Private sanitized transport with bilingual local guidance for effortless navigation.' },
        { title: 'Seamless Entry Buffers', note: 'Thoughtfully timed sightseeing windows to enjoy top landmarks without rush.' },
    ] : [
        { title: 'Curated Regional Heritage', note: 'Immersive exploration of celebrated landmarks, scenic viewpoints, and authentic culture.' },
        { title: 'Dedicated Private Mobility', note: 'Sanitized private AC vehicle with seasoned circuit chauffeur throughout your trip.' },
        { title: 'Balanced Sightseeing Pace', note: 'Thoughtful travel buffers with comfort stops and photo breaks for a restful holiday.' },
    ];

    const driveTips = isPilgrimage ? [
        { lead: 'Early Morning Temple Hours:', text: 'We recommend 05:30 AM - 07:00 AM starts to minimize darshan queue wait times.' },
        { lead: 'Highway & Ghat Safety:', text: 'Driving estimates include ghat speed limits and comfortable refreshment stops.' },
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

    const advisoryCards = isPilgrimage ? [
        { title: 'Shri Saibaba Sansthan (Shirdi)', sub: 'Darshan: 06:00 AM - 10:00 PM | Kakad Aarti: 04:30 AM', note: 'Sugam Darshan passes bookable online. Deposit mobile phones at designated counters.' },
        { title: 'Bhimashankar Jyotirlinga (Pune Hills)', sub: 'Darshan: 04:30 AM - 12:00 PM & 04:00 PM - 09:30 PM', note: 'Morning Aarti at 04:30 AM. Modest traditional attire recommended inside the sanctum.' },
        { title: 'Trimbakeshwar Jyotirlinga (Nashik)', sub: 'Darshan: 05:30 AM - 09:00 PM | Special Pooja Desk', note: 'Men enter the Garbhagriha in traditional Dhoti / Sovale; sacred Godavari origin site.' },
        { title: 'Grishneshwar & Ellora Caves', sub: 'Temple: 05:30 AM - 09:30 PM | Ellora: 06:00 AM - 06:00 PM', note: 'Traditional dress for inner sanctum. Please note Ellora Caves remain closed on Tuesdays.' },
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

    const optServices: string[][] = isPilgrimage ? [
        ['Sacred Shrine VIP / Sugam Darshan Fast-Track Pass', 'Rs. 500 / Person'],
        ['Special Vedic Pooja & Abhishek Priest Assistance', 'Rs. 1,500 / Family'],
        ['Authorized Heritage Guide for Monument / Cave Complex', 'Rs. 1,800 / Group'],
        ['Vehicle Upgrade to Luxury MPV (Innova Crysta / Hycross)', 'On Request'],
    ] : isKerala ? [
        ['Private Kumarakom / Alleppey Deluxe Houseboat Day Cruise (with Lunch)', 'Rs. 6,500 / Boat'],
        ['Traditional Kathakali & Kalaripayattu Cultural Evening Show', 'Rs. 850 / Guest'],
        ['Authentic Kerala Ayurvedic Rejuvenation Spa Session (60 Mins)', 'Rs. 2,500 / Guest'],
        ['Vehicle Segment Upgrade (Sedan to Toyota Innova Crysta / SUV)', 'On Request'],
    ] : isInternational ? [
        ['Alpine Cable Car / Gondola Fast-Track VIP Upgrade', 'Rs. 1,800 / Person'],
        ['Scenic Canyon / Mountain 4x4 Guided Excursion', 'Rs. 3,500 / Group'],
        ['Traditional Cultural Dining & Folk Show Experience', 'Rs. 2,200 / Person'],
        ['Dedicated English-Speaking Licensed Destination Guide', 'Rs. 2,800 / Day'],
    ] : [
        ['Private Professional Vacation Photographer (Half Day)', 'Rs. 4,500 / Session'],
        ['Special Candlelight Dinner & Bespoke Culinary Setup', 'Rs. 3,500 / Couple'],
        ['Local Certified Heritage Guide for Full-Day Sightseeing', 'Rs. 2,500 / Day'],
        ['Vehicle Segment Upgrade (Sedan to Innova Crysta / SUV)', 'On Request'],
    ];

    const refSeed = tripDetails.id
        ? String(tripDetails.id).slice(-6).toUpperCase()
        : (cleanTitle(tripDetails.title || 'SHR').replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase() || '2026');
    const rawClientName = cleanText(tripDetails.clientName || '');
    const clientGreetingName = (!rawClientName || /^valued\s+client$/i.test(rawClientName))
        ? 'Our Esteemed Guest'
        : rawClientName;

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
        brandPhone,
        brandWebsite,
        bankName,
        bankAccountName,
        bankAccountNumber,
        bankIfsc,
        upiId,
        specialistName: cleanText(specialist?.name || 'Shrawello Holiday Desk'),
        specialistRole: cleanText(specialist?.role || 'Dedicated Travel Specialist'),
        specialistPhone: cleanText(specialist?.phone || brandPhone),
        specialistEmail: cleanText(specialist?.email || brandEmail),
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
        faqs: (faqs || []).filter((f) => f?.q && f?.a),
    };
}
