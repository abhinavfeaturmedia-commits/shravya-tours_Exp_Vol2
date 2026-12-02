import React, { useId, useRef } from 'react';
import { Compass, Globe, MapPin, Moon, Plus, Sun, X } from 'lucide-react';
import { useItinerary } from '../ItineraryContext';
import { MasterLocation } from '../../../types';
import { confirmAction } from '../../ui/ConfirmDialog';
import { LocationCombobox } from './TripDetailsShared';
import { toast } from 'sonner';

interface RouteLegsCardProps {
    masterLocations: MasterLocation[];
    onQuickAddLocation: (name: string) => Promise<string | null>;
    onOpenQuickAddModal: () => void;
}

export const RouteLegsCard: React.FC<RouteLegsCardProps> = ({
    masterLocations,
    onQuickAddLocation,
    onOpenQuickAddModal,
}) => {
    const { tripDetails, updateTripDetails, items, addDay, removeDay } = useItinerary();
    const prevMultiDayNightsRef = useRef<number[] | null>(null);
    const titleInputId = useId();

    const applyTotalNights = async (newDests: NonNullable<typeof tripDetails.destinations>, updatesExtra: Record<string, any> = {}) => {
        const totalNights = newDests.reduce((acc, d) => acc + (d.nights || 0), 0);
        const nextDays = totalNights === 0 ? 1 : totalNights + 1;
        const currentDays = tripDetails.days || 1;

        if (nextDays < currentDays) {
            const orphanedItems = items.filter(i => i.day > nextDays);
            if (orphanedItems.length > 0) {
                const ok = await confirmAction({
                    title: 'Shorten Itinerary Duration?',
                    message: `Reducing nights moves trip duration to ${nextDays} day(s). ${orphanedItems.length} item(s) currently planned on Day ${nextDays + 1}–${currentDays} will become orphaned unless moved. Continue?`,
                    confirmLabel: 'Reduce Duration',
                    tone: 'warning',
                });
                if (!ok) return;
            }
        }

        updateTripDetails({
            destinations: newDests,
            nights: totalNights,
            days: nextDays,
            ...updatesExtra,
        });
    };

    return (
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-xs space-y-5">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3.5">
                <div className="flex items-center gap-2.5">
                    <div className="size-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200/60">
                        <Compass size={17} />
                    </div>
                    <div>
                        <h3 className="text-sm font-black text-stone-900">Trip Identity &amp; Route</h3>
                        <p className="text-[11px] text-stone-400">Name your tour package and define destination stays.</p>
                    </div>
                </div>
            </div>

            {/* Title Input */}
            <div className="space-y-1.5">
                <label htmlFor={titleInputId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
                    <Globe size={12} className="text-amber-500" /> Itinerary Title *
                </label>
                <input
                    id={titleInputId}
                    type="text"
                    placeholder="e.g. Sikkim Himalayan Discovery - Gangtok & Pelling"
                    value={tripDetails.title}
                    onChange={e => updateTripDetails({ title: e.target.value })}
                    className="w-full bg-stone-50/70 border border-stone-200 rounded-xl px-3.5 py-2.5 font-bold text-sm text-stone-900 focus:bg-white focus:ring-2 focus:ring-amber-400 focus:border-transparent outline-none transition-all placeholder:font-normal placeholder:text-stone-400"
                />
            </div>

            {/* Tour Type Selector */}
            <div className="space-y-1.5 pt-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                    Tour Duration Type
                </span>
                <div className="flex items-center gap-2 p-1 bg-stone-100/90 rounded-xl border border-stone-200/80">
                    <button
                        type="button"
                        onClick={async () => {
                            const currentDests = tripDetails.destinations && tripDetails.destinations.length > 0
                                ? tripDetails.destinations
                                : [{ locationId: tripDetails.destination || '', nights: 0, order: 0 }];
                            const currentSum = currentDests.reduce((acc, d) => acc + (Number(d.nights) || 0), 0);
                            if (currentSum > 0) {
                                prevMultiDayNightsRef.current = currentDests.map(d => Number(d.nights) || 0);
                            }
                            const updatedDests = currentDests.map(d => ({ ...d, nights: 0 }));
                            await applyTotalNights(updatedDests);
                        }}
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-center gap-1.5 ${
                            tripDetails.nights === 0
                                ? 'bg-amber-500 text-white shadow-xs'
                                : 'text-stone-600 hover:text-stone-900 hover:bg-white/60'
                        }`}
                    >
                        <Sun size={13} className={tripDetails.nights === 0 ? 'text-amber-100' : 'text-amber-500'} />
                        <span>1-Day Excursion (0 Nights)</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            const currentDests = tripDetails.destinations && tripDetails.destinations.length > 0
                                ? tripDetails.destinations
                                : [{ locationId: tripDetails.destination || '', nights: 1, order: 0 }];
                            const savedNights = prevMultiDayNightsRef.current;
                            const canRestore = Boolean(
                                savedNights &&
                                savedNights.length === currentDests.length &&
                                savedNights.reduce((a, b) => a + b, 0) > 0
                            );
                            const updatedDests = currentDests.map((d, i) => ({
                                ...d,
                                nights: canRestore
                                    ? Math.max(0, savedNights![i])
                                    : (i === 0 && d.nights === 0 ? 1 : Math.max(1, d.nights || 1)),
                            }));
                            const totalNights = updatedDests.reduce((acc, d) => acc + (d.nights || 0), 0) || 1;
                            updateTripDetails({
                                destinations: updatedDests,
                                nights: totalNights,
                                days: totalNights + 1,
                            });
                        }}
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-center gap-1.5 ${
                            tripDetails.nights > 0
                                ? 'bg-stone-900 text-white shadow-xs'
                                : 'text-stone-600 hover:text-stone-900 hover:bg-white/60'
                        }`}
                    >
                        <Moon size={13} className={tripDetails.nights > 0 ? 'text-amber-400' : 'text-stone-400'} />
                        <span>Multi-Day Tour</span>
                    </button>
                </div>
            </div>

            {/* Destination Route Legs */}
            <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
                        <MapPin size={12} className="text-rose-500" /> Destination Route Legs *
                    </span>
                    <button
                        type="button"
                        onClick={onOpenQuickAddModal}
                        className="text-xs font-bold text-amber-600 hover:text-amber-700 flex items-center gap-1 hover:underline"
                    >
                        <Plus size={13} strokeWidth={2.5} /> New Location to Masters
                    </button>
                </div>

                <div className="space-y-2.5">
                    {(tripDetails.destinations || []).map((dest, idx) => (
                        <div key={`leg-${idx}-${dest.locationId}`} className="flex items-center gap-2 p-2 rounded-xl bg-stone-50/80 border border-stone-200/80 hover:border-amber-300 transition-all">
                            <span className="size-6 rounded-full bg-white border border-stone-200 flex items-center justify-center font-black text-[10px] text-stone-500 shrink-0">
                                {idx + 1}
                            </span>
                            <div className="flex-1 min-w-0">
                                <LocationCombobox
                                    value={dest.locationId}
                                    locations={masterLocations}
                                    placeholder="Select destination city/region..."
                                    onQuickAdd={onQuickAddLocation}
                                    onChange={locId => {
                                        const newDests = (tripDetails.destinations || []).map((d, i) =>
                                            i === idx ? { ...d, locationId: locId } : d
                                        );
                                        const updates: any = { destinations: newDests };
                                        if (idx === 0) updates.destination = locId;
                                        updateTripDetails(updates);
                                    }}
                                />
                            </div>

                            <div className="flex items-center bg-white border border-stone-200 rounded-lg overflow-hidden h-9 shrink-0 shadow-2xs">
                                <button
                                    type="button"
                                    disabled={dest.nights <= 0}
                                    onClick={async () => {
                                        const newDests = (tripDetails.destinations || []).map((d, i) =>
                                            i === idx ? { ...d, nights: Math.max(0, (d.nights || 0) - 1) } : d
                                        );
                                        await applyTotalNights(newDests);
                                    }}
                                    className="px-2.5 hover:bg-stone-100 disabled:opacity-30 disabled:cursor-not-allowed text-stone-600 font-bold text-sm transition-colors"
                                    aria-label={`Decrease nights for leg ${idx + 1}`}
                                >
                                    -
                                </button>
                                <span
                                    className={`w-16 text-center font-black text-xs py-1 transition-colors ${
                                        dest.nights === 0 ? 'text-amber-600 bg-amber-50/70' : 'text-stone-900 bg-stone-50/50'
                                    }`}
                                >
                                    {dest.nights === 0 ? '0N (Day)' : `${dest.nights} N`}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const newDests = (tripDetails.destinations || []).map((d, i) =>
                                            i === idx ? { ...d, nights: (d.nights || 0) + 1 } : d
                                        );
                                        const totalNights = newDests.reduce((acc, d) => acc + (d.nights || 0), 0);
                                        updateTripDetails({
                                            destinations: newDests,
                                            nights: totalNights,
                                            days: totalNights === 0 ? 1 : totalNights + 1,
                                        });
                                    }}
                                    className="px-2.5 hover:bg-stone-100 text-stone-600 font-bold text-sm transition-colors"
                                    aria-label={`Increase nights for leg ${idx + 1}`}
                                >
                                    +
                                </button>
                            </div>

                            <button
                                type="button"
                                onClick={async () => {
                                    const newDests = (tripDetails.destinations || [])
                                        .filter((_, i) => i !== idx)
                                        .map((d, i) => ({ ...d, order: i }));

                                    if (newDests.length === 0) {
                                        updateTripDetails({
                                            destinations: [],
                                            destination: '',
                                            nights: tripDetails.nights,
                                            days: tripDetails.days,
                                        });
                                        return;
                                    }
                                    await applyTotalNights(newDests, idx === 0 ? { destination: newDests[0].locationId } : {});
                                }}
                                className="size-8 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition-colors shrink-0"
                                aria-label={`Remove destination leg ${idx + 1}`}
                            >
                                <X size={14} />
                            </button>
                        </div>
                    ))}

                    <button
                        type="button"
                        onClick={() => {
                            const currentLegs = tripDetails.destinations || [];
                            if (currentLegs.length === 0) {
                                const preservedNights = Math.max(0, tripDetails.nights ?? Math.max(0, (tripDetails.days || 1) - 1));
                                const firstLeg = {
                                    locationId: tripDetails.destination || '',
                                    nights: preservedNights,
                                    order: 0,
                                };
                                updateTripDetails({
                                    destinations: [firstLeg],
                                    nights: preservedNights,
                                    days: preservedNights === 0 ? 1 : preservedNights + 1,
                                });
                                return;
                            }
                            const newDests = [
                                ...currentLegs,
                                { locationId: '', nights: tripDetails.nights === 0 ? 0 : 1, order: currentLegs.length },
                            ];
                            const totalNights = newDests.reduce((acc, d) => acc + (d.nights || 0), 0);
                            updateTripDetails({
                                destinations: newDests,
                                nights: totalNights,
                                days: totalNights === 0 ? 1 : totalNights + 1,
                            });
                        }}
                        className="w-full py-2.5 border border-dashed border-stone-300 hover:border-amber-400 hover:bg-amber-50/40 rounded-xl text-stone-600 hover:text-amber-700 font-bold text-xs flex items-center justify-center gap-1.5 transition-all"
                    >
                        <Plus size={13} /> Add Destination Leg
                    </button>
                </div>

                {/* Duration Summary + Day Add/Remove */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 bg-amber-50/70 border border-amber-200/80 rounded-xl">
                    <div className="flex items-center gap-2 flex-wrap">
                        {tripDetails.nights === 0 ? (
                            <>
                                <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-white font-black text-xs shadow-2xs flex items-center gap-1.5">
                                    <Sun size={13} className="text-amber-100" /> 1-Day Excursion
                                </span>
                                <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-950 font-black text-xs shadow-2xs">
                                    0 Nights (Same-Day)
                                </span>
                            </>
                        ) : (
                            <>
                                <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-950 font-black text-xs shadow-2xs">
                                    {tripDetails.nights} Nights Stay
                                </span>
                                <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-950 font-black text-xs shadow-2xs">
                                    {tripDetails.days} Days Total
                                </span>
                            </>
                        )}
                    </div>
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            disabled={(tripDetails.days || 1) <= 1}
                            onClick={async () => {
                                const lastDay = tripDetails.days || 1;
                                if (lastDay <= 1) return;
                                const lastDayItems = items.filter(i => i.day === lastDay);
                                if (lastDayItems.length > 0) {
                                    const ok = await confirmAction({
                                        title: `Remove Day ${lastDay}`,
                                        message: `Day ${lastDay} has ${lastDayItems.length} scheduled item(s). Remove Day ${lastDay}?`,
                                        confirmLabel: 'Remove Day',
                                        tone: 'danger',
                                    });
                                    if (!ok) return;
                                }
                                removeDay(lastDay);
                                toast.info(`Removed Day ${lastDay}`);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-amber-200 hover:border-rose-300 text-stone-700 hover:text-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-bold transition-colors"
                        >
                            −1 Day
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                addDay();
                                toast.success(`Added Day ${(tripDetails.days || 1) + 1}`);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition-colors shadow-2xs"
                        >
                            +1 Day
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
