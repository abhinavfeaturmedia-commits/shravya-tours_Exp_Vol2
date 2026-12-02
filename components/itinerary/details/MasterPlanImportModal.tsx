import React, { useId, useMemo, useState } from 'react';
import { CalendarDays, Layers, MapPin, Plus, Search, X } from 'lucide-react';
import { MasterPlan } from '../../../types';
import { useData } from '../../../context/DataContext';
import { calculateSellPrice, createSafeId, DayMeta, ItineraryItem, useItinerary } from '../ItineraryContext';
import { NativeDialog } from '../../ui/NativeDialog';
import { confirmAction } from '../../ui/ConfirmDialog';
import { toast } from 'sonner';

interface MasterPlanImportModalProps {
    isOpen: boolean;
    onClose: () => void;
    onApplied?: () => void;
}

export const MasterPlanImportModal: React.FC<MasterPlanImportModalProps> = ({ isOpen, onClose, onApplied }) => {
    const { masterPlans, masterLocations, masterHotels, masterActivities, masterTransports } = useData();
    const { items, tripDetails, updateTripDetails, replaceAllItems, formatCurrency } = useItinerary();
    const [search, setSearch] = useState('');
    const titleId = useId();
    const searchId = useId();

    const filteredPlans = useMemo(() => {
        const q = search.trim().toLowerCase();
        return (masterPlans || []).filter(p => {
            const locName = (masterLocations || []).find(l => String(l.id) === String(p.locationId))?.name || '';
            return !q || p.title.toLowerCase().includes(q) || locName.toLowerCase().includes(q);
        });
    }, [masterPlans, masterLocations, search]);

    const handleApplyPlan = async (plan: MasterPlan) => {
        if (items.length > 0) {
            const ok = await confirmAction({
                title: `Apply "${plan.title}"?`,
                message: `This will replace your ${items.length} currently scheduled itinerary item(s) with the curated ${plan.duration}-day blueprint.`,
                confirmLabel: 'Apply Master Plan',
                tone: 'warning',
            });
            if (!ok) return;
        }

        const totalPax = Math.max(1, (tripDetails.adults || 2) + (tripDetails.children || 0));
        const roomsCount = Math.max(1, tripDetails.roomsCount || 1);
        const daysCount = Math.max(1, Number(plan.duration) || plan.days?.length || 1);
        const nightsCount = Math.max(0, daysCount - 1);
        const matchedLoc = (masterLocations || []).find(l => String(l.id) === String(plan.locationId));

        const builtItems: ItineraryItem[] = [];
        const dayMetaMap: Record<number, DayMeta> = {};

        (plan.days || []).forEach(dayObj => {
            const dayNum = Number(dayObj.day) || 1;
            dayMetaMap[dayNum] = {
                theme: dayObj.title || `Day ${dayNum}`,
                location: matchedLoc?.name || '',
            };

            let seq = 0;
            if (dayObj.transportId) {
                const tr = (masterTransports || []).find(t => String(t.id) === String(dayObj.transportId));
                if (tr) {
                    const netCost = Number(tr.baseRate) || 0;
                    builtItems.push({
                        id: createSafeId('transport'),
                        type: 'transport',
                        day: dayNum,
                        title: tr.name,
                        description: `${tr.type} (${tr.capacity} seats) · ${tr.rateType === 'per_km' ? 'Per km tariff' : 'Daily charter'}`,
                        time: '09:00',
                        netCost,
                        baseMarkupPercent: 15,
                        extraMarkupFlat: 0,
                        sellPrice: calculateSellPrice(netCost, 15, 0, 1),
                        quantity: 1,
                        masterId: tr.id,
                        order: seq++,
                    });
                }
            }

            (dayObj.activities || []).forEach((actId, aIdx) => {
                const act = (masterActivities || []).find(a => String(a.id) === String(actId));
                if (act) {
                    const netCost = Number(act.cost) || 0;
                    builtItems.push({
                        id: createSafeId('activity'),
                        type: 'activity',
                        day: dayNum,
                        title: act.title,
                        description: act.description || act.category || '',
                        time: `${String(Math.min(18, 10 + aIdx * 2)).padStart(2, '0')}:00`,
                        duration: act.duration,
                        netCost,
                        baseMarkupPercent: 15,
                        extraMarkupFlat: 0,
                        sellPrice: calculateSellPrice(netCost, 15, 0, totalPax),
                        quantity: totalPax,
                        masterId: act.id,
                        order: seq++,
                    });
                }
            });

            if (dayObj.hotelId) {
                const hotel = (masterHotels || []).find(h => String(h.id) === String(dayObj.hotelId));
                if (hotel) {
                    const netCost = Number(hotel.basePrice) || 0;
                    builtItems.push({
                        id: createSafeId('hotel'),
                        type: 'hotel',
                        day: dayNum,
                        title: hotel.name,
                        description: hotel.description || `${hotel.stars || 4}★ stay · ${hotel.area || ''}`,
                        time: '14:00',
                        netCost,
                        baseMarkupPercent: 15,
                        extraMarkupFlat: 0,
                        sellPrice: calculateSellPrice(netCost, 15, 0, roomsCount),
                        quantity: roomsCount,
                        masterId: hotel.id,
                        roomSharing: tripDetails.roomSharing || 'Double',
                        mealPlanId: tripDetails.mealPlanId,
                        order: seq++,
                    });
                }
            }
        });

        updateTripDetails({
            title: plan.title,
            destination: matchedLoc?.name || tripDetails.destination,
            destinations: plan.locationId ? [{ locationId: plan.locationId, nights: nightsCount, order: 0 }] : undefined,
            days: daysCount,
            nights: nightsCount,
        });
        replaceAllItems(builtItems, dayMetaMap);

        toast.success(`Loaded "${plan.title}" (${builtItems.length} items across ${daysCount} days)!`);
        onClose();
        onApplied?.();
    };

    return (
        <NativeDialog
            isOpen={isOpen}
            onClose={onClose}
            ariaLabelledBy={titleId}
            className="max-w-2xl w-full max-h-[85vh] rounded-3xl bg-white border border-stone-200 shadow-2xl flex flex-col overflow-hidden"
        >
            <div className="p-5 border-b border-stone-100 flex items-center justify-between bg-stone-50/70 shrink-0">
                <div className="flex items-center gap-3">
                    <div className="size-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                        <Layers size={19} />
                    </div>
                    <div>
                        <h3 id={titleId} className="text-base font-black text-stone-900">
                            Load Blueprint from Master Plans
                        </h3>
                        <p className="text-xs text-stone-500">
                            Pick a pre-built reusable Master Plan template to populate route legs and daily services instantly.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close Master Plans dialog"
                    className="p-2 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-xl transition-colors"
                >
                    <X size={18} />
                </button>
            </div>

            <div className="p-4 border-b border-stone-100 bg-white shrink-0">
                <div className="relative">
                    <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
                    <label htmlFor={searchId} className="sr-only">Search Master Plans</label>
                    <input
                        id={searchId}
                        type="text"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="Search by plan title or destination..."
                        className="w-full pl-9 pr-4 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    />
                </div>
            </div>

            <div className="p-4 overflow-y-auto flex-1 space-y-2.5 bg-stone-50/40 custom-scrollbar">
                {filteredPlans.map(plan => {
                    const loc = (masterLocations || []).find(l => String(l.id) === String(plan.locationId));
                    const serviceCount = (plan.days || []).reduce(
                        (sum, d) => sum + (d.activities?.length || 0) + (d.hotelId ? 1 : 0) + (d.transportId ? 1 : 0),
                        0
                    );

                    return (
                        <div
                            key={plan.id}
                            className="bg-white rounded-2xl border border-stone-200 hover:border-indigo-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all"
                        >
                            <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <h4 className="text-sm font-black text-stone-900">{plan.title}</h4>
                                    <span
                                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                            plan.status === 'Active'
                                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                : 'bg-stone-100 text-stone-500 border border-stone-200'
                                        }`}
                                    >
                                        {plan.status}
                                    </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-stone-500">
                                    {loc && (
                                        <span className="flex items-center gap-1">
                                            <MapPin size={11} className="text-rose-500" /> {loc.name}
                                        </span>
                                    )}
                                    <span className="flex items-center gap-1">
                                        <CalendarDays size={11} className="text-amber-500" /> {plan.duration} Days
                                    </span>
                                    <span>{serviceCount} linked items</span>
                                    {plan.estimatedCost > 0 && (
                                        <span className="text-stone-700 font-bold">Est: {formatCurrency(plan.estimatedCost)}</span>
                                    )}
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={() => handleApplyPlan(plan)}
                                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-xs transition-all shrink-0"
                            >
                                <Plus size={13} strokeWidth={3} /> Load Template
                            </button>
                        </div>
                    );
                })}

                {filteredPlans.length === 0 && (
                    <div className="text-center py-12 space-y-3">
                        <Layers size={32} className="mx-auto text-stone-300" />
                        <p className="text-xs font-bold text-stone-500">No Master Plan blueprints found.</p>
                        <a
                            href="/admin/masters?tab=plans"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700"
                        >
                            <Plus size={12} /> Create Plans in Masters
                        </a>
                    </div>
                )}
            </div>
        </NativeDialog>
    );
};
