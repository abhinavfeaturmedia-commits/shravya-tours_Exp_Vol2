import { Bike, Car, Hotel, Plane, Plus, Shield, StickyNote, UserCheck } from 'lucide-react';
import { ServiceType } from '../ItineraryContext';
import { DayLocationMapItem } from '../../../src/lib/gemini';

export interface ScheduledDayLocation extends DayLocationMapItem {
    locationId: string;
}

export const SERVICE_STYLE: Record<
    ServiceType | 'other',
    { accent: string; border: string; bg: string; badgeBg: string; badgeText: string; Icon: any }
> = {
    hotel:     { accent: 'bg-rose-500',    border: 'border-rose-200',    bg: 'bg-white',     badgeBg: 'bg-rose-100',    badgeText: 'text-rose-600',    Icon: Hotel },
    activity:  { accent: 'bg-orange-400',  border: 'border-orange-200',  bg: 'bg-white',     badgeBg: 'bg-orange-100',  badgeText: 'text-orange-600',  Icon: Bike },
    transport: { accent: 'bg-emerald-500', border: 'border-emerald-200', bg: 'bg-white',     badgeBg: 'bg-emerald-100', badgeText: 'text-emerald-600', Icon: Car },
    flight:    { accent: 'bg-blue-500',    border: 'border-blue-200',    bg: 'bg-white',     badgeBg: 'bg-blue-100',    badgeText: 'text-blue-600',    Icon: Plane },
    note:      { accent: 'bg-yellow-400',  border: 'border-yellow-200',  bg: 'bg-yellow-50', badgeBg: 'bg-yellow-100',  badgeText: 'text-yellow-700',  Icon: StickyNote },
    guide:     { accent: 'bg-purple-500',  border: 'border-purple-200',  bg: 'bg-white',     badgeBg: 'bg-purple-100',  badgeText: 'text-purple-600',  Icon: UserCheck },
    visa:      { accent: 'bg-teal-500',    border: 'border-teal-200',    bg: 'bg-white',     badgeBg: 'bg-teal-100',    badgeText: 'text-teal-600',    Icon: Shield },
    other:     { accent: 'bg-slate-400',   border: 'border-slate-200',   bg: 'bg-white',     badgeBg: 'bg-slate-100',   badgeText: 'text-slate-600',   Icon: Plus },
};

export const DAY_THEMES = [
    'Arrival & Vibe', 'Azure Horizons', 'Heritage & Flavors', 'Mountain Mystique',
    'Coastal Embrace', 'Cultural Dive', 'Leisure & Spa', 'Farewell Glow',
    'Island Hop', 'Sunset Voyage', 'Festival Spirit', 'Wilderness Call',
];

export const getVehicleRecommendation = (
    pax: number
): {
    category: string;
    description: string;
    minCapacity: number;
} => {
    if (pax <= 3) {
        return {
            category: 'Sedan / Hatchback (3-4 Seater)',
            description: 'Swift Dzire, Toyota Etios, or Honda Amaze (Ideal for 1-3 guests)',
            minCapacity: 4,
        };
    }
    if (pax <= 6) {
        return {
            category: 'Luxury SUV / MUV (6-7 Seater)',
            description: 'Toyota Innova Crysta / Ertiga / Scorpio (Comfortable seating & luggage for 4-6 guests)',
            minCapacity: 6,
        };
    }
    if (pax <= 12) {
        return {
            category: 'Force Tempo Traveller (12-14 Seater)',
            description: 'Force Tempo Traveller / Urbania (High roof, pushback seats, individual AC for 7-12 guests)',
            minCapacity: 12,
        };
    }
    if (pax <= 20) {
        return {
            category: 'Luxury Tempo Traveller / Mini Coach (17-20 Seater)',
            description: 'Spacious Mini Coach with large luggage boot (Ideal for 13-20 guests)',
            minCapacity: 17,
        };
    }
    return {
        category: 'Luxury Tourist Coach / Bus (27-45 Seater)',
        description: 'Full-size Air-Suspension Tourist Coach (Ideal for large group delegations)',
        minCapacity: 27,
    };
};

/**
 * Deterministic day-by-day location & transit schedule built once and shared
 * between Day columns, DayEditorModal, and ServiceSelector default city filter.
 */
export const buildDayLocationSchedule = (
    daysCount: number,
    destinations: Array<{ locationId: string; nights: number }>,
    fallbackLocationId: string,
    masterLocations: any[]
): ScheduledDayLocation[] => {
    const getLocationName = (locId: string) => {
        if (!locId) return 'Destination';
        const found = masterLocations?.find(
            l => String(l.id) === String(locId) || (l.name && l.name.toLowerCase() === String(locId).toLowerCase())
        );
        return found?.name || locId;
    };

    if (!destinations || destinations.length === 0) {
        const singleName = getLocationName(fallbackLocationId);
        return Array.from({ length: daysCount }, (_, i) => ({
            day: i + 1,
            locationId: fallbackLocationId || singleName,
            city: singleName,
            nightsInCity: Math.max(0, daysCount - 1),
            isTransitDay: false,
        }));
    }

    const schedule: ScheduledDayLocation[] = [];
    let currentDay = 1;

    for (let legIdx = 0; legIdx < destinations.length; legIdx++) {
        const leg = destinations[legIdx];
        const legCityName = getLocationName(leg.locationId);
        const prevLeg = legIdx > 0 ? destinations[legIdx - 1] : null;
        const prevCityName = prevLeg ? getLocationName(prevLeg.locationId) : null;
        const nights = Math.max(0, leg.nights ?? 0);

        if (nights === 0) {
            if (currentDay <= daysCount) {
                const isTransit = legIdx > 0 && prevCityName !== null && prevCityName !== legCityName;
                schedule.push({
                    day: currentDay,
                    locationId: leg.locationId,
                    city: legCityName,
                    nightsInCity: 0,
                    isTransitDay: isTransit,
                    transitFrom: isTransit ? prevCityName || undefined : undefined,
                    transitTo: isTransit ? legCityName : undefined,
                });
                currentDay++;
            }
            continue;
        }

        for (let nightIdx = 0; nightIdx < nights; nightIdx++) {
            if (currentDay > daysCount) break;
            const isTransit = legIdx > 0 && nightIdx === 0 && prevCityName !== null && prevCityName !== legCityName;
            schedule.push({
                day: currentDay,
                locationId: leg.locationId,
                city: legCityName,
                nightsInCity: nights,
                isTransitDay: isTransit,
                transitFrom: isTransit ? prevCityName || undefined : undefined,
                transitTo: isTransit ? legCityName : undefined,
            });
            currentDay++;
        }
    }

    while (currentDay <= daysCount) {
        const lastLeg = destinations[destinations.length - 1];
        const lastCityName = getLocationName(lastLeg.locationId);
        schedule.push({
            day: currentDay,
            locationId: lastLeg.locationId,
            city: lastCityName,
            nightsInCity: 0,
            isTransitDay: false,
        });
        currentDay++;
    }

    return schedule;
};
