
import { api } from "./api";
import { OPENROUTER_FREE_MODELS as SHARED_OPENROUTER_FREE_MODELS, DEFAULT_FREE_MODEL } from "../../backend/config/openrouterFreeModels.js";
import { ANTI_SLOP_COPY_RULES, scrubClicheSlop } from "./masterItinerarySchema";
import { formatPreferencesAsPlainText } from "../../utils/preferencesFormatter";

// AI requests run through backend /api/ai/complete so secrets never reach the browser.
// Strictly uses Free OpenRouter models (:free / openrouter/free).

const getAIResponse = async (
    prompt: string,
    imageBase64?: string,
    options?: { model?: string; jsonMode?: boolean; timeoutMs?: number; taskType?: string }
): Promise<string> => {
    const expectsJson = options?.jsonMode ?? (
        /return\s+only\s+(?:a\s+)?(?:valid\s+)?(?:raw\s+)?json/i.test(prompt) ||
        /valid\s+json\s+(?:array|object)/i.test(prompt)
    );
    const res = await api.aiComplete({
        prompt,
        imageBase64,
        model: options?.model || DEFAULT_FREE_MODEL,
        taskType: options?.taskType || 'gemini_helper',
        jsonMode: expectsJson,
        timeoutMs: options?.timeoutMs ?? 35000,
    });
    if (!res?.text) {
        throw new Error("Free AI service returned an empty response. Please check OpenRouter configuration in Settings.");
    }
    return res.text;
};


export const robustParseJson = (text: string): any => {
    if (!text) return null;
    
    // 1. Strip DeepSeek R1 reasoning tags <think>...</think>
    let clean = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

    // 2. Remove markdown code fences if present
    clean = clean.replace(/```json/gi, '').replace(/```/g, '').trim();

    // 3. Find the first occurrence of '{' or '[' and the last occurrence of '}' or ']'
    const firstBrace = clean.indexOf('{');
    const firstBracket = clean.indexOf('[');

    let start = -1;
    let end = -1;

    if (firstBrace !== -1 && firstBracket !== -1) {
        if (firstBrace < firstBracket) {
            start = firstBrace;
            end = clean.lastIndexOf('}');
        } else {
            start = firstBracket;
            end = clean.lastIndexOf(']');
        }
    } else if (firstBrace !== -1) {
        start = firstBrace;
        end = clean.lastIndexOf('}');
    } else if (firstBracket !== -1) {
        start = firstBracket;
        end = clean.lastIndexOf(']');
    }

    if (start !== -1 && end !== -1 && end > start) {
        clean = clean.substring(start, end + 1);
    }

    // 4. Remove any illegal trailing commas before closing braces/brackets
    clean = clean.replace(/,\s*([}\]])/g, '$1');

    try {
        return JSON.parse(clean);
    } catch (err) {
        // As fallback, try secondary regex-based extraction
        const match = clean.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
        if (match) {
            return JSON.parse(match[0].replace(/,\s*([}\]])/g, '$1'));
        }
        throw err;
    }
};

export interface MasterHotelInfo {
    id: string;
    name: string;
    stars?: number;
    area?: string;
    price?: number;
    city?: string;
}

export interface MasterActivityInfo {
    id: string;
    name: string;
    category?: string;
    cost?: number;
    duration?: string;
    city?: string;
}

export interface MasterTransportInfo {
    id: string;
    name: string;
    type?: string;
    cost?: number;
    capacity?: number;
}

export interface DayLocationMapItem {
    day: number;
    city: string;
    nightsInCity?: number;
    isTransitDay?: boolean;
    transitFrom?: string;
    transitTo?: string;
}

export interface GenerateItineraryOptions {
    destination: string;
    destinationsList?: Array<{ name: string; nights: number; order: number }>;
    dayLocationMap?: DayLocationMapItem[];
    days: number;
    travelers: string;
    travelerCount?: number;
    recommendedVehicle?: string;
    startDate: string;
    tripStyle?: string; // 'Honeymoon' | 'Family' | 'Adventure' | 'Cultural' | 'Luxury' | 'Leisure' | 'Budget'
    pace?: 'Relaxed' | 'Balanced' | 'Explorer';
    interests?: string[];
    specialRequests?: string;
    masterContext?: {
        hotels?: MasterHotelInfo[];
        hotelsByCity?: Record<string, MasterHotelInfo[]>;
        activities?: MasterActivityInfo[];
        transports?: MasterTransportInfo[];
        matchedVehicle?: MasterTransportInfo;
        masterPlanSummary?: string;
    };
}

export const generateItinerary = async (
    destinationOrOptions: string | GenerateItineraryOptions,
    daysArg?: number,
    travelersArg?: string,
    startDateArg?: string,
    extraOptions?: Partial<GenerateItineraryOptions>
) => {
    // Normalize arguments for backward compatibility
    let opts: GenerateItineraryOptions;
    if (typeof destinationOrOptions === 'object') {
        opts = destinationOrOptions;
    } else {
        opts = {
            destination: destinationOrOptions,
            days: daysArg || 3,
            travelers: travelersArg || '2 Adults',
            startDate: startDateArg || 'Upcoming',
            ...extraOptions
        };
    }

    const {
        destination,
        destinationsList,
        dayLocationMap,
        days,
        travelers,
        travelerCount,
        recommendedVehicle,
        startDate,
        tripStyle = 'Balanced Vacation',
        pace = 'Balanced',
        interests = [],
        specialRequests = '',
        masterContext
    } = opts;

    // 1. Build Master Database Grounding Context with City Partitioning
    let catalogSnippet = '';
    if (masterContext) {
        const sections: string[] = [];

        // Hotels grouped by city
        if (masterContext.hotelsByCity && Object.keys(masterContext.hotelsByCity).length > 0) {
            const cityHotelsText = Object.entries(masterContext.hotelsByCity).map(([city, hList]) => {
                const lines = hList.slice(0, 6).map(h => `  * Hotel: "${h.name}" (ID: ${h.id}, ${h.stars || 4}★, ₹${h.price || 0}/night, Area: ${h.area || city})`).join('\n');
                return `[Hotels in ${city}]\n${lines}`;
            }).join('\n\n');
            sections.push(`AVAILABLE AGENCY MASTER HOTELS (Grouped by City - Strictly assign hotel stays in that day's scheduled city):\n${cityHotelsText}`);
        } else if (masterContext.hotels && masterContext.hotels.length > 0) {
            const hList = masterContext.hotels.slice(0, 10).map(h => `- Hotel: "${h.name}" (ID: ${h.id}, ${h.stars || 4}★, ₹${h.price || 0}/night, City/Area: ${h.city || h.area || destination})`).join('\n');
            sections.push(`AVAILABLE AGENCY MASTER HOTELS:\n${hList}`);
        }

        // Transports / Fleet matching group size
        if (masterContext.transports && masterContext.transports.length > 0) {
            const tList = masterContext.transports.slice(0, 6).map(t => `- Vehicle: "${t.name}" (ID: ${t.id}, Capacity: ${t.capacity || 4} Pax, Type: ${t.type || 'SUV'}, Base: ₹${t.cost || 0}/day)`).join('\n');
            sections.push(`AVAILABLE FLEET VEHICLES:\n${tList}`);
        }

        // Curated Activities
        if (masterContext.activities && masterContext.activities.length > 0) {
            const aList = masterContext.activities.slice(0, 15).map(a => `- Activity: "${a.name}" (ID: ${a.id}, ₹${a.cost || 0}, ${a.duration || '2h'}, City: ${a.city || destination}, Category: ${a.category || 'Sightseeing'})`).join('\n');
            sections.push(`AVAILABLE MASTER SIGHTSEEING & ACTIVITIES:\n${aList}`);
        }

        if (masterContext.masterPlanSummary) {
            sections.push(`MASTER PLAN TEMPLATE REFERENCE:\n${masterContext.masterPlanSummary}`);
        }

        if (sections.length > 0) {
            catalogSnippet = `
========================================
AGENCY MASTER DATABASE INVENTORY
========================================
${sections.join('\n\n')}

INVENTORY USAGE DIRECTIVE:
If an item from the master inventory fits the itinerary, use its exact name, "masterId", and estimated cost. Otherwise, suggest premier authentic local experiences.
`;
        }
    }

    // 2. Build Daily Location Schedule & Route Flow
    let routeScheduleText = '';
    if (dayLocationMap && dayLocationMap.length > 0) {
        routeScheduleText = `
DAY-BY-DAY GEOGRAPHIC SCHEDULE & OVERNIGHT CITIES:
${dayLocationMap.map(d => {
    if (d.isTransitDay && d.transitFrom && d.transitTo) {
        return `Day ${d.day}: Transit Day from ${d.transitFrom} to ${d.transitTo} (Overnight in ${d.transitTo})`;
    }
    return `Day ${d.day}: City: ${d.city} (Overnight in ${d.city})`;
}).join('\n')}
`;
    } else if (destinationsList && destinationsList.length > 1) {
        routeScheduleText = `
MULTI-DESTINATION ITINERARY ROUTE:
${destinationsList.map((d, i) => `Leg ${i + 1}: ${d.name} (${d.nights} Nights)`).join(' -> ')}
Please ensure that inter-destination travel, hotel check-outs, and scenic transfers are scheduled realistically on transit days.
`;
    }

    // 3. Passenger & Vehicle Sizing Context
    const vehicleDirective = recommendedVehicle
        ? `RECOMMENDED VEHICLE: ${recommendedVehicle} (Required for ${travelers} to ensure passenger comfort & luggage capacity)`
        : `RECOMMENDED VEHICLE: Sized appropriately for ${travelers}`;

    const prompt = `
You are a World-Class Destination Management Company (DMC) Senior Tour Designer for SHRAWELLO Travel Hub.
Design an experiential, seamless, geographically sequenced, and luxury-grade ${days}-day itinerary for ${destination}.

TRIP PARAMETERS:
- Travelers: ${travelers} (${travelerCount || ''} total pax)
- ${vehicleDirective}
- Trip Dates: Starts on ${startDate} (${days} Days)
- Trip Style & Vibe: ${tripStyle}
- Travel Pace: ${pace} (Relaxed: 1-2 curated highlights/day; Balanced: 2-3 highlights/day; Explorer: 3-4 highlights/day)
- Specific Interests: ${interests.length > 0 ? interests.join(', ') : 'Iconic sights, authentic culinary gems, scenic photography & local culture'}
${specialRequests ? `- Special Notes/Requests: "${specialRequests}"` : ''}

${routeScheduleText}
${catalogSnippet}

EXPERT TOUR DESIGN & ROUTING PRINCIPLES:
1. STRICT CITY-SPECIFIC HOTEL MATCHING:
   - For every overnight stay, assign a hotel strictly in that day's scheduled city.
   - When switching cities (e.g. Srinagar to Gulmarg), include a Hotel Check-Out in the departing city, the inter-city scenic drive, and Hotel Check-In at the new city.
   - If master database has hotels for that city, select the best matching master hotel and include its "masterId".

2. VEHICLE SELECTION AS PER PASSENGER COUNT:
   - All airport transfers, inter-city drives, and local sightseeing must use the appropriate vehicle sized for ${travelers}.
   - Detail the vehicle in transport items (e.g., "Private AC Innova Crysta / Tempo Traveller with dedicated professional chauffeur, all toll taxes, parking & fuel included").

3. GEOGRAPHIC ROUTE SEQUENCING & DISTANCE REALISM:
   - Sequence activities in logical chronological order without backtracking:
     * Day 1 (Arrival): Airport pickup with driving distance/time -> Check-in & freshen up -> Gentle nearby evening attraction/sunset -> Dinner.
     * Transit Days: Morning breakfast -> Hotel check-out -> Scenic drive with en-route viewpoints & road distance/transit time (~X km / Y hours) -> Check-in at next destination -> Evening local stroll.
     * Excursion Days: Group morning and afternoon sights in the same geographical sector/valley.
     * Final Day (Departure): Relaxed breakfast -> Souvenir shopping -> Airport transfer scheduled with 2.5-3 hours domestic flight check-in buffer.
   - In transport descriptions and durations, explicitly include approximate driving distance (km) and transit duration (e.g., "Drive: ~52 km / 2.5 hrs via NH1A").
   - Include acclimatization and weather-appropriate reminders (e.g., Day 1 acclimatization in high-altitude regions like Ladakh/Kashmir).

4. MULTI-SERVICE GRANULARITY & REALISTIC COSTS:
   - Categorize each item strictly into:
     * "transport": Airport pickups, inter-city drives, scenic transfers, private cabs.
     * "hotel": Check-in and property relaxation on Day 1 or inter-city hotel switches.
     * "activity": Guided monuments, nature treks, boat cruises, heritage walks, culinary tours.
     * "guide": Monument escort or private local heritage guides.
     * "note": Essential local tips (dress codes, permits, altitude notes, photo points).
   - Provide realistic estimated Net Costs in INR (₹) for private tours, entry fees, and transfers.

5. INCLUSIONS & EXCLUSIONS:
   - Generate 5-7 specific inclusions and 5-7 specific exclusions tailored to this exact trip, vehicle, and activities.

OUTPUT FORMAT:
Return ONLY a valid JSON object matching this exact structure (no markdown fences, no leading/trailing commentary):
{
  "title": "A catchy, evocative luxury package title (e.g. 'Royal Kashmir Panorama: Srinagar Houseboats, Gulmarg Gondola & Pahalgam Valleys')",
  "highlights": ["3-4 bullet point key highlights of this holiday"],
  "included": [
    "0${days - 1} Nights accommodation in verified properties as specified",
    "Daily buffet breakfast & dinner at hotels",
    "Private AC vehicle (${recommendedVehicle || 'Sized for group'}) for all airport transfers, inter-city drives and sightseeing",
    "Professional chauffeur, driver allowances, toll taxes, state permits and fuel",
    "Key sightseeing entry tickets & activities as per itinerary"
  ],
  "notIncluded": [
    "Airfare / Train tickets unless specified",
    "Lunches and personal dining expenses",
    "Optional adventure sports, pony rides and camera fees",
    "Personal expenses, laundry, room service and tips",
    "Any cost arising due to unforeseen weather disruptions or flight delays"
  ],
  "days": [
    {
      "day": 1,
      "title": "Evocative Theme (e.g. 'Arrival in Srinagar & Sunset Shikara on Dal Lake')",
      "notes": "Acclimatize at ease today. Keep warm layer handy for the evening lake breeze.",
      "items": [
        {
          "time": "10:30 AM",
          "type": "transport",
          "title": "Private Airport Welcome & Hotel Transfer (Srinagar)",
          "description": "Meet your private chauffeur at Srinagar International Airport with a warm welcome. Drive ~15 km (35 mins) to your deluxe property along the scenic Dal Lake boulevard.",
          "cost": 1500,
          "duration": "45 Mins",
          "masterId": ""
        },
        {
          "time": "01:00 PM",
          "type": "hotel",
          "title": "Hotel Check-In & Leisure Lunch (Srinagar)",
          "description": "Check in to your deluxe room in Srinagar. Relax, freshen up, and enjoy traditional Kashmiri cuisine at the property.",
          "cost": 5500,
          "duration": "2 Hours",
          "masterId": ""
        },
        {
          "time": "05:00 PM",
          "type": "activity",
          "title": "Romantic Sunset Shikara Cruise on Dal Lake",
          "description": "Glide over tranquil waters through floating lotus gardens and Char Chinar island as the golden hour illuminates Zabarwan hills.",
          "cost": 1200,
          "duration": "1.5 Hours",
          "masterId": ""
        }
      ]
    }
  ]
}
`;

    try {
        const text = await getAIResponse(`${prompt}\n\n${ANTI_SLOP_COPY_RULES}`, undefined, {
            jsonMode: true,
            taskType: 'itinerary_generate',
        });
        const parsed = robustParseJson(text);
        if (parsed && Array.isArray(parsed.days)) {
            parsed.days = parsed.days.map((d: any) => ({
                ...d,
                items: Array.isArray(d.items)
                    ? d.items.map((it: any) => ({
                          ...it,
                          description: scrubClicheSlop(it.description, it.title, destination),
                      }))
                    : [],
            }));
        }
        return parsed;
    } catch (error) {
        console.error("Itinerary Generation Error:", error);
        throw error;
    }
};

// ─── Micro-AI Helpers ─────────────────────────────────────────────────────────

/**
 * Regenerates a single day with custom instructions (e.g. "Add water sports" or "Make it more romantic")
 */
export const regenerateSingleDay = async (params: {
    dayNumber: number;
    destination: string;
    city?: string;
    currentItems: any[];
    promptInstruction: string;
    travelers?: string;
    tripStyle?: string;
    recommendedVehicle?: string;
}) => {
    const {
        dayNumber,
        destination,
        city = destination,
        currentItems,
        promptInstruction,
        travelers = '2 Guests',
        tripStyle = 'Curated',
        recommendedVehicle
    } = params;

    const prompt = `
You are an expert travel designer for SHRAWELLO Travel Hub.
Redesign Day ${dayNumber} of an itinerary in ${city} (${destination}) for ${travelers} (${tripStyle} style).

USER SPECIFIC REQUEST / MODIFICATION:
"${promptInstruction}"

CURRENT ITEMS ON THIS DAY (FOR REFERENCE):
${JSON.stringify(currentItems.map(i => ({ title: i.title, type: i.type, time: i.time, description: i.description })))}

ROUTING & SEQUENCING PRINCIPLES:
- City: Stays and sights must strictly belong to ${city}.
- Logical Flow: Morning -> Afternoon -> Evening in geographic sequence without zig-zagging.
- Distance & Duration: State approximate driving distance (km) and drive times in transport items.
- Vehicle: ${recommendedVehicle || 'Private vehicle sized for group'}.

Create a refreshed, high-quality, geographically logical plan for Day ${dayNumber}.
Return ONLY a valid JSON object matching this structure:
{
  "day": ${dayNumber},
  "title": "New theme/title for this day",
  "notes": "Practical tip, distance note, or reminder for this day",
  "items": [
    {
      "time": "09:30 AM",
      "type": "activity",
      "title": "Clear descriptive title",
      "description": "Vivid 2-sentence description with highlights, distance/time context, and tips",
      "cost": 1500,
      "duration": "2.5 Hours"
    }
  ]
}
`;

    const text = await getAIResponse(
        `${prompt}\n\n${ANTI_SLOP_COPY_RULES}`,
        undefined,
        { jsonMode: true, taskType: 'itinerary_day_regen' }
    );
    const parsed = robustParseJson(text);
    if (parsed && Array.isArray(parsed.items)) {
        parsed.items = parsed.items.map((it: any) => ({
            ...it,
            description: scrubClicheSlop(it.description, it.title, city),
        }));
    }
    return parsed;
};

/**
 * Elevates dry, basic text into luxury brochure-grade travel copy
 */
export const polishItineraryCopy = async (itemTitle: string, itemDescription: string, type: string, destination?: string) => {
    const prompt = `
You are a senior luxury travel copywriter for SHRAWELLO. Write an authentic, informative, specific travel description (no generic cliché fluff).

Destination: ${destination || 'Destination'}
Item Type: ${type}
Current Title: "${itemTitle}"
Current Description: "${itemDescription || 'Standard sightseeing'}"

${ANTI_SLOP_COPY_RULES}

Requirements:
- Keep the title clear, grounded, and concise.
- Write a crisp 2-sentence description naming real highlights, cultural/practical details, or route experience.
- Return ONLY a JSON object:
{
  "title": "Polished Title",
  "description": "Concrete, informative copy..."
}
`;

    const text = await getAIResponse(prompt, undefined, { jsonMode: true, taskType: 'polish_item' });
    const parsed = robustParseJson(text);
    if (parsed?.description) {
        parsed.description = scrubClicheSlop(parsed.description, parsed.title || itemTitle, destination || '');
    }
    return parsed;
};

/**
 * Polishes all items of a day in a single batched AI request (prevents N serial calls & rate limits)
 */
export const polishDayItems = async (
    dayItems: Array<{ id: string; title: string; description?: string; type: string }>,
    destination?: string
): Promise<Array<{ id: string; title: string; description: string }>> => {
    if (!dayItems.length) return [];
    const prompt = `
You are a senior luxury travel copywriter for SHRAWELLO. Polish ALL itinerary items for a single day into grounded, non-repetitive travel brochure prose.

Destination: ${destination || 'Destination'}

${ANTI_SLOP_COPY_RULES}

ITEMS TO POLISH:
${JSON.stringify(dayItems.map(i => ({ id: i.id, type: i.type, title: i.title, description: i.description || '' })))}

Requirements:
- Preserve each item's exact "id".
- Make each "title" clear, factual, and unique (never repeat another item's description pattern).
- Write a crisp 2-sentence "description" tailored specifically to THAT attraction, transfer, or stay.
- Return ONLY a valid JSON array:
[
  { "id": "exact-item-id", "title": "Polished Title", "description": "Specific, grounded description..." }
]
`;
    const text = await getAIResponse(prompt, undefined, { jsonMode: true, timeoutMs: 30000, taskType: 'polish_day' });
    const parsed = robustParseJson(text);
    const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : []);
    return list.map((it: any) => ({
        ...it,
        description: scrubClicheSlop(it.description, it.title, destination || ''),
    }));
};

/**
 * Generates tailored Inclusions and Exclusions based on trip details and items
 */
export const generateInclusionsExclusions = async (destination: string, days: number, items: any[], tripStyle?: string) => {
    const itemsSummary = (items || []).slice(0, 20).map(i => `${i.type.toUpperCase()}: ${i.title}`).join(', ');

    const prompt = `
You are a travel contracting specialist for SHRAWELLO Travel Hub.
Generate a comprehensive list of "Included" and "Not Included" package terms for a ${days}-day trip to ${destination} (${tripStyle || 'Custom Tour'}).

PLANNED ITINERARY ITEMS:
${itemsSummary || 'Standard private holiday package'}

Return ONLY a valid JSON object:
{
  "included": [
    "0${days - 1} Nights accommodation in verified deluxe properties",
    "Daily buffet breakfast at all hotels",
    "All inter-city transfers and local sightseeing in private AC vehicle",
    "Driver allowances, toll taxes, state permits and fuel charges",
    "Entry tickets & experiences as outlined in the day-by-day plan"
  ],
  "notIncluded": [
    "Airfare / Train tickets unless explicitly mentioned",
    "Meals other than specified (Lunch & Personal dinners)",
    "Monument camera fees & personal guide services where optional",
    "Early check-in and late check-out charges",
    "Personal expenses such as laundry, room service, telephone calls & tips",
    "Any cost arising due to unforeseen weather disruptions or flight delays"
  ]
}
`;

    const text = await getAIResponse(prompt);
    return robustParseJson(text);
};

export interface GenerateFAQOptions {
    destination: string;
    days: number;
    travelers?: string;
    tripStyle?: string;
    included?: string[];
    notIncluded?: string[];
    items?: any[];
    destinationsList?: Array<{ name: string; nights: number }>;
    vehicleName?: string;
    highlights?: string[];
}

/**
 * Generates 5-7 tailored FAQs based on full itinerary, inclusions, exclusions, vehicle & route
 */
export const generateDestinationFAQs = async (
    destinationOrOptions: string | GenerateFAQOptions,
    daysArg?: number,
    highlightsArg?: string[]
) => {
    let opts: GenerateFAQOptions;
    if (typeof destinationOrOptions === 'object') {
        opts = destinationOrOptions;
    } else {
        opts = {
            destination: destinationOrOptions,
            days: daysArg || 3,
            highlights: highlightsArg
        };
    }

    const {
        destination,
        days,
        travelers = 'All Travelers',
        tripStyle = 'Curated Holiday',
        included = [],
        notIncluded = [],
        items = [],
        destinationsList = [],
        vehicleName
    } = opts;

    // Extract item highlights
    const scheduledActivities = items.filter(i => i.type === 'activity').map(i => i.title).slice(0, 10).join(', ');
    const scheduledHotels = items.filter(i => i.type === 'hotel').map(i => i.title).slice(0, 6).join(', ');
    const routeText = destinationsList.length > 1
        ? destinationsList.map(d => `${d.name} (${d.nights}N)`).join(' -> ')
        : destination;

    const inclusionsText = included.length > 0 ? included.map(inc => `- Included: ${inc}`).join('\n') : '- Standard hotel and transport inclusions';
    const exclusionsText = notIncluded.length > 0 ? notIncluded.map(exc => `- Excluded: ${exc}`).join('\n') : '- Personal expenses, airfare';

    const prompt = `
You are a senior tour manager and destination specialist for SHRAWELLO Travel Hub.
Create 5 to 7 essential, reassuring, and practical FAQs for travelers booking this specific holiday package.

PACKAGE DETAILS:
- Route & Destination: ${routeText} (${days} Days)
- Travelers Group: ${travelers}
- Style: ${tripStyle}
- Vehicle Assigned: ${vehicleName || 'Dedicated Private AC Tourist Vehicle'}
- Scheduled Highlights & Sightseeing: ${scheduledActivities || 'Full guided sightseeing as per plan'}
- Scheduled Stays: ${scheduledHotels || 'Verified star-rated partner properties'}

PACKAGE TERMS & CONDITIONS:
${inclusionsText}

PACKAGE EXCLUSIONS:
${exclusionsText}

FAQ CREATION REQUIREMENTS:
Generate FAQs that directly address questions travelers have about THIS specific trip:
1. TRANSPORT & VEHICLE: Address the specific vehicle provided for ${travelers}, driver allowance, luggage capacity, and hill/AC policy.
2. HOTELS & ROOM SHARING: Clarify check-in/out times, room category, and breakfast/dinner arrangements.
3. INCLUSIONS CLARIFICATION: Confirm what key entry tickets / boat rides / permits are already covered in the package cost.
4. EXCLUSIONS & ON-GROUND EXPENSES: Clarify what is on direct payment (e.g. lunch, optional snow activities/pony rides, camera fees).
5. DESTINATION PREPARATION: Specific clothing/packing tips, altitude sickness / weather precautions, and mandatory ID proofs needed for ${destination}.

Return ONLY a valid JSON array of FAQ objects:
[
  {
    "q": "What type of vehicle is provided for our trip?",
    "a": "Clear, reassuring answer mentioning the private AC vehicle, driver allowances, state permits, and fuel included..."
  },
  {
    "q": "Are entry tickets and activities included in the package?",
    "a": "Detailed answer matching the package inclusions..."
  }
]
`;

    const text = await getAIResponse(prompt);
    return robustParseJson(text);
};


export const analyzeLead = async (lead: any) => {
    const prompt = `
    Analyze this travel lead for SHRAWELLO Travel Hub and provide a "Conversion Score" (0-100) and a "Strategic Summary".
    
    Lead Details:
    Name: ${lead.name}
    Destination: ${lead.destination}
    Budget: ${lead.budget}
    Status: ${lead.status}
    Notes: ${formatPreferencesAsPlainText(lead.preferences) || 'None'}
    Interactions: ${JSON.stringify(lead.logs.map((l: any) => l.content).join(' | '))}

    Return ONLY JSON:
    {
      "score": 85,
      "summary": "High value lead looking for...",
      "tips": "Suggest X hotel..."
    }
  `;

    try {
        const text = await getAIResponse(prompt);
        return robustParseJson(text);
    } catch (e) {
        console.error("Lead Analysis Failed", e);
        throw e;
    }
};

export const generateMarketingContent = async (topic: string, platform: 'Email' | 'WhatsApp' | 'Instagram', tone: string) => {
    const prompt = `
    You are a professional digital marketer for a travel agency.
    Write creative content for a ${platform} campaign.
    
    Topic: ${topic}
    Tone: ${tone}

    Return ONLY JSON:
    {
        "subject": "Catchy Subject Line (if Email)",
        "content": "The main message body...",
        "hashtags": "#travel #deals (if social)"
    }
    `;

    try {
        const text = await getAIResponse(prompt);
        return robustParseJson(text);
    } catch (e) {
        console.error("Marketing Gen Failed", e);
        throw e;
    }
};

export const parseInvoice = async (imageBase64: string) => {
    const prompt = `
    Analyze this invoice/receipt image and extract the following details:
    1. Total Amount (numeric only)
    2. Vendor/Company Name
    3. Invoice Number / Reference ID (if any)
    4. Description of service (short summary)

    Return ONLY a JSON object:
    {
        "amount": 10500,
        "vendor": "Taj Hotels",
        "reference": "INV-998877",
        "description": "Hotel Booking for Goa Group"
    }
    `;

    try {
        const text = await getAIResponse(prompt, imageBase64);
        return robustParseJson(text);
    } catch (e) {
        console.error("Invoice Parsing Failed", e);
        throw e;
    }
};
 
export const generateWeeklyStandupSummary = async (logs: any[], staffNamesMap: Record<number, string>) => {
    // Map staffIds to names for better readability in summary
    const mappedLogs = logs.map(l => ({
        ...l,
        staffName: staffNamesMap[l.staffId] || `Staff #${l.staffId}`
    }));

    const prompt = `
    You are a professional marketing coordinator for SHRAWELLO Travel Hub.
    Below is a JSON list of marketing logs submitted by the team for the past week:
    
    ${JSON.stringify(mappedLogs)}
    
    Summarize these logs into a clean, professional, and inspiring weekly standup update.
    The update should be formatted in Markdown (using bullet points and bold highlights).
    Structure the update into these sections:
    1. 📈 **Overall Performance & Momentum**: Briefly highlight total outreach (emails, DMs, calls), total spend, total leads generated, average CPL (Cost per Lead), and revenue generated.
    2. 📢 **Marketing Activities (Paid & Organic)**: Bullet points summarizing outreach, nurturing, and Meta Ads tests/creative updates from different staff members.
    3. 💡 **Key Learnings & Experiment Insights**: What worked, what failed, and key lessons logged.
    4. 🎯 **Next Steps**: Based on the logs, recommend next steps (e.g. scale what works, fix high CPL ads).

    Ensure it's concise, professional, and ready to share on Slack/WhatsApp. Do not output JSON, return the raw markdown string directly.
    `;

    try {
        return await getAIResponse(prompt);
    } catch (e) {
        console.error("Weekly Standup Summary Failed", e);
        throw e;
    }
};

// List of available 100% Free OpenRouter models & Smart Engine (synced with backend registry)
export const OPENROUTER_FREE_MODELS = [
  ...SHARED_OPENROUTER_FREE_MODELS.map(m => ({
    id: m.id,
    name: `${m.recommended ? '✨ ' : ''}${m.name} (${m.badge})`,
    provider: m.provider,
  })),
  { id: 'smart-logic-engine', name: '⚙️ Instant Smart Reasoning Engine (Offline Travel Logic)', provider: 'Deterministic AI' }
];

// Offline / Fallback Smart Reasoning & Logic Engine
export const generatePackingChecklistSmartLogic = (
  destination: string,
  days: number,
  weather: string,
  activityLevel: string,
  category: string
) => {
  const destLower = (destination || '').toLowerCase();
  const weatherLower = (weather || '').toLowerCase();
  const activityLower = (activityLevel || '').toLowerCase();

  const isCold = destLower.includes('kashmir') || destLower.includes('himachal') || destLower.includes('swiss') || weatherLower.includes('cold') || weatherLower.includes('chilly') || weatherLower.includes('rain');
  const isBeach = destLower.includes('bali') || destLower.includes('goa') || destLower.includes('kerala') || destLower.includes('maldives') || destLower.includes('beach') || weatherLower.includes('sunny') || weatherLower.includes('warm');
  const isTrekking = activityLower.includes('trek') || activityLower.includes('intense') || activityLower.includes('hiking') || activityLower.includes('adventure');

  // Logic calculation for clothes quantities based on days
  const shirtQty = Math.min(days, 7);
  const pantsQty = Math.max(2, Math.min(Math.ceil(days / 2), 4));
  const socksQty = Math.min(days + 1, 8);

  const clothingItems: Array<{ name: string; qty: string; checked: boolean }> = [
    { name: isBeach ? "Breathable linen shirts / tees" : "Comfortable t-shirts", qty: String(shirtQty), checked: false },
    { name: isCold ? "Warm trousers / fleece-lined pants" : "Comfortable trousers / shorts", qty: String(pantsQty), checked: false },
    { name: "Underwear & socks", qty: String(socksQty), checked: false },
    { name: "Sleepwear / Loungewear", qty: "2", checked: false },
  ];

  if (isCold) {
    clothingItems.push(
      { name: "Heavy Fleece / Down Jacket", qty: "1", checked: false },
      { name: "Thermal Innerwear Sets", qty: "2", checked: false },
      { name: "Woolen Beanie & Gloves", qty: "1 set", checked: false }
    );
  }

  if (isBeach) {
    clothingItems.push(
      { name: "Quick-dry Swimwear & Beach Coverups", qty: "2 sets", checked: false },
      { name: "UV Protection Sunglasses", qty: "1 pair", checked: false },
      { name: "Sun Hat / Visor", qty: "1", checked: false }
    );
  }

  const toiletryItems = [
    { name: "Travel Toothbrush & Paste", qty: "1 set", checked: false },
    { name: "Shampoo & Body Wash Sachet", qty: "1 bottle", checked: false },
    { name: "Deodorant / Perfume Spray", qty: "1", checked: false },
    { name: isBeach ? "Sunscreen Broad Spectrum SPF50+" : "Moisturizer / Lip Balm", qty: "1 bottle", checked: false },
  ];

  const docItems = [
    { name: "Passport / Government ID original & copies", qty: "1 set", checked: false },
    { name: "Flight Tickets & Hotel Vouchers (Printed/PDF)", qty: "1 file", checked: false },
    { name: "Credit/Debit Cards & Local Cash", qty: "As needed", checked: false },
    { name: "Travel Insurance Card / Policy copy", qty: "1", checked: false },
  ];

  const electronicsItems = [
    { name: "Smartphone & Fast Charger", qty: "1 set", checked: false },
    { name: "Power Bank (10,000mAh+)", qty: "1", checked: false },
    { name: "Universal Travel Plug Adapter", qty: "1", checked: false },
  ];

  const specialtyItems = [];
  if (isTrekking) {
    specialtyItems.push(
      { name: "Ankle-Support Trekking Boots", qty: "1 pair", checked: false },
      { name: "Hydration Flask / Insulated Bottle", qty: "1 L", checked: false },
      { name: "First Aid & Bandage Kit", qty: "1 pouch", checked: false },
      { name: "Electrolyte Packets & Energy Bars", qty: "5 packs", checked: false }
    );
  } else {
    specialtyItems.push(
      { name: "Comfortable Walking Sneakers / Sandals", qty: "1 pair", checked: false },
      { name: "Compact Daypack Backpack", qty: "1", checked: false }
    );
  }

  const reasoningText = `Reasoning Logic (${days} Days in ${destination}): Calculated ${shirtQty} tops and ${pantsQty} pants based on a ${days}-day duration rule. ${
    isCold 
      ? 'Detected cold/chilly alpine climate — added thermal innerwear, down jacket, and woolen gear.' 
      : isBeach 
      ? 'Detected tropical/coastal climate — prioritized UV SPF50+, quick-dry swimwear, and breathable fabrics.' 
      : 'Selected versatile smart casual wardrobe for mild climate.'
  } ${isTrekking ? 'Included trekking boots, hydration flask, and emergency first aid for active terrain.' : ''}`;

  return {
    reasoning: reasoningText,
    modelUsed: 'Smart Reasoning Logic Engine',
    items: [
      { category: "Clothing", items: clothingItems },
      { category: "Toiletries", items: toiletryItems },
      { category: "Documents & Money", items: docItems },
      { category: "Electronics", items: electronicsItems },
      { category: isTrekking ? "Outdoor & Trekking Gear" : "Essentials & Meds", items: specialtyItems }
    ]
  };
};

export const generatePackingChecklist = async (
  destination: string,
  days: number,
  weather: string,
  activityLevel: string,
  category: string,
  selectedModel: string = 'meta-llama/llama-3.3-70b-instruct:free'
) => {
  if (selectedModel === 'smart-logic-engine') {
    return generatePackingChecklistSmartLogic(destination, days, weather, activityLevel, category);
  }

  try {
    const res = await api.aiPackingChecklist({
      destination,
      days,
      weather,
      activityLevel,
      category,
      model: selectedModel,
    });
    const text = res?.text || '';
    const parsed = robustParseJson(text);
    if (parsed && Array.isArray(parsed)) {
      return {
        reasoning: `AI Reasoning (${days} Days in ${destination}): Curated ${days}-day packing checklist for ${weather} weather and ${activityLevel} activities.`,
        modelUsed: res?.model || selectedModel,
        items: parsed
      };
    } else if (parsed && parsed.items && Array.isArray(parsed.items)) {
      return {
        reasoning: parsed.reasoning || `AI Reasoning (${days} Days in ${destination}): Customized items for ${weather} and ${activityLevel}.`,
        modelUsed: res?.model || selectedModel,
        items: parsed.items
      };
    }

    return generatePackingChecklistSmartLogic(destination, days, weather, activityLevel, category);
  } catch (error) {
    console.warn("AI packing checklist proxy failed, falling back to Smart Reasoning Engine:", error);
    return generatePackingChecklistSmartLogic(destination, days, weather, activityLevel, category);
  }
};



