/**
 * Canonical Master Itinerary Schema (Single Source of Truth)
 *
 * Separates confirmed supplier facts from AI inferences/enrichments and user approvals,
 * stores source provenance (page numbers, raw snippets, confidence), and builds a unified
 * route/stay structure shared across the DMC importer, builder state, validator, and all PDF templates.
 */

import { CancellationPolicyTier, PaymentScheduleStep } from '../../types';

export type ProvenanceOrigin =
  | 'supplier_provided'
  | 'ai_inferred'
  | 'ai_enriched'
  | 'user_approved'
  | 'user_edited';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type DayRole = 'arrival' | 'sightseeing' | 'transfer' | 'leisure' | 'departure';

export interface FieldProvenance {
  origin: ProvenanceOrigin;
  confidence: number; // 0..1
  confidenceLabel: ConfidenceLevel;
  pageNumber?: number;
  rawSnippet?: string;
  supplierOriginalValue?: any;
  updatedAt?: string;
}

export interface MasterHotelStayLeg {
  id: string;
  city: string;
  hotelName: string;
  isConfirmedName: boolean;
  starRating?: string;
  roomCategory?: string;
  mealPlan?: string;
  nights: number;
  checkInDay: number;
  checkOutDay: number;
  checkInDate?: string;
  checkOutDate?: string;
  provenance?: FieldProvenance;
}

export interface MasterActivityNode {
  id: string;
  type: 'hotel' | 'activity' | 'transport' | 'flight' | 'guide' | 'note' | 'visa';
  title: string;
  description?: string;
  time?: string;
  duration?: string;
  category?: 'meal' | 'sightseeing' | 'transfer' | 'checkin' | 'checkout' | 'leisure' | 'advisory' | 'flight';
  cost?: number;
  masterId?: string | null;
  hotelDetails?: {
    hotelName?: string;
    roomType?: string;
    mealPlan?: string;
    starRating?: string;
  };
  transportDetails?: {
    vehicleType?: string;
    serviceMode?: 'Private' | 'SIC' | 'Self-Drive';
  };
  provenance?: FieldProvenance;
}

export interface DayPlanNode {
  dayNumber: number;
  date?: string;
  title: string;
  dayRole: DayRole;
  startCity: string;
  endCity: string;
  overnightCity: string; // Empty string '' on true final departure day
  hotelStay?: {
    hotelName: string;
    roomCategory?: string;
    mealPlan?: string;
    starRating?: string;
    isConfirmedName: boolean;
  };
  estimatedDistanceKm?: number;
  notes?: string;
  items: MasterActivityNode[];
  provenance?: FieldProvenance;
}

export interface SupplierIdentity {
  companyName?: string;
  tagline?: string;
  contactInfo?: string;
  referenceCode?: string;
}

export interface ItineraryAuditEntry {
  id: string;
  issueId: string;
  fieldPath: string;
  dayNumber?: number;
  originalSupplierValue: any;
  aiSuggestedValue: any;
  finalValue: any;
  action: 'accepted' | 'rejected' | 'manual_edit' | 'auto_normalized';
  reason: string;
  timestamp: string;
}

export interface MasterItineraryRecord {
  version: 1;
  packageTitle: string;
  primaryDestination: string;
  startDate?: string;
  days: number;
  nights: number;
  paxDetails: {
    adults: number;
    children: number;
    roomSharing?: 'Single' | 'Double' | 'Triple' | 'Quad';
    roomsCount?: number;
  };
  mealPlanCode?: 'EP' | 'CP' | 'MAP' | 'AP' | 'AI';
  destinations: Array<{
    city: string;
    nights: number;
    order: number;
    provenance?: FieldProvenance;
  }>;
  hotelsByStayLeg: MasterHotelStayLeg[];
  daysPlan: DayPlanNode[];
  transportPlan: {
    vehicleType?: string;
    serviceMode?: 'Private' | 'SIC' | 'Self-Drive';
    routeSummary?: string;
    notes?: string;
  };
  highlights: string[];
  included: string[];
  notIncluded: string[];
  pricing: {
    currency: string;
    totalPackageCost?: number;
    costPerPerson?: number;
    vehicleCost?: number;
    hotelCostTotal?: number;
    childWithBedCost?: number;
    childNoBedCost?: number;
    taxStatus?: 'inclusive' | 'exclusive' | 'unknown';
    taxNotes?: string;
    paymentSchedule: PaymentScheduleStep[];
    cancellationTiers: CancellationPolicyTier[];
  };
  termsAndConditions: string;
  faqs: Array<{ q: string; a: string }>;
  supplierOriginals: {
    title?: string;
    destination?: string;
    days?: number;
    nights?: number;
    totalPackageCost?: number;
    costPerPerson?: number;
    currency?: string;
    hotelsList?: any[];
    destinationsList?: any[];
    included?: string[];
    notIncluded?: string[];
  };
  fieldProvenance: Record<string, FieldProvenance>;
  supplierIdentity?: SupplierIdentity;
  extractionMeta: {
    fileKind?: string;
    modelUsed?: string;
    sourceMode: 'ai' | 'heuristic' | 'manual';
    rawTextPreview?: string;
    warnings: string[];
    extractedAt: string;
  };
  auditTrail: ItineraryAuditEntry[];
  lastValidatedAt?: string;
}

export function inferConfidenceLabel(score: number): ConfidenceLevel {
  if (score >= 0.8) return 'high';
  if (score >= 0.5) return 'medium';
  return 'low';
}

export function createProvenance(
  origin: ProvenanceOrigin,
  confidence: number,
  extras?: { pageNumber?: number; rawSnippet?: string; supplierOriginalValue?: any }
): FieldProvenance {
  const clamped = Math.max(0, Math.min(1, Number(confidence) || 0.5));
  return {
    origin,
    confidence: Math.round(clamped * 100) / 100,
    confidenceLabel: inferConfidenceLabel(clamped),
    ...(extras?.pageNumber ? { pageNumber: extras.pageNumber } : {}),
    ...(extras?.rawSnippet ? { rawSnippet: String(extras.rawSnippet).slice(0, 260) } : {}),
    ...(extras?.supplierOriginalValue !== undefined ? { supplierOriginalValue: extras.supplierOriginalValue } : {}),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Detects whether a raw hotel title is actually a narrative sentence or vague check-in phrase
 * (e.g. "Return to hotel for dinner and overnight stay.", "Arrival in Ayodhya and hotel check-in / fresh-up.").
 */
export function isNarrativeHotelFakeName(text?: string): boolean {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return true;
  if (clean.length > 90) return true;
  if (/[.!?]$/.test(clean) && clean.split(/\s+/).length >= 5) return true;
  if (
    /\b(?:return\s+to\s+(?:the\s+)?hotel|arrival\s+in|hotel\s+check[\s-]*in\s*(?:\/|&|and)\s*fresh[\s-]*up|fresh[\s-]*up\s+at|for\s+dinner\s+and\s+overnight|wake\s+up\s+and|enjoy\s+breakfast|proceed\s+to|transfer\s+to|drop\s+at|head\s+back\s+to)\b/i.test(
      clean
    )
  ) {
    return true;
  }
  if (/^(?:stay\s+at\s+)?(?:the\s+)?hotel$/i.test(clean)) return true;
  return false;
}

/**
 * Detects generic hotel category placeholders vs named properties (e.g. "Hotel Taj View").
 */
export function isPlaceholderHotelName(text?: string): boolean {
  const clean = String(text || '')
    .replace(/^check[\s-]*in\s*(?:at|to)\s*/i, '')
    .replace(/^stay\s+at\s+/i, '')
    .replace(/\s*\/\s*similar$/i, '')
    .trim();
  if (!clean || isNarrativeHotelFakeName(clean)) return true;
  if (/^(?:selected|deluxe|luxury|premium|standard|budget|\d+\s*[-/]?\s*\d*\s*star)/i.test(clean) && !/\b(?:taj|marriott|hyatt|oberoi|radisson|hilton|novotel|itc|lemontree|clarks|ginger|trident|ramada|sheraton|courtyard|holiday\s+inn|park|club)\b/i.test(clean)) {
    return true;
  }
  // E.g. "Stay at Varanasi" or bare city name
  if (/^stay\s+(?:in|at)\s+[a-z\s]{2,28}$/i.test(clean) && !/\b(hotel|resort|villa|palace|inn|suites|retreat|lodge|haveli|camp)\b/i.test(clean)) {
    return true;
  }
  return false;
}

/**
 * Anti-slop writing directive shared across all AI copywriting & day regeneration prompts.
 */
export const ANTI_SLOP_COPY_RULES = `WRITING STYLE & ANTI-SLOP RULES:
- Write clear, grounded, specific travel prose useful to an actual guest and tour manager.
- STRICTLY BANNED clichés: NEVER write "Immerse yourself in the captivating charm", "scenic allure", "one of the standout highlights", "memories that will linger fondly", "marvel at the distinctive architectural or natural features", "capture stunning keepsake photographs", "vibrant atmosphere offers visitors a memorable travel experience", or generic brochure filler.
- NEVER invent unconfirmed hotels, prices, flight numbers, or inclusions. Mention real landmark specifics, practical timings, dress/locker advice, and local context uniquely per attraction.`;

const CLICHE_SLOP_PATTERNS: RegExp[] = [
  /immerse\s+yourself\s+in\s+the\s+captivating\s+charm\s+and\s+scenic\s+allure\s+of[\s\S]*/i,
  /one\s+of\s+the\s+standout\s+highlights\s+in[\s\S]*/i,
  /this\s+destination\s+offers\s+visitors\s+a\s+memorable\s+travel\s+experience[\s\S]*/i,
  /stroll\s+through\s+the\s+scenic\s+surroundings,\s*marvel\s+at\s+the\s+distinctive[\s\S]*/i,
  /memories\s+that\s+will\s+linger\s+fondly[\s\S]*/i,
  /capture\s+stunning\s+keepsake\s+photographs\s+against\s+iconic\s+backdrops[\s\S]*/i,
  /an\s+enriching,\s*delightful\s+highlight\s+that\s+will\s+linger/i,
];

/**
 * Returns true if description contains generic AI template filler / repetitive brochure boilerplate.
 */
export function hasClicheSlop(text?: string): boolean {
  const clean = String(text || '').trim();
  if (!clean) return false;
  return CLICHE_SLOP_PATTERNS.some(re => re.test(clean));
}

/**
 * Removes canned AI cliché blocks while preserving any real sightseeing sentence written before them.
 */
export function scrubClicheSlop(text?: string, titleHint = '', cityHint = ''): string {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  if (!hasClicheSlop(raw)) return raw;

  const sentences = raw.split(/(?<=[.!?])\s+/).filter(Boolean);
  const kept = sentences.filter(s => !hasClicheSlop(s) && !/^\s*(?:discover\s+fascinating\s+cultural\s+insights|an\s+essential\s+stop\s+on\s+your\s+tour)\b/i.test(s));
  const merged = kept.join(' ').trim();
  if (merged.length >= 25 && !hasClicheSlop(merged)) return merged;

  let subject = String(titleHint || 'this attraction').trim();
  if (hasClicheSlop(subject)) {
    const targetMatch = subject.match(/(?:charm|allure)\s+(?:and\s+scenic\s+allure\s+)?of\s+([^,.;]+)/i);
    subject = targetMatch?.[1]?.trim() || 'key cultural landmarks';
  }
  const where = cityHint && !subject.toLowerCase().includes(cityHint.toLowerCase()) ? ` in ${cityHint}` : '';
  return `Guided visit to ${subject}${where} with time for key viewpoints and local exploration.`;
}

/**
 * Detects supplier company banners, slogans, greetings, contact footers, or closing remarks
 * that must never leak into customer-facing itinerary day timelines.
 */
export function isSupplierNoiseLine(line?: string, packageTitle = ''): boolean {
  const clean = String(line || '').replace(/\s+/g, ' ').trim();
  if (!clean) return true;

  // 1. Exact or near-exact repeat of overall package title ("KASHI JOURNEY")
  const cleanNorm = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
  const pkgNorm = String(packageTitle || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (cleanNorm && pkgNorm && (cleanNorm === pkgNorm || (pkgNorm.length >= 8 && cleanNorm.includes(pkgNorm) && clean.split(/\s+/).length <= 5))) {
    return true;
  }

  // 2. Supplier agency company name or travel partner footer banner
  if (
    /\b(?:tours?\s*(?:&|and)\s*travels?|holidays?\s*(?:pvt|ltd|llp)|travel\s+(?:hub|agency|services|partners?)|dmc\s+partners?)\b/i.test(clean) &&
    !/\b(transfer|pickup|vehicle|driver|temple|fort|palace|ghat|museum)\b/i.test(clean)
  ) {
    return true;
  }

  // 3. Supplier slogan / closing sign-off / blessings footer
  if (
    /^(?:your\s+journey,?\s+our\s+responsibility|tour\s+ends?\s+with|service\s+with\s+(?:a\s+)?smile|warm\s+regards|best\s+regards|thanks\s*(?:&|and)\s*regards|thank\s+you\s+for|wish\s+you\s+a\s+(?:happy|safe|pleasant)\s+journey|with\s+divine\s+blessings|have\s+a\s+pleasant\s+stay)\b/i.test(
      clean
    ) ||
    /\byour\s+journey,?\s+our\s+responsibility\b/i.test(clean) ||
    /\btour\s+ends?\s+with\s+the\s+(?:divine\s+)?blessings\b/i.test(clean)
  ) {
    return true;
  }

  // 4. Standalone email / website / phone contact footer without itinerary action
  if (
    (/^[\w.+-]+@[\w.-]+\.\w+$/i.test(clean) ||
      /^(?:call|whatsapp|contact|mob|phone|tel)\s*[:\-]\s*[+\d\s()-]{6,}$/i.test(clean)) &&
    !/\b(?:pickup|meet|chauffeur|driver|check[\s-]*in)\b/i.test(clean)
  ) {
    return true;
  }

  return false;
}

/**
 * Normalizes a clean hotel name without narrative traps or "Stay at Stay at" duplication.
 */
export function normalizeCleanHotelLabel(
  rawHotel?: string,
  fallbackCity?: string
): { hotelName: string; isConfirmedName: boolean } {
  let clean = String(rawHotel || '').replace(/\s+/g, ' ').trim();
  // Iteratively strip duplicate prefixes like "Stay at Stay at ..." or "Check-in at Stay at ..."
  for (let i = 0; i < 4; i++) {
    const next = clean
      .replace(/^(?:check[\s-]*in\s*(?:at|to)\s+|stay\s+(?:at|in)\s+|overnight\s+stay(?:\s+at|\s+in)?\s+|accommodation\s*(?:at|in|:)?\s+)/i, '')
      .trim();
    if (next === clean) break;
    clean = next;
  }
  clean = clean.replace(/\s*\(\s*(?:deluxe|standard|super deluxe|double|triple|quad).*?\)\s*$/i, '').trim();
  clean = clean.replace(/\s*\/\s*similar$/i, '').trim();

  const cityClean = String(fallbackCity || '').trim();
  if (
    !clean ||
    isNarrativeHotelFakeName(clean) ||
    (cityClean && clean.toLowerCase() === cityClean.toLowerCase()) ||
    /^stay\s+at\b/i.test(clean)
  ) {
    return {
      hotelName: cityClean ? `Selected 3/4-Star Hotel in ${cityClean}` : 'Selected 3/4-Star Deluxe Hotel',
      isConfirmedName: false,
    };
  }

  return {
    hotelName: clean,
    isConfirmedName: !isPlaceholderHotelName(clean),
  };
}

/**
 * Formats a clean hotel timeline item title without duplicating "Stay at".
 */
export function formatHotelTimelineTitle(rawHotel?: string, fallbackCity?: string, mode: 'checkin' | 'stay' = 'checkin'): string {
  const { hotelName, isConfirmedName } = normalizeCleanHotelLabel(rawHotel, fallbackCity);
  if (!isConfirmedName) {
    return mode === 'checkin'
      ? `Check-in at ${hotelName}`
      : hotelName;
  }
  return mode === 'checkin' ? `Check-in at ${hotelName}` : `Stay at ${hotelName}`;
}

export function addDaysToIsoDate(startDate?: string, offsetDays = 0): string | undefined {
  if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return undefined;
  const [y, m, d] = startDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  if (Number.isNaN(dt.getTime())) return undefined;
  return dt.toISOString().slice(0, 10);
}

/**
 * Infers a clean DayRole without letting intercity "Morning Departure" mislabel middle days as trip-ending Departure Days.
 */
export function inferDayRole(params: {
  dayNumber: number;
  totalDays: number;
  explicitRole?: string;
  title?: string;
  startCity?: string;
  endCity?: string;
  overnightCity?: string;
}): DayRole {
  const { dayNumber, totalDays, explicitRole, title = '', startCity = '', endCity = '', overnightCity = '' } = params;
  const validRoles: DayRole[] = ['arrival', 'sightseeing', 'transfer', 'leisure', 'departure'];
  if (explicitRole && validRoles.includes(explicitRole as DayRole)) {
    // Guard: non-final day cannot be 'departure' unless single-day or explicit trip conclusion
    if (explicitRole === 'departure' && dayNumber < totalDays) {
      return startCity && endCity && startCity.toLowerCase() !== endCity.toLowerCase() ? 'transfer' : 'sightseeing';
    }
    return explicitRole as DayRole;
  }

  if (totalDays <= 1) return 'arrival';
  if (dayNumber >= totalDays) return 'departure';
  if (dayNumber === 1) return 'arrival';

  const startLower = startCity.trim().toLowerCase();
  const endLower = (endCity || overnightCity).trim().toLowerCase();
  if (startLower && endLower && startLower !== endLower) {
    return 'transfer';
  }
  if (/^\s*day\s*\d*\s*[:\-]?\s*leisure|at\s+leisure|free\s+day/i.test(title)) {
    return 'leisure';
  }
  // Check explicit intercity pattern in title e.g. "Varanasi to Prayagraj"
  if (/\bto\b|drive\s+towards|proceed\s+to|transfer\s+to|->|→/i.test(title)) {
    return 'transfer';
  }
  return 'sightseeing';
}

export function classifyActivityCategory(
  type: string,
  title: string
): MasterActivityNode['category'] {
  const t = `${type} ${title}`.toLowerCase();
  if (type === 'flight') return 'flight';
  if (/\b(breakfast|lunch|dinner|brunch|hi-?tea|gala\s+dinner|meal)\b/i.test(t) && !/\bcheck[\s-]*in\b/i.test(t)) {
    return 'meal';
  }
  if (/\bcheck[\s-]*out\b/i.test(t)) return 'checkout';
  if (type === 'hotel' || /\b(check[\s-]*in|overnight\s+stay|stay\s+at)\b/i.test(t)) return 'checkin';
  if (type === 'transport' || /\b(pickup|drop|transfer|drive\s+to|drive\s+towards|proceed\s+to|depart)\b/i.test(t)) {
    return 'transfer';
  }
  if (type === 'note' || type === 'visa') return 'advisory';
  if (/\bleisure|free\s+time\b/i.test(t)) return 'leisure';
  return 'sightseeing';
}

/**
 * Builds a normalized MasterItineraryRecord from a parsed DMC quote object.
 */
export function buildMasterItineraryFromParsed(parsed: any): MasterItineraryRecord {
  const safeDays = Math.max(1, Number(parsed?.days) || (Array.isArray(parsed?.daysPlan) ? parsed.daysPlan.length : 1));
  const safeNights = Math.max(0, Number(parsed?.nights) ?? Math.max(0, safeDays - 1));
  const primaryDest = String(parsed?.destination || parsed?.destinationsList?.[0]?.name || '').trim();

  const rawDestLegs: Array<{ city: string; nights: number; order: number }> =
    Array.isArray(parsed?.destinationsList) && parsed.destinationsList.length > 0
      ? parsed.destinationsList.map((d: any, idx: number) => ({
          city: String(d.name || d.city || primaryDest).trim(),
          nights: Math.max(0, Number(d.nights) || 0),
          order: idx,
        }))
      : primaryDest
        ? [{ city: primaryDest, nights: safeNights, order: 0 }]
        : [];

  // Map day index -> expected overnight city from destinationsList if needed
  const dayNightCityCursor: string[] = [];
  rawDestLegs.forEach(leg => {
    const count = Math.max(1, leg.nights || 0);
    for (let k = 0; k < count; k++) {
      dayNightCityCursor.push(leg.city);
    }
  });

  const rawDaysPlan: any[] = Array.isArray(parsed?.daysPlan) ? parsed.daysPlan : [];
  let previousOvernight = primaryDest;

  const normalizedDays: DayPlanNode[] = rawDaysPlan.map((d: any, idx: number) => {
    const dayNum = Number(d.day) || idx + 1;
    const isFinalDay = dayNum >= safeDays && safeDays > 1;

    const rawOvernight = String(
      d.overnightCity || (!isFinalDay ? dayNightCityCursor[dayNum - 1] : '') || (!isFinalDay ? primaryDest : '')
    ).trim();
    const overnightCity = isFinalDay ? '' : rawOvernight;

    const startCity = String(
      d.startCity || (dayNum === 1 ? rawOvernight || primaryDest : previousOvernight || primaryDest)
    ).trim();

    const endCity = String(
      d.endCity ||
        (isFinalDay
          ? primaryDest || previousOvernight || startCity
          : overnightCity || startCity)
    ).trim();

    const dayRole = inferDayRole({
      dayNumber: dayNum,
      totalDays: safeDays,
      explicitRole: d.dayRole,
      title: d.title,
      startCity,
      endCity,
      overnightCity,
    });

    if (overnightCity) {
      previousOvernight = overnightCity;
    }

    const dayHotelItem = (d.items || []).find((it: any) => it.type === 'hotel');
    const listedCityHotel = (parsed?.hotelsList || []).find(
      (h: any) => overnightCity && h.city && h.city.trim().toLowerCase() === overnightCity.toLowerCase()
    );
    const rawHotelSource =
      dayHotelItem?.hotelDetails?.hotelName ||
      listedCityHotel?.hotelName ||
      dayHotelItem?.title ||
      '';
    const cleanHotel = !isFinalDay && (rawHotelSource || overnightCity)
      ? normalizeCleanHotelLabel(rawHotelSource, overnightCity || endCity)
      : undefined;

    const items: MasterActivityNode[] = (d.items || []).map((it: any, iIdx: number) => {
      const origin: ProvenanceOrigin =
        it.sourceType === 'ai_enriched'
          ? 'ai_enriched'
          : parsed?.source === 'ai'
            ? 'supplier_provided'
            : 'ai_inferred';
      return {
        id: it.id || `m-item-${dayNum}-${iIdx + 1}`,
        type: it.type || 'activity',
        title: String(it.title || '').trim(),
        description: String(it.description || '').trim(),
        time: it.time,
        duration: it.duration,
        category: classifyActivityCategory(it.type || 'activity', String(it.title || '')),
        cost: it.cost,
        masterId: it.masterId,
        ...(it.hotelDetails ? { hotelDetails: it.hotelDetails } : {}),
        ...(it.transportDetails ? { transportDetails: it.transportDetails } : {}),
        provenance: createProvenance(
          origin,
          typeof it.confidence === 'number' ? it.confidence : parsed?.source === 'ai' ? 0.86 : 0.65,
          { pageNumber: it.pageNumber || d.pageNumber, rawSnippet: it.sourceSnippet }
        ),
      };
    });

    return {
      dayNumber: dayNum,
      date: addDaysToIsoDate(parsed?.startDate, dayNum - 1),
      title: String(d.title || `Day ${dayNum}`).trim(),
      dayRole,
      startCity,
      endCity,
      overnightCity,
      ...(cleanHotel
        ? {
            hotelStay: {
              hotelName: cleanHotel.hotelName,
              roomCategory: dayHotelItem?.hotelDetails?.roomType || listedCityHotel?.roomCategory,
              mealPlan: dayHotelItem?.hotelDetails?.mealPlan || parsed?.mealPlanCode,
              starRating: dayHotelItem?.hotelDetails?.starRating || listedCityHotel?.starRating,
              isConfirmedName: cleanHotel.isConfirmedName,
            },
          }
        : {}),
      notes: d.notes ? String(d.notes).trim() : undefined,
      items,
      provenance: createProvenance(
        parsed?.source === 'ai' ? 'supplier_provided' : 'ai_inferred',
        typeof d.confidence === 'number' ? d.confidence : 0.85,
        { pageNumber: d.pageNumber, rawSnippet: d.sourceSnippet }
      ),
    };
  });

  // Construct structured contiguous MasterHotelStayLegs
  const hotelsByStayLeg: MasterHotelStayLeg[] = [];
  if (Array.isArray(parsed?.hotelsList) && parsed.hotelsList.length > 0) {
    let dayCursor = 1;
    parsed.hotelsList.forEach((h: any, idx: number) => {
      const city = String(h.city || rawDestLegs[idx]?.city || primaryDest).trim();
      const nights = Math.max(1, Number(h.nights) || rawDestLegs[idx]?.nights || 1);
      const { hotelName, isConfirmedName } = normalizeCleanHotelLabel(h.hotelName, city);
      const checkInDay = dayCursor;
      const checkOutDay = Math.min(safeDays, checkInDay + nights);
      dayCursor += nights;
      hotelsByStayLeg.push({
        id: `stay-${idx + 1}`,
        city,
        hotelName,
        isConfirmedName,
        starRating: h.starRating,
        roomCategory: h.roomCategory || parsed?.roomSharing,
        mealPlan: parsed?.mealPlanCode,
        nights,
        checkInDay,
        checkOutDay,
        checkInDate: addDaysToIsoDate(parsed?.startDate, checkInDay - 1),
        checkOutDate: addDaysToIsoDate(parsed?.startDate, checkOutDay - 1),
        provenance: createProvenance(
          isConfirmedName ? 'supplier_provided' : 'ai_inferred',
          isConfirmedName ? 0.9 : 0.45,
          { pageNumber: h.pageNumber, rawSnippet: h.sourceSnippet }
        ),
      });
    });
  } else {
    // Collapse contiguous days sharing city + hotel into stay legs
    normalizedDays.forEach(dn => {
      if (dn.dayRole === 'departure' || !dn.overnightCity) return;
      const city = dn.overnightCity;
      const hName = dn.hotelStay?.hotelName || `Selected 3/4-Star Hotel in ${city}`;
      const prev = hotelsByStayLeg[hotelsByStayLeg.length - 1];
      if (prev && prev.city.toLowerCase() === city.toLowerCase()) {
        prev.nights += 1;
        prev.checkOutDay = Math.min(safeDays, prev.checkInDay + prev.nights);
        prev.checkOutDate = addDaysToIsoDate(parsed?.startDate, prev.checkOutDay - 1);
      } else {
        hotelsByStayLeg.push({
          id: `stay-${hotelsByStayLeg.length + 1}`,
          city,
          hotelName: hName,
          isConfirmedName: Boolean(dn.hotelStay?.isConfirmedName),
          starRating: dn.hotelStay?.starRating,
          roomCategory: dn.hotelStay?.roomCategory || parsed?.roomSharing,
          mealPlan: dn.hotelStay?.mealPlan || parsed?.mealPlanCode,
          nights: 1,
          checkInDay: dn.dayNumber,
          checkOutDay: Math.min(safeDays, dn.dayNumber + 1),
          checkInDate: addDaysToIsoDate(parsed?.startDate, dn.dayNumber - 1),
          checkOutDate: addDaysToIsoDate(parsed?.startDate, dn.dayNumber),
        });
      }
    });
  }

  const transportItem = normalizedDays.flatMap(d => d.items).find(i => i.type === 'transport');

  const fieldProvenance: Record<string, FieldProvenance> = {
    packageTitle: createProvenance(parsed?.source === 'ai' ? 'supplier_provided' : 'ai_inferred', 0.9, {
      supplierOriginalValue: parsed?.title,
    }),
    destinations: createProvenance(parsed?.source === 'ai' ? 'supplier_provided' : 'ai_inferred', rawDestLegs.length ? 0.88 : 0.45),
    pricing: createProvenance(
      parsed?.pricing?.totalPackageCost || parsed?.pricing?.costPerPerson ? 'supplier_provided' : 'ai_inferred',
      parsed?.pricing?.totalPackageCost || parsed?.pricing?.costPerPerson ? 0.9 : 0.35
    ),
    hotels: createProvenance(
      hotelsByStayLeg.some(h => h.isConfirmedName) ? 'supplier_provided' : 'ai_inferred',
      hotelsByStayLeg.some(h => h.isConfirmedName) ? 0.88 : 0.45
    ),
  };

  return {
    version: 1,
    packageTitle: String(parsed?.title || 'Custom Tour Package').trim(),
    primaryDestination: primaryDest,
    startDate: parsed?.startDate,
    days: safeDays,
    nights: safeNights,
    paxDetails: {
      adults: Math.max(1, Number(parsed?.paxDetails?.adults) || 2),
      children: Math.max(0, Number(parsed?.paxDetails?.children) || 0),
      roomSharing: parsed?.roomSharing,
      roomsCount: parsed?.roomsCount,
    },
    mealPlanCode: parsed?.mealPlanCode,
    destinations: rawDestLegs.map(leg => ({
      ...leg,
      provenance: createProvenance(parsed?.source === 'ai' ? 'supplier_provided' : 'ai_inferred', 0.85),
    })),
    hotelsByStayLeg,
    daysPlan: normalizedDays,
    transportPlan: {
      vehicleType: parsed?.paxSlabs?.[0]?.vehicle || transportItem?.transportDetails?.vehicleType || transportItem?.title,
      serviceMode: transportItem?.transportDetails?.serviceMode || 'Private',
      routeSummary: rawDestLegs.map(l => l.city).join(' -> '),
    },
    highlights: Array.isArray(parsed?.highlights) ? parsed.highlights : [],
    included: Array.isArray(parsed?.included) ? parsed.included : [],
    notIncluded: Array.isArray(parsed?.notIncluded) ? parsed.notIncluded : [],
    pricing: {
      currency: String(parsed?.pricing?.currency || 'INR').toUpperCase(),
      totalPackageCost: parsed?.pricing?.totalPackageCost,
      costPerPerson: parsed?.pricing?.costPerPerson,
      vehicleCost: parsed?.pricing?.vehicleCost,
      hotelCostTotal: parsed?.pricing?.hotelCostTotal,
      childWithBedCost: parsed?.pricing?.childWithBedCost,
      childNoBedCost: parsed?.pricing?.childNoBedCost,
      taxStatus: parsed?.pricing?.taxStatus || 'unknown',
      taxNotes: parsed?.pricing?.taxNotes,
      paymentSchedule: Array.isArray(parsed?.paymentSchedule) ? parsed.paymentSchedule : [],
      cancellationTiers: Array.isArray(parsed?.cancellationTiers) ? parsed.cancellationTiers : [],
    },
    termsAndConditions: String(parsed?.termsAndConditions || '').trim(),
    faqs: Array.isArray(parsed?.faqs) ? parsed.faqs : [],
    supplierOriginals: {
      title: parsed?.title,
      destination: parsed?.destination,
      days: parsed?.days,
      nights: parsed?.nights,
      totalPackageCost: parsed?.pricing?.totalPackageCost,
      costPerPerson: parsed?.pricing?.costPerPerson,
      currency: parsed?.pricing?.currency,
      hotelsList: parsed?.hotelsList,
      destinationsList: parsed?.destinationsList,
      included: parsed?.included,
      notIncluded: parsed?.notIncluded,
    },
    fieldProvenance,
    supplierIdentity: parsed?.supplierIdentity,
    extractionMeta: {
      fileKind: parsed?.fileKind,
      modelUsed: parsed?.modelUsed,
      sourceMode: parsed?.source || 'heuristic',
      rawTextPreview: parsed?.rawTextPreview,
      warnings: Array.isArray(parsed?.extractionWarnings) ? parsed.extractionWarnings : [],
      extractedAt: new Date().toISOString(),
    },
    auditTrail: Array.isArray(parsed?.auditTrail) ? parsed.auditTrail : [],
  };
}

/**
 * Reconstructs/syncs a live MasterItineraryRecord directly from ItineraryContext builder state
 * so StepReview validation and all 3 PDF templates always consume live edited state.
 */
export function buildMasterItineraryFromBuilderState(params: {
  tripDetails: any;
  items: any[];
  dayMeta: Record<number, any>;
  faqs?: Array<{ q: string; a: string }>;
  masterLocations?: any[];
  grandTotal?: number;
  pricePerPax?: number;
  guestCount?: number;
  currency?: string;
  existingMaster?: MasterItineraryRecord | null;
}): MasterItineraryRecord {
  const {
    tripDetails,
    items,
    dayMeta,
    faqs = [],
    masterLocations = [],
    grandTotal = 0,
    pricePerPax = 0,
    guestCount = 2,
    currency = 'INR',
    existingMaster,
  } = params;

  const safeDays = Math.max(1, Number(tripDetails?.days) || 1);
  const safeNights = Math.max(0, Number(tripDetails?.nights) ?? Math.max(0, safeDays - 1));

  const destLegs = Array.isArray(tripDetails?.destinations) && tripDetails.destinations.length > 0
    ? tripDetails.destinations.map((d: any, idx: number) => {
        const locName =
          masterLocations?.find((l: any) => String(l.id) === String(d.locationId))?.name ||
          d.locationId ||
          '';
        return {
          city: String(locName).trim(),
          nights: Math.max(0, Number(d.nights) || 0),
          order: d.order ?? idx,
        };
      }).filter((l: any) => Boolean(l.city))
    : [];

  const primaryDest = destLegs[0]?.city || String(tripDetails?.destination || '').trim();

  // Build expected city cursor by night index
  const cityCursor: string[] = [];
  destLegs.forEach(leg => {
    const cnt = Math.max(1, leg.nights || 0);
    for (let k = 0; k < cnt; k++) cityCursor.push(leg.city);
  });

  const daysPlan: DayPlanNode[] = [];
  let prevOvernight = primaryDest;

  for (let dayNum = 1; dayNum <= safeDays; dayNum++) {
    const meta = dayMeta?.[dayNum] || {};
    const existingDay = existingMaster?.daysPlan?.find(d => d.dayNumber === dayNum);
    const isFinal = dayNum >= safeDays && safeDays > 1;

    const dayItemsRaw = (items || [])
      .filter((it: any) => Number(it.day) === dayNum)
      .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));

    const overnightCity = isFinal
      ? ''
      : String(meta.overnightCity || meta.location || existingDay?.overnightCity || cityCursor[dayNum - 1] || primaryDest).trim();

    const startCity = String(
      meta.startCity || existingDay?.startCity || (dayNum === 1 ? overnightCity || primaryDest : prevOvernight || primaryDest)
    ).trim();

    const endCity = String(
      meta.endCity ||
        existingDay?.endCity ||
        (isFinal ? primaryDest || prevOvernight || startCity : overnightCity || startCity)
    ).trim();

    const dayRole = inferDayRole({
      dayNumber: dayNum,
      totalDays: safeDays,
      explicitRole: meta.dayRole || existingDay?.dayRole,
      title: meta.theme || existingDay?.title,
      startCity,
      endCity,
      overnightCity,
    });

    if (overnightCity) prevOvernight = overnightCity;

    const hotelItem = dayItemsRaw.find((i: any) => String(i?.type || '').toLowerCase() === 'hotel');
    const rawHotel =
      meta.hotelName ||
      hotelItem?.hotelDetails?.hotelName ||
      hotelItem?.title ||
      existingDay?.hotelStay?.hotelName ||
      '';
    const cleanHotel = !isFinal && (rawHotel || overnightCity)
      ? normalizeCleanHotelLabel(rawHotel, overnightCity || endCity)
      : undefined;

    daysPlan.push({
      dayNumber: dayNum,
      date: addDaysToIsoDate(tripDetails?.startDate, dayNum - 1),
      title: String(meta.theme || existingDay?.title || `Day ${dayNum}`).trim(),
      dayRole,
      startCity,
      endCity,
      overnightCity,
      ...(cleanHotel
        ? {
            hotelStay: {
              hotelName: cleanHotel.hotelName,
              roomCategory: hotelItem?.hotelDetails?.roomType || existingDay?.hotelStay?.roomCategory,
              mealPlan: hotelItem?.hotelDetails?.mealPlan || tripDetails?.mealPlanCode || existingDay?.hotelStay?.mealPlan,
              starRating: hotelItem?.hotelDetails?.starRating || existingDay?.hotelStay?.starRating,
              isConfirmedName: cleanHotel.isConfirmedName,
            },
          }
        : {}),
      notes: meta.notes ?? existingDay?.notes,
      items: dayItemsRaw.map((it: any, idx: number) => ({
        id: it.id || `item-${dayNum}-${idx + 1}`,
        type: it.type || 'activity',
        title: String(it.title || '').trim(),
        description: String(it.description || '').trim(),
        time: it.time,
        duration: it.duration,
        category: classifyActivityCategory(it.type || 'activity', String(it.title || '')),
        cost: Number(it.sellPrice ?? it.netCost) || 0,
        masterId: it.masterId,
        ...(it.hotelDetails ? { hotelDetails: it.hotelDetails } : {}),
        ...(it.transportDetails ? { transportDetails: it.transportDetails } : {}),
      })),
    });
  }

  const hotelsByStayLeg: MasterHotelStayLeg[] = [];
  daysPlan.forEach(dn => {
    if (dn.dayRole === 'departure' || !dn.overnightCity) return;
    const prev = hotelsByStayLeg[hotelsByStayLeg.length - 1];
    const hotelName = dn.hotelStay?.hotelName || `Selected 3/4-Star Hotel in ${dn.overnightCity}`;
    if (prev && prev.city.toLowerCase() === dn.overnightCity.toLowerCase()) {
      prev.nights += 1;
      prev.checkOutDay = Math.min(safeDays, prev.checkInDay + prev.nights);
      prev.checkOutDate = addDaysToIsoDate(tripDetails?.startDate, prev.checkOutDay - 1);
    } else {
      hotelsByStayLeg.push({
        id: `stay-${hotelsByStayLeg.length + 1}`,
        city: dn.overnightCity,
        hotelName,
        isConfirmedName: Boolean(dn.hotelStay?.isConfirmedName),
        starRating: dn.hotelStay?.starRating,
        roomCategory: dn.hotelStay?.roomCategory,
        mealPlan: dn.hotelStay?.mealPlan || tripDetails?.mealPlanCode,
        nights: 1,
        checkInDay: dn.dayNumber,
        checkOutDay: Math.min(safeDays, dn.dayNumber + 1),
        checkInDate: addDaysToIsoDate(tripDetails?.startDate, dn.dayNumber - 1),
        checkOutDate: addDaysToIsoDate(tripDetails?.startDate, dn.dayNumber),
      });
    }
  });

  return {
    version: 1,
    packageTitle: String(tripDetails?.title || existingMaster?.packageTitle || 'Tour Proposal').trim(),
    primaryDestination: primaryDest,
    startDate: tripDetails?.startDate,
    days: safeDays,
    nights: safeNights,
    paxDetails: {
      adults: Math.max(1, Number(tripDetails?.adults) || guestCount),
      children: Math.max(0, Number(tripDetails?.children) || 0),
      roomSharing: tripDetails?.roomSharing,
      roomsCount: tripDetails?.roomsCount,
    },
    mealPlanCode: tripDetails?.mealPlanCode,
    destinations: destLegs.map(l => ({ ...l })),
    hotelsByStayLeg,
    daysPlan,
    transportPlan: existingMaster?.transportPlan || {
      routeSummary: destLegs.map(l => l.city).join(' -> '),
      serviceMode: 'Private',
    },
    highlights: Array.isArray(tripDetails?.highlights) ? tripDetails.highlights : existingMaster?.highlights || [],
    included: Array.isArray(tripDetails?.included) ? tripDetails.included : existingMaster?.included || [],
    notIncluded: Array.isArray(tripDetails?.notIncluded) ? tripDetails.notIncluded : existingMaster?.notIncluded || [],
    pricing: {
      currency: String(currency || existingMaster?.pricing?.currency || 'INR').toUpperCase(),
      totalPackageCost: grandTotal || existingMaster?.pricing?.totalPackageCost,
      costPerPerson: pricePerPax || existingMaster?.pricing?.costPerPerson,
      taxStatus: existingMaster?.pricing?.taxStatus || 'unknown',
      taxNotes: existingMaster?.pricing?.taxNotes,
      paymentSchedule: Array.isArray(tripDetails?.paymentSchedule) ? tripDetails.paymentSchedule : existingMaster?.pricing?.paymentSchedule || [],
      cancellationTiers: Array.isArray(tripDetails?.cancellationTiers) ? tripDetails.cancellationTiers : existingMaster?.pricing?.cancellationTiers || [],
    },
    termsAndConditions: String(tripDetails?.termsAndConditions || existingMaster?.termsAndConditions || '').trim(),
    faqs: Array.isArray(faqs) ? faqs : existingMaster?.faqs || [],
    supplierOriginals: existingMaster?.supplierOriginals || {},
    fieldProvenance: existingMaster?.fieldProvenance || {},
    supplierIdentity: existingMaster?.supplierIdentity,
    extractionMeta: existingMaster?.extractionMeta || {
      sourceMode: 'manual',
      warnings: [],
      extractedAt: new Date().toISOString(),
    },
    auditTrail: existingMaster?.auditTrail || [],
  };
}

/**
 * Projects approved changes from a MasterItineraryRecord back onto a ParsedDmcPackage
 * so editing in ProposalPreviewEditor or accepting fixes keeps dependent views 100% in sync.
 */
export function syncMasterToParsedPackage<T extends Record<string, any>>(
  parsed: T,
  master: MasterItineraryRecord
): T {
  const nextDaysPlan = (master.daysPlan || []).map((dn, idx) => {
    const existingParsedDay = Array.isArray(parsed.daysPlan)
      ? parsed.daysPlan.find((d: any) => Number(d.day) === dn.dayNumber) || parsed.daysPlan[idx]
      : undefined;
    return {
      ...(existingParsedDay || {}),
      day: dn.dayNumber,
      title: dn.title,
      dayRole: dn.dayRole,
      startCity: dn.startCity,
      endCity: dn.endCity,
      overnightCity: dn.overnightCity || undefined,
      ...(dn.notes !== undefined ? { notes: dn.notes } : {}),
      items: dn.items.map(it => ({
        type: it.type,
        title: it.title,
        ...(it.description ? { description: it.description } : {}),
        ...(it.time ? { time: it.time } : {}),
        ...(it.duration ? { duration: it.duration } : {}),
        ...(it.cost !== undefined ? { cost: it.cost } : {}),
        ...(it.masterId !== undefined ? { masterId: it.masterId } : {}),
        ...(it.hotelDetails ? { hotelDetails: it.hotelDetails } : {}),
        ...(it.transportDetails ? { transportDetails: it.transportDetails } : {}),
        ...(it.provenance?.origin === 'ai_enriched' ? { sourceType: 'ai_enriched' as const } : {}),
      })),
    };
  });

  const nextHotelsList = (master.hotelsByStayLeg || []).map(leg => ({
    city: leg.city,
    hotelName: leg.hotelName,
    starRating: leg.starRating,
    roomCategory: leg.roomCategory,
    nights: leg.nights,
  }));

  const nextDestinationsList = (master.destinations || []).map(d => ({
    name: d.city,
    nights: d.nights,
  }));

  return {
    ...parsed,
    title: master.packageTitle,
    destination: master.primaryDestination || parsed.destination,
    days: master.days,
    nights: master.nights,
    ...(master.startDate ? { startDate: master.startDate } : {}),
    ...(nextHotelsList.length > 0 ? { hotelsList: nextHotelsList } : {}),
    ...(nextDestinationsList.length > 0 ? { destinationsList: nextDestinationsList } : {}),
    included: master.included,
    notIncluded: master.notIncluded,
    ...(master.highlights?.length ? { highlights: master.highlights } : {}),
    faqs: master.faqs,
    pricing: {
      ...(parsed.pricing || {}),
      currency: master.pricing.currency,
      totalPackageCost: master.pricing.totalPackageCost,
      costPerPerson: master.pricing.costPerPerson,
    },
    daysPlan: nextDaysPlan,
    masterItinerary: master,
  };
}
