/**
 * DMC Proposal & Multi-Format Itinerary Parser Engine
 * Combines column-aware PDF/DOCX/XLSX/Image extraction & multi-page Vision OCR
 * with backend AI (/api/ai/complete) and a fixed multi-city heuristic fallback engine.
 */

import { extractProposalInput, ExtractedProposalInput } from './pdfExtractor';
import { robustParseJson } from './gemini';
import { api } from './api';
import { normalizeTimeTo24h, parseTimeToMinutes } from '../../utils/timeUtils';
import { normalizeCurrencyCode } from '../../utils/currencyUtils';
import {
  CancellationPolicyTier,
  ItineraryAddonItem,
  PaymentScheduleStep,
} from '../../types';
import {
  sanitizeDisplayTitle,
  clampRoomsCount,
  classifyRegionalCircuit,
  normalizePaymentSchedule,
  normalizeCancellationTiers,
} from '../../utils/itineraryPdfShared';

export type ExtractionStyleMode = 'polish' | 'exact';

export interface ParsedItineraryItem {
  type: 'hotel' | 'activity' | 'transport' | 'flight' | 'guide' | 'note' | 'visa';
  title: string;
  description?: string;
  time?: string;
  duration?: string;
  cost?: number;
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
  fromLocation?: string;
  toLocation?: string;
  airline?: string;
  flightNumber?: string;
  /** undefined = auto fuzzy-match, null = explicitly unlinked custom item, string = forced Master ID */
  masterId?: string | null;
}

export interface ParsedDayPlan {
  day: number;
  title: string;
  overnightCity?: string;
  notes?: string;
  items: ParsedItineraryItem[];
}

export interface ParsedDmcOptionTier {
  name: string;
  starRating?: string;
  totalPackageCost?: number;
  costPerPerson?: number;
  currency?: string;
  childWithBedCost?: number;
  childNoBedCost?: number;
  hotels?: Array<{
    city?: string;
    hotelName: string;
    roomType?: string;
    mealPlan?: string;
    nights?: number;
    starRating?: string;
  }>;
}

export interface ParsedPaxSlab {
  paxCount: number;
  costPerPerson: number;
  totalCost?: number;
  vehicle?: string;
  label?: string;
}

export interface ParsedDmcPackage {
  title: string;
  destination: string;
  days: number;
  nights: number;
  startDate?: string;
  roomSharing?: 'Single' | 'Double' | 'Triple' | 'Quad';
  roomsCount?: number;
  mealPlanCode?: 'EP' | 'CP' | 'MAP' | 'AP' | 'AI';
  hotelsList?: Array<{
    city?: string;
    hotelName: string;
    starRating?: string;
    roomCategory?: string;
    occupancy?: string;
    nights?: number;
    costPerPerson?: number;
  }>;
  destinationsList?: Array<{ name: string; nights: number }>;
  options?: ParsedDmcOptionTier[];
  paxSlabs?: ParsedPaxSlab[];
  included: string[];
  notIncluded: string[];
  highlights?: string[];
  addons?: ItineraryAddonItem[];
  paymentSchedule?: PaymentScheduleStep[];
  cancellationTiers?: CancellationPolicyTier[];
  suggestedCoverQuery?: string;
  coverImage?: string;
  extractionStyle?: ExtractionStyleMode;
  termsAndConditions?: string;
  faqs?: Array<{ q: string; a: string }>;
  daysPlan: ParsedDayPlan[];
  pricing?: {
    totalPackageCost?: number;
    costPerPerson?: number;
    currency?: string;
    pricingBasis?: string;
    vehicleCost?: number;
    hotelCostTotal?: number;
    childWithBedCost?: number;
    childNoBedCost?: number;
    taxStatus?: 'inclusive' | 'exclusive' | 'unknown';
    taxNotes?: string;
  };
  paxDetails?: {
    adults?: number;
    children?: number;
  };
  source: 'ai' | 'heuristic';
  aiFallbackUsed?: boolean;
  fallbackReason?: string;
  modelUsed?: string;
  rawTextPreview?: string;
  fileKind?: ExtractedProposalInput['fileKind'];
  ocrPagesRendered?: number[];
  sourceImages?: Array<{ pageNumber: number; label?: string; dataUrl: string }>;
  extractionWarnings?: string[];
}

// ─── Available Models for Dropdown / Execution ───────────────────────────

export interface DmcAiModelOption {
  id: string;
  name: string;
  tag: string;
  context: string;
  description: string;
  icon: string;
  badgeColor: string;
  supportsVision: boolean;
}

export const DMC_AI_MODELS: DmcAiModelOption[] = [
  {
    id: 'auto',
    name: 'Auto Smart Router',
    tag: 'Recommended',
    context: 'Auto Load-Balance',
    description: 'Automatically routes text or page images to the fastest healthy AI engine.',
    icon: '✨',
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
    supportsVision: true,
  },
  {
    id: 'openrouter/free',
    name: 'OpenRouter Free Mesh',
    tag: 'Fast & Dynamic',
    context: '200k Context',
    description: 'High-speed cluster with instant failover across available free models.',
    icon: '⚡',
    badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    supportsVision: true,
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    name: 'NVIDIA Nemotron 3 Ultra 550B',
    tag: 'Best Reasoning',
    context: '1M Context',
    description: 'Massive 550B text model for long supplier contracts, rate tables & multi-city routes.',
    icon: '🧠',
    badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    supportsVision: false,
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    name: 'NVIDIA Nemotron 3.5 Super VL',
    tag: 'Vision OCR',
    context: '1M Context',
    description: 'Vision-Language model built for scanned quotes, multi-column tables & WhatsApp screenshots.',
    icon: '👁️',
    badgeColor: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    supportsVision: true,
  },
  {
    id: 'google/gemma-4-31b-it:free',
    name: 'Google Gemma 4 31B',
    tag: 'High Precision',
    context: '262k Context',
    description: 'Multimodal model with strict JSON adherence and strong Indian & global travel expertise.',
    icon: '🌟',
    badgeColor: 'bg-sky-100 text-sky-800 border-sky-300',
    supportsVision: true,
  },
];

export interface ParseDmcMasterContext {
  locations?: string[];
  hotels?: string[];
  transports?: string[];
}

// ─── AI Extraction Prompt ─────────────────────────────────────────────────────

const WHATSAPP_BULLET_EMOJI_RE = /[\uf0b7\u2022📍🏨🚗🚕🚐🚌✈️🛥️⛴️⛵🧭🕌🛕🌄✅❌☑️✔️👉🔸🔹📌🚩⭐🌟💫✨🛏️🍽️🎫🎟️📋]/gu;

/**
 * Cleans WhatsApp copy-paste clutter (*bold*, _italic_, noisy emojis, date-embedded Day headers)
 * and decodes common DMC abbreviations (O/N, TT, Dbl, PP, S/S, Apt, Rly) before parsing.
 */
export function preprocessWhatsAppAndProposalText(rawText: string): string {
  let text = String(rawText || '').replace(/\r\n/g, '\n');

  // Replace emoji/Wingdings bullets with standard bullet marker so line parsers stay aligned
  text = text.replace(WHATSAPP_BULLET_EMOJI_RE, (ch) => {
    if (ch === '\uf0b7' || ch === '\u2022') return '•';
    return ' • ';
  });

  // Strip WhatsApp markdown styling (*bold*, _italic_, ~strikethrough~) safely
  text = text
    .replace(/(^|\s)\*([^*\n]{1,120}?)\*(?=\s|[.,:;!?)-\]]|$)/gm, '$1$2')
    .replace(/(^|\s)_([^_\n]{1,120}?)_(?=\s|[.,:;!?)-\]]|$)/gm, '$1$2')
    .replace(/(^|\s)~([^~\n]{1,120}?)~(?=\s|[.,:;!?)-\]]|$)/gm, '$1$2');

  // Strip embedded bracket dates on Day headers like "Day 01 (03/12/2026):" -> "Day 01:"
  text = text.replace(
    /^(\s*[•\-\*\s]*(?:Day|DAY|D)\s*0*\d{1,2}(?:\s*(?:&|to|-)\s*0*\d{1,2})?)\s*\(\s*\d{1,2}[\/.\-]\d{1,2}(?:[\/.\-]\d{2,4})?\s*\)\s*([:\-\|]?)/gm,
    '$1$2'
  );

  // Decode travel agent & WhatsApp shorthand tokens
  text = text
    .replace(/\bO\s*\/\s*N\b|\bO\.N\.?\b/gi, 'Overnight Stay')
    .replace(/\bDbl\b(?=\s*(?:sharing|room|bed|occ|$|\n))/gi, 'Double Sharing')
    .replace(/\bTpl\b(?=\s*(?:sharing|room|bed|occ|$|\n))/gi, 'Triple Sharing')
    .replace(/\bS\s*\/\s*S\b/gi, 'Sightseeing')
    .replace(/(?:\bP\.?\s*P\.?\b(?=\s*(?:rate|cost|price|charge|amount|on|twin|double|triple|quad|single|sharing|basis|$|\n|,|\)|\/))|(?<=[\d\/\-]\s*)\bP\.?\s*P\.?\b)/gi, 'Per Person')
    .replace(/\bTT\b/g, 'Tempo Traveller')
    .replace(/\bBfast\b|\bBrkfst\b/gi, 'Breakfast')
    .replace(/\bArpt\b|\bApt\b(?=\s*(?:drop|pickup|pick|transfer|arrival|dep))/gi, 'Airport')
    .replace(/\bRly\.?\s*Stn\.?\b|\bRly\b(?=\s*(?:station|drop|pickup))/gi, 'Railway Station')
    .replace(/\bStn\b(?=\s*(?:drop|pickup|transfer))/gi, 'Station')
    .replace(/\bDep\.?\b(?=\s*(?:transfer|from|for|to|at|:|-))/gi, 'Departure')
    .replace(/\bArr\.?\b(?=\s*(?:transfer|at|in|:|-))/gi, 'Arrival');

  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function compactProposalText(
  rawContent: string,
  maxChars = 120000
): { text: string; wasTruncated: boolean } {
  const input = String(rawContent || '');
  if (input.length <= maxChars) {
    return { text: input, wasTruncated: false };
  }
  const headChars = Math.floor(maxChars * 0.72);
  const tailChars = Math.floor(maxChars * 0.26);
  const bridge = '\n\n... [MIDDLE PAGES TRIMMED FOR PROMPT LIMIT — HEADER, DAYS, PRICING & TERMS PRESERVED] ...\n\n';
  return {
    text: `${input.slice(0, headChars)}${bridge}${input.slice(-tailChars)}`,
    wasTruncated: true,
  };
}

export function reconcileDaysPlan(
  daysPlan: ParsedDayPlan[],
  expectedDays: number,
  destination?: string
): { daysPlan: ParsedDayPlan[]; missingDaysFilled: number[] } {
  const safeExpected = Math.max(1, Number(expectedDays) || daysPlan.length || 1);
  const mergedMap = new Map<number, ParsedDayPlan>();

  daysPlan.forEach((dp, idx) => {
    const dayNum = Math.max(1, Number(dp?.day) || idx + 1);
    const existing = mergedMap.get(dayNum);
    if (existing) {
      mergedMap.set(dayNum, {
        ...existing,
        title: existing.title || dp.title || `Day ${dayNum}`,
        overnightCity: existing.overnightCity || dp.overnightCity,
        notes: [existing.notes, dp.notes].filter(Boolean).join(' · ') || undefined,
        items: [...(existing.items || []), ...(dp.items || [])],
      });
    } else {
      mergedMap.set(dayNum, {
        ...dp,
        day: dayNum,
        title: String(dp?.title || `Day ${dayNum}`).trim(),
        items: Array.isArray(dp?.items) ? dp.items : [],
      });
    }
  });

  const highestDay = Math.max(safeExpected, ...Array.from(mergedMap.keys()));
  const reconciled: ParsedDayPlan[] = [];
  const missingDaysFilled: number[] = [];

  for (let d = 1; d <= highestDay; d++) {
    const existing = mergedMap.get(d);
    if (existing) {
      reconciled.push(existing);
    } else {
      missingDaysFilled.push(d);
      const isLastDay = d === highestDay && highestDay > 1;
      reconciled.push({
        day: d,
        title: isLastDay
          ? `Departure${destination && destination !== 'Custom Tour' ? ` from ${destination}` : ''}`
          : `Day ${d}${destination && destination !== 'Custom Tour' ? `: ${destination}` : ' Schedule'}`,
        overnightCity: isLastDay || !destination || destination === 'Custom Tour' ? undefined : destination,
        items: [],
      });
    }
  }

  return { daysPlan: reconciled, missingDaysFilled };
}

const buildPdfPrompt = (
  rawContent: string,
  masterContext?: ParseDmcMasterContext,
  extractionStyle: ExtractionStyleMode = 'polish'
) => {
  const masterHints: string[] = [];
  if (masterContext?.locations?.length) {
    masterHints.push(`Known Agency Cities: ${masterContext.locations.slice(0, 40).join(', ')}`);
  }
  if (masterContext?.hotels?.length) {
    masterHints.push(`Known Agency Hotels: ${masterContext.hotels.slice(0, 35).join(', ')}`);
  }
  if (masterContext?.transports?.length) {
    masterHints.push(`Known Fleet Vehicles: ${masterContext.transports.slice(0, 15).join(', ')}`);
  }
  const hintsBlock = masterHints.length > 0
    ? `\nAGENCY CATALOG HINTS (prefer exact spellings if matching):\n${masterHints.join('\n')}\n`
    : '';

  const enrichmentDirective = extractionStyle === 'polish'
    ? `ENRICHMENT MODE = CUSTOMER-READY PROPOSAL ("polish"):
   - Transform cryptic WhatsApp/supplier shorthand (e.g., "Arr Varanasi, aarti", "O/N Prayagraj", "Sangam") into crisp, warm, guest-facing travel storytelling (3-6 authentic service blocks per touring day).
   - Expand bare labels like "Temple Darshan" or "City sightseeing" with authentic landmark details for that city (e.g., Kashi Vishwanath Corridor, Dashashwamedh Ghat Maha Aarti, Triveni Sangam boat confluence, Shri Ram Janmabhoomi).
   - STRICT HONESTY GUARD: NEVER invent fake hotel names, flight numbers, unquoted prices, or unincluded meals. Only enrich descriptions and iconic landmark flow within the cities actually quoted.`
    : `ENRICHMENT MODE = EXACT SUPPLIER WORDING ("exact"):
   - Preserve the supplier's exact activity names and phrasing faithfully without adding unmentioned sightseeing stops.
   - Still clean line-wrap artifacts, expand shorthand abbreviations ("O/N" -> "Overnight Stay", "TT" -> "Tempo Traveller", "PP" -> "Per Person"), fix clock order, and separate hotels/transfers into discrete items.`;

  const compacted = compactProposalText(preprocessWhatsAppAndProposalText(rawContent), 120000).text;

  return `
You are an Elite Senior Destination Management Company (DMC) Tour Operations Specialist & Luxury Travel Proposal Editor for SHRAWELLO Travel Hub.
Analyze the supplier quotation / itinerary (cleaned text, pipe-separated "|" table rows, WhatsApp bullets, and/or attached page images) and extract a complete, customer-ready holiday blueprint.
${hintsBlock}
${enrichmentDirective}

============================================================
RAW SUPPLIER QUOTATION CONTENT:
============================================================
${compacted}
============================================================

EXTRACTION & QUALITY RULES:
1. PACKAGE OVERVIEW & NEGATIVE GUARDRAILS:
   - "title": Clean evocative journey title (e.g. "Varanasi - Prayagraj - Ayodhya Sacred Heritage Yatra").
   - NEVER use billing/table labels ("TOTAL PACKAGE", "GRAND TOTAL", "NET COST", "QUOTATION", "RATE SHEET") or greetings ("Dear Sir") as the title!
   - "destination": Primary circuit/destination (e.g. "Varanasi", "Kashmir", "Bali", "Dubai", "Kerala").
   - "startDate": Tour start/check-in date in YYYY-MM-DD if stated (otherwise "").
   - "days" & "nights": Integer counts. If only nights N are stated, days = N + 1.
   - "roomSharing": "Single" | "Double" | "Triple" | "Quad" if stated.
   - "roomsCount": Integer rooms count. NEVER treat a travel year like "2026" or "2027" in "2027 Deluxe Room" as 2027 rooms (compute sensible count from adults & sharing!).
   - "mealPlanCode": "EP" | "CP" | "MAP" | "AP" | "AI".
   - "destinationsList": Array of { "name": string, "nights": number } in route order.
   - "suggestedCoverQuery": 2-4 words describing iconic scenery of THIS exact circuit (e.g. "Varanasi Ganges ghat sunrise" or "Dal Lake Kashmir houseboat").

2. HOTELS, PACKAGE TIERS & PAX SLABS:
   - "hotelsList": All named hotels/categories mentioned with { "city", "hotelName", "starRating", "roomCategory", "occupancy", "nights" }.
   - "options": ONLY if supplier quotes multiple hotel tiers (e.g. 3-Star vs 4-Star vs 5-Star, Standard vs Deluxe), populate tiers here.
   - "paxSlabs": ONLY if supplier quotes rates by group size (2 Pax vs 4 Pax vs 6 Pax).

3. PRICING & TAXES:
   - "pricing": { "totalPackageCost", "costPerPerson", "currency", "pricingBasis", "vehicleCost", "hotelCostTotal", "childWithBedCost", "childNoBedCost", "taxStatus", "taxNotes" }.
   - "paxDetails": { "adults": number, "children": number }.

4. DAY-BY-DAY ITINERARY ("daysPlan") & CHRONOLOGICAL ORDER:
   - CRITICAL: Emit EVERY single day from Day 1 through Day N (never skip Day 3/4/5).
   - STRICT CHRONOLOGICAL SERVICE ORDER:
     * Arrival Day (Day 1): Flight/Train Arrival -> Airport/Station Pickup Transfer -> Hotel Check-in -> Local Sightseeing -> Evening Aarti/Cruise -> Dinner.
     * Touring/Transit Days: Morning Breakfast -> Hotel Check-out (if changing cities) -> Inter-city Private Drive Transfer -> Landmark Sightseeing -> Evening Activity -> Hotel Check-in -> Dinner.
     * Departure Day (Last Day): Morning Breakfast -> Hotel Check-out -> Brief En-route Visit (if quoted) -> Airport/Station Drop Transfer -> Return Flight.
   - ZERO GARBAGE RULES:
     * NEVER echo the Day heading itself as item #1!
     * NEVER output a bare city name ("Varanasi", "Prayagraj") or generic words ("Sightseeing", "Explore City", "Departure & Arrival") as an activity title!
     * NEVER write "Schedule for Day X" in "notes" — only put genuine practical travel notes (driving hours, dress code, boat timing, VIP pass tip), or "" if none.
     * NEVER truncate descriptions with "...".
   - Strict item "type":
     * "transport": Airport pickups/drops, inter-city transfers, sightseeing cabs (include "transportDetails": { "vehicleType", "serviceMode": "Private" | "SIC" | "Self-Drive" }).
     * "hotel": Hotel/houseboat check-in & stay ONLY (never label breakfast or check-out as "hotel"). Include "hotelDetails": { "hotelName", "roomType", "mealPlan", "starRating" }.
     * "activity": Sightseeing, temples, monuments, boat rides, cultural shows, meals.
     * "flight" | "guide" | "visa" | "note".

5. COMMERCIAL TERMS, HIGHLIGHTS & ADD-ONS:
   - "included": string[], "notIncluded": string[], "termsAndConditions": string.
   - "highlights": Up to 3 concise highlights formatted as "Headline: One-line experience note".
   - "addons": Any optional upgrades mentioned (VIP Darshan, boat reserve, vehicle upgrade, extra bed/lunch) as [{ "label", "price", "unit", "rateText" }]. Use price=0 + rateText="On Request" if no price quoted.
   - "paymentSchedule": Explicit deposit/balance milestones from the quote [{ "title", "description" }] (empty [] if not stated).
   - "cancellationTiers": Explicit cancellation slabs [{ "windowLabel", "feeLabel", "subLabel", "tone" }] where tone is "emerald" | "ocean" | "amber" | "rose" (empty [] if not stated).
   - "faqs": Up to 4 helpful traveler Q&As ({ "q", "a" }).

OUTPUT FORMAT:
Return ONLY valid raw JSON matching this schema (no markdown fences):
{
  "title": "3N/4D Kashi - Prayagraj - Ayodhya Sacred Heritage Yatra",
  "destination": "Varanasi",
  "startDate": "2026-12-03",
  "days": 4,
  "nights": 3,
  "roomSharing": "Double",
  "roomsCount": 6,
  "mealPlanCode": "CP",
  "suggestedCoverQuery": "Varanasi ghats sunrise boat",
  "destinationsList": [
    { "name": "Varanasi", "nights": 1 },
    { "name": "Prayagraj", "nights": 1 },
    { "name": "Ayodhya", "nights": 1 }
  ],
  "hotelsList": [
    { "city": "Varanasi", "hotelName": "Hotel Costa Riviera (or 3/4-Star Similar)", "starRating": "3 Star", "roomCategory": "Deluxe Room", "nights": 1 },
    { "city": "Prayagraj", "hotelName": "Hotel Kanha Shyam (or 3/4-Star Similar)", "starRating": "3 Star", "roomCategory": "Deluxe Room", "nights": 1 }
  ],
  "options": [],
  "paxSlabs": [],
  "pricing": {
    "totalPackageCost": 112219,
    "costPerPerson": 9352,
    "currency": "INR",
    "pricingBasis": "Per Person Double Sharing",
    "vehicleCost": 0,
    "hotelCostTotal": 0,
    "childWithBedCost": 0,
    "childNoBedCost": 0,
    "taxStatus": "inclusive",
    "taxNotes": "Taxes & GST included"
  },
  "paxDetails": { "adults": 12, "children": 0 },
  "highlights": [
    "Kashi Vishwanath & Ganga Aarti: Sacred corridor darshan and evening Dashashwamedh Maha Aarti from the ghats.",
    "Triveni Sangam Confluence: Morning holy dip boat excursion with Bade Hanuman Ji and Anand Bhavan visit.",
    "Ayodhya Shri Ram Janmabhoomi: Divine darshan at Ram Mandir, Hanuman Garhi, and serene evening Saryu Aarti."
  ],
  "addons": [
    { "label": "Kashi Vishwanath Sugam Darshan Fast-Track Pass", "price": 850, "unit": "Person" },
    { "label": "Vehicle Upgrade to Force Urbania", "price": 0, "rateText": "On Request" }
  ],
  "paymentSchedule": [
    { "title": "1. Advance Booking Token (25%)", "description": "Confirms hotel rooms & dedicated Tempo Traveller immediately." },
    { "title": "2. Balance Settlement (75%)", "description": "Due 15 days prior to arrival before final voucher issue." }
  ],
  "cancellationTiers": [
    { "windowLabel": "30+ Days Before", "feeLabel": "10% Fee", "subLabel": "Standard fee", "tone": "emerald" },
    { "windowLabel": "Under 7 Days", "feeLabel": "100% Non-refundable", "subLabel": "Or No-show", "tone": "rose" }
  ],
  "included": ["03 Nights stay in 3/4-Star category hotels", "Daily Breakfast (CP)", "Private Tempo Traveller with tolls & parking"],
  "notIncluded": ["Airfare or train tickets", "VIP Darshan passes", "Personal expenses"],
  "termsAndConditions": "Standard supplier terms apply.",
  "faqs": [
    { "q": "What should we carry for Kashi corridor darshan?", "a": "Carry original photo ID; mobile phones and bags are deposited in free lockers outside." }
  ],
  "daysPlan": [
    {
      "day": 1,
      "title": "Arrival in Varanasi & Evening Ganga Aarti",
      "overnightCity": "Varanasi",
      "notes": "Wear modest attire for temple darshan; carry light shawl for evening ghat breeze.",
      "items": [
        {
          "type": "transport",
          "title": "Airport / Railway Station Pickup in Varanasi",
          "description": "Warm welcome by our chauffeur on arrival and transfer directly to your Varanasi hotel.",
          "time": "10:00",
          "duration": "1 Hour",
          "cost": 0,
          "transportDetails": { "vehicleType": "Tempo Traveller", "serviceMode": "Private" }
        },
        {
          "type": "hotel",
          "title": "Check-in & Fresh-up at Varanasi Hotel",
          "description": "Check in to Deluxe Rooms on Double Sharing with morning Continental Breakfast included next morning.",
          "time": "13:00",
          "duration": "Overnight",
          "cost": 0,
          "hotelDetails": { "hotelName": "Hotel Costa Riviera", "roomType": "Deluxe Room", "mealPlan": "CP", "starRating": "3 Star" }
        },
        {
          "type": "activity",
          "title": "Kashi Vishwanath Corridor & Annapurna Temple Darshan",
          "description": "Guided afternoon darshan through the grand Kashi Vishwanath Corridor, Kaal Bhairav Temple, and heritage lanes.",
          "time": "15:30",
          "duration": "2.5 Hours",
          "cost": 0
        },
        {
          "type": "activity",
          "title": "Dashashwamedh Ghat Evening Ganga Maha Aarti",
          "description": "Witness the mesmerizing dusk lamps, Vedic chants, and riverfront ceremony along the sacred Ganges.",
          "time": "18:15",
          "duration": "1.5 Hours",
          "cost": 0
        }
      ]
    }
  ]
}`;
};

// ─── JSON Truncation Repair Helper ───────────────────────────────────────────

function repairTruncatedJson(rawText: string): any {
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  if (firstBrace === -1) return null;

  let candidate = cleaned.slice(firstBrace);
  // Trim incomplete trailing token after the last valid delimiter if needed
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let lastValidEnd = -1;

  for (let i = 0; i < candidate.length; i++) {
    const ch = candidate[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      if (!inString) lastValidEnd = i;
      continue;
    }
    if (inString) continue;

    if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' || ch === ']') {
      const expected = ch === '}' ? '{' : '[';
      if (stack[stack.length - 1] === expected) {
        stack.pop();
        lastValidEnd = i;
      }
    } else if (/\d|e|l/.test(ch)) {
      lastValidEnd = i;
    }
  }

  if (inString && lastValidEnd > 0) {
    // Cut back before the unclosed string quote
    const openQuoteIdx = candidate.lastIndexOf('"');
    if (openQuoteIdx > 0) {
      candidate = candidate.slice(0, openQuoteIdx);
    }
  }

  candidate = candidate.replace(/,\s*$/, '').replace(/:\s*$/, ': null').replace(/,\s*([}\]])/g, '$1');

  // Re-scan remaining open brackets after trimming
  const openStack: string[] = [];
  inString = false;
  escaped = false;
  for (let i = 0; i < candidate.length; i++) {
    const ch = candidate[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\' && inString) { escaped = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === '{' || ch === '[') openStack.push(ch);
    else if (ch === '}' || ch === ']') openStack.pop();
  }

  // Strip dangling trailing key without colon/value (e.g. `{"day": 3, "title"`)
  candidate = candidate.replace(/,\s*"[^"]*"\s*$/, '');
  candidate = candidate.replace(/,\s*([}\]])/g, '$1');

  while (openStack.length > 0) {
    const opener = openStack.pop();
    candidate += opener === '{' ? '}' : ']';
  }

  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function tryParseAiResponse(rawText: string): any {
  try {
    return robustParseJson(rawText);
  } catch {
    return repairTruncatedJson(rawText);
  }
}

// ─── AI Call Executor ────────────────────────────────────────────────────────

async function callAiWithPrompt(
  prompt: string,
  options?: {
    images?: string[];
    forcedModel?: string;
    signal?: AbortSignal;
  }
): Promise<{ text: string; modelUsed: string; fallbackNote?: string; usedFallback?: boolean }> {
  const forced = options?.forcedModel && options.forcedModel !== 'auto'
    ? options.forcedModel.replace(/^["']|["']$/g, '').trim()
    : '';
  const imageList = (options?.images || []).filter(Boolean).slice(0, 12);

  const res = await api.aiComplete({
    prompt,
    systemPrompt: 'You are an expert travel operations parser and itinerary curator. Follow CHRONOLOGY, HOTELS, NO-GENERIC-LABELS, and STRICT-JSON rules.',
    model: forced,
    jsonMode: true,
    maxTokens: 8192,
    timeoutMs: 55000,
    totalDeadlineMs: 105000,
    ...(imageList.length > 0
      ? { images: imageList, imageBase64: imageList[0], mimeType: 'image/jpeg' }
      : {}),
  }, options?.signal ? { signal: options.signal } : undefined);

  if (!res?.text) {
    throw new Error('AI parsing service unavailable. Please check your OpenRouter or Gemini configuration in Settings.');
  }
  return {
    text: res.text,
    modelUsed: res.model || forced || 'server-ai',
    fallbackNote: res.fallbackNote,
    usedFallback: res.usedFallback,
  };
}

// ─── Shared Post-Parse Sanitizer & Chronological Sorter ──────────────────────

function cleanEllipsisPrefix(text: string): string {
  return String(text || '')
    .replace(/\u2026/g, '')
    .replace(/\.{3,}$/g, '')
    .trim();
}

function buildSmartItemTitle(rawSentence: string, dayTitle: string, index: number): string {
  const cleaned = cleanEllipsisPrefix(rawSentence)
    .replace(/^(?:[-•*▪➢➤\d.)]+\s*)+/, '')
    .trim();
  if (!cleaned) return `${dayTitle} - Experience ${index + 1}`;

  // Split at explicit label separator when left side is a descriptive heading
  const sepMatch = cleaned.match(/^([^:.\-–—]{8,68}?)(?::|\s[-–—]\s|\.)\s+.+$/);
  if (sepMatch && sepMatch[1].trim().length >= 8) {
    return sepMatch[1].trim();
  }
  if (cleaned.length <= 72) return cleaned;

  const commaIdx = cleaned.lastIndexOf(',', 72);
  if (commaIdx >= 28) return cleaned.slice(0, commaIdx).trim();

  const words = cleaned.slice(0, 72).split(/\s+/);
  if (words.length > 2) words.pop();
  return words.join(' ').replace(/[,:;\-]+$/, '').trim();
}

function deduplicateItemDescription(title: string, description?: string): string {
  const tClean = cleanEllipsisPrefix(title);
  let dClean = String(description || '').replace(/\u2026/g, '').trim();
  if (!dClean) return '';

  // Remove doubled patterns such as "Transfer to Varanasi ... - Transfer to Varanasi ..."
  const splitDouble = dClean.split(/\s+-\s+/);
  if (splitDouble.length === 2) {
    const leftPrefix = cleanEllipsisPrefix(splitDouble[0]).toLowerCase();
    const rightLow = splitDouble[1].trim().toLowerCase();
    if (leftPrefix.length >= 12 && rightLow.startsWith(leftPrefix.slice(0, Math.min(24, leftPrefix.length)))) {
      dClean = splitDouble[1].trim();
    }
  }

  const dLow = dClean.toLowerCase();
  const tLow = tClean.toLowerCase();
  if (dLow === tLow) return '';
  if (dLow.startsWith(tLow)) {
    const remainder = dClean.slice(tClean.length).replace(/^[\s\-–—:.,]+/, '').trim();
    return remainder || dClean;
  }
  return dClean;
}

function isBareCityLabel(text: string): boolean {
  const norm = text.trim().replace(/^[•\-\s:]+|[\s:.\-]+$/g, '').toLowerCase();
  if (!norm || norm.split(/\s+/).length > 2) return false;
  return GLOBAL_DESTINATIONS.some(c => c.toLowerCase() === norm);
}

function polishThinGenericItem(
  rawTitle: string,
  rawDesc: string,
  dayTitle: string,
  cityName: string,
  isLastDay: boolean,
  detectedVehicle: string,
  extractionStyle: ExtractionStyleMode
): { title: string; description: string } {
  const title = cleanEllipsisPrefix(rawTitle);
  const desc = deduplicateItemDescription(title, rawDesc);
  if (extractionStyle !== 'polish') {
    return { title, description: desc };
  }

  const city = cityName || findCitiesInText(`${dayTitle} ${title} ${desc}`)[0] || 'Destination';
  const combinedLow = `${title} ${desc}`.toLowerCase();

  // Replace cryptic/generic DMC headings seen in quick quotes & table extractions
  if (/^(?:morning\s*[-–:]\s*)?arrival\s*(?:&|and)\s*temple\s*darshan$/i.test(title)) {
    if (/varanasi|kashi/i.test(city)) {
      return {
        title: 'Kashi Vishwanath Corridor & Old-City Temple Darshan',
        description: desc || 'Freshen up and embark on a sacred darshan of Shri Kashi Vishwanath Temple, Annapurna Devi Shrine & evening Dashashwamedh Ganga Aarti.',
      };
    }
    return {
      title: `${city} Sacred Temple Darshan & Local Welcome`,
      description: desc || `Settle in after arrival and begin peaceful darshan visits to key heritage temples in ${city}.`,
    };
  }

  if (/^(?:morning\s*[-–:]\s*)?departure\s*(?:&|and)\s*sangam\s*darshan$/i.test(title) || /sangam/i.test(title) && title.length < 30) {
    return {
      title: 'Triveni Sangam Confluence & Bade Hanuman Ji Darshan',
      description: desc || 'Depart comfortably and visit the sacred Triveni Sangam (Ganga-Yamuna-Saraswati confluence) along with Bade Hanuman Ji Temple & Anand Bhavan.',
    };
  }

  if (/^(?:morning\s*[-–:]\s*)?(?:departure\s*(?:&|and)\s*arrival|check[\-\s]?out\s*(?:&|and)\s*departure)$/i.test(title)) {
    if (isLastDay) {
      return {
        title: 'Hotel Check-out & Luggage Preparation',
        description: desc || 'Enjoy unhurried morning breakfast and complete check-out formalities before your chauffeur transfer.',
      };
    }
    if (/ayodhya/i.test(city)) {
      return {
        title: 'Shri Ram Janmabhoomi Mandir & Saryu Ghat Evening Rituals',
        description: desc || 'Arrive in sacred Ayodhya and visit Shri Ram Janmabhoomi Temple, Hanuman Garhi, Kanak Bhawan & serene Saryu River Aarti.',
      };
    }
    return {
      title: `Highway Transit & ${city} Highlights Exploration`,
      description: desc || `Comfortable private drive in ${detectedVehicle} to ${city}, followed by check-in and relaxed sightseeing.`,
    };
  }

  if (/^(?:city\s*)?sightseeing$|^explore\s+[a-z\s]+$/i.test(title) && !desc) {
    return {
      title: `${city} Signature Sightseeing & Cultural Circuit`,
      description: `Guided exploration of renowned landmarks, heritage viewpoints, and vibrant local bazaars in ${city} with comfortable photo stops.`,
    };
  }

  // Enrich terse single-sentence bullets on thin quotes
  if (/morning\s+aarti|ganga\s+aarti/i.test(combinedLow) && desc.length < 25) {
    return {
      title,
      description: `Experience sacred evening Vedic chants, glowing oil lamps, and peaceful riverside atmosphere along the ghats of ${city}.`,
    };
  }

  return { title, description: desc };
}

function getChronologicalSortProfile(
  item: ParsedItineraryItem,
  dayNum: number,
  totalDays: number
): { rank: number; defaultTime24: string } {
  const low = `${item.title || ''} ${item.description || ''}`.toLowerCase();
  const isLastDay = totalDays > 1 && dayNum === totalDays;

  if (dayNum === 1) {
    if (item.type === 'flight' || /\b(flight|boarding|land at)\b/.test(low)) return { rank: 10, defaultTime24: '09:00' };
    if (item.type === 'transport' || /\b(pickup|pick-up|airport|station|arrival|meet.*driver|transfer to hotel)\b/.test(low)) return { rank: 20, defaultTime24: '10:30' };
    if (item.type === 'hotel' || /\b(check[\-\s]?in)\b/.test(low)) return { rank: 30, defaultTime24: '13:00' };
    if (/\blunch\b/.test(low)) return { rank: 40, defaultTime24: '13:45' };
    if (/\b(evening|sunset|maha aarti|aarti|ghat|night market|cruise|sound & light|show)\b/.test(low)) return { rank: 60, defaultTime24: '18:00' };
    if (/\bdinner\b/.test(low)) return { rank: 70, defaultTime24: '20:00' };
    return { rank: 50, defaultTime24: '15:30' };
  }

  if (isLastDay) {
    if (/\bbreakfast\b/.test(low)) return { rank: 10, defaultTime24: '08:30' };
    if (/\b(check[\-\s]?out|formalities|luggage|pack)\b/.test(low)) return { rank: 20, defaultTime24: '10:00' };
    if (item.type === 'flight' || /\b(return flight|board flight|fly back)\b/.test(low)) return { rank: 50, defaultTime24: '16:30' };
    if (item.type === 'transport' || /\b(airport|station|drop|departure|proceed to.*airport|railway)\b/.test(low)) return { rank: 40, defaultTime24: '14:00' };
    return { rank: 30, defaultTime24: '11:30' };
  }

  // Touring / Transit middle days
  if (/\b(sunrise|subah|05:|06:|mangala aarti|early morning)\b/.test(low)) return { rank: 5, defaultTime24: '06:00' };
  if (/\bbreakfast\b/.test(low)) return { rank: 10, defaultTime24: '08:30' };
  if (/\b(check[\-\s]?out)\b/.test(low)) return { rank: 15, defaultTime24: '09:30' };
  if (item.type === 'transport') return { rank: 25, defaultTime24: '10:00' };
  if (/\blunch\b/.test(low)) return { rank: 45, defaultTime24: '13:30' };
  if (/\b(evening|sunset|maha aarti|aarti|saryu|ghat|night|cruise|cultural show)\b/.test(low)) return { rank: 60, defaultTime24: '18:00' };
  if (item.type === 'hotel') return { rank: 70, defaultTime24: '19:30' };
  if (/\bdinner\b/.test(low)) return { rank: 80, defaultTime24: '20:30' };
  return { rank: 40, defaultTime24: '11:30' };
}

function sanitizeAndOrderDayItems(
  rawItems: ParsedItineraryItem[],
  dayNum: number,
  totalDays: number,
  dayTitle: string,
  cityName: string,
  detectedVehicle: string,
  extractionStyle: ExtractionStyleMode
): ParsedItineraryItem[] {
  const isLastDay = totalDays > 1 && dayNum === totalDays;
  const dayTitleNorm = dayTitle.toLowerCase().replace(/^[\s\-–—]+/, '').replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();

  const cleaned: ParsedItineraryItem[] = [];
  const seenKeys = new Set<string>();
  let hasCheckoutItem = false;

  for (const item of rawItems) {
    let rawTitle = cleanEllipsisPrefix(String(item.title || ''));
    if (!rawTitle) continue;
    if (isBareCityLabel(rawTitle) && (!item.description || cleanEllipsisPrefix(item.description).length < 10)) continue;

    // Drop pure header-echo lines ("- Arrival & Kashi Divine Darshan" copied inside Day 1)
    const itemTitleNorm = rawTitle.toLowerCase().replace(/^[\s\-–—]+/, '').replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (
      dayTitleNorm &&
      itemTitleNorm === dayTitleNorm &&
      (!item.description || item.description.trim().toLowerCase() === rawTitle.toLowerCase()) &&
      item.type !== 'hotel' &&
      item.type !== 'transport' &&
      rawItems.length > 1
    ) {
      continue;
    }

    let normalizedType = item.type;
    const low = `${rawTitle} ${item.description || ''}`.toLowerCase();

    // Never leave multiple redundant check-out items or tag check-out as a hotel stay
    if (/\b(check[\-\s]?out|formalities|collect luggage)\b/.test(low) && !/\b(airport|station|drop|drive to|proceed to)\b/.test(low)) {
      if (hasCheckoutItem) continue;
      hasCheckoutItem = true;
      normalizedType = normalizedType === 'hotel' || normalizedType === 'transport' ? 'note' : normalizedType;
    }

    const polished = polishThinGenericItem(
      rawTitle,
      item.description || '',
      dayTitle,
      cityName,
      isLastDay,
      detectedVehicle,
      extractionStyle
    );

    const key = polished.title.toLowerCase().replace(/[^\w]/g, '');
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);

    cleaned.push({
      ...item,
      type: normalizedType,
      title: polished.title,
      description: polished.description || undefined,
    });
  }

  // Attach chronological sort profile & sort sensibly
  const withOrder = cleaned.map((it, idx) => {
    const prof = getChronologicalSortProfile(it, dayNum, totalDays);
    return { item: it, idx, rank: prof.rank, defaultTime24: prof.defaultTime24 };
  });

  withOrder.sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx));

  // Ensure non-decreasing valid HH:MM timestamps
  let prevMins = -1;
  let sightIdx = 0;
  const result: ParsedItineraryItem[] = [];

  for (const entry of withOrder) {
    const it = entry.item;
    let candidateTime = entry.defaultTime24;

    if (entry.rank === 40 && dayNum !== 1 && !isLastDay) {
      const sightSlots = ['11:30', '14:30', '16:30'];
      candidateTime = sightSlots[Math.min(sightIdx, sightSlots.length - 1)];
      sightIdx++;
    } else if (entry.rank === 50 && dayNum === 1) {
      const pmSlots = ['15:00', '16:30'];
      candidateTime = pmSlots[Math.min(sightIdx, pmSlots.length - 1)];
      sightIdx++;
    }

    const existing24 = it.time ? normalizeTimeTo24h(it.time, '') : '';
    const existingMins = existing24 ? parseTimeToMinutes(existing24) : -1;
    const candidateMins = parseTimeToMinutes(candidateTime);

    // Keep explicit supplier clock time only if it isn't chronologically inverted against previous sorted block
    let finalTime24 = existingMins >= 0 && existingMins >= prevMins ? existing24 : candidateTime;
    let finalMins = parseTimeToMinutes(finalTime24);

    // Explicitly protect Day 1 pickup/check-in ordering against bogus 19:00 index times
    if (dayNum === 1 && (entry.rank <= 30) && existingMins >= 17 * 60 && !withOrder.some(x => x.rank === 10 && parseTimeToMinutes(normalizeTimeTo24h(x.item.time || '', '')) >= 16 * 60)) {
      finalTime24 = candidateTime;
      finalMins = candidateMins;
    }

    if (finalMins <= prevMins && prevMins >= 0) {
      const bumpedMins = Math.min(22 * 60 + 30, prevMins + 60);
      const hh = String(Math.floor(bumpedMins / 60)).padStart(2, '0');
      const mm = String(bumpedMins % 60).padStart(2, '0');
      finalTime24 = `${hh}:${mm}`;
      finalMins = bumpedMins;
    }

    prevMins = finalMins;
    result.push({
      ...it,
      time: finalTime24,
    });
  }

  return result;
}

function extractCommercialExtrasHeuristic(
  cleanRaw: string,
  destination: string,
  routeCities: string[],
  includedText: string
): {
  highlights: string[];
  addons: ItineraryAddonItem[];
  paymentSchedule?: PaymentScheduleStep[];
  cancellationTiers?: CancellationPolicyTier[];
  suggestedCoverQuery: string;
} {
  const addons: ItineraryAddonItem[] = [];
  const addonsMatch = cleanRaw.match(
    /(?:^|\n)\s*[•\-\*#\s]*(?:OPTIONAL\s+)?(?:ADD[\-\s]?ONS?|UPGRADES?|OPTIONAL\s+EXPERIENCES?|EXTRA\s+ACTIVITIES)\b[\s\S]*?(?=(?:\n\s*[•\-\*#\s]*(?:PAYMENT|CANCELLATION|TERMS|INCLUSIONS|EXCLUSIONS|TOTAL)|$))/i
  );
  if (addonsMatch) {
    addonsMatch[0].split('\n').slice(1).forEach((line, idx) => {
      const clean = line.replace(/^[•\-\*\d.)]+\s*/, '').trim();
      if (clean.length < 4 || clean.length > 140) return;
      const priceMatch = clean.match(/(?:INR|Rs\.?|₹|USD|\$)\s*([\d,]+)/i);
      const price = priceMatch ? Math.round(Number(priceMatch[1].replace(/,/g, '')) || 0) : 0;
      const unitMatch = clean.match(/\/\s*(Person|Pax|Guest|Family|Group|Day|Boat|Couple)/i);
      const label = clean.replace(/[-–:]?\s*(?:INR|Rs\.?|₹|USD|\$)\s*[\d,]+(?:\s*\/\s*\w+)?/i, '').trim();
      if (label.length >= 4 && addons.length < 6) {
        addons.push({
          id: `imp-addon-${idx + 1}`,
          label,
          price,
          ...(unitMatch ? { unit: unitMatch[1] } : {}),
          ...(price === 0 ? { rateText: 'On Request' } : {}),
        });
      }
    });
  }

  // Extract explicit payment terms only when present in quote
  let paymentSchedule: PaymentScheduleStep[] | undefined;
  const payMatch = cleanRaw.match(/(?:^|\n)\s*[•\-\*#\s]*(?:PAYMENT\s+(?:POLICY|SCHEDULE|TERMS))\b[\s\S]*?(?=(?:\n\s*[•\-\*#\s]*(?:CANCELLATION|TERMS|NOTE|TOTAL)|$))/i);
  if (payMatch) {
    const parsedSteps: PaymentScheduleStep[] = [];
    payMatch[0].split('\n').slice(1).forEach((line, idx) => {
      const clean = line.replace(/^[•\-\*\d.)]+\s*/, '').trim();
      if (clean.length < 6 || parsedSteps.length >= 4) return;
      const pct = clean.match(/(\d{1,3}\s*%)/);
      const title = pct ? `${idx + 1}. Payment Milestone (${pct[1]})` : clean.slice(0, 48);
      parsedSteps.push({
        id: `imp-pay-${idx + 1}`,
        title,
        description: clean,
      });
    });
    if (parsedSteps.length > 0) paymentSchedule = normalizePaymentSchedule(parsedSteps);
  }

  // Extract explicit cancellation slabs only when present in quote
  let cancellationTiers: CancellationPolicyTier[] | undefined;
  const canMatch = cleanRaw.match(/(?:^|\n)\s*[•\-\*#\s]*(?:CANCELLATION\s+(?:POLICY|TERMS|CHARGES?))\b[\s\S]*?(?=(?:\n\s*[•\-\*#\s]*(?:PAYMENT|IMPORTANT|BANK|TOTAL)|$))/i);
  if (canMatch) {
    const defaultTones: Array<'emerald' | 'ocean' | 'amber' | 'rose'> = ['emerald', 'ocean', 'amber', 'rose'];
    const tiers: CancellationPolicyTier[] = [];
    canMatch[0].split('\n').slice(1).forEach((line, idx) => {
      const clean = line.replace(/^[•\-\*\d.)]+\s*/, '').trim();
      if (clean.length < 6 || tiers.length >= 4) return;
      const windowMatch = clean.match(/(\d+\s*(?:\+|to|-)\s*\d*\s*days?(?:\s+before)?|under\s+\d+\s+days?|within\s+\d+\s+days?|no[\-\s]?show)/i);
      const feeMatch = clean.match(/(\d{1,3}\s*%|free\s*cancellation|non[\-\s]?refundable)/i);
      if (windowMatch || feeMatch) {
        tiers.push({
          id: `imp-can-${idx + 1}`,
          windowLabel: windowMatch ? windowMatch[1].trim() : `Tier ${idx + 1}`,
          feeLabel: feeMatch ? feeMatch[1].trim() : 'As per policy',
          subLabel: clean.slice(0, 56),
          tone: defaultTones[Math.min(idx, defaultTones.length - 1)],
        });
      }
    });
    if (tiers.length > 0) cancellationTiers = normalizeCancellationTiers(tiers);
  }

  const circuit = classifyRegionalCircuit(
    `${destination} ${routeCities.join(' ')} ${includedText}`,
    [destination, ...routeCities].filter(Boolean),
    destination
  );
  const highlights: string[] = [];
  if (circuit.isKashiCircuit) {
    highlights.push(
      'Kashi Vishwanath & Ganga Aarti: Sacred corridor darshan & evening Dashashwamedh Maha Aarti along the Ganges.',
      'Triveni Sangam & Prayagraj: Holy river confluence boat ride with Bade Hanuman Ji & heritage stops.',
      'Ayodhya Shri Ram Janmabhoomi: Peaceful Ram Mandir darshan, Hanuman Garhi & dusk Saryu Aarti.'
    );
  } else if (routeCities.length >= 2) {
    routeCities.slice(0, 3).forEach(city => {
      highlights.push(`${city} Signature Exploration: Handpicked stays & private sightseeing across ${city}'s key landmarks.`);
    });
  } else {
    highlights.push(`${destination} Curated Experience: Verified stays, dedicated private transport & unhurried sightseeing.`);
  }

  const suggestedCoverQuery = circuit.isKashiCircuit
    ? 'Varanasi ghats sunrise boat'
    : circuit.isKerala
      ? 'Kerala backwaters houseboat green'
      : `${destination} iconic travel landscape`;

  return {
    highlights: highlights.slice(0, 3),
    addons,
    ...(paymentSchedule ? { paymentSchedule } : {}),
    ...(cancellationTiers ? { cancellationTiers } : {}),
    suggestedCoverQuery,
  };
}

export function postProcessParsedPackage(
  rawPkg: ParsedDmcPackage,
  extractionStyle: ExtractionStyleMode = rawPkg.extractionStyle || 'polish'
): ParsedDmcPackage {
  const adults = Math.max(1, Number(rawPkg.paxDetails?.adults) || 2);
  const children = Math.max(0, Number(rawPkg.paxDetails?.children) || 0);
  const clampedRooms = clampRoomsCount(rawPkg.roomsCount, adults, adults + children, rawPkg.roomSharing);

  const hotels = Array.isArray(rawPkg.hotelsList) ? rawPkg.hotelsList : [];
  const cityHotelLookup = new Map<string, { hotelName: string; starRating?: string; roomCategory?: string }>();
  hotels.forEach(h => {
    if (h?.city && h?.hotelName && !cityHotelLookup.has(h.city.toLowerCase())) {
      cityHotelLookup.set(h.city.toLowerCase(), h);
    }
  });
  const firstNamedHotel = hotels.find(h => h?.hotelName && !/^selected hotel/i.test(h.hotelName)) || hotels[0];

  const primaryVehicle = (() => {
    for (const dp of rawPkg.daysPlan || []) {
      for (const it of dp.items || []) {
        if (it.transportDetails?.vehicleType) return it.transportDetails.vehicleType;
      }
    }
    return 'Private AC Chauffeur Vehicle';
  })();

  const totalDays = Math.max(rawPkg.days || 1, (rawPkg.daysPlan || []).length);
  let prevOvernightCity = '';

  const enhancedDays = (rawPkg.daysPlan || []).map((day, idx) => {
    const dayNum = Number(day.day) || idx + 1;
    const isLastDay = totalDays > 1 && dayNum === totalDays;
    let overnightCity = isLastDay ? '' : (day.overnightCity || '').trim();
    if (!isLastDay && !overnightCity && rawPkg.destination && rawPkg.destination !== 'Custom Tour') {
      overnightCity = rawPkg.destination;
    }

    let items = Array.isArray(day.items) ? [...day.items] : [];

    // Strip redundant/dummy notes created by older heuristics
    let cleanNotes = day.notes ? day.notes.trim() : '';
    if (/^(?:schedule for|added automatically because the proposal omitted)/i.test(cleanNotes)) {
      cleanNotes = '';
    }

    // Upgrade or link hotelDetails from hotelsList by city
    const matchedHotel = (overnightCity && cityHotelLookup.get(overnightCity.toLowerCase())) || firstNamedHotel;
    items = items.map(it => {
      if (it.type !== 'hotel') return it;
      const existingHotelName = it.hotelDetails?.hotelName?.trim() || '';
      const hasGenericHotelName = !existingHotelName || /^(?:selected hotel|luxury hotel|deluxe hotel|3\/4-star)/i.test(existingHotelName);
      if (matchedHotel?.hotelName && hasGenericHotelName) {
        return {
          ...it,
          hotelDetails: {
            hotelName: matchedHotel.hotelName,
            roomType: it.hotelDetails?.roomType || matchedHotel.roomCategory || 'Deluxe Room',
            mealPlan: it.hotelDetails?.mealPlan || rawPkg.mealPlanCode || 'CP',
            starRating: it.hotelDetails?.starRating || matchedHotel.starRating || '4 Star',
          },
        };
      }
      return it;
    });

    // Auto-insert missing inter-city transport block whenever overnight city shifts
    const effectiveCity = overnightCity || (isLastDay ? (rawPkg.destinationsList?.[0]?.name || rawPkg.destination) : '');
    if (
      dayNum > 1 &&
      prevOvernightCity &&
      effectiveCity &&
      prevOvernightCity.toLowerCase() !== effectiveCity.toLowerCase()
    ) {
      const alreadyHasIntercityTransport = items.some(it =>
        it.type === 'transport' &&
        (
          it.title.toLowerCase().includes(prevOvernightCity.toLowerCase()) ||
          it.title.toLowerCase().includes(effectiveCity.toLowerCase()) ||
          /highway|drive|transfer|proceed|depart/i.test(it.title)
        )
      );
      if (!alreadyHasIntercityTransport) {
        items.unshift({
          type: 'transport',
          title: isLastDay
            ? `Drive from ${prevOvernightCity} to ${effectiveCity} Airport / Station`
            : `Private Highway Drive: ${prevOvernightCity} to ${effectiveCity}`,
          description: isLastDay
            ? `Enjoy your return highway drive in ${primaryVehicle} with comfortable buffer for departure formalities.`
            : `Set off in your private ${primaryVehicle} from ${prevOvernightCity} to ${effectiveCity} with scenic en-route breaks.`,
          time: isLastDay ? '11:30' : '09:30',
          duration: '3-4 Hours',
          cost: 0,
          transportDetails: { vehicleType: primaryVehicle, serviceMode: 'Private' },
        });
      }
    }

    // Ensure non-departure overnight days carry an explicit hotel check-in item
    if (!isLastDay && overnightCity && !items.some(it => it.type === 'hotel')) {
      const targetHotelName = matchedHotel?.hotelName || `Verified ${overnightCity} Hotel`;
      items.push({
        type: 'hotel',
        title: `Check-in & Overnight Stay at ${targetHotelName}`,
        description: `Overnight accommodation in ${overnightCity} on ${rawPkg.roomSharing || 'Double'} Sharing with ${rawPkg.mealPlanCode || 'CP'} meal plan.`,
        time: dayNum === 1 ? '13:00' : '19:00',
        duration: 'Overnight',
        cost: 0,
        hotelDetails: {
          hotelName: targetHotelName,
          roomType: matchedHotel?.roomCategory || 'Deluxe Room',
          mealPlan: rawPkg.mealPlanCode || 'CP',
          starRating: matchedHotel?.starRating || '4 Star',
        },
      });
    }

    const sortedItems = sanitizeAndOrderDayItems(
      items,
      dayNum,
      totalDays,
      day.title,
      overnightCity || effectiveCity || rawPkg.destination,
      primaryVehicle,
      extractionStyle
    );

    if (overnightCity) {
      prevOvernightCity = overnightCity;
    }

    return {
      ...day,
      day: dayNum,
      title: cleanEllipsisPrefix(day.title).replace(/^[:\-\s]+|[:\-\s]+$/g, '').trim() || `Day ${dayNum}`,
      overnightCity: overnightCity || undefined,
      notes: cleanNotes || undefined,
      items: sortedItems,
    };
  });

  const routeNames = Array.isArray(rawPkg.destinationsList) && rawPkg.destinationsList.length > 0
    ? rawPkg.destinationsList.map(d => d.name)
    : Array.from(new Set(enhancedDays.map(d => d.overnightCity).filter(Boolean) as string[]));
  const { title: sanitizedTitle } = sanitizeDisplayTitle(
    rawPkg.title,
    routeNames.join(' - ') || rawPkg.destination,
    totalDays,
    rawPkg.nights ?? Math.max(0, totalDays - 1)
  );

  const normalizedPayments = Array.isArray(rawPkg.paymentSchedule) && rawPkg.paymentSchedule.length > 0
    ? normalizePaymentSchedule(rawPkg.paymentSchedule)
    : undefined;
  const normalizedCancellation = Array.isArray(rawPkg.cancellationTiers) && rawPkg.cancellationTiers.length > 0
    ? normalizeCancellationTiers(rawPkg.cancellationTiers)
    : undefined;

  return {
    ...rawPkg,
    title: sanitizedTitle,
    roomsCount: clampedRooms,
    extractionStyle,
    daysPlan: enhancedDays,
    ...(normalizedPayments ? { paymentSchedule: normalizedPayments } : {}),
    ...(normalizedCancellation ? { cancellationTiers: normalizedCancellation } : {}),
  };
}

// ─── Deterministic Heuristic Regex Parser (Offline Fallback) ──────────────────

const GLOBAL_DESTINATIONS = [
  // Kashmir & Ladakh
  'Srinagar', 'Gulmarg', 'Pahalgam', 'Sonmarg', 'Kashmir', 'Leh', 'Nubra', 'Pangong', 'Ladakh',
  // Himachal & Uttarakhand
  'Manali', 'Shimla', 'Dharamshala', 'Mcleodganj', 'Dalhousie', 'Kasauli', 'Spiti', 'Kasol', 'Kullu', 'Kaza', 'Jibhi', 'Bir Billing',
  'Rishikesh', 'Haridwar', 'Nainital', 'Mussoorie', 'Jim Corbett', 'Auli', 'Uttarakhand',
  // North & West India
  'Goa', 'North Goa', 'South Goa', 'Jaipur', 'Udaipur', 'Jodhpur', 'Jaisalmer', 'Pushkar', 'Ranthambore', 'Rajasthan',
  'Agra', 'Delhi', 'Varanasi', 'Prayagraj', 'Ayodhya', 'Chitrakoot', 'Lonavala', 'Mahabaleshwar', 'Shirdi', 'Kutch', 'Ahmedabad',
  // South & Islands
  'Munnar', 'Alleppey', 'Thekkady', 'Kochi', 'Kovalam', 'Wayanad', 'Kerala', 'Ooty', 'Kodaikanal', 'Coorg', 'Chikmagalur',
  'Mysore', 'Bangalore', 'Hampi', 'Pondicherry', 'Rameshwaram', 'Kanyakumari', 'Port Blair', 'Havelock', 'Neil Island', 'Andaman', 'Lakshadweep',
  // East & North East
  'Gangtok', 'Pelling', 'Lachung', 'Darjeeling', 'Sikkim', 'Shillong', 'Cherrapunji', 'Meghalaya', 'Kaziranga', 'Guwahati', 'Assam', 'Tawang', 'Arunachal',
  // International
  'Almaty', 'Astana', 'Kazakhstan', 'Tashkent', 'Samarkand', 'Bukhara', 'Uzbekistan', 'Baku', 'Gabala', 'Azerbaijan',
  'Tbilisi', 'Batumi', 'Kazbegi', 'Georgia', 'Dubai', 'Abu Dhabi', 'Sharjah', 'UAE',
  'Ubud', 'Kuta', 'Seminyak', 'Nusa Penida', 'Bali', 'Indonesia',
  'Phuket', 'Bangkok', 'Krabi', 'Pattaya', 'Chiang Mai', 'Koh Samui', 'Thailand',
  'Hanoi', 'Da Nang', 'Ho Chi Minh', 'Phu Quoc', 'Nha Trang', 'Hoi An', 'Sapa', 'Vietnam',
  'Singapore', 'Kuala Lumpur', 'Langkawi', 'Penang', 'Malaysia', 'Maldives', 'Kandy', 'Ella', 'Bentota', 'Galle', 'Nuwara Eliya', 'Colombo', 'Sri Lanka',
  'Mauritius', 'Seychelles', 'Switzerland', 'Zurich', 'Interlaken', 'Lucerne', 'Paris', 'France', 'London', 'UK',
  'Rome', 'Venice', 'Milan', 'Italy', 'Athens', 'Santorini', 'Greece', 'Barcelona', 'Madrid', 'Spain', 'Europe',
  'Istanbul', 'Cappadocia', 'Antalya', 'Turkey', 'Cairo', 'Luxor', 'Egypt',
  'Kathmandu', 'Pokhara', 'Chitwan', 'Nepal', 'Paro', 'Thimphu', 'Punakha', 'Bhutan',
  'Tokyo', 'Kyoto', 'Osaka', 'Japan', 'Seoul', 'Sydney', 'Melbourne', 'Australia', 'New Zealand', 'Doha', 'Qatar', 'Muscat', 'Oman',
];

function findCitiesInText(text: string): string[] {
  const found: Array<{ city: string; index: number }> = [];
  for (const dest of GLOBAL_DESTINATIONS) {
    const match = text.match(new RegExp(`\\b${dest.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
    if (match && typeof match.index === 'number') {
      found.push({ city: dest, index: match.index });
    }
  }
  found.sort((a, b) => a.index - b.index);
  return Array.from(new Set(found.map(f => f.city)));
}

function detectOvernightCityForDay(dayText: string, dayHeader: string): string {
  const overnightMatch = dayText.match(/(?:overnight\s+(?:stay\s+)?(?:at|in)|o\/n\s*(?:at|in)?|stay\s+(?:at|in)|night\s+stay\s+(?:at|in))\s+([A-Z][a-zA-Z\s]{2,25}?)(?=[.,;\n]|$)/i);
  if (overnightMatch) {
    const candidate = findCitiesInText(overnightMatch[1]);
    if (candidate.length > 0) return candidate[0];
  }
  const routeToMatch = dayHeader.match(/\bto\s+([A-Z][a-zA-Z\s]{2,25})/i);
  if (routeToMatch) {
    const candidate = findCitiesInText(routeToMatch[1]);
    if (candidate.length > 0) return candidate[0];
  }
  const headerCities = findCitiesInText(dayHeader);
  if (headerCities.length > 0) return headerCities[headerCities.length - 1];
  const allCities = findCitiesInText(dayText);
  return allCities[0] || '';
}

function detectCurrencyAndPricing(cleanRaw: string, detectedAdults: number): {
  totalCost: number;
  costPerPerson: number;
  currency: string;
} {
  const currencyPatterns: Array<{ code: string; tokenRegex: string }> = [
    { code: 'INR', tokenRegex: '(?:INR|Rs\\.?|₹)' },
    { code: 'USD', tokenRegex: '(?:USD|US\\$|\\$)' },
    { code: 'AED', tokenRegex: '(?:AED|DHS)' },
    { code: 'EUR', tokenRegex: '(?:EUR|€)' },
    { code: 'GBP', tokenRegex: '(?:GBP|£)' },
    { code: 'THB', tokenRegex: 'THB' },
    { code: 'SGD', tokenRegex: '(?:SGD|S\\$)' },
    { code: 'MYR', tokenRegex: '(?:MYR|RM)' },
    { code: 'IDR', tokenRegex: '(?:IDR|Rp)' },
    { code: 'VND', tokenRegex: 'VND' },
    { code: 'AUD', tokenRegex: '(?:AUD|A\\$)' },
    { code: 'CHF', tokenRegex: 'CHF' },
    { code: 'LKR', tokenRegex: 'LKR' },
    { code: 'TRY', tokenRegex: 'TRY' },
    { code: 'QAR', tokenRegex: 'QAR' },
    { code: 'OMR', tokenRegex: 'OMR' },
    { code: 'SAR', tokenRegex: 'SAR' },
  ];

  let totalCost = 0;
  let costPerPerson = 0;
  let detectedCurrency = 'INR';

  for (const { code, tokenRegex } of currencyPatterns) {
    const hasCurrency = new RegExp(`(?:^|\\s|[(:])${tokenRegex}\\s*[\\d,]+|\\d[\\d,]*\\s*${tokenRegex}\\b`, 'i').test(cleanRaw);
    if (!hasCurrency) continue;

    const totalRe = new RegExp(`(?:TOTAL\\s*PACKAGE\\s*(?:VALUE|COST|PRICE|RATE)|PACKAGE\\s*(?:VALUE|COST|PRICE|RATE)|TOTAL\\s*(?:NET\\s*)?(?:COST|VALUE|PRICE|AMOUNT)|NET\\s*PACKAGE\\s*(?:COST|VALUE))[\\s\\S]{0,40}?${tokenRegex}\\s*([\\d,]+(?:\\.\\d+)?)`, 'i');
    const ppReBefore = new RegExp(`${tokenRegex}\\s*([\\d,]+(?:\\.\\d+)?)[\\/\\-\\s]{0,6}(?:per\\s*(?:person|pax|adult)|pp\\b)`, 'i');
    const ppReAfter = new RegExp(`(?:per\\s*(?:person|pax|adult)|cost\\s*per\\s*pax)[\\s\\S]{0,25}?${tokenRegex}\\s*([\\d,]+(?:\\.\\d+)?)`, 'i');
    const genRe = new RegExp(`(?:TOTAL|PACKAGE|NET\\s*COST|RATE|PRICE)[\\s\\S]{0,30}?${tokenRegex}\\s*([\\d,]+(?:\\.\\d+)?)`, 'i');
    const bareRe = new RegExp(`${tokenRegex}\\s*([\\d,]{2,}(?:\\.\\d+)?)`, 'i');
    const suffixRe = new RegExp(`([\\d,]{2,}(?:\\.\\d+)?)\\s*${tokenRegex}\\b`, 'i');

    const tMatch = cleanRaw.match(totalRe);
    const pMatch = cleanRaw.match(ppReBefore) || cleanRaw.match(ppReAfter);
    const gMatch = cleanRaw.match(genRe) || cleanRaw.match(bareRe) || cleanRaw.match(suffixRe);

    if (tMatch || pMatch || gMatch) {
      detectedCurrency = code;
      if (tMatch) totalCost = parseFloat(tMatch[1].replace(/,/g, ''));
      if (pMatch) costPerPerson = parseFloat(pMatch[1].replace(/,/g, ''));
      if (!totalCost && !costPerPerson && gMatch) {
        const amt = parseFloat(gMatch[1].replace(/,/g, ''));
        if (amt > (code === 'INR' ? 500 : 10)) totalCost = amt;
      }
      break;
    }
  }

  if (totalCost > 0 && !costPerPerson && detectedAdults > 0) {
    costPerPerson = Math.round(totalCost / detectedAdults);
  } else if (costPerPerson > 0 && !totalCost && detectedAdults > 0) {
    totalCost = Math.round(costPerPerson * detectedAdults);
  }

  return { totalCost, costPerPerson, currency: normalizeCurrencyCode(detectedCurrency) };
}

export function parseDmcItineraryFallback(
  rawText: string,
  fileName?: string,
  fallbackReason?: string,
  extractionStyle: ExtractionStyleMode = 'polish'
): ParsedDmcPackage {
  const cleanRaw = preprocessWhatsAppAndProposalText(rawText).replace(/\uf0b7/g, '•').replace(/\u2022/g, '•');
  const lines = cleanRaw.split('\n').map(l => l.trim()).filter(Boolean);

  // 1. Detect Destination & Country
  let detectedDestination = 'Custom Tour';
  const destExplicitMatch = cleanRaw.match(/(?:Destination|Sector|Circuit|Location|Region)\s*[:\-\|]\s*([A-Za-z0-9\s,•\-\|]+)/i);
  if (destExplicitMatch) {
    const rawDest = destExplicitMatch[1].split(/\n/)[0].replace(/^[:\-\|\s]+|[:\-\|\s]+$/g, '').trim();
    if (rawDest && rawDest.length > 2 && rawDest.length < 80) {
      detectedDestination = rawDest;
    }
  }
  const allMentionedCities = findCitiesInText(cleanRaw);
  if (detectedDestination === 'Custom Tour' && allMentionedCities.length > 0) {
    detectedDestination = allMentionedCities[0];
  }

  // 2. Detect duration (e.g. 5N/6D or 6 Days)
  let daysCount = 5;
  let nightsCount = 4;
  const durationMatch = cleanRaw.match(/(\d+)\s*(?:Nights?|N)\s*[\/&\-]\s*(\d+)\s*(?:Days?|D)/i) ||
    cleanRaw.match(/(\d+)\s*(?:Days?|D)\s*[\/&\-]\s*(\d+)\s*(?:Nights?|N)/i);

  if (durationMatch) {
    nightsCount = parseInt(durationMatch[1], 10);
    daysCount = parseInt(durationMatch[2], 10);
    if (daysCount < nightsCount) {
      const temp = daysCount;
      daysCount = nightsCount;
      nightsCount = temp;
    }
  } else {
    const singleDayMatch = cleanRaw.match(/(\d+)\s*(?:Days?|D)\b/i);
    if (singleDayMatch) {
      daysCount = parseInt(singleDayMatch[1], 10);
      nightsCount = Math.max(1, daysCount - 1);
    }
  }

  // 3. Detect Title (blocking billing headings such as TOTAL PACKAGE / NET COST)
  const salutationIntroPatterns = [
    /we\s*are\s*pleased/i, /kindly\s*review/i,
    /dear\s*(?:sir|madam|guest|customer|all|traveler)/i,
    /greetings\s*(?:from|to)/i, /commercial\s*proposal/i,
    /travel\s*quotation/i, /tour\s*proposal/i, /to\s*whom\s*it\s*may\s*concern/i,
    /please\s*find\s*(?:given|attached|below)/i, /thank\s*you/i,
    /welcome\s*to\s*(?:our|shravya|shrawello)/i, /package\s*overview/i,
    /short\s*itinerary/i, /land\s*package/i, /as\s*discussed/i,
    /day[\-\s]*by[\-\s]*day\s*itinerary/i, /detailed\s*itinerary/i, /travel\s*itinerary/i,
    /with\s*reference\s*to/i, /quotation\s*for/i, /hope\s*this\s*email/i,
    /details\s*mentioned\s*below/i, /confirm\s*the\s*details/i,
    /\b(?:total\s*package|grand\s*total|package\s*(?:cost|price|value|rate)|net\s*(?:cost|rate|amount|quote)|cost\s*sheet|rate\s*card|payable\s*amount)\b/i,
  ];

  let detectedTitle = '';
  for (let i = 0; i < Math.min(lines.length, 30); i++) {
    const line = lines[i].trim();
    if (!line || line.length < 5) continue;
    const labelMatch = line.match(/(?:Tour\s*Title|Package\s*Name|Itinerary\s*Name|Tour\s*Name)\s*[:\-\|]\s*(.+)/i);
    if (labelMatch && labelMatch[1].trim().length > 4) {
      const candidate = labelMatch[1].trim().replace(/^[\*\#\-\s]+|[\*\#\-\s]+$/g, '');
      if (!salutationIntroPatterns.some(p => p.test(candidate))) {
        detectedTitle = candidate;
        break;
      }
    }
    const headingMatch = line.match(/^[\*\#\-\s]*(.+?\b(?:package|tour|holiday|trip|itinerary|delight|expedition|getaway|circuit|vacation|yatra|journey)\b.*?)[\*\#\-\s]*$/i);
    if (headingMatch) {
      const candidate = headingMatch[1].trim();
      const isIntro = salutationIntroPatterns.some(p => p.test(candidate));
      if (!isIntro && candidate.length > 5 && candidate.length < 90 && !/[₹$€£]|\bINR\b|\bRs\b/i.test(candidate)) {
        detectedTitle = candidate;
        break;
      }
    }
  }

  if (!detectedTitle) {
    for (let i = 0; i < Math.min(lines.length, 25); i++) {
      const line = lines[i].trim();
      if (salutationIntroPatterns.some(p => p.test(line)) || line.startsWith('---') || line.toLowerCase().includes('page') || line.length < 6 || line.length > 85) {
        continue;
      }
      if (/discovery|holiday|tour|escape|expedition|canyon|mountains|package|delight|circuit|getaway|yatra|journey/i.test(line) && !/[₹$€£]|\bINR\b|\bRs\b/i.test(line)) {
        detectedTitle = line.replace(/^[•\-\*\s]+/, '').replace(/[\*\#\-\s]+$/, '').trim();
        break;
      }
    }
  }

  if (!detectedTitle) {
    if (allMentionedCities.length >= 2) {
      detectedTitle = sanitizeDisplayTitle('', allMentionedCities.slice(0, 3).join(' - '), daysCount, nightsCount).title;
    } else if (detectedDestination !== 'Custom Tour') {
      detectedTitle = `${nightsCount}N/${daysCount}D ${detectedDestination} Tour Package`;
    } else if (fileName) {
      detectedTitle = fileName.replace(/\.(pdf|docx?|xlsx?|csv|png|jpe?g|webp)$/i, '').replace(/[-_]/g, ' ');
    } else {
      detectedTitle = `${nightsCount}N/${daysCount}D Curated Holiday Package`;
    }
  }

  // 4. Start Date Extraction
  let detectedStartDate: string | undefined;
  const checkInMatch = cleanRaw.match(/(?:Check\s*In|Check-In|Start\s*Date|Arrival\s*Date|Travel\s*Date)\s*[:\-\s]+(\d{1,2}\s+[a-zA-Z]{3,9}\s+\d{4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})/i);
  if (checkInMatch) {
    try {
      const parsedDate = new Date(checkInMatch[1].trim());
      if (!isNaN(parsedDate.getTime())) {
        detectedStartDate = parsedDate.toISOString().split('T')[0];
      }
    } catch { /* ignore invalid date */ }
  }

  // 5. Room Sharing, Rooms Count & Meal Plan
  let detectedRoomSharing: 'Single' | 'Double' | 'Triple' | 'Quad' = 'Double';
  if (/Double\s*Sharing|Twin\s*Sharing|\bDouble\b|\bTwin\b/i.test(cleanRaw)) detectedRoomSharing = 'Double';
  else if (/Triple\s*Sharing|\bTriple\b/i.test(cleanRaw)) detectedRoomSharing = 'Triple';
  else if (/Quad\s*Sharing|\bQuad\b/i.test(cleanRaw)) detectedRoomSharing = 'Quad';
  else if (/Single\s*Room|Single\s*Sharing|\bSingle\b/i.test(cleanRaw)) detectedRoomSharing = 'Single';

  let detectedRoomsCount = 1;
  // Require 1-2 digit room counts so years like "2027 Deluxe Room" are never mistaken for 2,027 rooms
  const roomsExplicitMatch = cleanRaw.match(/(?:^|[\s(,|])([1-9]\d?)\s*(?:Super\s*Deluxe|Deluxe|Standard|Executive|Luxury|Comfort|Double|Triple|Single)?\s*Rooms?\b/i);
  if (roomsExplicitMatch) {
    const rCount = parseInt(roomsExplicitMatch[1], 10);
    if (!isNaN(rCount) && rCount > 0 && rCount <= 40) detectedRoomsCount = rCount;
  }

  let detectedMealPlan = 'CP (Breakfast)';
  let detectedMealPlanCode: 'EP' | 'CP' | 'MAP' | 'AP' | 'AI' = 'CP';
  if (/MAPAI|\bMAP\b|Breakfast\s*[\+&]\s*Dinner|Breakfast\s+and\s+Dinner|Indian\s*Dinner|Dinner\s*Transfer/i.test(cleanRaw)) {
    detectedMealPlan = 'MAP (Breakfast & Dinner)';
    detectedMealPlanCode = 'MAP';
  } else if (/APAI|\bAP\b|All\s*Meals/i.test(cleanRaw)) {
    detectedMealPlan = 'AP (All Meals)';
    detectedMealPlanCode = 'AP';
  } else if (/EPAI|\bEP\b|Room\s*Only/i.test(cleanRaw)) {
    detectedMealPlan = 'EP (Room Only)';
    detectedMealPlanCode = 'EP';
  }

  // 6. Multi-City Hotel Extraction
  const hotelsList: NonNullable<ParsedDmcPackage['hotelsList']> = [];
  const cityHotelMap = new Map<string, { hotelName: string; starRating: string; roomCategory: string; nights?: number }>();
  let primaryHotelName = '';

  const hotelSectionMatch = cleanRaw.match(/(?:^|\n)\s*[•\-\*#\s]*(?:HOTELS?|ACCOMMODATION|STAY\s+DETAILS?|PROPOSED\s+HOTELS?)\b[\s\S]*?(?=(?:\n\s*[•\-\*#\s]*(?:TRANSPORT|VEHICLE|CAB|INCLUSIONS|EXCLUSIONS|NET\s*(?:SUPPLIER\s*)?(?:QUOTE|COST)|PRICE|TOTAL|TERMS)|$))/i);
  if (hotelSectionMatch) {
    const rawLines = hotelSectionMatch[0].trim().split('\n');
    const hotelLines: string[] = [];
    rawLines.forEach((l, idx) => {
      const trimmed = l.trim();
      if (!trimmed) return;
      if (idx === 0) {
        const afterColon = trimmed.replace(/^[•\-\*#\s]*(?:HOTELS?|ACCOMMODATION|STAY\s+DETAILS?|PROPOSED\s+HOTELS?)(?:\s*\([^)]*\))?\s*[:\-\|]?\s*/i, '').trim();
        if (afterColon.length > 3) hotelLines.push(afterColon);
      } else {
        hotelLines.push(trimmed);
      }
    });

    for (const hLine of hotelLines) {
      const cleanH = hLine.replace(/^[•\-\*\d\.\)]+\s*/, '').trim();
      if (!cleanH || cleanH.length < 4 || /^(?:day\s*\d+|inclusions|exclusions|rate|cost|vehicle|transport|cab|meal|plan|breakfast|dinner)/i.test(cleanH)) continue;

      const parts = cleanH.split(/[:|\-]/);
      let cityPrefix = '';
      let candidateName = '';
      let lineNights: number | undefined;

      if (parts.length > 1) {
        cityPrefix = parts[0].trim();
        const nightMatch = cityPrefix.match(/(\d+)\s*N(?:ights?)?/i);
        if (nightMatch) lineNights = parseInt(nightMatch[1], 10);
        candidateName = parts.slice(1).join(' - ').trim();
      } else {
        candidateName = parts[0].trim();
      }

      candidateName = candidateName.replace(/\([^)]*\)/g, '').trim();
      if (candidateName && candidateName.length > 3 && !/check-in|check-out|transfer|vehicle|transport|driver|meal|breakfast|dinner|lunch|plan/i.test(candidateName)) {
        const matchedCity = findCitiesInText(cityPrefix)[0] || findCitiesInText(cleanH)[0];
        const starRating = /5\s*Star/i.test(cleanH) ? '5 Star' : /3\s*Star/i.test(cleanH) ? '3 Star' : '4 Star';
        const roomCategory = /suite/i.test(cleanH) ? 'Suite' : /super deluxe/i.test(cleanH) ? 'Super Deluxe' : 'Deluxe Room';

        if (!primaryHotelName) primaryHotelName = candidateName;
        if (matchedCity && !cityHotelMap.has(matchedCity.toLowerCase())) {
          cityHotelMap.set(matchedCity.toLowerCase(), {
            hotelName: candidateName,
            starRating,
            roomCategory,
            nights: lineNights,
          });
        }
        hotelsList.push({
          city: matchedCity,
          hotelName: candidateName,
          starRating,
          roomCategory,
          occupancy: detectedRoomSharing,
          nights: lineNights,
        });
      }
    }
  }

  if (!primaryHotelName) {
    const hotelRegex = /(?:Hotel|Resort|Palace|Suites?|Inn|Retreat|Houseboat|Lodge|Camp)\s+([A-Za-z0-9&'\-\s]{3,35})/gi;
    let hMatch;
    while ((hMatch = hotelRegex.exec(cleanRaw)) !== null) {
      const fullName = hMatch[0].trim();
      if (!/hotel\s+(?:check|transfer|booking|reservation|stay|pickup|drop|return)/i.test(fullName)) {
        primaryHotelName = fullName;
        hotelsList.push({
          city: detectedDestination !== 'Custom Tour' ? detectedDestination : undefined,
          hotelName: primaryHotelName,
          starRating: '4 Star',
          roomCategory: 'Deluxe Room',
          occupancy: detectedRoomSharing,
        });
        break;
      }
    }
  }

  if (!primaryHotelName) {
    primaryHotelName = `Selected Hotel in ${detectedDestination}`;
    hotelsList.push({
      hotelName: primaryHotelName,
      starRating: '4 Star',
      roomCategory: 'Deluxe Room',
      occupancy: detectedRoomSharing,
    });
  }

  const pickHotelForCity = (cityName?: string) => {
    if (cityName) {
      const exact = cityHotelMap.get(cityName.toLowerCase());
      if (exact) return exact;
    }
    return { hotelName: primaryHotelName, starRating: '4 Star', roomCategory: 'Deluxe Room' };
  };

  // 7. Vehicle Extraction
  let detectedVehicle = 'Dedicated Private Chauffeur Vehicle';
  if (/Innova Crysta/i.test(cleanRaw)) detectedVehicle = 'Toyota Innova Crysta';
  else if (/Hycross/i.test(cleanRaw)) detectedVehicle = 'Toyota Innova Hycross';
  else if (/Innova/i.test(cleanRaw)) detectedVehicle = 'Toyota Innova';
  else if (/Swift Dzire|Dzire|Etios/i.test(cleanRaw)) detectedVehicle = 'Private Sedan (Swift Dzire / Etios)';
  else if (/Sedan/i.test(cleanRaw)) detectedVehicle = 'Private Dedicated Sedan';
  else if (/Tempo Traveller/i.test(cleanRaw)) detectedVehicle = 'Private Dedicated Tempo Traveller';
  else if (/Ertiga|Scorpio|SUV/i.test(cleanRaw)) detectedVehicle = 'Private SUV (Ertiga / Scorpio)';

  // 8. Pax & Currency Extraction
  let detectedAdults = 2;
  const adultsPrefixMatch = cleanRaw.match(/([0-9]{1,2})\s*(?:Adults?|Guests?|Pax)\b/i);
  const paxLabelMatch = cleanRaw.match(/(?:No\.?\s*of\s*pax|pax|guests?|adults?)\s*[:\-\|\s]+([0-9]{1,2})\s*(?:Adults?|Guests?|Pax)?\b/i);
  if (adultsPrefixMatch) {
    const p = parseInt(adultsPrefixMatch[1], 10);
    if (!isNaN(p) && p > 0) detectedAdults = p;
  } else if (paxLabelMatch) {
    const p = parseInt(paxLabelMatch[1], 10);
    if (!isNaN(p) && p > 0) detectedAdults = p;
  }
  if (!roomsExplicitMatch && detectedAdults > 0) {
    detectedRoomsCount = Math.max(1, Math.ceil(detectedAdults / (detectedRoomSharing === 'Triple' ? 3 : detectedRoomSharing === 'Quad' ? 4 : detectedRoomSharing === 'Single' ? 1 : 2)));
  }

  const { totalCost, costPerPerson, currency: detectedCurrency } = detectCurrencyAndPricing(cleanRaw, detectedAdults);

  // 9. Day-by-Day Extraction (including multi-day range support such as "Day 1-2" or "Day 3 & 4")
  const dayRegex = /(?:^|\n)\s*[•\-\*\s]*(?:Itinerary\s*[-–:]\s*)?(?:Day|DAY|D)\s*0*([0-9]{1,2})(?:\s*(?:&|to|-)\s*0*([0-9]{1,2}))?\b[:\s\-\|]*(.*)/g;
  const daysFound: Array<{ dayNum: number; rangeEnd?: number; rawHeader: string; startIndex: number }> = [];
  let match;

  while ((match = dayRegex.exec(cleanRaw)) !== null) {
    const dNum = parseInt(match[1], 10);
    const rangeEndRaw = match[2] ? parseInt(match[2], 10) : undefined;
    const rangeEnd = rangeEndRaw && rangeEndRaw > dNum && rangeEndRaw <= 60 && rangeEndRaw - dNum <= 7
      ? rangeEndRaw
      : undefined;
    if (dNum >= 1 && dNum <= 60 && !daysFound.some(d => d.dayNum === dNum)) {
      daysFound.push({
        dayNum: dNum,
        rangeEnd,
        rawHeader: (match[3] || '').trim(),
        startIndex: match.index,
      });
    }
  }

  daysFound.sort((a, b) => a.dayNum - b.dayNum);
  const highestMentionedDay = daysFound.reduce((mx, d) => Math.max(mx, d.rangeEnd || d.dayNum), 0);
  const actualDaysCount = Math.max(daysCount, highestMentionedDay || 5);
  nightsCount = Math.max(1, actualDaysCount - 1);

  const isDateOrWeekday = /^(?:\(?\s*(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s*\)?|\d{1,2}(?:st|nd|rd|th)?[-/\.\s]+[a-zA-Z]{3,9}[-/\.\s]*\d{0,4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2})$/i;
  const daysPlan: ParsedDayPlan[] = [];

  if (daysFound.length > 0) {
    daysFound.forEach((d, idx) => {
      const nextD = daysFound[idx + 1];
      const dayRawText = nextD
        ? cleanRaw.slice(d.startIndex, nextD.startIndex)
        : cleanRaw.slice(d.startIndex);

      const rawDayLines = dayRawText.split('\n').map(l => l.trim()).filter(Boolean);
      let dayTitle = '';
      let cleanHeader = d.rawHeader.replace(/^[•\-\*\s]+/, '').replace(/[\*\#\-\s]+$/, '').trim();
      cleanHeader = cleanHeader.replace(/\(?\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b\)?/gi, '').trim();
      cleanHeader = cleanHeader.replace(/\b\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\s+\d{2,4}\b/gi, '').trim();
      cleanHeader = cleanHeader.replace(/\(\s*\d{1,2}[\/.\-]\d{1,2}(?:[\/.\-]\d{2,4})?\s*\)/g, '').trim();
      cleanHeader = cleanHeader.replace(/^[:\-\|\s]+|[:\-\|\s]+$/g, '').trim();

      const validTextLines: string[] = [];
      // Only push trailing action sentences from cleanHeader (NEVER echo dayTitle as item #1)
      if (cleanHeader && cleanHeader.includes('. ')) {
        const headerParts = cleanHeader.split(/(?<=[.?!])\s+/);
        cleanHeader = headerParts[0].replace(/[.?!]+$/, '').trim();
        for (let i = 1; i < headerParts.length; i++) {
          if (headerParts[i].trim().length > 4) validTextLines.push(headerParts[i].trim());
        }
      }

      const isDocumentSectionEnd = (rawCheck: string) =>
        /^(?:(?:PACKAGE\s+|TOUR\s+|TRIP\s+)?(?:EXCLUSIONS?|INCLUSIONS?|COST\s*(?:INCLUDES|EXCLUDES)|PROPOSED\s+HOTELS?|HOTEL\s+(?:LIST|TARIFF|MATRIX|DETAILS)|ACCOMMODATION\s+(?:DETAILS|SUMMARY)|IMPORTANT\s+NOTES?|CANCELLATION\s*(?:POLICY|TERMS|CHARGES?)|PAYMENT\s*(?:POLICY|TERMS|SCHEDULE)|TERMS\s*(?:&|AND)\s*CONDITIONS|TOTAL\s+PACKAGE\s*(?:COST|VALUE)|NET\s+SUPPLIER\s+QUOTE)|SHORT\s+ITINERARY|OPTIONAL\s+(?:ADD[\-\s]?ONS?|UPGRADES?))\s*[:\-\|]*$/i.test(rawCheck);

      for (let i = 1; i < rawDayLines.length; i++) {
        const line = rawDayLines[i];
        const cleanForHeaderCheck = line.replace(/^[•\-\*#\s]+/, '');
        if (isDocumentSectionEnd(cleanForHeaderCheck)) {
          break;
        }
        // Split table pipe cells (" | ") inside a day into discrete readable fragments while ignoring standalone header echoes
        const segments = line.includes(' | ')
          ? line.split(/\s*\|\s*/).map(s => s.trim()).filter(Boolean)
          : [line];

        for (const seg of segments) {
          const cleanLine = cleanEllipsisPrefix(seg.replace(/^[•\-\*\d\.\)]+\s*/, ''));
          if (!cleanLine || isDateOrWeekday.test(cleanLine) || isDateOrWeekday.test(seg)) continue;
          if (/^(?:day itinerary remark|itinerary|remark|ticket included|sightseeing|leisure|meals?|hotel|date|day)$/i.test(cleanLine)) continue;
          if (isBareCityLabel(cleanLine)) continue;
          if (cleanLine.length < 5) continue;
          validTextLines.push(cleanLine);
        }
      }

      if (cleanHeader && cleanHeader.length >= 4 && !isDateOrWeekday.test(cleanHeader)) {
        dayTitle = cleanHeader;
      }
      if (!dayTitle && validTextLines.length > 0) {
        const firstLine = validTextLines[0];
        if (firstLine.length < 65 && !firstLine.includes('.')) {
          dayTitle = firstLine;
          validTextLines.shift();
        }
      }
      if (!dayTitle) {
        if (d.dayNum === 1) dayTitle = `Arrival in ${detectedDestination} & Local Welcome`;
        else if (d.dayNum === actualDaysCount) dayTitle = `Hotel Check-Out & Departure from ${detectedDestination}`;
        else dayTitle = `Day ${d.dayNum}: ${detectedDestination} Sightseeing & Excursion`;
      }

      const overnightCity = d.dayNum === actualDaysCount
        ? ''
        : (detectOvernightCityForDay(dayRawText, dayTitle) || (detectedDestination !== 'Custom Tour' ? detectedDestination : ''));
      const cityHotel = pickHotelForCity(overnightCity);

      const items: ParsedItineraryItem[] = [];
      const combinedNarrative = validTextLines.join(' ');
      let sentencePoints: string[] = [];
      if (validTextLines.length > 1) {
        sentencePoints = validTextLines;
      } else if (combinedNarrative.length > 0) {
        sentencePoints = combinedNarrative.split(/(?<=[.?!])\s+/).filter(s => s.trim().length > 8);
      }

      if (sentencePoints.length > 0) {
        sentencePoints.forEach((pointRaw, pIdx) => {
          const point = cleanEllipsisPrefix(pointRaw);
          if (!point || isBareCityLabel(point)) return;
          const low = point.toLowerCase();
          let itemType: ParsedItineraryItem['type'] = 'activity';
          let time = '';
          let duration = '2 Hours';

          if (/flight|fly to|boarding/i.test(low)) {
            itemType = 'flight';
            duration = '2 Hours';
          } else if (/transfer|pickup|pick-up|drop|drive|travel to|proceed to|airport|railway|station/i.test(low) && !/check[\-\s]?in/i.test(low)) {
            itemType = 'transport';
            duration = '2-3 Hours';
          } else if (/check[\-\s]?in|checkin|overnight|hotel stay|stay\s*(?:at|in)|houseboat/i.test(low) && !/breakfast|check[\-\s]?out/i.test(low)) {
            itemType = 'hotel';
            duration = 'Overnight';
          } else if (/check[\-\s]?out|checkout|collect luggage/i.test(low)) {
            itemType = 'note';
            duration = '45 Mins';
          } else if (/dinner|lunch|breakfast|meal/i.test(low)) {
            itemType = 'activity';
            duration = '1 Hour';
          }

          const explicitTimeMatch = point.match(/\b(\d{1,2}:\d{2}\s*(?:AM|PM)?)\b/i);
          if (explicitTimeMatch) {
            time = normalizeTimeTo24h(explicitTimeMatch[1], '');
          }

          const itemTitle = buildSmartItemTitle(point, dayTitle, pIdx);
          const itemDesc = deduplicateItemDescription(itemTitle, point);

          items.push({
            type: itemType,
            title: itemTitle,
            ...(itemDesc ? { description: itemDesc } : {}),
            time,
            duration,
            cost: 0,
            ...(itemType === 'hotel' ? {
              hotelDetails: {
                hotelName: cityHotel.hotelName,
                roomType: cityHotel.roomCategory,
                mealPlan: detectedMealPlanCode,
                starRating: cityHotel.starRating,
              },
            } : {}),
            ...(itemType === 'transport' ? {
              transportDetails: {
                vehicleType: detectedVehicle,
                serviceMode: 'Private',
              },
            } : {}),
          });
        });
      }

      if (items.length === 0) {
        if (d.dayNum === 1) {
          items.push(
            {
              type: 'transport',
              title: `Arrival Pickup & Transfer to ${overnightCity || detectedDestination}`,
              description: `Meet chauffeur at the airport/station and transfer to your hotel in ${overnightCity || detectedDestination}.`,
              time: '10:30',
              duration: '1.5 Hours',
              cost: 0,
              transportDetails: { vehicleType: detectedVehicle, serviceMode: 'Private' },
            },
            {
              type: 'hotel',
              title: `Check-in & Overnight Stay at ${cityHotel.hotelName}`,
              description: `Check-in on ${detectedRoomSharing} sharing basis. ${detectedMealPlan} included.`,
              time: '13:00',
              duration: 'Overnight',
              cost: 0,
              hotelDetails: {
                hotelName: cityHotel.hotelName,
                roomType: cityHotel.roomCategory,
                mealPlan: detectedMealPlanCode,
                starRating: cityHotel.starRating,
              },
            }
          );
        } else if (d.dayNum === actualDaysCount) {
          items.push({
            type: 'transport',
            title: `Departure Transfer from ${detectedDestination}`,
            description: 'Private chauffeur transfer for onward journey or airport drop.',
            time: '11:30',
            duration: '2 Hours',
            cost: 0,
            transportDetails: { vehicleType: detectedVehicle, serviceMode: 'Private' },
          });
        } else {
          items.push({
            type: 'activity',
            title: dayTitle,
            description: combinedNarrative || `Curated sightseeing in ${overnightCity || detectedDestination}.`,
            time: '10:30',
            duration: '4 Hours',
            cost: 0,
          });
        }
      }

      daysPlan.push({
        day: d.dayNum,
        title: dayTitle,
        overnightCity: overnightCity || undefined,
        items,
      });

      // Expand combined day ranges like "Day 1-2" into individual editable day blocks
      if (d.rangeEnd && d.rangeEnd > d.dayNum) {
        for (let extraDay = d.dayNum + 1; extraDay <= d.rangeEnd; extraDay++) {
          if (!daysPlan.some(dp => dp.day === extraDay)) {
            daysPlan.push({
              day: extraDay,
              title: `${dayTitle} (Cont.)`,
              overnightCity: extraDay === actualDaysCount ? undefined : (overnightCity || undefined),
              items: overnightCity
                ? [{
                    type: 'hotel',
                    title: `Stay at ${cityHotel.hotelName}`,
                    description: `Continuing stay in ${overnightCity}.`,
                    time: '14:00',
                    duration: 'Overnight',
                    cost: 0,
                    hotelDetails: {
                      hotelName: cityHotel.hotelName,
                      roomType: cityHotel.roomCategory,
                      mealPlan: detectedMealPlanCode,
                      starRating: cityHotel.starRating,
                    },
                  }]
                : [],
            });
          }
        }
      }
    });
  }

  const heuristicReconciled = reconcileDaysPlan(daysPlan, actualDaysCount, detectedDestination);
  daysPlan.splice(0, daysPlan.length, ...heuristicReconciled.daysPlan);

  // Build multi-city destinationsList from hotel lines or day overnight cities
  const derivedDests: Array<{ name: string; nights: number }> = [];
  if (hotelsList.some(h => h.city && h.nights)) {
    hotelsList.forEach(h => {
      if (h.city) {
        derivedDests.push({ name: h.city, nights: h.nights || 1 });
      }
    });
  } else {
    daysPlan.forEach((dp, idx) => {
      if (idx === daysPlan.length - 1 && daysPlan.length > 1) return;
      const city = dp.overnightCity;
      if (!city) return;
      const prev = derivedDests[derivedDests.length - 1];
      if (prev && prev.name.toLowerCase() === city.toLowerCase()) {
        prev.nights += 1;
      } else {
        derivedDests.push({ name: city, nights: 1 });
      }
    });
  }

  const destinationsList = derivedDests.length > 0
    ? derivedDests
    : [{ name: detectedDestination, nights: nightsCount }];

  // 10. Inclusions & Exclusions
  const included: string[] = [];
  const notIncluded: string[] = [];

  const incMatch = cleanRaw.match(/(?:^|\n)\s*[•\-\*#\s]*(?:Inclusions?|Package Includes?|Cost Includes?|Price Includes?|Above Price Includes?)\b[\s\S]*?(?=(?:\n\s*[•\-\*#\s]*(?:Exclusions?|Package Excludes?|Cost Excludes?|Terms|Cancellation|Note|Payment|PRICE|TOTAL)|$))/i);
  if (incMatch) {
    incMatch[0].trim().split('\n').slice(1).forEach(l => {
      const clean = l.replace(/^[•\-\*\d\.\)]+\s*/, '').trim();
      if (clean.length > 5 && clean.length < 160 && included.length < 15 && !/^(?:exclusions|package excludes|terms)/i.test(clean)) {
        included.push(clean);
      }
    });
  }

  const excMatch = cleanRaw.match(/(?:^|\n)\s*[•\-\*#\s]*(?:Exclusions?|Package Excludes?|Cost Excludes?|Price Excludes?)\b[\s\S]*?(?=(?:\n\s*[•\-\*#\s]*(?:Terms|Cancellation|Note|Payment|Important Notes|TOTAL|PACKAGE COST|RATE|PRICE)|$))/i);
  if (excMatch) {
    excMatch[0].trim().split('\n').slice(1).forEach(l => {
      const clean = l.replace(/^[•\-\*\d\.\)]+\s*/, '').trim();
      if (clean.length > 5 && clean.length < 160 && notIncluded.length < 15 && !/^(?:terms|cancellation|note|payment)/i.test(clean)) {
        notIncluded.push(clean);
      }
    });
  }

  if (included.length === 0) {
    included.push(
      `0${nightsCount} Nights accommodation at ${primaryHotelName} (or similar)`,
      `Daily meal plan: ${detectedMealPlan}`,
      `All transfers & sightseeing by ${detectedVehicle}`,
      'Toll taxes, parking fees, fuel charges, and driver allowances'
    );
  }

  if (notIncluded.length === 0) {
    notIncluded.push(
      'Airfare or train tickets unless specified',
      'Personal expenses such as laundry, tips & portage',
      'Monument entrance passes, camera fees, or optional activities'
    );
  }

  const clampedRoomsCount = clampRoomsCount(detectedRoomsCount, detectedAdults, detectedAdults, detectedRoomSharing);
  const commercialExtras = extractCommercialExtrasHeuristic(
    cleanRaw,
    destinationsList[0]?.name || detectedDestination,
    destinationsList.map(d => d.name),
    included.join(' ')
  );

  const warnings: string[] = [];
  if (fallbackReason) {
    warnings.push(`Offline backup parser ran because AI extraction failed (${fallbackReason}). Review days and prices carefully.`);
  }
  if (!totalCost && !costPerPerson) {
    warnings.push('No package pricing was detected automatically — please enter the supplier net cost manually.');
  }

  return postProcessParsedPackage({
    title: detectedTitle,
    destination: destinationsList[0]?.name || detectedDestination,
    days: Math.max(daysCount, daysPlan.length),
    nights: nightsCount,
    startDate: detectedStartDate,
    roomSharing: detectedRoomSharing,
    roomsCount: clampedRoomsCount,
    mealPlanCode: detectedMealPlanCode,
    hotelsList,
    destinationsList,
    included,
    notIncluded,
    highlights: commercialExtras.highlights,
    ...(commercialExtras.addons.length > 0 ? { addons: commercialExtras.addons } : {}),
    ...(commercialExtras.paymentSchedule ? { paymentSchedule: commercialExtras.paymentSchedule } : {}),
    ...(commercialExtras.cancellationTiers ? { cancellationTiers: commercialExtras.cancellationTiers } : {}),
    suggestedCoverQuery: commercialExtras.suggestedCoverQuery,
    extractionStyle,
    termsAndConditions: 'Standard supplier terms and conditions apply. Rates are subject to availability at the time of booking.',
    pricing: (totalCost > 0 || costPerPerson > 0) ? {
      totalPackageCost: totalCost,
      costPerPerson,
      currency: detectedCurrency,
      pricingBasis: costPerPerson > 0 ? `Per Person on ${detectedRoomSharing} Sharing (${detectedCurrency})` : `Total Package Cost (${detectedCurrency})`,
      taxStatus: 'unknown',
    } : undefined,
    paxDetails: { adults: detectedAdults, children: 0 },
    daysPlan,
    source: 'heuristic',
    fallbackReason,
    modelUsed: 'Offline Heuristic Backup Parser',
    rawTextPreview: cleanRaw.slice(0, 8000),
    extractionWarnings: warnings,
  }, extractionStyle);
}

// ─── Main Public Ingestion Function ───────────────────────────────────────────

export async function parseDmcItinerary(
  input: File | File[] | string,
  onProgress?: (status: string, percent?: number) => void,
  forcedModel?: string,
  masterContext?: ParseDmcMasterContext,
  signal?: AbortSignal,
  extractionStyle: ExtractionStyleMode = 'polish'
): Promise<ParsedDmcPackage> {
  onProgress?.('Reading uploaded file or quotation text...', 12);
  const extracted = await extractProposalInput(input, onProgress, signal);

  const rawText = extracted.rawText || '';
  const imageDataUrls = extracted.images.map(img => img.dataUrl);
  const sourceImages = extracted.images.slice(0, 12);

  if (rawText.replace(/\s+/g, '').length < 20 && imageDataUrls.length === 0) {
    throw new Error('Could not extract readable text or page images from this input. Please check the file or paste the quote text.');
  }

  const compactionCheck = compactProposalText(rawText, 120000);

  onProgress?.(
    imageDataUrls.length > 0
      ? `Analyzing ${imageDataUrls.length} visual page(s) & extracted text with AI...`
      : 'Analyzing itinerary & pricing with AI...',
    58
  );

  let aiFailureReason = '';

  try {
    const promptText = rawText
      ? (imageDataUrls.length > 0
          ? `${rawText}\n\n[NOTE: ${imageDataUrls.length} page image(s) are also attached—inspect them carefully for rate tables, hotel matrices, or scanned itinerary blocks.]`
          : rawText)
      : 'Please read all attached DMC supplier quotation page image(s) thoroughly and extract the complete itinerary and pricing.';

    const prompt = buildPdfPrompt(promptText, masterContext, extractionStyle);
    const { text: aiResponseText, modelUsed, fallbackNote, usedFallback } = await callAiWithPrompt(prompt, {
      images: imageDataUrls,
      forcedModel,
      signal,
    });

    onProgress?.('Validating & structuring days, hotels, and rates...', 85);
    const parsedJson = tryParseAiResponse(aiResponseText);

    if (parsedJson && Array.isArray(parsedJson.daysPlan) && parsedJson.daysPlan.length > 0) {
      const normalizedDaysPlan: ParsedDayPlan[] = parsedJson.daysPlan.map((dp: any, idx: number) => ({
        day: Number(dp?.day) || idx + 1,
        title: String(dp?.title || `Day ${idx + 1}`).trim(),
        overnightCity: dp?.overnightCity ? String(dp.overnightCity).trim() : undefined,
        notes: dp?.notes ? String(dp.notes).trim() : undefined,
        items: Array.isArray(dp?.items)
          ? dp.items.map((it: any) => ({
              ...it,
              time: it?.time ? normalizeTimeTo24h(it.time, it.time) : '',
            }))
          : [],
      }));

      const targetDaysCount = Math.max(Number(parsedJson.days) || normalizedDaysPlan.length, normalizedDaysPlan.length);
      const reconciled = reconcileDaysPlan(
        normalizedDaysPlan,
        targetDaysCount,
        parsedJson.destination || 'Custom Tour'
      );

      const parsedCurr = normalizeCurrencyCode(parsedJson.pricing?.currency || 'INR');
      const warnings: string[] = [];
      if (fallbackNote) warnings.push(fallbackNote);
      if (compactionCheck.wasTruncated) {
        warnings.push('Very long document trimmed in the middle to fit prompt limits (opening days, rates, and terms kept).');
      }
      if (extracted.skippedOcrPages?.length) {
        warnings.push(`Vision OCR processed first 12 pages; page(s) ${extracted.skippedOcrPages.join(', ')} were skipped.`);
      }
      if (reconciled.missingDaysFilled.length > 0) {
        warnings.push(`AI omitted Day ${reconciled.missingDaysFilled.join(', ')} — editable empty day slot(s) were added.`);
      }
      const hasPrimaryCost = Boolean(
        (parsedJson.pricing?.totalPackageCost && Number(parsedJson.pricing.totalPackageCost) > 0) ||
        (parsedJson.pricing?.costPerPerson && Number(parsedJson.pricing.costPerPerson) > 0) ||
        (Array.isArray(parsedJson.options) && parsedJson.options.length > 0) ||
        (Array.isArray(parsedJson.paxSlabs) && parsedJson.paxSlabs.length > 0)
      );
      if (!hasPrimaryCost) {
        warnings.push('AI could not find an explicit package rate in this proposal — enter net cost before saving.');
      }
      if (parsedJson.pricing?.taxStatus === 'exclusive' && parsedJson.pricing?.taxNotes) {
        warnings.push(`Supplier quote excludes taxes (${parsedJson.pricing.taxNotes}) — configure GST/TCS in Step 4.`);
      }

      const aiAdults = Math.max(1, Number(parsedJson.paxDetails?.adults) || 2);
      const aiChildren = Math.max(0, Number(parsedJson.paxDetails?.children) || 0);
      const aiRoomsClamped = clampRoomsCount(
        parsedJson.roomsCount,
        aiAdults,
        aiAdults + aiChildren,
        parsedJson.roomSharing || 'Double'
      );

      const normalizedAddons: ItineraryAddonItem[] | undefined = Array.isArray(parsedJson.addons) && parsedJson.addons.length > 0
        ? parsedJson.addons
            .map((a: any, i: number): ItineraryAddonItem | null => {
              const label = String(a?.label || a?.title || '').trim();
              if (!label) return null;
              const price = Math.max(0, Number(a?.price) || 0);
              return {
                id: String(a?.id || `ai-addon-${i + 1}`),
                label,
                price,
                ...(a?.unit ? { unit: String(a.unit).trim() } : {}),
                ...(price === 0 && (a?.rateText || !a?.price) ? { rateText: String(a?.rateText || 'On Request').trim() } : {}),
              };
            })
            .filter((x): x is ItineraryAddonItem => Boolean(x))
        : undefined;

      const aiHighlights: string[] | undefined = Array.isArray(parsedJson.highlights) && parsedJson.highlights.length > 0
        ? parsedJson.highlights
            .map((h: any) => String(h || '').trim())
            .filter((h: string) => h.length > 4)
            .slice(0, 3)
        : undefined;

      const fallbackExtras = extractCommercialExtrasHeuristic(
        rawText,
        parsedJson.destination || 'Custom Tour',
        Array.isArray(parsedJson.destinationsList) ? parsedJson.destinationsList.map((d: any) => String(d?.name || '')).filter(Boolean) : [],
        Array.isArray(parsedJson.included) ? parsedJson.included.join(' ') : ''
      );

      onProgress?.('Completed AI extraction!', 100);
      return postProcessParsedPackage({
        title: parsedJson.title || extracted.fileName.replace(/\.(pdf|docx?|xlsx?|csv|png|jpe?g|webp)$/i, ''),
        destination: parsedJson.destination || 'Custom Tour',
        startDate: parsedJson.startDate || undefined,
        days: reconciled.daysPlan.length,
        nights: parsedJson.nights !== undefined
          ? Math.max(0, Number(parsedJson.nights))
          : Math.max(0, reconciled.daysPlan.length - 1),
        roomSharing: parsedJson.roomSharing || 'Double',
        mealPlanCode: parsedJson.mealPlanCode || 'MAP',
        roomsCount: aiRoomsClamped,
        hotelsList: Array.isArray(parsedJson.hotelsList) ? parsedJson.hotelsList : undefined,
        destinationsList: Array.isArray(parsedJson.destinationsList) ? parsedJson.destinationsList : undefined,
        options: Array.isArray(parsedJson.options) && parsedJson.options.length > 0 ? parsedJson.options : undefined,
        paxSlabs: Array.isArray(parsedJson.paxSlabs) && parsedJson.paxSlabs.length > 0 ? parsedJson.paxSlabs : undefined,
        included: Array.isArray(parsedJson.included) ? parsedJson.included : [],
        notIncluded: Array.isArray(parsedJson.notIncluded) ? parsedJson.notIncluded : [],
        highlights: aiHighlights || fallbackExtras.highlights,
        ...(normalizedAddons && normalizedAddons.length > 0 ? { addons: normalizedAddons } : (fallbackExtras.addons.length > 0 ? { addons: fallbackExtras.addons } : {})),
        ...(Array.isArray(parsedJson.paymentSchedule) && parsedJson.paymentSchedule.length > 0 ? { paymentSchedule: normalizePaymentSchedule(parsedJson.paymentSchedule) } : {}),
        ...(Array.isArray(parsedJson.cancellationTiers) && parsedJson.cancellationTiers.length > 0 ? { cancellationTiers: normalizeCancellationTiers(parsedJson.cancellationTiers) } : {}),
        suggestedCoverQuery: String(parsedJson.suggestedCoverQuery || fallbackExtras.suggestedCoverQuery || '').trim() || undefined,
        extractionStyle,
        termsAndConditions: parsedJson.termsAndConditions || '',
        faqs: Array.isArray(parsedJson.faqs) ? parsedJson.faqs : undefined,
        daysPlan: reconciled.daysPlan,
        pricing: parsedJson.pricing ? { ...parsedJson.pricing, currency: parsedCurr } : undefined,
        paxDetails: parsedJson.paxDetails,
        source: 'ai',
        ...(usedFallback ? { aiFallbackUsed: true } : {}),
        modelUsed,
        rawTextPreview: (rawText || `[Visual OCR on ${imageDataUrls.length} page image(s)]`).slice(0, 8000),
        fileKind: extracted.fileKind,
        ocrPagesRendered: extracted.ocrPagesRendered,
        sourceImages,
        extractionWarnings: warnings,
      }, extractionStyle);
    }

    aiFailureReason = 'AI returned an incomplete or non-JSON schedule';
    console.warn('[DMC Proposal Parser]', aiFailureReason);
  } catch (aiErr: any) {
    if (aiErr?.name === 'AbortError' || signal?.aborted) {
      throw aiErr;
    }
    aiFailureReason = aiErr?.message || 'AI service unavailable';
    console.warn('[DMC Proposal Parser] AI parsing error:', aiFailureReason);
  }

  onProgress?.('AI unavailable — running offline backup parser...', 88);
  const fallbackPkg = parseDmcItineraryFallback(
    rawText || extracted.fileName,
    extracted.fileName,
    aiFailureReason,
    extractionStyle
  );

  const extraWarnings = [...(fallbackPkg.extractionWarnings || [])];
  if (extracted.skippedOcrPages?.length) {
    extraWarnings.push(`Skipped Visual OCR on page(s) ${extracted.skippedOcrPages.join(', ')} (12-page limit).`);
  }

  onProgress?.('Backup extraction finished.', 100);
  return {
    ...fallbackPkg,
    fileKind: extracted.fileKind,
    ocrPagesRendered: extracted.ocrPagesRendered,
    sourceImages,
    extractionWarnings: extraWarnings,
    daysPlan: (fallbackPkg.daysPlan || []).map(dp => ({
      ...dp,
      items: (dp.items || []).map(it => ({
        ...it,
        time: it.time ? normalizeTimeTo24h(it.time, it.time) : '',
      })),
    })),
  };
}
