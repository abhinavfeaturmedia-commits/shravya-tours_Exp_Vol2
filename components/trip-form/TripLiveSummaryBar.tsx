import React from 'react';
import { BedDouble, Car, Clock, MapPin, Sparkles, Users, Utensils } from 'lucide-react';

interface TripLiveSummaryBarProps {
    destination: string;
    tripDuration: { nights: number; days: number } | null;
    paxAdult: number;
    paxChild: number;
    paxInfant: number;
    roomsCount: number;
    hotelPreference: string;
    vehiclePreference: string;
    foodPreference: string;
    tripOccasion: string;
    completionPercent: number;
}

export const TripLiveSummaryBar: React.FC<TripLiveSummaryBarProps> = ({
    destination,
    tripDuration,
    paxAdult,
    paxChild,
    paxInfant,
    roomsCount,
    hotelPreference,
    vehiclePreference,
    foodPreference,
    tripOccasion,
    completionPercent,
}) => {
    const totalPax = paxAdult + paxChild + paxInfant;
    const shortVehicle = vehiclePreference.split('(')[0].trim() || vehiclePreference;

    return (
        <aside
            aria-label="Live Trip Snapshot"
            className="mb-5 rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-amber-200/80 dark:border-slate-800 p-3 sm:p-4 shadow-xs"
        >
            <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-1.5 min-w-0">
                    <Sparkles size={14} className="text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 truncate">
                        Your Live Trip Card
                    </span>
                    {tripOccasion && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 truncate">
                            {tripOccasion}
                        </span>
                    )}
                </div>
                <span className="text-[11px] font-black text-emerald-700 dark:text-emerald-400 shrink-0">
                    {completionPercent}% ready
                </span>
            </div>

            <div className="trip-step-scroller flex pb-0.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-200">
                    <MapPin size={12} className="text-amber-600 shrink-0" aria-hidden="true" />
                    <span>{destination.trim() || 'Destination TBD'}</span>
                </span>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-200">
                    <Clock size={12} className="text-amber-600 shrink-0" aria-hidden="true" />
                    <span>{tripDuration ? `${tripDuration.nights}N / ${tripDuration.days}D` : 'Flexible Dates'}</span>
                </span>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-200">
                    <Users size={12} className="text-amber-600 shrink-0" aria-hidden="true" />
                    <span>
                        {totalPax} {totalPax === 1 ? 'Guest' : 'Guests'} · {roomsCount} {roomsCount === 1 ? 'Room' : 'Rooms'}
                    </span>
                </span>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-200">
                    <BedDouble size={12} className="text-amber-600 shrink-0" aria-hidden="true" />
                    <span>{hotelPreference}</span>
                </span>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-200">
                    <Car size={12} className="text-amber-600 shrink-0" aria-hidden="true" />
                    <span>{shortVehicle}</span>
                </span>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-200">
                    <Utensils size={12} className="text-amber-600 shrink-0" aria-hidden="true" />
                    <span>{foodPreference}</span>
                </span>
            </div>
        </aside>
    );
};
