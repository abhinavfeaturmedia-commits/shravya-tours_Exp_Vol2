import { addDaysToDateStr, todayDateStr, toPlainDateYMD } from './tourReadiness';
import { formatPaxString } from './paxUtils';
import { normalisePhoneLast10 } from './phoneUtils';
import { api } from '../src/lib/api';
import { robustParseJson } from '../src/lib/gemini';

export type LeadTripType = 'Tour' | 'Hotel' | 'Car' | 'Bus' | 'Train' | 'Flight' | 'Custom Package';
export type LeadPriorityType = 'High' | 'Medium' | 'Low';

export interface ParsedWhatsAppLead {
    name?: string;
    phone?: string;
    altPhone?: string;
    whatsapp?: string;
    isWhatsappSame?: boolean;
    email?: string;
    residentialAddress?: string;
    officeAddress?: string;
    destination?: string;
    location?: string;
    travelers?: string;
    paxAdult?: number;
    paxChild?: number;
    paxInfant?: number;
    startDate?: string;
    endDate?: string;
    nights?: number;
    budget?: string;
    potentialValue?: number;
    type?: LeadTripType;
    source?: string;
    priority?: LeadPriorityType;
    preferences?: string;
    filledFields: string[];
    engine?: 'heuristic' | 'ai';
    aiError?: string;
}

export interface AIWhatsAppParseOptions {
    knownDestinations?: string[];
    knownSources?: string[];
    signal?: AbortSignal;
}

const VALID_TRIP_TYPES: LeadTripType[] = ['Tour', 'Hotel', 'Car', 'Bus', 'Train', 'Flight', 'Custom Package'];
const VALID_PRIORITIES: LeadPriorityType[] = ['High', 'Medium', 'Low'];

const POPULAR_DESTINATIONS = [
    'Mahabaleshwar', 'Panchgani', 'Lonavala', 'Khandala', 'Alibaug', 'Matheran', 'Nashik', 'Shirdi', 'Konkan', 'Tarkarli',
    'Andaman & Nicobar', 'Andaman', 'Port Blair', 'Havelock', 'Neil Island',
    'Kashmir', 'Srinagar', 'Gulmarg', 'Pahalgam', 'Sonmarg', 'Vaishno Devi', 'Jammu',
    'Leh Ladakh', 'Ladakh', 'Leh', 'Nubra', 'Pangong',
    'Himachal Pradesh', 'Himachal', 'Shimla', 'Manali', 'Kullu', 'Dharamshala', 'McLeodGanj', 'Dalhousie', 'Spiti Valley', 'Spiti', 'Kasol', 'Kasauli',
    'Uttarakhand', 'Nainital', 'Mussoorie', 'Rishikesh', 'Haridwar', 'Jim Corbett', 'Corbett', 'Auli', 'Kedarnath', 'Badrinath', 'Char Dham', 'Chardham',
    'Kerala', 'Munnar', 'Alleppey', 'Thekkady', 'Kochi', 'Kovalam', 'Wayanad', 'Varkala',
    'Rajasthan', 'Jaipur', 'Udaipur', 'Jodhpur', 'Jaisalmer', 'Mount Abu', 'Pushkar', 'Bikaner',
    'Goa', 'North Goa', 'South Goa',
    'Karnataka', 'Coorg', 'Mysore', 'Ooty', 'Kodaikanal', 'Kanyakumari', 'Hampi', 'Gokarna', 'Chikmagalur', 'Pondicherry', 'Puducherry',
    'Sikkim', 'Gangtok', 'Darjeeling', 'Kalimpong', 'Pelling', 'North East', 'Meghalaya', 'Shillong', 'Cherrapunji', 'Kaziranga', 'Arunachal', 'Tawang', 'Assam',
    'Varanasi', 'Ayodhya', 'Prayagraj', 'Tirupati', 'Rameswaram', 'Rameshwaram', 'Madurai', 'Dwarka', 'Somnath', 'Statue of Unity', 'Rann of Kutch', 'Kutch', 'Ujjain', 'Puri',
    'Lakshadweep', 'Diu',
    'Dubai', 'Abu Dhabi', 'UAE', 'Bali', 'Indonesia', 'Thailand', 'Bangkok', 'Phuket', 'Krabi', 'Pattaya',
    'Singapore', 'Malaysia', 'Kuala Lumpur', 'Vietnam', 'Hanoi', 'Da Nang', 'Phu Quoc', 'Ho Chi Minh',
    'Maldives', 'Sri Lanka', 'Nepal', 'Kathmandu', 'Pokhara', 'Muktinath', 'Bhutan', 'Thimphu', 'Paro',
    'Europe', 'Switzerland', 'Paris', 'Italy', 'London', 'Turkey', 'Georgia', 'Baku', 'Azerbaijan', 'Almaty', 'Kazakhstan', 'Tashkent', 'Mauritius', 'Japan', 'Kyoto', 'Tokyo'
];

const INDIAN_ORIGIN_CITIES = [
    'Mumbai', 'Pune', 'Nagpur', 'Nashik', 'Thane', 'Navi Mumbai', 'Aurangabad', 'Kolhapur', 'Solapur', 'Satara',
    'Delhi', 'New Delhi', 'Noida', 'Gurgaon', 'Gurugram', 'Ghaziabad', 'Faridabad',
    'Bangalore', 'Bengaluru', 'Hyderabad', 'Chennai', 'Kolkata', 'Ahmedabad', 'Surat', 'Vadodara', 'Rajkot',
    'Jaipur', 'Indore', 'Bhopal', 'Lucknow', 'Kanpur', 'Patna', 'Ranchi', 'Chandigarh', 'Ludhiana', 'Amritsar',
    'Kochi', 'Trivandrum', 'Coimbatore', 'Vizag', 'Visakhapatnam', 'Bhubaneswar', 'Guwahati', 'Raipur', 'Goa'
];

const MONTHS: Record<string, number> = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
};

const NON_NAME_WORDS = new Set([
    'hi', 'hello', 'hey', 'hii', 'hiii', 'dear', 'sir', 'madam', 'maam', 'mam', 'team', 'bro',
    'good', 'morning', 'afternoon', 'evening', 'night', 'greetings',
    'please', 'pls', 'plz', 'kindly', 'need', 'want', 'wanted', 'looking', 'searching', 'plan', 'planning',
    'for', 'trip', 'tour', 'tours', 'package', 'packages', 'pkg', 'holiday', 'holidays', 'vacation', 'travel',
    'travelling', 'traveling', 'quote', 'quotation', 'rate', 'rates', 'price', 'cost', 'budget', 'approx', 'around',
    'under', 'upto', 'max', 'from', 'to', 'on', 'in', 'at', 'by', 'of', 'with', 'and', 'or', 'the', 'a', 'an', 'is', 'am', 'are',
    'call', 'whatsapp', 'wa', 'contact', 'mobile', 'mob', 'phone', 'ph', 'email', 'mail', 'name', 'client', 'customer',
    'pax', 'adults', 'adult', 'child', 'children', 'kid', 'kids', 'infant', 'infants', 'persons', 'person', 'people', 'members', 'guests',
    'inquiry', 'enquiry', 'enquiries', 'lead', 'leads', 'new', 'portal', 'website', 'web', 'forwarded', 'message', 'details', 'detail',
    'send', 'share', 'days', 'day', 'nights', 'night', 'date', 'dates', 'month', 'next', 'this', 'upcoming',
    'couple', 'couples', 'honeymoon', 'solo', 'family', 'friends', 'group', 'corporate',
    'hotel', 'hotels', 'resort', 'resorts', 'houseboat', 'villa', 'room', 'rooms', 'veg', 'pure', 'jain', 'nonveg',
    'flight', 'flights', 'train', 'bus', 'volvo', 'cab', 'cabs', 'taxi', 'car', 'innova', 'crysta', 'tempo', 'traveller',
    'urgent', 'asap', 'immediately', 'tomorrow', 'today', 'weekend', 'star', 'deluxe', 'luxury', 'budgeted',
    'traveltriangle', 'justdial', 'sulekha', 'tripcrafters', 'makemytrip', 'mmt', 'instagram', 'facebook', 'google',
    'jan', 'january', 'feb', 'february', 'mar', 'march', 'apr', 'april', 'may', 'jun', 'june',
    'jul', 'july', 'aug', 'august', 'sep', 'sept', 'september', 'oct', 'october', 'nov', 'november', 'dec', 'december',
    'me', 'my', 'wife', 'husband', 'spouse', 'parents', 'kids', 'son', 'daughter', 'we', 'us', 'our', 'i'
]);

const LABEL_SPECS = [
    { key: 'name', pattern: '(?:full\\s+)?name|client(?:\\s+name)?|customer(?:\\s+name)?|guest(?:\\s+name)?|lead\\s*name|travell?er(?:\\s+name)?|passenger(?:\\s+name)?|contact\\s*person|enquirer' },
    { key: 'altPhone', pattern: 'alt(?:ernate)?(?:\\s*(?:phone|mobile|mob|contact|no\\.?|number))?|secondary(?:\\s*(?:phone|mobile|no\\.?|number))?|other\\s*(?:no\\.?|number|phone)' },
    { key: 'whatsapp', pattern: 'whatsapp(?:\\s*(?:no\\.?|number))?|w\\/?a(?:\\s*(?:no\\.?|number))?' },
    { key: 'phone', pattern: 'phone(?:\\s*(?:no\\.?|number))?|mobile(?:\\s*(?:no\\.?|number))?|mob(?:\\s*no\\.?)?|contact(?:\\s*(?:no\\.?|number))?|ph(?:\\s*no\\.?)?|tel(?:ephone)?' },
    { key: 'email', pattern: 'e?-?mail(?:\\s*(?:id|address))?' },
    { key: 'officeAddress', pattern: '(?:office|work|company|business)\\s*address' },
    { key: 'residentialAddress', pattern: '(?:residential|home|billing|permanent|correspondence)\\s*address|res\\.?\\s*address|street\\s*address|address' },
    { key: 'startDate', pattern: 'start(?:\\s*date)?|check[\\s-]*in(?:\\s*date)?|departure(?:\\s*date)?|journey\\s*date|doj|date\\s*of\\s*(?:travel|journey)' },
    { key: 'endDate', pattern: 'end(?:\\s*date)?|check[\\s-]*out(?:\\s*date)?|return(?:\\s*date)?' },
    { key: 'dates', pattern: 'travel\\s*dates?|trip\\s*dates?|tentative\\s*dates?|dates?' },
    { key: 'duration', pattern: 'duration|no\\.?\\s*of\\s*(?:nights|days)|nights?' },
    { key: 'location', pattern: 'travell?ing\\s*from|departure\\s*city|pickup(?:\\s*(?:city|location|point))?|boarding(?:\\s*(?:point|city))?|home\\s*(?:city|location|town)|origin|current\\s*city|living\\s*in|residing\\s*in|city|from' },
    { key: 'destination', pattern: 'destinations?|dest|places?|package(?:\\s*name)?|tour(?:\\s*name)?|trip(?:\\s*to)?|holiday\\s*(?:in|to)|enquir(?:y|ing)\\s*(?:for|about)|interest(?:ed)?\\s*in' },
    { key: 'pax', pattern: 'no\\.?\\s*of\\s*(?:pax|guests?|people|persons?|travell?ers?|adults?)|pax|travell?ers?|guests?|members?|persons?|people' },
    { key: 'budget', pattern: '(?:target\\s+|est(?:imated)?\\s+|approx(?:imate)?\\s*)?budget(?:\\s*range)?|price\\s*range|est(?:imated)?\\s*value' },
    { key: 'tripType', pattern: '(?:trip|service|enquiry|inquiry|booking)\\s*type|category' },
    { key: 'source', pattern: '(?:lead\\s*)?source|portal|channel|platform' },
    { key: 'notes', pattern: 'special\\s*(?:requests?|notes?|preferences?)|preferences?|pref|requirements?|remarks?|comments?|notes?|details?|message|query|hotel\\s*(?:category|preference|type)|meal\\s*plan' },
] as const;

type LabeledKey = (typeof LABEL_SPECS)[number]['key'];

function toTitleCase(input: string): string {
    return input
        .trim()
        .split(/\s+/)
        .map(w => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ''))
        .filter(Boolean)
        .join(' ');
}

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSmartDate(year: number | undefined, month: number, day: number): string | null {
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const today = todayDateStr();
    const currentYear = Number(today.slice(0, 4));
    let resolvedYear = year;
    if (!resolvedYear) {
        const candidate = `${currentYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        resolvedYear = candidate < today ? currentYear + 1 : currentYear;
    } else if (resolvedYear < 100) {
        resolvedYear += 2000;
    }
    const probe = new Date(Date.UTC(resolvedYear, month - 1, day));
    if (probe.getUTCFullYear() !== resolvedYear || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
        return null;
    }
    return `${resolvedYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function normalizePhoneToken(raw: string, allowAny10Digit = false): string | null {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) return null;
    if (/^(\d)\1{7,}$/.test(digits)) return null;

    // International number explicitly prefixed with +XX where XX != 91
    const intlMatch = trimmed.match(/^\+\s*(\d{1,3})/);
    if (intlMatch && intlMatch[1] !== '91') {
        if (digits.length >= 10 && digits.length <= 15) {
            return `+${digits}`;
        }
    }

    // Indian numbers (+91 / 91 / 0 / 10-digit mobile)
    const last10 = normalisePhoneLast10(digits);
    if (last10.length !== 10) return null;
    if (/^[6-9]\d{9}$/.test(last10)) {
        return last10;
    }
    if (allowAny10Digit && digits.length <= 12) {
        return last10;
    }
    return null;
}

function phoneDedupKey(phone?: string): string {
    if (!phone) return '';
    const digits = phone.replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

function looksLikePersonName(candidate: string): boolean {
    const clean = candidate.replace(/[^\p{L}\s.'-]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 2 || clean.length > 48) return false;
    const tokens = clean.split(/\s+/).filter(Boolean);
    if (tokens.length === 0 || tokens.length > 4) return false;
    const nonNoiseCount = tokens.filter(t => !NON_NAME_WORDS.has(t.toLowerCase().replace(/\./g, ''))).length;
    if (nonNoiseCount === 0) return false;
    // Reject if any token is a known destination or non-name keyword when it's a multi-word phrase
    if (tokens.some(t => NON_NAME_WORDS.has(t.toLowerCase().replace(/\./g, '')))) {
        // Only allow common honorifics like Mr, Mrs, Ms, Dr
        const cleanedNoHonorific = tokens.filter(t => !/^(mr|mrs|ms|miss|dr|shri|smt)\.?$/i.test(t));
        if (cleanedNoHonorific.length === 0 || cleanedNoHonorific.some(t => NON_NAME_WORDS.has(t.toLowerCase()))) {
            return false;
        }
    }
    return true;
}

function normalizeInquiryFormatting(rawText: string): {
    text: string;
    chatSenderName?: string;
    chatSenderPhone?: string;
    hasChatHeader: boolean;
} {
    let text = rawText
        .replace(/\r\n/g, '\n')
        .replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, '')
        .replace(/\u00a0/g, ' ');

    let chatSenderName: string | undefined;
    let chatSenderPhone: string | undefined;
    let hasChatHeader = false;

    // Strip WhatsApp Web / Mobile copy-paste chat line prefixes:
    // e.g. "[09:34, 04/12/2026] +91 98220 12345: ..." or "04/12/2026, 9:34 AM - Rahul Verma: ..."
    const waPrefixRe = /^[ \t]*\[?(?:\d{1,2}[:.]\d{2}(?::\d{2})?(?:\s*[ap]m)?,\s*\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4},?\s+\d{1,2}[:.]\d{2}(?::\d{2})?(?:\s*[ap]m)?)\]?(?:\s*[-–]\s*|\s+)([^:\n]{1,60}):\s*/gim;
    text = text.replace(waPrefixRe, (_full, senderRaw: string) => {
        hasChatHeader = true;
        const sender = String(senderRaw || '').trim();
        const phoneCand = normalizePhoneToken(sender, false);
        if (phoneCand && !chatSenderPhone) {
            chatSenderPhone = phoneCand;
        } else if (
            sender &&
            !/^(you|shrawello|admin|staff|agent|bot|support)$/i.test(sender) &&
            !chatSenderName &&
            looksLikePersonName(sender)
        ) {
            chatSenderName = toTitleCase(sender);
        }
        return '';
    });

    // Remove WhatsApp "Forwarded" markers
    text = text.replace(/^[ \t]*(?:forwarded(?:\s+many\s+times)?|messages\s+and\s+calls\s+are\s+end-to-end\s+encrypted.*)\s*$/gim, '');

    // Strip WhatsApp bold/italic markers around labels & values while keeping structure intact
    text = text
        .replace(/\*{1,2}([^*\n]{1,50}?[:\-=])\*{1,2}/g, '$1')
        .replace(/\*{1,2}([^*\n]{1,50}?)\*{1,2}(\s*[:\-=])/g, '$1$2')
        .replace(/([:\-=]\s*)\*{1,2}([^*\n]{1,120}?)\*{1,2}/g, '$1$2')
        .replace(/(^|\n)[ \t]*\*([^*\n]{2,120}?)\*[ \t]*(?=\n|$)/g, '$1$2')
        .replace(/(^|\n)[ \t]*[•\-*▪▸►➤👉✅📌✨🔸🔹👤📞📱📧📍🗓️👥💰]+\s*/gu, '$1')
        .replace(/(^|\n)[ \t]*\d{1,2}[.)]\s+(?=[A-Za-z])/g, '$1');

    return { text: text.trim(), chatSenderName, chatSenderPhone, hasChatHeader };
}

function extractAllLabeledFields(input: string): {
    labeled: Partial<Record<LabeledKey, string>>;
    remainingText: string;
} {
    const labeled: Partial<Record<LabeledKey, string>> = {};
    const combinedPattern = LABEL_SPECS.map(s => `(?<${s.key}>${s.pattern})`).join('|');
    // Match labels at start of line, after pipe/comma/semicolon, or inline whitespace when followed by `:` / `=`
    // Only allow `-` as label separator at line start or after `|` so `"15 - 20 Dec"` or `"50k - 80k"` inside values never splits.
    const labelRe = new RegExp(
        `(?:^|\\n|[|,;]\\s*|(?<=\\s))(?=[A-Za-z])(?:${combinedPattern})(?:\\s*[:=]\\s*|(?<=^|\\n|[|])\\s*[-–]\\s*)`,
        'gim'
    );

    const matches: Array<{ key: LabeledKey; start: number; valStart: number }> = [];
    for (const m of input.matchAll(labelRe)) {
        if (m.index === undefined || !m.groups) continue;
        // Ensure match begins cleanly after start, newline, delimiter, or space
        const key = (Object.keys(m.groups) as LabeledKey[]).find(k => m.groups![k] !== undefined);
        if (!key) continue;
        // Trim leading delimiter included in match
        const rawMatch = m[0];
        const leadSkipMatch = rawMatch.match(/^(?:\n|[|,;]\s*)/);
        const start = m.index + (leadSkipMatch ? leadSkipMatch[0].length : 0);
        const valStart = m.index + rawMatch.length;
        matches.push({ key, start, valStart });
    }

    if (matches.length === 0) {
        return { labeled, remainingText: input };
    }

    const spansToRemove: Array<[number, number]> = [];
    for (let i = 0; i < matches.length; i++) {
        const cur = matches[i];
        const next = matches[i + 1];
        const newlineAfter = input.indexOf('\n', cur.valStart);
        let valEnd = newlineAfter === -1 ? input.length : newlineAfter;
        if (next && next.start < valEnd) {
            valEnd = next.start;
        }
        const slice = input.slice(cur.valStart, valEnd);
        if (cur.key === 'email') {
            const em = slice.match(/^[^\s,;]+@[^\s,;]+\.[^\s,;]{2,}/);
            if (em) valEnd = cur.valStart + em[0].length;
        } else if (cur.key === 'phone' || cur.key === 'altPhone' || cur.key === 'whatsapp') {
            const ph = slice.match(/^(?:(?:\(\s*\+?\d{1,3}\s*\)|\+\d{1,3})?[\s.-]*(?:\d[\s.-]*){10,13}(?:\s*[/,&]\s*(?:\(\s*\+?\d{1,3}\s*\)|\+\d{1,3})?[\s.-]*(?:\d[\s.-]*){10,13})*)/);
            if (ph) valEnd = cur.valStart + ph[0].length;
        } else if (cur.key === 'name') {
            const commaIdx = slice.search(/\s*[,;|]\s*/);
            if (commaIdx > 0) {
                const after = slice.slice(commaIdx).replace(/^\s*[,;|]\s*/, '');
                if (/\d|@|\b(?:need|want|looking|flight|trip|tour|package|from|budget|pax|for|in|on)\b/i.test(after)) {
                    valEnd = cur.valStart + commaIdx;
                }
            }
        }
        const rawVal = input.slice(cur.valStart, valEnd).replace(/^[*_\s]+|[\s|,;*]+$/g, '').trim();
        if (rawVal && !/^[-–n/a.]+$/i.test(rawVal)) {
            if (!labeled[cur.key]) {
                labeled[cur.key] = rawVal;
            } else if (cur.key === 'notes') {
                labeled.notes = `${labeled.notes}; ${rawVal}`;
            }
            spansToRemove.push([cur.start, valEnd]);
        }
    }

    // Build remaining text without consumed labeled chunks
    let remaining = '';
    let cursor = 0;
    for (const [s, e] of spansToRemove) {
        if (s > cursor) remaining += input.slice(cursor, s);
        cursor = Math.max(cursor, e);
    }
    if (cursor < input.length) remaining += input.slice(cursor);

    return {
        labeled,
        remainingText: remaining.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim(),
    };
}

function detectSource(rawText: string, explicitSource?: string, hasChatHeader = false): string | undefined {
    const check = `${explicitSource || ''} ${rawText}`.toLowerCase();
    if (/travel\s*triangle/.test(check)) return 'TravelTriangle';
    if (/just\s*dial|\bjd\s*lead\b/.test(check)) return 'JustDial';
    if (/sulekha/.test(check)) return 'Sulekha';
    if (/trip\s*crafters/.test(check)) return 'TripCrafters';
    if (/makemytrip|\bmmt\b/.test(check)) return 'MakeMyTrip';
    if (/instagram|\big\s*dm\b|\binsta\b/.test(check)) return 'Instagram';
    if (/facebook|\bfb\s*lead\b|\bmeta\s*lead\b/.test(check)) return 'Facebook';
    if (/google\s*ads|\badwords\b/.test(check)) return 'Google Ads';
    if (/website|web\s*enquir|shrawello\.com/.test(check)) return 'Website';
    if (/\breferral\b|\breferred\s+by\b/.test(check)) return 'Referral';
    if (explicitSource && explicitSource.trim().length >= 2) return toTitleCase(explicitSource);
    if (hasChatHeader || /whatsapp|\bwa\b/.test(check)) return 'WhatsApp';
    if (/\b(?:lead\s*id|portal\s*(?:lead|enquir|inquir))\b/i.test(rawText)) return 'Portal';
    return 'WhatsApp';
}

function detectTripType(rawText: string, explicitType?: string): LeadTripType | undefined {
    const src = `${explicitType || ''} ${rawText}`.toLowerCase();
    if (explicitType) {
        const matched = VALID_TRIP_TYPES.find(t => t.toLowerCase() === explicitType.trim().toLowerCase());
        if (matched) return matched;
    }
    if (/\b(?:custom(?:ized|ised)?\s*(?:package|itinerary|trip|tour)s?)\b/.test(src)) return 'Custom Package';
    if (/\b(?:flights?\s*(?:tickets?|bookings?|only)|air\s*tickets?|one[\s-]*way\s*flights?|round[\s-]*trip\s*flights?)\b/.test(src) && !/\b(?:packages?|hotels?|tours?)\b/.test(src)) {
        return 'Flight';
    }
    if (/\b(?:car\s*rentals?|cabs?\s*(?:only|bookings?|rentals?)|innova\s*only|tempo\s*traveller\s*only|taxi\s*bookings?|airport\s*transfers?\s*only)\b/.test(src) && !/\b(?:packages?|hotels?|itinerar(?:y|ies))\b/.test(src)) {
        return 'Car';
    }
    if (/\b(?:hotels?\s*(?:only|bookings?|stays?)|resorts?\s*(?:only|bookings?)|rooms?\s*bookings?\s*only)\b/.test(src) && !/\b(?:packages?|tours?|itinerar(?:y|ies))\b/.test(src)) {
        return 'Hotel';
    }
    if (/\b(?:volvo|bus(?:es)?\s*(?:tickets?|bookings?))\b/.test(src) && !/\b(?:packages?|tours?|hotels?)\b/.test(src)) return 'Bus';
    if (/\b(?:trains?\s*(?:tickets?|bookings?)|rail\s*tickets?)\b/.test(src) && !/\b(?:packages?|tours?|hotels?)\b/.test(src)) return 'Train';
    if (/\b(?:tours?|packages?|holidays?|vacations?|honeymoons?|itinerar(?:y|ies)|trips?)\b/.test(src)) return 'Tour';
    return undefined;
}

function extractPhoneCandidates(src: string, allowAny10Digit: boolean): string[] {
    const found: string[] = [];
    const seen = new Set<string>();
    const candidateRe = /(?:\(\s*\+?\d{1,3}\s*\)|\+\d{1,3})?[\s.-]*(?:\d[\s.-]*){10,13}/g;
    for (const m of src.matchAll(candidateRe)) {
        const token = m[0].trim();
        // Skip date-like sequences such as "15-12-2026" or "2026-12-15"
        if (/^\d{1,4}[/-]\d{1,2}[/-]\d{2,4}$/.test(token)) continue;
        const normalized = normalizePhoneToken(token, allowAny10Digit);
        if (!normalized) continue;
        const key = phoneDedupKey(normalized);
        if (!seen.has(key)) {
            seen.add(key);
            found.push(normalized);
        }
    }
    return found;
}

function extractDurationNights(src: string): { nights?: number; matchedSpan?: string } {
    // 5N/6D, 5N 6D, 5 nights 6 days
    const nFirst = src.match(/\b(\d{1,2})\s*(?:n|nights?)(?:\s*[/\-&, ]\s*(\d{1,2})\s*(?:d|days?))?\b/i);
    if (nFirst) {
        const n = parseInt(nFirst[1], 10);
        if (n > 0 && n <= 60) return { nights: n, matchedSpan: nFirst[0] };
    }
    // 6D/5N or 6 days 5 nights
    const dFirst = src.match(/\b(\d{1,2})\s*(?:d|days?)\s*[/\-&, ]\s*(\d{1,2})\s*(?:n|nights?)\b/i);
    if (dFirst) {
        const n = parseInt(dFirst[2], 10);
        if (n > 0 && n <= 60) return { nights: n, matchedSpan: dFirst[0] };
    }
    // "6 days trip" / "for 5 days" (avoid "within 3 days" or "2 days ago")
    const daysOnly = src.match(/\b(\d{1,2})\s*days?\b(?!\s*(?:ago|later|back|prior|before|advance))/i);
    if (daysOnly) {
        const d = parseInt(daysOnly[1], 10);
        if (d >= 2 && d <= 60) return { nights: d - 1, matchedSpan: daysOnly[0] };
    }
    return {};
}

function extractDates(
    searchText: string,
    nights?: number
): { startDate?: string; endDate?: string; travelWindowNote?: string; cleanedText: string } {
    let working = searchText;
    const foundDates: string[] = [];
    const monthPattern = Object.keys(MONTHS).join('|');

    const pushDate = (iso: string | null) => {
        if (iso && !foundDates.includes(iso)) foundDates.push(iso);
    };

    // 1a. Cross-month text range: "28 Dec to 2 Jan 2027" / "15th Dec - 20th Dec"
    const crossMonthRangeRe = new RegExp(
        `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthPattern})(?:[,\\s]+(20\\d{2}|\\d{2}))?\\s*(?:to|-|–|—|till|until)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthPattern})(?:[,\\s]+(20\\d{2}|\\d{2}))?\\b`,
        'gi'
    );
    working = working.replace(crossMonthRangeRe, (_full, d1, m1, y1, d2, m2, y2) => {
        const yr2 = y2 ? Number(y2) : undefined;
        const yr1 = y1 ? Number(y1) : yr2;
        const iso1 = buildSmartDate(yr1, MONTHS[m1.toLowerCase()], Number(d1));
        let iso2 = buildSmartDate(yr2, MONTHS[m2.toLowerCase()], Number(d2));
        if (iso1 && iso2 && iso2 < iso1 && !y2) {
            const nextYr = Number(iso1.slice(0, 4)) + 1;
            iso2 = buildSmartDate(nextYr, MONTHS[m2.toLowerCase()], Number(d2));
        }
        pushDate(iso1);
        pushDate(iso2);
        return ' ';
    });

    // 1b. Same-month DMY range: "15-20 Dec 2026" / "15 to 20 Dec"
    const sameMonthDmyRangeRe = new RegExp(
        `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:to|-|–|—)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthPattern})(?:[,\\s]+(20\\d{2}|\\d{2}))?\\b`,
        'gi'
    );
    working = working.replace(sameMonthDmyRangeRe, (_full, d1, d2, mName, yr) => {
        const month = MONTHS[mName.toLowerCase()];
        const yearNum = yr ? Number(yr) : undefined;
        pushDate(buildSmartDate(yearNum, month, Number(d1)));
        pushDate(buildSmartDate(yearNum, month, Number(d2)));
        return ' ';
    });

    // 1c. Same-month MDY range: "Dec 15-20" / "Dec 15 to 20, 2026"
    const sameMonthMdyRangeRe = new RegExp(
        `\\b(${monthPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:to|-|–|—)\\s*(\\d{1,2})(?:st|nd|rd|th)?(?:[,\\s]+(20\\d{2}|\\d{2}))?\\b`,
        'gi'
    );
    working = working.replace(sameMonthMdyRangeRe, (_full, mName, d1, d2, yr) => {
        const month = MONTHS[mName.toLowerCase()];
        const yearNum = yr ? Number(yr) : undefined;
        pushDate(buildSmartDate(yearNum, month, Number(d1)));
        pushDate(buildSmartDate(yearNum, month, Number(d2)));
        return ' ';
    });

    // 2a. ISO YYYY-MM-DD
    working = working.replace(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/g, (full, y, m, d) => {
        const iso = buildSmartDate(Number(y), Number(m), Number(d));
        if (!iso) return full;
        pushDate(iso);
        return ' ';
    });

    // 2b. DD/MM/YYYY or DD-MM-YY
    working = working.replace(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/g, (full, d, m, y) => {
        const iso = buildSmartDate(Number(y), Number(m), Number(d));
        if (!iso) return full;
        pushDate(iso);
        return ' ';
    });

    // 2c. "15 Dec" / "15th Dec 2026"
    const dmyTextRe = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthPattern})(?:[,\\s]+(20\\d{2}|\\d{2}))?\\b`, 'gi');
    working = working.replace(dmyTextRe, (full, d, mName, yr) => {
        const iso = buildSmartDate(yr ? Number(yr) : undefined, MONTHS[mName.toLowerCase()], Number(d));
        if (!iso) return full;
        pushDate(iso);
        return ' ';
    });

    // 2d. "Dec 15" / "Dec 15, 2026"
    const mdyTextRe = new RegExp(`\\b(${monthPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:[,\\s]+(20\\d{2}|\\d{2}))?\\b`, 'gi');
    working = working.replace(mdyTextRe, (full, mName, d, yr) => {
        const iso = buildSmartDate(yr ? Number(yr) : undefined, MONTHS[mName.toLowerCase()], Number(d));
        if (!iso) return full;
        pushDate(iso);
        return ' ';
    });

    let startDate: string | undefined;
    let endDate: string | undefined;
    let travelWindowNote: string | undefined;

    if (foundDates.length > 0) {
        foundDates.sort();
        startDate = foundDates[0];
        if (foundDates.length > 1) {
            endDate = foundDates[foundDates.length - 1];
        } else if (nights && nights > 0) {
            endDate = addDaysToDateStr(startDate, nights) || undefined;
        }
    } else {
        // Month-only or relative hint without exact day -> capture in preferences instead of fabricating a day
        const monthOnlyRe = new RegExp(`\\b(?:in|for|month\\s+of|around)\\s+(${monthPattern})(?:\\s+(20\\d{2}))?\\b|\\b(${monthPattern})\\s+(20\\d{2})\\b`, 'i');
        const mOnly = working.match(monthOnlyRe);
        if (mOnly) {
            const rawM = (mOnly[1] ? `${mOnly[1]}${mOnly[2] ? ' ' + mOnly[2] : ''}` : `${mOnly[3]} ${mOnly[4]}`).trim();
            travelWindowNote = `Preferred Month: ${toTitleCase(rawM)}`;
        } else if (/\bnext\s+month\b/i.test(working)) {
            travelWindowNote = 'Travel Window: Next Month';
        } else if (/\bthis\s+weekend\b/i.test(working)) {
            travelWindowNote = 'Travel Window: This Weekend';
        }
    }

    return { startDate, endDate, travelWindowNote, cleanedText: working };
}

function extractPaxInfo(src: string): {
    adults?: number;
    children?: number;
    infants?: number;
    travelers?: string;
    cleanedText: string;
} {
    let working = src;
    let adults = 0;
    let children = 0;
    let infants = 0;
    let matched = false;

    const consume = (re: RegExp, onMatch: (m: RegExpMatchArray) => void) => {
        const m = working.match(re);
        if (m) {
            onMatch(m);
            working = working.replace(m[0], ' ');
            matched = true;
        }
    };

    // Combo abbreviations like "4A 2C 1I", "2A+1C", "2A/1C"
    consume(/\b(\d{1,2})\s*A\s*[+/,&\s]+\s*(\d{1,2})\s*C(?:\s*[+/,&\s]+\s*(\d{1,2})\s*I)?\b/i, (m) => {
        adults = parseInt(m[1], 10);
        children = parseInt(m[2], 10);
        infants = m[3] ? parseInt(m[3], 10) : 0;
    });

    if (!matched) {
        // Number before label OR label before number: "4 adults" or "Adults: 4"
        consume(/(?:\b(\d{1,2})\s*adults?\b|\badults?\s*[:\-=]?\s*(\d{1,2})\b)/i, (m) => {
            adults = parseInt(m[1] || m[2], 10);
        });
        consume(/(?:\b(\d{1,2})\s*(?:children|child|kids?)\b|\b(?:children|child|kids?)\s*[:\-=]?\s*(\d{1,2})\b)/i, (m) => {
            children = parseInt(m[1] || m[2], 10);
        });
        consume(/(?:\b(\d{1,2})\s*(?:infants?|babies|baby)\b|\b(?:infants?|babies|baby)\s*[:\-=]?\s*(\d{1,2})\b)/i, (m) => {
            infants = parseInt(m[1] || m[2], 10);
        });
        if (matched && adults === 0) {
            adults = /\b(?:me|myself|my\s+(?:wife|husband)|couple)\b/i.test(src) ? 2 : 2;
        }
    }

    if (!matched) {
        // "2 couples" -> 4 adults
        consume(/\b(\d{1,2})\s*couples?\b/i, (m) => {
            adults = Math.max(2, parseInt(m[1], 10) * 2);
        });
    }

    if (!matched) {
        // "4+2"
        consume(/\b(\d{1,2})\s*\+\s*(\d{1,2})\b/, (m) => {
            adults = parseInt(m[1], 10);
            children = parseInt(m[2], 10);
        });
    }

    if (!matched) {
        // "6 pax", "family of 5", "5 people"
        consume(/(?:\b(\d{1,2})\s*(?:pax|persons?|people|members?|guests?|travell?ers?|friends)\b|\bfamily\s+of\s+(\d{1,2})\b)/i, (m) => {
            adults = parseInt(m[1] || m[2], 10);
        });
    }

    if (!matched) {
        if (/\b(?:couple|honeymoon|me\s*(?:&|and)\s*(?:my\s*)?(?:wife|husband|partner)|husband\s*(?:&|and)\s*wife)\b/i.test(working)) {
            adults = 2;
            matched = true;
        } else if (/\bsolo\b/i.test(working)) {
            adults = 1;
            matched = true;
        }
    }

    if (!matched || adults < 1) {
        return { cleanedText: working };
    }

    return {
        adults,
        children,
        infants,
        travelers: formatPaxString(adults, children, infants),
        cleanedText: working,
    };
}

function parseNumberWithUnit(numStr: string, unitStr?: string): number {
    const cleanNum = parseFloat(String(numStr).replace(/,/g, ''));
    if (isNaN(cleanNum)) return 0;
    const u = (unitStr || '').toLowerCase();
    if (u === 'k') return Math.round(cleanNum * 1000);
    if (u === 'l' || u.startsWith('lac') || u.startsWith('lakh')) return Math.round(cleanNum * 100_000);
    if (u === 'cr' || u.startsWith('crore')) return Math.round(cleanNum * 10_000_000);
    return Math.round(cleanNum);
}

function extractBudgetInfo(src: string, totalPaxCount: number, isLabeledBudget = false): {
    budget?: string;
    potentialValue?: number;
    matchedSpan?: string;
} {
    const unitPattern = '(k|l|lac|lacs|lakh|lakhs|cr|crore|crores)';
    // 1. Range: "50k - 80k", "50,000 to 80,000", "1.2L - 1.5L", "50-80k"
    const rangeRe = new RegExp(
        `(?:₹|rs\\.?|inr)?\\s*(\\d+(?:,\\d{2,3})*(?:\\.\\d+)?)\\s*${unitPattern}?\\s*(?:to|-|–|—)\\s*(?:₹|rs\\.?|inr)?\\s*(\\d+(?:,\\d{2,3})*(?:\\.\\d+)?)\\s*${unitPattern}?\\b`,
        'i'
    );
    const rangeMatch = src.match(rangeRe);
    if (rangeMatch && (rangeMatch[2] || rangeMatch[4] || rangeMatch[1].includes(',') || rangeMatch[3].includes(',') || isLabeledBudget)) {
        const u2 = rangeMatch[4];
        const u1 = rangeMatch[2] || u2;
        const low = parseNumberWithUnit(rangeMatch[1], u1);
        const high = parseNumberWithUnit(rangeMatch[3], u2);
        if (low >= 1000 && high >= low && high <= 50_000_000) {
            const perPerson = /\b(?:per\s*person|pp|\/person|\/pax|\/head|each)\b/i.test(src.slice(rangeMatch.index || 0));
            const mult = perPerson && totalPaxCount > 1 ? totalPaxCount : 1;
            const mid = Math.round(((low + high) / 2) * mult);
            const rangeText = `₹${low.toLocaleString('en-IN')} – ₹${high.toLocaleString('en-IN')}`;
            return {
                potentialValue: mid,
                budget: mult > 1 ? `${rangeText}/person (~₹${mid.toLocaleString('en-IN')})` : rangeText,
                matchedSpan: rangeMatch[0],
            };
        }
    }

    // 2. Single amount with k/L/Cr
    const unitSingleRe = new RegExp(`(?:₹|rs\\.?|inr)?\\s*(\\d+(?:\\.\\d+)?)\\s*${unitPattern}\\b`, 'i');
    const unitMatch = src.match(unitSingleRe);
    if (unitMatch) {
        const baseVal = parseNumberWithUnit(unitMatch[1], unitMatch[2]);
        if (baseVal >= 1000 && baseVal <= 50_000_000) {
            const after = src.slice(unitMatch.index || 0, (unitMatch.index || 0) + unitMatch[0].length + 25);
            const isPerPerson = /\b(?:per\s*person|pp|\/person|\/pax|\/head|each)\b/i.test(after);
            const isPerCouple = /\b(?:per\s*couple|\/couple)\b/i.test(after);
            if (isPerPerson && totalPaxCount > 1) {
                const total = baseVal * totalPaxCount;
                return {
                    potentialValue: total,
                    budget: `₹${baseVal.toLocaleString('en-IN')}/person (~₹${total.toLocaleString('en-IN')})`,
                    matchedSpan: unitMatch[0],
                };
            }
            if (isPerCouple) {
                const couples = Math.max(1, Math.round(totalPaxCount / 2));
                const total = baseVal * couples;
                return {
                    potentialValue: total,
                    budget: `₹${baseVal.toLocaleString('en-IN')}/couple (~₹${total.toLocaleString('en-IN')})`,
                    matchedSpan: unitMatch[0],
                };
            }
            return {
                potentialValue: baseVal,
                budget: `₹${baseVal.toLocaleString('en-IN')}`,
                matchedSpan: unitMatch[0],
            };
        }
    }

    // 3. Explicit raw currency number (or plain number if inside a Budget label)
    const rawNumRe = isLabeledBudget
        ? /(?:₹|rs\.?|inr)?\s*([\d,]{4,11})\b/i
        : /(?:₹|rs\.?|inr|budget(?:\s*(?:is|around|approx|under|upto|max))?)\s*[:\-]?\s*([\d,]{4,11})\b/i;
    const rawMatch = src.match(rawNumRe);
    if (rawMatch) {
        const baseVal = parseInt(rawMatch[1].replace(/,/g, ''), 10);
        if (baseVal >= 1000 && baseVal <= 50_000_000) {
            const after = src.slice(rawMatch.index || 0, (rawMatch.index || 0) + rawMatch[0].length + 25);
            const isPerPerson = /\b(?:per\s*person|pp|\/person|\/pax|\/head)\b/i.test(after);
            const total = isPerPerson && totalPaxCount > 1 ? baseVal * totalPaxCount : baseVal;
            return {
                potentialValue: total,
                budget: isPerPerson && totalPaxCount > 1
                    ? `₹${baseVal.toLocaleString('en-IN')}/person (~₹${total.toLocaleString('en-IN')})`
                    : `₹${baseVal.toLocaleString('en-IN')}`,
                matchedSpan: rawMatch[0],
            };
        }
    }

    return {};
}

function joinDestinations(dests: string[]): string {
    const unique = Array.from(new Set(dests.map(d => d.trim()).filter(Boolean)));
    if (unique.length === 0) return '';
    if (unique.length === 1) return unique[0];
    if (unique.length === 2) return `${unique[0]} & ${unique[1]}`;
    return `${unique.slice(0, -1).join(', ')} & ${unique[unique.length - 1]}`;
}

function extractFreeTextDestinations(
    text: string,
    knownDestinations: string[],
    excludeCityLower?: string
): { destination?: string; cleanedText: string } {
    const candidates = Array.from(
        new Set([
            ...knownDestinations.filter(Boolean).map(d => d.trim()),
            ...POPULAR_DESTINATIONS,
        ])
    ).filter(d => d.length >= 3).sort((a, b) => b.length - a.length);

    let working = text;
    const hits: Array<{ index: number; label: string }> = [];

    for (const dest of candidates) {
        if (excludeCityLower && dest.toLowerCase() === excludeCityLower) continue;
        const re = new RegExp(`\\b${escapeRegex(dest)}\\b`, 'i');
        const m = working.match(re);
        if (m && m.index !== undefined) {
            hits.push({ index: m.index, label: dest });
            working = working.replace(m[0], ' ');
        }
    }

    if (hits.length === 0) {
        return { cleanedText: text };
    }

    hits.sort((a, b) => a.index - b.index);
    const joined = joinDestinations(hits.slice(0, 4).map(h => h.label));
    return { destination: joined, cleanedText: working };
}

function extractRequirementNotes(rawText: string, explicitNotes?: string, nights?: number, travelWindowNote?: string): string | undefined {
    const bullets: string[] = [];
    if (nights && nights > 0) bullets.push(`Duration: ${nights}N/${nights + 1}D`);
    if (travelWindowNote) bullets.push(travelWindowNote);

    const starMatch = rawText.match(/\b([2-5])\s*(?:\*|star)\s*(?:hotel|resort|stay|property|accommodation)?s?\b/i);
    if (starMatch) bullets.push(`${starMatch[1]}-Star Stay`);

    if (/\bpure\s*veg\b|\bvegetarian\b/i.test(rawText)) bullets.push('Vegetarian Meals');
    if (/\bjain\s*(?:food|meals?)\b/i.test(rawText)) bullets.push('Jain Food');
    if (/\b(?:map|mapai)\b/i.test(rawText)) bullets.push('MAP Meal Plan');
    else if (/\b(?:cp|cpai)\b/i.test(rawText)) bullets.push('CP (Breakfast)');
    else if (/\ball[\s-]*inclusive\b/i.test(rawText)) bullets.push('All-Inclusive');

    if (/\bhouseboat\b/i.test(rawText)) bullets.push('Houseboat Stay');
    if (/\bhoneymoon\b/i.test(rawText)) bullets.push('Honeymoon Trip');
    if (/\b(?:innova\s*crysta|innova|ertiga|tempo\s*traveller|sedan|suv)\b/i.test(rawText)) {
        const veh = rawText.match(/\b(innova\s*crysta|innova|ertiga|tempo\s*traveller|sedan|suv)\b/i);
        if (veh) bullets.push(`Vehicle: ${toTitleCase(veh[1])}`);
    }
    if (/\b(?:with\s+flights?|flights?\s+included|include\s+flights?|airfare\s+included)\b/i.test(rawText)) {
        bullets.push('Include Flights');
    }
    const roomsMatch = rawText.match(/\b(\d{1,2})\s*rooms?\b/i);
    if (roomsMatch) bullets.push(`${roomsMatch[1]} Rooms`);

    if (explicitNotes) {
        const trimmed = explicitNotes.trim();
        if (!bullets.some(b => b.toLowerCase() === trimmed.toLowerCase())) {
            bullets.push(trimmed);
        }
    }

    if (bullets.length === 0) return undefined;
    return Array.from(new Set(bullets)).join(' · ');
}

function computeFilledFieldLabels(parsed: ParsedWhatsAppLead): string[] {
    const fields: string[] = [];
    if (parsed.name) fields.push('Name');
    if (parsed.phone) fields.push('Phone');
    if (parsed.altPhone) fields.push('Alt Phone');
    if (parsed.whatsapp && parsed.isWhatsappSame === false) fields.push('WhatsApp');
    if (parsed.email) fields.push('Email');
    if (parsed.residentialAddress) fields.push('Home Address');
    if (parsed.officeAddress) fields.push('Office Address');
    if (parsed.destination) fields.push('Destination');
    if (parsed.location) fields.push('Home City');
    if (parsed.budget || parsed.potentialValue) fields.push('Budget');
    if (parsed.travelers) fields.push('Travelers');
    if (parsed.startDate || parsed.endDate) fields.push('Dates');
    if (parsed.type && parsed.type !== 'Tour') fields.push('Trip Type');
    if (parsed.source) fields.push('Source');
    if (parsed.preferences) fields.push('Notes');
    return fields;
}

/**
 * Upgraded deterministic parser for messy WhatsApp chats, WhatsApp bold forms,
 * and portal lead messages (TravelTriangle, JustDial, Website, etc.).
 */
export function parseWhatsAppInquiry(
    rawText: string,
    knownDestinations: string[] = []
): ParsedWhatsAppLead {
    if (!rawText || !rawText.trim()) {
        return { filledFields: [], engine: 'heuristic' };
    }

    const { text: normalized, chatSenderName, chatSenderPhone, hasChatHeader } = normalizeInquiryFormatting(rawText);
    const { labeled, remainingText } = extractAllLabeledFields(normalized);

    let working = remainingText;
    const result: ParsedWhatsAppLead = {
        filledFields: [],
        engine: 'heuristic',
    };

    // 1. Source & Trip Type
    result.source = detectSource(rawText, labeled.source, hasChatHeader);
    result.type = detectTripType(rawText, labeled.tripType);
    if (/\b(?:urgent|asap|tomorrow|today|immediate|this\s+week)\b/i.test(rawText)) {
        result.priority = 'High';
    }

    // 2. Email
    const emailSource = labeled.email || working;
    const emailMatch = emailSource.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (emailMatch) {
        result.email = emailMatch[0].toLowerCase();
        working = working.replace(emailMatch[0], ' ');
    }

    // 3. Phone, Alternate Phone & WhatsApp
    const labeledPhones = labeled.phone ? extractPhoneCandidates(labeled.phone, true) : [];
    const labeledAltPhones = labeled.altPhone ? extractPhoneCandidates(labeled.altPhone, true) : [];
    const labeledWaPhones = labeled.whatsapp ? extractPhoneCandidates(labeled.whatsapp, true) : [];

    // Also inspect free text for phone numbers
    const freePhones: string[] = [];
    // Detect inline "wa / whatsapp: 98..." inside working text
    let inlineWaPhone: string | undefined;
    working = working.replace(/(?:\bwhatsapp\b|\bwa\b|w\/a)\s*[:\-]?\s*((?:\+\d{1,3}[\s.-]?)?(?:\d[\s.-]*){10,13})/gi, (_full, numPart: string) => {
        const norm = normalizePhoneToken(numPart, true);
        if (norm && !inlineWaPhone) inlineWaPhone = norm;
        return ' ';
    });

    const freeCandidateRe = /(?:\(\s*\+?\d{1,3}\s*\)|\+\d{1,3})?[\s.-]*(?:\d[\s.-]*){10,13}/g;
    working = working.replace(freeCandidateRe, (full) => {
        if (/^\d{1,4}[/-]\d{1,2}[/-]\d{2,4}$/.test(full.trim())) return full;
        const norm = normalizePhoneToken(full, false);
        if (!norm) return full;
        freePhones.push(norm);
        return ' ';
    });

    const primaryPhone = labeledPhones[0] || freePhones[0] || chatSenderPhone || labeledWaPhones[0] || inlineWaPhone;
    const waExplicit = labeledWaPhones[0] || inlineWaPhone;
    if (primaryPhone) {
        result.phone = primaryPhone;
    }

    const usedKeys = new Set<string>([phoneDedupKey(primaryPhone)].filter(Boolean));
    if (waExplicit) {
        const waKey = phoneDedupKey(waExplicit);
        if (primaryPhone && waKey !== phoneDedupKey(primaryPhone)) {
            result.whatsapp = waExplicit;
            result.isWhatsappSame = false;
            usedKeys.add(waKey);
        } else {
            result.whatsapp = primaryPhone;
            result.isWhatsappSame = true;
        }
    } else if (primaryPhone) {
        result.whatsapp = primaryPhone;
        result.isWhatsappSame = true;
    }

    const altCandidates = [
        ...labeledAltPhones,
        ...labeledPhones.slice(1),
        ...freePhones,
        ...(chatSenderPhone ? [chatSenderPhone] : []),
    ];
    const altPick = altCandidates.find(c => {
        const k = phoneDedupKey(c);
        return Boolean(k) && !usedKeys.has(k);
    });
    if (altPick) {
        result.altPhone = altPick;
    }

    // 4. Addresses
    if (labeled.residentialAddress) {
        result.residentialAddress = labeled.residentialAddress;
    }
    if (labeled.officeAddress) {
        result.officeAddress = labeled.officeAddress;
    }

    // 5. Duration (check labeled.duration, labeled.destination, and working)
    const durFromLabel = labeled.duration ? extractDurationNights(labeled.duration) : {};
    const durFromDest = !durFromLabel.nights && labeled.destination ? extractDurationNights(labeled.destination) : {};
    const durFromWorking = !durFromLabel.nights && !durFromDest.nights ? extractDurationNights(working) : {};
    const resolvedDur = durFromLabel.nights ? durFromLabel : (durFromDest.nights ? durFromDest : durFromWorking);
    if (resolvedDur.nights) {
        result.nights = resolvedDur.nights;
        if (durFromWorking.matchedSpan) {
            working = working.replace(durFromWorking.matchedSpan, ' ');
        }
    }

    // 6. Dates (explicit start/end labels -> dates label -> free text)
    let explicitStart: string | undefined;
    let explicitEnd: string | undefined;
    if (labeled.startDate) {
        explicitStart = extractDates(labeled.startDate, result.nights).startDate;
    }
    if (labeled.endDate) {
        const parsedEnd = extractDates(labeled.endDate, result.nights);
        explicitEnd = parsedEnd.startDate;
    }
    const combinedDateInput = [labeled.dates, working].filter(Boolean).join(' ');
    const dateParsed = extractDates(combinedDateInput, result.nights);
    if (labeled.dates && !working) {
        working = '';
    } else if (!labeled.dates) {
        working = dateParsed.cleanedText;
    } else {
        working = extractDates(working, result.nights).cleanedText;
    }

    if (explicitStart) {
        result.startDate = explicitStart;
        result.endDate = explicitEnd || (result.nights ? addDaysToDateStr(explicitStart, result.nights) || undefined : undefined);
    } else if (dateParsed.startDate) {
        result.startDate = dateParsed.startDate;
        result.endDate = explicitEnd || dateParsed.endDate;
    }
    if (result.startDate && result.endDate && result.endDate < result.startDate) {
        result.endDate = result.nights ? addDaysToDateStr(result.startDate, result.nights) || undefined : undefined;
    }

    // 7. Travelers / Pax
    const paxFromLabel = labeled.pax ? extractPaxInfo(labeled.pax) : null;
    if (paxFromLabel && paxFromLabel.travelers) {
        result.paxAdult = paxFromLabel.adults;
        result.paxChild = paxFromLabel.children;
        result.paxInfant = paxFromLabel.infants;
        result.travelers = paxFromLabel.travelers;
    } else if (labeled.pax && /^\d{1,2}$/.test(labeled.pax.trim())) {
        const n = parseInt(labeled.pax.trim(), 10);
        if (n >= 1) {
            result.paxAdult = n;
            result.paxChild = 0;
            result.paxInfant = 0;
            result.travelers = formatPaxString(n, 0, 0);
        }
    } else {
        const paxFromText = extractPaxInfo(working);
        if (paxFromText.travelers) {
            result.paxAdult = paxFromText.adults;
            result.paxChild = paxFromText.children;
            result.paxInfant = paxFromText.infants;
            result.travelers = paxFromText.travelers;
            working = paxFromText.cleanedText;
        }
    }
    const totalPaxCount = Math.max(1, (result.paxAdult || 2) + (result.paxChild || 0));

    // 8. Budget / Estimated Value
    if (labeled.budget) {
        const bInfo = extractBudgetInfo(labeled.budget, totalPaxCount, true);
        if (bInfo.potentialValue) {
            result.potentialValue = bInfo.potentialValue;
            result.budget = bInfo.budget;
        } else {
            result.budget = labeled.budget;
        }
    } else {
        const bInfo = extractBudgetInfo(working, totalPaxCount, false);
        if (bInfo.potentialValue) {
            result.potentialValue = bInfo.potentialValue;
            result.budget = bInfo.budget;
            if (bInfo.matchedSpan) working = working.replace(bInfo.matchedSpan, ' ');
        }
    }

    // 9. Home Location vs Destination
    if (labeled.location) {
        const cleanLoc = labeled.location.replace(/\s+/g, ' ').trim();
        if (cleanLoc && !/^\d/.test(cleanLoc)) {
            result.location = toTitleCase(cleanLoc);
        }
    } else {
        // Detect "from Pune to Bali & Singapore" or "Mumbai to Goa" (without mistaking date phrases!)
        const allOriginCities = Array.from(new Set([...INDIAN_ORIGIN_CITIES, ...knownDestinations])).sort((a, b) => b.length - a.length);
        const cityAlt = allOriginCities.map(escapeRegex).join('|');
        const hubAlt = INDIAN_ORIGIN_CITIES.filter(c => c.toLowerCase() !== 'goa').map(escapeRegex).join('|');
        const fromCityRe = new RegExp(`\\b(?:travell?ing\\s+from|departure\\s+from|pickup\\s+from|flying\\s+from|from)\\s+(${cityAlt})\\b`, 'i');
        const hubToDestRe = new RegExp(`\\b(${hubAlt})\\s+to\\s+(?=[A-Za-z])`, 'i');
        const fromMatch = working.match(fromCityRe) || working.match(hubToDestRe);
        if (fromMatch) {
            result.location = toTitleCase(fromMatch[1]);
            working = working.replace(fromMatch[0], ' ');
        }
    }

    if (labeled.destination) {
        let destClean = labeled.destination;
        if (durFromDest.matchedSpan) {
            destClean = destClean.replace(durFromDest.matchedSpan, ' ');
        }
        destClean = destClean.replace(/\b(?:package|tour|trip)\b/gi, ' ').replace(/\s{2,}/g, ' ').trim();
        if (destClean) {
            // Check if known destinations exist inside parenthesis like "Kashmir (Srinagar, Gulmarg, Pahalgam)"
            const innerCheck = extractFreeTextDestinations(destClean, knownDestinations, result.location?.toLowerCase());
            result.destination = innerCheck.destination && destClean.includes('(')
                ? innerCheck.destination
                : toTitleCase(destClean.replace(/^[,\s-]+|[,\s-]+$/g, ''));
        }
    } else {
        const freeDest = extractFreeTextDestinations(working, knownDestinations, result.location?.toLowerCase());
        if (freeDest.destination) {
            result.destination = freeDest.destination;
            working = freeDest.cleanedText;
        }
    }

    // 10. Name extraction (conservative: never fill greeting/portal noise as name)
    if (labeled.name && !/^[-n/a.\s]+$/i.test(labeled.name)) {
        result.name = toTitleCase(labeled.name);
    } else {
        const introMatch = working.match(/(?:i am|i'm|this is|my name is|myself)\s+([\p{L}][.\p{L}'-]+(?:\s+[\p{L}][.\p{L}'-]+){0,2})/iu);
        const sigMatch = working.match(/(?:regards|thanks|thank you|warm regards),?\s*\n?\s*([\p{L}][.\p{L}'-]+(?:\s+[\p{L}][.\p{L}'-]+){0,2})\s*$/iu);
        if (introMatch && looksLikePersonName(introMatch[1])) {
            result.name = toTitleCase(introMatch[1]);
        } else if (sigMatch && looksLikePersonName(sigMatch[1])) {
            result.name = toTitleCase(sigMatch[1]);
        } else if (chatSenderName && looksLikePersonName(chatSenderName)) {
            result.name = chatSenderName;
        } else {
            // Look at the first segment before punctuation/newline only
            const firstLine = working.split(/[\n,|•]+/)[0] || '';
            const tokens = firstLine
                .replace(/[^\p{L}\s.'-]/gu, ' ')
                .split(/\s+/)
                .filter(w => w.length >= 2);
            // Take leading contiguous non-noise words (max 3)
            const candidateTokens: string[] = [];
            for (const tok of tokens) {
                const lower = tok.toLowerCase().replace(/\./g, '');
                if (NON_NAME_WORDS.has(lower)) {
                    if (candidateTokens.length > 0) break;
                    continue;
                }
                candidateTokens.push(tok);
                if (candidateTokens.length === 3) break;
            }
            const candStr = candidateTokens.join(' ');
            if (candidateTokens.length >= 1 && looksLikePersonName(candStr)) {
                result.name = toTitleCase(candStr);
            }
        }
    }

    // 11. Rich Preferences / Notes
    result.preferences = extractRequirementNotes(rawText, labeled.notes, result.nights, dateParsed.travelWindowNote);
    result.filledFields = computeFilledFieldLabels(result);
    return result;
}

function cleanStr(val: any): string | undefined {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim();
    if (!trimmed || /^(null|undefined|n\/a|none|unknown|-)$/i.test(trimmed)) return undefined;
    return trimmed;
}

function verifyDigitsInSource(candidatePhone: string | undefined, rawText: string): string | undefined {
    const norm = normalizePhoneToken(candidatePhone || '', true);
    if (!norm) return undefined;
    const rawDigits = rawText.replace(/\D/g, '');
    const key10 = phoneDedupKey(norm);
    const key8 = key10.slice(-8);
    if (key10 && (rawDigits.includes(key10) || (key8.length === 8 && rawDigits.includes(key8)))) {
        return norm;
    }
    return undefined;
}

function sanitizeAndMergeAiResult(
    aiRaw: any,
    heuristic: ParsedWhatsAppLead,
    rawText: string
): ParsedWhatsAppLead {
    if (!aiRaw || typeof aiRaw !== 'object') {
        return heuristic;
    }

    const merged: ParsedWhatsAppLead = {
        filledFields: [],
        engine: 'ai',
    };

    // Name
    const aiName = cleanStr(aiRaw.name);
    if (aiName && looksLikePersonName(aiName)) {
        merged.name = toTitleCase(aiName);
    } else if (heuristic.name) {
        merged.name = heuristic.name;
    }

    // Email (verify against source text or keep heuristic)
    const aiEmailRaw = cleanStr(aiRaw.email)?.toLowerCase();
    const validEmailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (aiEmailRaw && validEmailRe.test(aiEmailRaw) && rawText.toLowerCase().includes(aiEmailRaw)) {
        merged.email = aiEmailRaw;
    } else {
        merged.email = heuristic.email;
    }

    // Phones (verify digits against rawText so AI cannot hallucinate numbers)
    const aiPhone = verifyDigitsInSource(cleanStr(aiRaw.phone), rawText);
    const aiAlt = verifyDigitsInSource(cleanStr(aiRaw.altPhone), rawText);
    const aiWa = verifyDigitsInSource(cleanStr(aiRaw.whatsapp), rawText);

    merged.phone = aiPhone || heuristic.phone;
    const usedPhoneKeys = new Set<string>([phoneDedupKey(merged.phone)].filter(Boolean));

    const resolvedWa = aiWa || heuristic.whatsapp;
    if (resolvedWa && merged.phone && phoneDedupKey(resolvedWa) !== phoneDedupKey(merged.phone)) {
        merged.whatsapp = resolvedWa;
        merged.isWhatsappSame = false;
        usedPhoneKeys.add(phoneDedupKey(resolvedWa));
    } else if (merged.phone) {
        merged.whatsapp = merged.phone;
        merged.isWhatsappSame = true;
    }

    const altCandidate = aiAlt || heuristic.altPhone;
    if (altCandidate && !usedPhoneKeys.has(phoneDedupKey(altCandidate))) {
        merged.altPhone = altCandidate;
    }

    // Addresses
    merged.residentialAddress = cleanStr(aiRaw.residentialAddress) || heuristic.residentialAddress;
    merged.officeAddress = cleanStr(aiRaw.officeAddress) || heuristic.officeAddress;

    // Destination & Home City
    merged.destination = cleanStr(aiRaw.destination) || heuristic.destination;
    merged.location = cleanStr(aiRaw.location) || heuristic.location;
    if (merged.destination && merged.location && merged.destination.toLowerCase() === merged.location.toLowerCase()) {
        merged.location = heuristic.location && heuristic.location.toLowerCase() !== merged.destination.toLowerCase()
            ? heuristic.location
            : undefined;
    }

    // Nights
    const aiNights = Number(aiRaw.nights);
    merged.nights = Number.isFinite(aiNights) && aiNights > 0 && aiNights <= 60
        ? Math.round(aiNights)
        : heuristic.nights;

    // Dates (strict YYYY-MM-DD validation)
    const aiStart = toPlainDateYMD(cleanStr(aiRaw.startDate));
    const aiEnd = toPlainDateYMD(cleanStr(aiRaw.endDate));
    merged.startDate = (aiStart && Number(aiStart.slice(0, 4)) >= 2024 ? aiStart : undefined) || heuristic.startDate;
    let candidateEnd = (aiEnd && Number(aiEnd.slice(0, 4)) >= 2024 ? aiEnd : undefined) || heuristic.endDate;
    if (merged.startDate && (!candidateEnd || candidateEnd < merged.startDate)) {
        candidateEnd = merged.nights ? addDaysToDateStr(merged.startDate, merged.nights) || undefined : undefined;
    }
    merged.endDate = candidateEnd;

    // Travelers / Pax
    const rawAdult = Number(aiRaw.paxAdult);
    const rawChild = Number(aiRaw.paxChild);
    const rawInfant = Number(aiRaw.paxInfant);
    if (Number.isFinite(rawAdult) && rawAdult >= 1 && rawAdult <= 500) {
        merged.paxAdult = Math.round(rawAdult);
        merged.paxChild = Number.isFinite(rawChild) && rawChild >= 0 && rawChild <= 500 ? Math.round(rawChild) : 0;
        merged.paxInfant = Number.isFinite(rawInfant) && rawInfant >= 0 && rawInfant <= 500 ? Math.round(rawInfant) : 0;
        merged.travelers = formatPaxString(merged.paxAdult, merged.paxChild, merged.paxInfant);
    } else if (heuristic.travelers) {
        merged.paxAdult = heuristic.paxAdult;
        merged.paxChild = heuristic.paxChild;
        merged.paxInfant = heuristic.paxInfant;
        merged.travelers = heuristic.travelers;
    }

    // Budget & Potential Value
    const aiVal = Number(aiRaw.potentialValue);
    if (Number.isFinite(aiVal) && aiVal >= 500 && aiVal <= 100_000_000) {
        merged.potentialValue = Math.round(aiVal);
    } else {
        merged.potentialValue = heuristic.potentialValue;
    }
    merged.budget = cleanStr(aiRaw.budget) || heuristic.budget || (
        merged.potentialValue ? `₹${merged.potentialValue.toLocaleString('en-IN')}` : undefined
    );

    // Type, Source, Priority
    const aiType = cleanStr(aiRaw.type);
    merged.type = VALID_TRIP_TYPES.find(t => t.toLowerCase() === aiType?.toLowerCase()) || heuristic.type || 'Tour';

    const aiSource = cleanStr(aiRaw.source);
    merged.source = aiSource || heuristic.source || 'WhatsApp';

    const aiPriority = cleanStr(aiRaw.priority);
    merged.priority = VALID_PRIORITIES.find(p => p.toLowerCase() === aiPriority?.toLowerCase()) || heuristic.priority || 'Medium';

    // Preferences / Notes
    merged.preferences = cleanStr(aiRaw.preferences) || heuristic.preferences;

    merged.filledFields = computeFilledFieldLabels(merged);
    return merged;
}

/**
 * AI-assisted inquiry parser backed by /api/ai/complete, validated and merged
 * against the deterministic parser so contacts/dates are never hallucinated and
 * offline/unconfigured AI degrades gracefully.
 */
export async function parseWhatsAppInquiryWithAI(
    rawText: string,
    options: AIWhatsAppParseOptions = {}
): Promise<ParsedWhatsAppLead> {
    const knownDestinations = options.knownDestinations || [];
    const heuristic = parseWhatsAppInquiry(rawText, knownDestinations);

    if (!rawText || !rawText.trim()) {
        return heuristic;
    }

    const today = todayDateStr();
    const destHint = knownDestinations.slice(0, 50).join(', ');
    const sourceHint = (options.knownSources && options.knownSources.length > 0)
        ? options.knownSources.slice(0, 20).join(', ')
        : 'WhatsApp, Portal, TravelTriangle, JustDial, Sulekha, TripCrafters, Website, Instagram, Facebook, Email, Referral';

    const prompt = `
Extract CRM lead fields from this raw WhatsApp or travel portal inquiry message.

CURRENT DATE (for resolving relative dates like "Dec 15", "next month", "tomorrow"): ${today}
KNOWN DESTINATIONS IN AGENCY CATALOG: ${destHint || 'Kashmir, Kerala, Goa, Himachal, Rajasthan, Bali, Dubai, Singapore, Thailand, Europe'}
COMMON LEAD SOURCES: ${sourceHint}

RAW MESSAGE:
"""
${rawText.trim().slice(0, 6000)}
"""

STRICT EXTRACTION RULES:
1. Ignore WhatsApp copy-paste message timestamps like "[09:34, 04/12/2026]" when computing travel dates — that is when the message was sent, NOT the trip date.
2. Distinguish Customer Home/Departure City ("location") from Travel Destination ("destination"). E.g., "from Pune to Bali & Singapore" => location: "Pune", destination: "Bali & Singapore".
3. Extract phone numbers accurately without altering digits. If a second number or separate WhatsApp number is given, map it to "altPhone" or "whatsapp" (with "isWhatsappSame": false).
4. Compute "startDate" and "endDate" strictly in YYYY-MM-DD format. If a start date and nights (e.g. 5N/6D) are given without an explicit end date, set endDate = startDate + nights days. If only a month (e.g. "Jan") is mentioned with no specific day, leave startDate/endDate null and put the month in "preferences".
5. Count travelers accurately ("2 couples" => paxAdult: 4; "me, wife and 2 kids" => paxAdult: 2, paxChild: 2).
6. For per-person or per-couple budgets (e.g. "25k per person" for 4 guests), compute total "potentialValue" (100000) and keep a clear "budget" string like "₹25,000/person (~₹1,00,000)". For ranges like "50k-80k", set "budget": "₹50,000 – ₹80,000" and "potentialValue": 65000.
7. Never invent missing names, emails, or phone numbers. Use null for any field not present in the message.
8. "type" must be one of: "Tour", "Hotel", "Car", "Bus", "Train", "Flight", "Custom Package".
9. "priority" must be one of: "High", "Medium", "Low".
10. Summarize duration, hotel category, meal plan (veg/Jain/MAP/CP), vehicle, flight requests, and special requests concisely in "preferences".

Return ONLY a valid JSON object matching this exact schema:
{
  "name": string | null,
  "phone": string | null,
  "altPhone": string | null,
  "whatsapp": string | null,
  "isWhatsappSame": boolean,
  "email": string | null,
  "residentialAddress": string | null,
  "officeAddress": string | null,
  "destination": string | null,
  "location": string | null,
  "paxAdult": number | null,
  "paxChild": number | null,
  "paxInfant": number | null,
  "startDate": string | null,
  "endDate": string | null,
  "nights": number | null,
  "budget": string | null,
  "potentialValue": number | null,
  "type": "Tour" | "Hotel" | "Car" | "Bus" | "Train" | "Flight" | "Custom Package",
  "source": string | null,
  "priority": "High" | "Medium" | "Low",
  "preferences": string | null
}
`;

    try {
        const res = await api.aiComplete(
            {
                prompt,
                systemPrompt: 'You are a high-precision travel CRM extraction engine. Output valid JSON only. Never fabricate phone numbers, emails, names, or exact dates.',
                jsonMode: true,
                temperature: 0.1,
                maxTokens: 900,
                timeoutMs: 12000,
                totalDeadlineMs: 18000,
            },
            options.signal ? { signal: options.signal } : undefined
        );

        if (options.signal?.aborted) {
            const abortErr = new Error('Extraction cancelled');
            abortErr.name = 'AbortError';
            throw abortErr;
        }

        const aiJson = robustParseJson(res.text);
        return sanitizeAndMergeAiResult(aiJson, heuristic, rawText);
    } catch (err: any) {
        if (err?.name === 'AbortError' || options.signal?.aborted) {
            throw err;
        }
        return {
            ...heuristic,
            engine: 'heuristic',
            aiError: err?.message || 'AI unavailable',
        };
    }
}
