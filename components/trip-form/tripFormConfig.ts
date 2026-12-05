import {
    Accessibility,
    Baby,
    BedDouble,
    Briefcase,
    CheckSquare,
    Compass,
    Eye,
    Heart,
    Mountain,
    Sparkles,
    Sun,
    Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface PassengerItem {
    name: string;
    dob_or_age: string;
    gender: string;
    aadhar_no: string;
    aadhar_later?: boolean;
    mobile: string;
    relation: string;
}

export interface TripVibeOption {
    id: string;
    label: string;
    emoji: string;
    desc: string;
    suggestedPace?: string;
    suggestedTag?: string;
    suggestedFood?: string;
    icon: LucideIcon;
}

export const TRIP_VIBES: TripVibeOption[] = [
    {
        id: 'Pilgrimage / Darshan',
        label: 'Pilgrimage',
        emoji: '🛕',
        desc: 'Temples, darshan & peaceful stays',
        suggestedTag: 'Early Morning Darshan Assistance',
        suggestedFood: 'Vegetarian',
        icon: Sun,
    },
    {
        id: 'Family Vacation',
        label: 'Family Holiday',
        emoji: '👨‍👩‍👧‍👦',
        desc: 'Comfort-first for all age groups',
        suggestedPace: 'Moderate',
        icon: Users,
    },
    {
        id: 'Honeymoon / Anniversary',
        label: 'Honeymoon / Celebration',
        emoji: '💑',
        desc: 'Romantic rooms & special surprises',
        suggestedTag: 'Honeymoon Room Setup',
        suggestedPace: 'Leisure',
        icon: Heart,
    },
    {
        id: 'Senior-Citizen Friendly',
        label: 'Senior Friendly',
        emoji: '🌿',
        desc: 'Relaxed pace & easy hotel access',
        suggestedTag: 'Senior Citizen Ground Floor Room',
        suggestedPace: 'Leisure',
        icon: BedDouble,
    },
    {
        id: 'Friends / Adventure',
        label: 'Adventure & Fun',
        emoji: '🏔️',
        desc: 'Scenic drives, treks & sightseeing',
        suggestedPace: 'Fast',
        icon: Mountain,
    },
    {
        id: 'Corporate / Group Retreat',
        label: 'Group / Corporate',
        emoji: '💼',
        desc: 'Team trips, outings & seamless fleet',
        suggestedPace: 'Moderate',
        icon: Briefcase,
    },
];

export const POPULAR_DESTINATIONS = [
    'Varanasi, Ayodhya & Prayagraj',
    'Kerala Backwaters',
    'Himachal & Manali',
    'Rajasthan Royal Circuit',
    'Goa Beach Holiday',
    'Char Dham / Uttarakhand',
];

export const ROOM_TYPES = [
    { id: 'Double Bed', label: 'King / Double Bed', desc: 'Ideal for couples & families' },
    { id: 'Twin Beds', label: 'Twin Separate Beds', desc: '2 separate beds in one room' },
    { id: 'Triple / Extra Mattress', label: 'Room + Extra Bed', desc: 'Fits 3 guests comfortably' },
    { id: 'Interconnecting / Family Suite', label: 'Family Adjacent', desc: 'Side-by-side or connected rooms' },
];

export const TRAVEL_MODES = [
    { id: 'Shrawello to recommend best route', label: 'Suggest Best Route' },
    { id: 'Flight', label: 'By Flight' },
    { id: 'Train', label: 'By Train' },
    { id: 'Own Vehicle / Direct Reach', label: 'Direct / Own Travel' },
];

export const HOTEL_OPTIONS = [
    { id: '3 Star', label: '3★ Standard', desc: 'Clean, comfortable, prime location' },
    { id: '4 Star', label: '4★ Deluxe', desc: 'Premium amenities & fine dining' },
    { id: '5 Star', label: '5★ Luxury', desc: 'Top luxury resorts & 5★ hospitality' },
    { id: 'Resort / Heritage', label: 'Heritage / Resort', desc: 'Palaces, havelis & boutique stays' },
];

export const VEHICLE_OPTIONS = [
    { id: 'Sedan (Dzire / Etios)', label: 'Sedan', sub: '1-4 Pax', desc: 'Compact & economical', minPax: 1, maxPax: 4 },
    { id: 'SUV (Innova / Ertiga)', label: 'SUV (Innova / Ertiga)', sub: '4-6 Pax', desc: 'Spacious & comfortable', minPax: 4, maxPax: 7 },
    { id: 'Force Urbania (10/13/17)', label: 'Force Urbania', sub: '8-15 Pax', desc: 'Executive luxury van', minPax: 8, maxPax: 15 },
    { id: 'Tempo Traveller (12/17/20)', label: 'Tempo Traveller', sub: '10-20 Pax', desc: 'Group & family touring', minPax: 10, maxPax: 21 },
    { id: 'Luxury Coach Bus', label: 'Luxury Coach Bus', sub: '22+ Pax', desc: 'Large group expeditions', minPax: 22, maxPax: 100 },
    { id: 'Shrawello to Recommend', label: 'Agency Choice', sub: 'Optimal', desc: 'Best fit for party & route', minPax: 0, maxPax: 0 },
];

export const QUICK_TAGS: Array<{ label: string; icon: LucideIcon }> = [
    { label: 'Early Morning Darshan Assistance', icon: Sun },
    { label: 'Senior Citizen Ground Floor Room', icon: BedDouble },
    { label: 'Wheelchair Assistance', icon: Accessibility },
    { label: 'Honeymoon Room Setup', icon: Heart },
    { label: 'Anniversary / Birthday Cake', icon: Sparkles },
    { label: 'Infant Car Seat', icon: Baby },
    { label: 'Non-Smoking Room', icon: CheckSquare },
    { label: 'Scenic View Room (Valley / Pool)', icon: Eye },
];

export const STEPS_NAV = [
    { num: 1, shortLabel: 'Info', label: 'Personal Info', sub: 'Contact & vibe' },
    { num: 2, shortLabel: 'Dates', label: 'Dates & Guests', sub: 'Where & when' },
    { num: 3, shortLabel: 'Stay', label: 'Preferences', sub: 'Hotels & cab' },
    { num: 4, shortLabel: 'Guests', label: 'Co-Travelers', sub: 'Passenger roster' },
    { num: 5, shortLabel: 'Review', label: 'Review & Submit', sub: 'Perks & save' },
];

export function normalizeIsoDate(val: unknown): string {
    if (!val) return '';
    const s = String(val).trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const d = String(parsed.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    return '';
}

export function formatAadhaarNumber(input: string): string {
    const digits = input.replace(/\D/g, '').slice(0, 12);
    return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

export function getRecommendedVehicleId(totalPax: number): string {
    if (totalPax <= 3) return 'Sedan (Dzire / Etios)';
    if (totalPax <= 7) return 'SUV (Innova / Ertiga)';
    if (totalPax <= 15) return 'Force Urbania (10/13/17)';
    if (totalPax <= 21) return 'Tempo Traveller (12/17/20)';
    return 'Luxury Coach Bus';
}

export function parseSelectedTagsFromRequirements(text: string): string[] {
    if (!text) return [];
    const lower = text.toLowerCase();
    return QUICK_TAGS.map(t => t.label).filter(lbl => lower.includes(lbl.toLowerCase()));
}

export function toggleTagInRequirements(currentText: string, tag: string, nextTags: string[]): string {
    const cleanedLines = currentText
        .split('\n')
        .map(line => line.trim())
        .filter(line => {
            if (!line) return false;
            if (line.startsWith('Preferences:')) return false;
            // Also avoid keeping an orphan single-line tag list equal to old tag alone
            if (line === tag && !nextTags.includes(tag)) return false;
            return true;
        });

    if (nextTags.length > 0) {
        cleanedLines.push(`Preferences: ${nextTags.join(', ')}`);
    }
    return cleanedLines.join('\n').trim();
}

export function formatCouponBenefit(coupon: any): string {
    if (!coupon) return '';
    const val = Number(coupon.discount_value || 0);
    const isPct = String(coupon.discount_type || '').toLowerCase() === 'percentage';
    return isPct ? `${val}% OFF` : `₹${val.toLocaleString('en-IN')} Value`;
}

export function buildTripWhatsappSummary(params: {
    customerName: string;
    destination: string;
    startDate: string;
    endDate: string;
    paxAdult: number;
    paxChild: number;
    paxInfant: number;
    roomsCount: number;
    roomTypePreference: string;
    hotelPreference: string;
    vehiclePreference: string;
    mealPlanPreference: string;
    foodPreference: string;
    tripOccasion: string;
    shareUrl: string;
}): string {
    const lines = [
        `*SHRAWELLO TRAVEL HUB — OUR TRIP PLAN*`,
        `Traveler: ${params.customerName || 'Guest'}`,
        params.tripOccasion ? `Trip Vibe: ${params.tripOccasion}` : null,
        `Destination: ${params.destination || 'Customized Tour'}`,
        `Dates: ${params.startDate || 'Flexible'}${params.endDate ? ` to ${params.endDate}` : ''}`,
        `Guests: ${params.paxAdult} Adult(s)${params.paxChild ? `, ${params.paxChild} Child(ren)` : ''}${params.paxInfant ? `, ${params.paxInfant} Infant(s)` : ''}`,
        `Stay: ${params.hotelPreference} • ${params.roomsCount} Room(s) (${params.roomTypePreference})`,
        `Cab: ${params.vehiclePreference}`,
        `Meals: ${params.foodPreference} (${params.mealPlanPreference})`,
        ``,
        `Need to fix or update anything? View or edit using this same link:`,
        params.shareUrl,
    ].filter(Boolean);
    return lines.join('\n');
}
