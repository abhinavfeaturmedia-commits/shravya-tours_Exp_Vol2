import { addDaysToDateStr, todayDateStr } from './tourReadiness';
import { formatPaxString } from './paxUtils';
import { normalisePhoneLast10 } from './phoneUtils';

export interface ParsedWhatsAppLead {
    name?: string;
    phone?: string;
    email?: string;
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
    preferences?: string;
    filledFields: string[];
}

const POPULAR_DESTINATIONS = [
    'Mahabaleshwar', 'Panchgani', 'Lonavala', 'Khandala', 'Alibaug', 'Matheran', 'Nashik', 'Shirdi',
    'Andaman & Nicobar', 'Andaman', 'Port Blair', 'Havelock',
    'Kashmir', 'Srinagar', 'Gulmarg', 'Pahalgam', 'Sonmarg',
    'Leh Ladakh', 'Ladakh', 'Leh', 'Nubra',
    'Himachal', 'Shimla', 'Manali', 'Kullu', 'Dharamshala', 'McLeodGanj', 'Dalhousie', 'Spiti', 'Kasol',
    'Uttarakhand', 'Nainital', 'Mussoorie', 'Rishikesh', 'Haridwar', 'Jim Corbett', 'Corbett', 'Auli', 'Kedarnath', 'Badrinath', 'Char Dham', 'Chardham',
    'Kerala', 'Munnar', 'Alleppey', 'Thekkady', 'Kochi', 'Kovalam', 'Wayanad',
    'Rajasthan', 'Jaipur', 'Udaipur', 'Jodhpur', 'Jaisalmer', 'Mount Abu', 'Pushkar',
    'Goa', 'North Goa', 'South Goa',
    'Karnataka', 'Coorg', 'Mysore', 'Ooty', 'Kodaikanal', 'Kanyakumari', 'Munnar', 'Hampi', 'Gokarna', 'Chikmagalur',
    'Sikkim', 'Gangtok', 'Darjeeling', 'Kalimpong', 'Meghalaya', 'Shillong', 'Cherrapunji', 'Kaziranga', 'Arunachal', 'Tawang',
    'Varanasi', 'Ayodhya', 'Prayagraj', 'Tirupati', 'Rameswaram', 'Madurai', 'Dwarka', 'Somnath', 'Statue of Unity',
    'Lakshadweep', 'Diu', 'Pondicherry', 'Puducherry',
    'Dubai', 'Abu Dhabi', 'Bali', 'Indonesia', 'Thailand', 'Bangkok', 'Phuket', 'Krabi', 'Pattaya',
    'Singapore', 'Malaysia', 'Kuala Lumpur', 'Vietnam', 'Hanoi', 'Da Nang', 'Phu Quoc',
    'Maldives', 'Sri Lanka', 'Nepal', 'Kathmandu', 'Pokhara', 'Bhutan', 'Thimphu', 'Paro',
    'Europe', 'Switzerland', 'Paris', 'Italy', 'London', 'Turkey', 'Georgia', 'Baku', 'Azerbaijan', 'Mauritius', 'Japan', 'Kyoto', 'Tokyo'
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

function toTitleCase(input: string): string {
    return input
        .trim()
        .split(/\s+/)
        .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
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

function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Pure client-side parser for messy WhatsApp or portal inquiry snippets.
 * Example input: "Rahul Verma 9822012345 Kerala 5N/6D 4 adults Dec 15 budget 80k"
 */
export function parseWhatsAppInquiry(
    rawText: string,
    knownDestinations: string[] = []
): ParsedWhatsAppLead {
    const filledFields: string[] = [];
    if (!rawText || !rawText.trim()) {
        return { filledFields };
    }

    let working = rawText.replace(/\r\n/g, '\n').trim();
    const result: ParsedWhatsAppLead = { filledFields };

    // 1. Check labeled lines first (e.g. "Name: Rahul Verma", "Destination: Goa")
    const extractLabeled = (labelPattern: string): string | null => {
        const re = new RegExp(`(?:^|\\n)\\s*(?:${labelPattern})\\s*[:\\-=]\\s*([^\\n]+)`, 'i');
        const m = working.match(re);
        if (!m) return null;
        working = working.replace(m[0], '\n');
        return m[1].trim();
    };

    const labeledName = extractLabeled('name|client(?:\\s+name)?|customer(?:\\s+name)?|guest');
    const labeledPhone = extractLabeled('phone|mobile|mob|contact(?:\\s*no\\.?)?|whatsapp|wa|ph|call');
    const labeledEmail = extractLabeled('email|e-mail|mail');
    const labeledDest = extractLabeled('destination|dest|place|package|tour|trip(?:\\s*to)?');
    const labeledFrom = extractLabeled('from|pickup|city|home\\s*location|departure\\s*city');
    const labeledPax = extractLabeled('pax|travelers|travellers|guests|members|persons|people');
    const labeledBudget = extractLabeled('budget|est(?:imated)?\\s*budget|price\\s*range');
    const labeledDates = extractLabeled('dates?|travel\\s*dates?|start(?:\\s*date)?|check\\s*in');
    const labeledNotes = extractLabeled('notes?|preferences?|pref|requirements?|special\\s*requests?');

    // 2. Email
    const emailSource = labeledEmail || working;
    const emailMatch = emailSource.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (emailMatch) {
        result.email = emailMatch[0].toLowerCase();
        working = working.replace(emailMatch[0], ' ');
        filledFields.push('Email');
    }

    // 3. Phone (prioritize labeled phone, else find 10-digit mobile anywhere)
    const phoneRegex = /(?:\+?91[\s.-]?|0)?([6-9]\d{4}[\s.-]?\d{5})\b|(?:\+\d{1,3}[\s.-]?)?\b(\d{10,12})\b/;
    const phoneSource = labeledPhone || working;
    const phoneMatch = phoneSource.match(phoneRegex);
    if (phoneMatch) {
        const rawDigits = normalisePhoneLast10(phoneMatch[0]);
        if (rawDigits.length >= 10) {
            result.phone = rawDigits.slice(-10);
            if (!labeledPhone) {
                working = working.replace(phoneMatch[0], ' ');
            }
            filledFields.push('Phone');
        }
    }

    // 4. Duration (e.g., 5N/6D, 5N 6D, 5 nights)
    const durationMatch = working.match(/\b(\d{1,2})\s*(?:n|nights?)(?:\s*[/\-&, ]\s*(\d{1,2})\s*(?:d|days?))?\b/i);
    if (durationMatch) {
        const nights = parseInt(durationMatch[1], 10);
        if (nights > 0 && nights <= 60) {
            result.nights = nights;
            working = working.replace(durationMatch[0], ' ');
        }
    }

    // 5. Dates (from labeledDates or general text)
    const dateSearchText = labeledDates ? `${labeledDates} ${working}` : working;
    const foundDates: string[] = [];

    const consumeDateMatch = (full: string, iso: string | null) => {
        if (!iso) return;
        if (!foundDates.includes(iso)) foundDates.push(iso);
        working = working.replace(full, ' ');
    };

    // 5a. ISO YYYY-MM-DD
    for (const m of dateSearchText.matchAll(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/g)) {
        consumeDateMatch(m[0], buildSmartDate(Number(m[1]), Number(m[2]), Number(m[3])));
    }
    // 5b. DD/MM/YYYY or DD-MM-YY
    for (const m of dateSearchText.matchAll(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/g)) {
        consumeDateMatch(m[0], buildSmartDate(Number(m[3]), Number(m[2]), Number(m[1])));
    }
    // 5c. "15 Dec", "15th Dec 2026"
    const monthNamesPattern = Object.keys(MONTHS).join('|');
    const dmyTextRe = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNamesPattern})(?:[,\\s]+(20\\d{2}|\\d{2}))?\\b`, 'gi');
    for (const m of dateSearchText.matchAll(dmyTextRe)) {
        const month = MONTHS[m[2].toLowerCase()];
        const yr = m[3] ? Number(m[3]) : undefined;
        consumeDateMatch(m[0], buildSmartDate(yr, month, Number(m[1])));
    }
    // 5d. "Dec 15", "Dec 15, 2026"
    const mdyTextRe = new RegExp(`\\b(${monthNamesPattern})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:[,\\s]+(20\\d{2}|\\d{2}))?\\b`, 'gi');
    for (const m of dateSearchText.matchAll(mdyTextRe)) {
        const month = MONTHS[m[1].toLowerCase()];
        const yr = m[3] ? Number(m[3]) : undefined;
        consumeDateMatch(m[0], buildSmartDate(yr, month, Number(m[2])));
    }

    if (foundDates.length > 0) {
        foundDates.sort();
        result.startDate = foundDates[0];
        if (foundDates.length > 1) {
            result.endDate = foundDates[foundDates.length - 1];
        } else if (result.nights) {
            result.endDate = addDaysToDateStr(result.startDate, result.nights) || undefined;
        }
        filledFields.push('Dates');
    }

    // 6. Travelers / Pax
    const paxSource = labeledPax || working;
    let adults = 0;
    let children = 0;
    let infants = 0;
    let matchedPax = false;

    const adultMatch = paxSource.match(/(\d{1,2})\s*(?:adults?|ad\b|a\b)/i);
    const childMatch = paxSource.match(/(\d{1,2})\s*(?:children|child|kids?|ch\b|c\b)/i);
    const infantMatch = paxSource.match(/(\d{1,2})\s*(?:infants?|inf\b|babies|baby)/i);
    if (adultMatch || childMatch || infantMatch) {
        adults = adultMatch ? parseInt(adultMatch[1], 10) : 2;
        children = childMatch ? parseInt(childMatch[1], 10) : 0;
        infants = infantMatch ? parseInt(infantMatch[1], 10) : 0;
        matchedPax = true;
        if (adultMatch) working = working.replace(adultMatch[0], ' ');
        if (childMatch) working = working.replace(childMatch[0], ' ');
        if (infantMatch) working = working.replace(infantMatch[0], ' ');
    } else {
        const plusMatch = paxSource.match(/\b(\d{1,2})\s*\+\s*(\d{1,2})\b/);
        const genericPaxMatch = paxSource.match(/(\d{1,2})\s*(?:pax|persons?|people|members?|guests?|travelers?|travellers?)/i);
        if (plusMatch) {
            adults = parseInt(plusMatch[1], 10);
            children = parseInt(plusMatch[2], 10);
            matchedPax = true;
            working = working.replace(plusMatch[0], ' ');
        } else if (genericPaxMatch) {
            adults = parseInt(genericPaxMatch[1], 10);
            matchedPax = true;
            working = working.replace(genericPaxMatch[0], ' ');
        } else if (/\b(?:couple|honeymoon)\b/i.test(paxSource)) {
            adults = 2;
            matchedPax = true;
            working = working.replace(/\b(?:couple|honeymoon)\b/gi, ' ');
        } else if (/\bsolo\b/i.test(paxSource)) {
            adults = 1;
            matchedPax = true;
            working = working.replace(/\bsolo\b/gi, ' ');
        } else if (labeledPax && /^\d{1,2}$/.test(labeledPax.trim())) {
            adults = parseInt(labeledPax.trim(), 10);
            matchedPax = true;
        }
    }

    if (matchedPax && adults >= 1) {
        result.paxAdult = adults;
        result.paxChild = children;
        result.paxInfant = infants;
        result.travelers = formatPaxString(adults, children, infants);
        filledFields.push('Travelers');
    }

    // 7. Budget / Estimated Value
    const parseBudgetAmount = (src: string): { value: number; rawMatch: string } | null => {
        const kOrLMatch = src.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(k|l|lac|lacs|lakh|lakhs)\b/i);
        if (kOrLMatch) {
            const num = parseFloat(kOrLMatch[1]);
            const unit = kOrLMatch[2].toLowerCase();
            const multiplier = unit === 'k' ? 1000 : 100000;
            return { value: Math.round(num * multiplier), rawMatch: kOrLMatch[0] };
        }
        const explicitCurrency = src.match(/(?:₹|rs\.?|inr|budget(?:\s*(?:is|around|approx))?)\s*[:\-]?\s*([\d,]{4,9})\b/i);
        if (explicitCurrency) {
            const val = parseInt(explicitCurrency[1].replace(/,/g, ''), 10);
            if (val >= 1000 && val <= 50_000_000) {
                return { value: val, rawMatch: explicitCurrency[0] };
            }
        }
        return null;
    };

    const parsedBudget = parseBudgetAmount(labeledBudget || working);
    if (parsedBudget && parsedBudget.value > 0) {
        result.potentialValue = parsedBudget.value;
        result.budget = `₹${parsedBudget.value.toLocaleString('en-IN')}`;
        if (!labeledBudget) {
            working = working.replace(parsedBudget.rawMatch, ' ');
        }
        filledFields.push('Budget');
    } else if (labeledBudget) {
        result.budget = labeledBudget;
        filledFields.push('Budget');
    }

    // 8. Destination & Home Location
    if (labeledDest) {
        result.destination = toTitleCase(labeledDest);
        filledFields.push('Destination');
    } else {
        const candidateDestinations = Array.from(
            new Set([
                ...knownDestinations.filter(Boolean).map(d => d.trim()),
                ...POPULAR_DESTINATIONS,
            ])
        ).sort((a, b) => b.length - a.length);

        for (const dest of candidateDestinations) {
            if (dest.length < 3) continue;
            const destRe = new RegExp(`\\b${escapeRegex(dest)}\\b`, 'i');
            const m = working.match(destRe);
            if (m) {
                result.destination = dest;
                working = working.replace(m[0], ' ');
                filledFields.push('Destination');
                break;
            }
        }
    }

    if (labeledFrom) {
        result.location = toTitleCase(labeledFrom);
        filledFields.push('Home City');
    }

    // 9. Name extraction (from labeledName, or clean leftover words)
    if (labeledName) {
        result.name = toTitleCase(labeledName);
        filledFields.push('Name');
    } else {
        const noiseWords = new Set([
            'hi', 'hello', 'hey', 'sir', 'madam', 'maam', 'please', 'pls', 'plz',
            'need', 'want', 'looking', 'for', 'trip', 'tour', 'package', 'packages',
            'holiday', 'vacation', 'travel', 'quote', 'quotation', 'price', 'cost',
            'budget', 'approx', 'around', 'from', 'to', 'on', 'in', 'with', 'and',
            'call', 'whatsapp', 'wa', 'contact', 'mobile', 'phone', 'name', 'pax',
            'inquiry', 'enquiry', 'lead', 'details', 'send', 'share', 'days', 'nights',
            'couple', 'honeymoon', 'solo', 'family', 'friends', 'group'
        ]);

        // Inspect candidate chunks separated by newlines/commas/pipes/dashes first
        const cleanedTokens = working
            .replace(/[^\p{L}\s]/gu, ' ')
            .split(/\s+/)
            .filter(w => w.length >= 2 && !noiseWords.has(w.toLowerCase()));

        if (cleanedTokens.length >= 1 && cleanedTokens.length <= 4) {
            result.name = toTitleCase(cleanedTokens.join(' '));
            filledFields.push('Name');
        } else if (cleanedTokens.length > 4) {
            // Take first 2 tokens (most common "First Last ..." ordering in WhatsApp intros)
            result.name = toTitleCase(cleanedTokens.slice(0, 2).join(' '));
            filledFields.push('Name');
        }
    }

    if (labeledNotes) {
        result.preferences = labeledNotes;
        filledFields.push('Notes');
    } else if (result.nights) {
        result.preferences = `Duration: ${result.nights}N/${result.nights + 1}D`;
    }

    return result;
}
