import React, { useEffect, useMemo, useState } from 'react';
import {
    createSafeId, ItineraryItem, ServiceType, useItinerary
} from '../ItineraryContext';
import { useData } from '../../../context/DataContext';
import { ServiceSelector } from '../selectors/ServiceSelector';
import { PdfItineraryImportModal } from '../modals/PdfItineraryImportModal';
import { generateItinerary, MasterHotelInfo } from '../../../src/lib/gemini';
import { normalizeTimeTo24h } from '../../../utils/timeUtils';
import { confirmAction } from '../../ui/ConfirmDialog';
import {
    ArrowRight, FileText, LayoutGrid, ListOrdered, MapPin, Plus, Sparkles, Trash2
} from 'lucide-react';
import { toast } from 'sonner';
import {
    buildDayLocationSchedule, DAY_THEMES, getVehicleRecommendation, SERVICE_STYLE
} from '../planner/plannerUtils';
import { AiAutoPlanLoadingModal, AiCustomizerModal } from '../planner/AiPlannerModals';
import { DayEditorModal } from '../planner/DayEditorModal';
import { DayColumn } from '../planner/DayColumn';

export { getVehicleRecommendation, buildDayLocationSchedule };

interface Props {
    onOpenPricing?: () => void;
    onOpenTripDetails?: () => void;
}

export const StepDayPlanner: React.FC<Props> = ({ onOpenPricing }) => {
    const {
        tripDetails,
        updateTripDetails,
        addDay,
        removeDay,
        getItemsForDay,
        removeItem,
        updateItem,
        replaceAllItems,
        getDayMeta,
        updateDayMeta,
        duplicateDay,
        formatCurrency,
    } = useItinerary();

    const { masterLocations, masterHotels, masterActivities, masterTransports, masterPlans } = useData();
    const [addingToDay, setAddingToDay] = useState<number | null>(null);
    const [isGenerating, setIsGenerating] = useState(false);
    const [showAiCustomizer, setShowAiCustomizer] = useState(false);
    const [showPdfImportModal, setShowPdfImportModal] = useState(false);

    const [viewMode, setViewMode] = useState<'grid' | 'board'>('grid');
    const [activeDay, setActiveDay] = useState<number>(1);
    const [editingModalDay, setEditingModalDay] = useState<number | null>(null);
    const [addingServiceType, setAddingServiceType] = useState<ServiceType | undefined>(undefined);

    const days = Array.from({ length: tripDetails.days }, (_, i) => i + 1);
    const completedDays = tripDetails.completedDays || [];

    const markDayComplete = (dayNum: number) => {
        if (!completedDays.includes(dayNum)) {
            updateTripDetails({ completedDays: [...completedDays, dayNum] });
        }
    };

    const destinationName =
        masterLocations?.find(l => String(l.id) === String(tripDetails.destination))?.name ||
        tripDetails.destination ||
        'Destination';

    const totalTravelers = (tripDetails.adults || 2) + (tripDetails.children || 0);
    const guestStr = `${tripDetails.adults || 2} Adults${tripDetails.children ? `, ${tripDetails.children} Children` : ''}`;

    const destinationsList = useMemo(() => {
        return (tripDetails.destinations || []).map((d, i) => {
            const locName = masterLocations?.find(l => String(l.id) === String(d.locationId))?.name || 'Destination';
            return { name: locName, nights: d.nights, order: i };
        });
    }, [tripDetails.destinations, masterLocations]);

    const dayLocationMap = useMemo(() => {
        return buildDayLocationSchedule(
            tripDetails.days,
            tripDetails.destinations || [],
            tripDetails.destination,
            masterLocations || []
        );
    }, [tripDetails.days, tripDetails.destinations, tripDetails.destination, masterLocations]);

    const openServiceSelector = (day: number, sType?: ServiceType) => {
        setAddingServiceType(sType);
        setAddingToDay(day);
    };

    useEffect(() => {
        if (activeDay > tripDetails.days) {
            setActiveDay(Math.max(1, tripDetails.days));
        }
        if (editingModalDay !== null && editingModalDay > tripDetails.days) {
            setEditingModalDay(Math.max(1, tripDetails.days));
        }
    }, [tripDetails.days, activeDay, editingModalDay]);

    const getDayLocation = (day: number) => {
        const scheduledItem = dayLocationMap.find(d => d.day === day);
        return {
            locationId: scheduledItem?.locationId || tripDetails.destination || '',
            cityName: scheduledItem?.city || destinationName,
            scheduledItem,
        };
    };

    const plannedDaysCount = days.filter(d => getItemsForDay(d).length > 0 || completedDays.includes(d)).length;
    const completionPercentage = Math.round((plannedDaysCount / Math.max(1, days.length)) * 100);

    const handleAutoGenerate = async (opts: {
        tripStyle: string;
        pace: 'Relaxed' | 'Balanced' | 'Explorer';
        interests: string[];
        specialRequests: string;
        useMasterInventory: boolean;
    }) => {
        if (!tripDetails.destination && (!tripDetails.destinations || tripDetails.destinations.length === 0)) {
            toast.error('Please select a destination in Trip Setup first.');
            return;
        }

        setIsGenerating(true);
        setShowAiCustomizer(false);

        try {
            const recVehicle = getVehicleRecommendation(totalTravelers);
            const hotelsByCity: Record<string, MasterHotelInfo[]> = {};
            const uniqueCities: string[] = Array.from(new Set(dayLocationMap.map(d => d.city).filter((c): c is string => Boolean(c))));

            uniqueCities.forEach(city => {
                const matched = (masterHotels || []).filter(h => {
                    if (!h || h.status === 'Inactive') return false;
                    const loc = masterLocations?.find(l => String(l.id) === String(h.locationId));
                    const cName = loc?.name || h.address || '';
                    return cName.toLowerCase().includes(city.toLowerCase()) || city.toLowerCase().includes(cName.toLowerCase());
                });

                if (matched.length > 0) {
                    hotelsByCity[city] = matched.map(h => ({
                        id: h.id,
                        name: h.name,
                        stars: h.rating,
                        area: h.address || city,
                        price: h.pricePerNight,
                        city,
                    }));
                }
            });

            const activeTransports = (masterTransports || []).filter(t => t.status !== 'Inactive');
            const sortedFleet = [...activeTransports].sort((a, b) => (a.capacity || 4) - (b.capacity || 4));
            const matchedVehicle = sortedFleet.find(t => (t.capacity || 4) >= totalTravelers) || sortedFleet[0] || null;

            let masterContext: any = undefined;
            if (opts.useMasterInventory) {
                const matchingPlan = (masterPlans || []).find(p => {
                    if (!p || p.status === 'Draft') return false;
                    const loc = masterLocations?.find(l => String(l.id) === String(p.locationId));
                    const planLoc = loc?.name || p.title || '';
                    return uniqueCities.some(city => planLoc.toLowerCase().includes(city.toLowerCase()));
                });

                masterContext = {
                    hotelsByCity,
                    hotels: (masterHotels || []).slice(0, 12).map(h => ({
                        id: h.id,
                        name: h.name,
                        stars: h.rating,
                        area: h.address,
                        price: h.pricePerNight,
                        city: masterLocations?.find(l => String(l.id) === String(h.locationId))?.name,
                    })),
                    activities: (masterActivities || []).map(a => ({
                        id: a.id,
                        name: a.name,
                        category: a.category,
                        cost: a.cost,
                        duration: a.duration,
                        city: masterLocations?.find(l => String(l.id) === String(a.locationId))?.name,
                    })),
                    transports: sortedFleet.map(t => ({
                        id: t.id,
                        name: t.name,
                        type: t.type,
                        cost: t.baseRate,
                        capacity: t.capacity,
                    })),
                    matchedVehicle: matchedVehicle
                        ? {
                            id: matchedVehicle.id,
                            name: matchedVehicle.name,
                            type: matchedVehicle.type,
                            cost: matchedVehicle.baseRate,
                            capacity: matchedVehicle.capacity,
                        }
                        : undefined,
                    masterPlanSummary: matchingPlan ? `Master Plan "${matchingPlan.title}" (${matchingPlan.duration} Days)` : undefined,
                };
            }

            const result = await generateItinerary({
                destination: destinationName,
                destinationsList: destinationsList.length > 0 ? destinationsList : undefined,
                dayLocationMap: dayLocationMap.length > 0 ? dayLocationMap : undefined,
                days: tripDetails.days,
                travelers: guestStr,
                travelerCount: totalTravelers,
                recommendedVehicle: matchedVehicle ? `${matchedVehicle.name} (${matchedVehicle.capacity} Seater)` : recVehicle.category,
                startDate: tripDetails.startDate || 'Upcoming',
                tripStyle: opts.tripStyle,
                pace: opts.pace,
                interests: opts.interests,
                specialRequests: opts.specialRequests,
                masterContext,
            });

            if (result.title && (!tripDetails.title || tripDetails.title.startsWith('New Trip') || tripDetails.title.toLowerCase().includes('untitled'))) {
                updateTripDetails({ title: result.title });
            }
            if (result.included?.length && (!tripDetails.included || tripDetails.included.length === 0)) {
                updateTripDetails({ included: result.included });
            }
            if (result.notIncluded?.length && (!tripDetails.notIncluded || tripDetails.notIncluded.length === 0)) {
                updateTripDetails({ notIncluded: result.notIncluded });
            }

            const newItems: Omit<ItineraryItem, 'sellPrice'>[] = [];
            const updatedMeta: Record<number, { theme?: string; notes?: string }> = {};
            const roomsQty = Math.max(1, tripDetails.roomsCount || 1);

            (result.days || []).forEach((day: any) => {
                const dNum = Number(day.day) || 1;
                if (day.title || day.notes) {
                    updatedMeta[dNum] = {
                        ...getDayMeta(dNum),
                        theme: day.title || getDayMeta(dNum)?.theme,
                        notes: day.notes || getDayMeta(dNum)?.notes,
                    };
                }

                const dayItems = day.items || day.activities || [];
                dayItems.forEach((act: any, idx: number) => {
                    const sType: ServiceType = ['hotel', 'activity', 'transport', 'flight', 'guide', 'note', 'visa'].includes(act.type)
                        ? act.type
                        : 'activity';

                    newItems.push({
                        id: createSafeId('ai'),
                        type: sType,
                        day: dNum,
                        title: act.title || act.description?.split(':')[0] || 'Service Item',
                        description: act.description || '',
                        netCost: Number(act.cost) || 0,
                        baseMarkupPercent: 15,
                        extraMarkupFlat: 0,
                        quantity: sType === 'hotel' ? roomsQty : 1,
                        time: normalizeTimeTo24h(act.time, `${String(Math.min(20, 9 + idx * 2)).padStart(2, '0')}:00`),
                        duration: act.duration || '2 Hours',
                        masterId: act.masterId || undefined,
                        ...(sType === 'hotel'
                            ? {
                                roomSharing: tripDetails.roomSharing || 'Double',
                                mealPlanId: tripDetails.mealPlanId,
                            }
                            : {}),
                    });
                });
            });

            replaceAllItems(newItems, updatedMeta);
            toast.success('Customized itinerary generated with city-matched stays & vehicle fleet!');
        } catch (error: any) {
            const msg = error?.message || String(error);
            toast.error(
                msg.toLowerCase().includes('401') || msg.toLowerCase().includes('403')
                    ? 'AI service unauthorized. Please check OpenRouter or Gemini setup in Admin Settings.'
                    : msg || 'Failed to generate AI itinerary.',
                { duration: 9000 }
            );
        } finally {
            setIsGenerating(false);
        }
    };

    return (
        <div className="h-full flex flex-col bg-[#F5F0E8] relative">
            {/* Sub-header toolbar */}
            <div className="shrink-0 flex flex-wrap items-center justify-between px-4 md:px-6 py-2.5 bg-white/85 border-b border-stone-200 backdrop-blur-sm gap-3">
                <p className="text-xs font-bold text-stone-500 uppercase tracking-wider">
                    {tripDetails.nights === 0 ? '1 Day Excursion (0N/1D)' : `${tripDetails.nights}N / ${tripDetails.days}D`} &nbsp;·&nbsp;
                    {totalTravelers} Guests &nbsp;·&nbsp;
                    <span className="text-amber-700 font-extrabold">{destinationName}</span>
                </p>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setEditingModalDay(activeDay || 1)}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs shadow-sm active:scale-95 transition-all"
                    >
                        <Sparkles size={13} />
                        <span>{plannedDaysCount > 0 ? `Edit Day ${activeDay}` : 'Start Day-by-Day Setup'}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setShowAiCustomizer(true)}
                        disabled={isGenerating}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white font-black text-xs shadow-sm disabled:opacity-50"
                    >
                        <Sparkles size={13} />
                        <span>AI Auto-Plan</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setShowPdfImportModal(true)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs border border-stone-200"
                    >
                        <FileText size={13} />
                        <span className="hidden sm:inline">Import PDF</span>
                    </button>

                    {/* View Switcher */}
                    <div className="flex items-center bg-stone-100 p-1 rounded-xl border border-stone-200/80 shadow-xs">
                        <button
                            type="button"
                            onClick={() => setViewMode('grid')}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                                viewMode === 'grid' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-700'
                            }`}
                        >
                            <LayoutGrid size={12} /> Cards
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('board')}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                                viewMode === 'board' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500 hover:text-stone-700'
                            }`}
                        >
                            <ListOrdered size={12} /> Timeline
                        </button>
                    </div>
                </div>
            </div>

            {/* Day-by-Day Progress Strip */}
            <div className="shrink-0 bg-white border-b border-stone-200 px-4 md:px-6 py-2.5">
                <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                        <span className="text-[11px] font-black uppercase tracking-wider text-stone-700">
                            Day-by-Day Progression
                        </span>
                        <span className="text-[11px] font-bold text-stone-400">
                            · {plannedDaysCount} of {days.length} Days Planned ({completionPercentage}%)
                        </span>
                    </div>
                    <div className="w-32 sm:w-48 h-2 bg-stone-100 rounded-full overflow-hidden border border-stone-200">
                        <div
                            className="h-full bg-gradient-to-r from-amber-500 to-emerald-500 rounded-full transition-all duration-500"
                            style={{ width: `${completionPercentage}%` }}
                        />
                    </div>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5 no-scrollbar">
                    {days.map(d => {
                        const loc = getDayLocation(d);
                        const dItems = getItemsForDay(d);
                        const isDone = dItems.length > 0 || completedDays.includes(d);
                        const isActive = d === activeDay;

                        return (
                            <button
                                key={d}
                                type="button"
                                onClick={() => {
                                    setActiveDay(d);
                                    setEditingModalDay(d);
                                }}
                                className={`shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${
                                    isActive
                                        ? 'bg-amber-50 border-amber-400 text-amber-900 shadow-xs ring-2 ring-amber-400/25'
                                        : isDone
                                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800 hover:bg-emerald-100/60'
                                            : 'bg-stone-50 border-stone-200 text-stone-500 hover:bg-stone-100 hover:text-stone-800'
                                }`}
                            >
                                <span
                                    className={`size-5 rounded-full flex items-center justify-center text-[10px] font-black ${
                                        isActive
                                            ? 'bg-amber-600 text-white'
                                            : isDone
                                                ? 'bg-emerald-600 text-white'
                                                : 'bg-stone-200 text-stone-600'
                                    }`}
                                >
                                    {isDone ? '✓' : d}
                                </span>
                                <div className="text-left leading-tight">
                                    <p className="font-extrabold text-[11px]">Day {d}</p>
                                    <p className="text-[9px] font-semibold opacity-75 truncate max-w-[80px]">{loc.cityName}</p>
                                </div>
                                {dItems.length > 0 && (
                                    <span className="text-[9px] font-black px-1.5 rounded bg-white/80 border border-stone-200/50 text-stone-600">
                                        {dItems.length}
                                    </span>
                                )}
                            </button>
                        );
                    })}

                    <button
                        type="button"
                        onClick={() => {
                            const nextDayNum = (tripDetails.days || 1) + 1;
                            addDay();
                            setActiveDay(nextDayNum);
                            toast.success(`Added Day ${nextDayNum}`);
                        }}
                        className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-xl border border-dashed border-stone-300 text-stone-500 hover:text-amber-600 hover:border-amber-300 text-[11px] font-bold transition-colors"
                    >
                        <Plus size={12} />
                        <span>Add Day</span>
                    </button>
                </div>
            </div>

            {/* Main View */}
            {viewMode === 'grid' ? (
                <div className="flex-1 overflow-y-auto p-6 bg-[#F5F0E8] custom-scrollbar">
                    <div className="max-w-7xl mx-auto">
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                            {days.map(day => {
                                const loc = getDayLocation(day);
                                const dayItems = getItemsForDay(day);
                                const meta = getDayMeta(day) || {};
                                const hasItems = dayItems.length > 0;
                                const dayTotal = dayItems.reduce(
                                    (sum, i) => sum + (Number(i.netCost) || 0) * Math.max(1, Number(i.quantity) || 1),
                                    0
                                );
                                const theme = meta.theme || DAY_THEMES[(day - 1) % DAY_THEMES.length];

                                return (
                                    <div
                                        key={day}
                                        className="bg-white rounded-2xl border border-stone-200/90 shadow-sm hover:shadow-md transition-all flex flex-col overflow-hidden group"
                                    >
                                        <div className="p-4 border-b border-stone-100 bg-gradient-to-r from-stone-50 to-white flex items-start justify-between gap-2">
                                            <div>
                                                <div className="flex items-center gap-2 mb-1">
                                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-900">
                                                        Day {day}
                                                    </span>
                                                    <span className="text-[11px] font-bold text-stone-500 flex items-center gap-1">
                                                        <MapPin size={10} className="text-amber-600" />
                                                        {loc.cityName}
                                                    </span>
                                                </div>
                                                <h4 className="font-extrabold text-sm text-stone-900 line-clamp-1" title={theme}>
                                                    {theme}
                                                </h4>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <span
                                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                        hasItems
                                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                            : 'bg-stone-100 text-stone-500 border border-stone-200'
                                                    }`}
                                                >
                                                    {hasItems ? `✓ ${dayItems.length} Items` : 'Pending'}
                                                </span>
                                                {days.length > 1 && (
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            if (hasItems) {
                                                                const ok = await confirmAction({
                                                                    title: `Remove Day ${day}`,
                                                                    message: `Remove Day ${day} and its ${dayItems.length} scheduled item(s)? Subsequent days will shift up.`,
                                                                    confirmLabel: 'Remove Day',
                                                                    tone: 'danger',
                                                                });
                                                                if (!ok) return;
                                                            }
                                                            removeDay(day);
                                                            toast.info(`Removed Day ${day}`);
                                                        }}
                                                        className="size-6 rounded-md text-stone-300 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center transition-colors opacity-80 group-hover:opacity-100"
                                                        aria-label={`Remove Day ${day}`}
                                                    >
                                                        <Trash2 size={12} />
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="p-4 flex-1 space-y-2">
                                            {hasItems ? (
                                                <div className="space-y-1.5">
                                                    {dayItems.slice(0, 3).map(item => {
                                                        const style = SERVICE_STYLE[item.type] ?? SERVICE_STYLE.other;
                                                        const Icon = style.Icon;
                                                        const lineNet = (Number(item.netCost) || 0) * Math.max(1, Number(item.quantity) || 1);
                                                        return (
                                                            <div key={item.id} className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-lg bg-stone-50 border border-stone-100/80">
                                                                <div className="flex items-center gap-2 truncate pr-2">
                                                                    <Icon size={12} className={style.badgeText} />
                                                                    <span className="truncate font-semibold text-stone-700 text-[11px]">{item.title}</span>
                                                                </div>
                                                                {lineNet > 0 && (
                                                                    <span className="text-[10px] font-bold text-stone-500 shrink-0 tabular-nums">
                                                                        {formatCurrency(lineNet)}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                    {dayItems.length > 3 && (
                                                        <p className="text-[10px] font-bold text-stone-400 pl-1">
                                                            + {dayItems.length - 3} more {dayItems.length - 3 === 1 ? 'service' : 'services'}
                                                        </p>
                                                    )}
                                                </div>
                                            ) : (
                                                <div className="h-28 rounded-xl border border-dashed border-stone-200 flex flex-col items-center justify-center p-3 text-center text-stone-400 bg-stone-50/50">
                                                    <Plus size={18} className="opacity-40 mb-1" />
                                                    <p className="text-[11px] font-medium">No services scheduled yet</p>
                                                    <p className="text-[9px] text-stone-400 mt-0.5">Click below to edit Day {day}</p>
                                                </div>
                                            )}

                                            {dayTotal > 0 && (
                                                <div className="pt-2 flex items-center justify-between text-xs border-t border-stone-100">
                                                    <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider">Day Net Total</span>
                                                    <span className="font-black text-stone-900 tabular-nums">{formatCurrency(dayTotal)}</span>
                                                </div>
                                            )}
                                        </div>

                                        <div className="p-3 pt-0">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setActiveDay(day);
                                                    setEditingModalDay(day);
                                                }}
                                                className={`w-full py-2.5 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all active:scale-95 shadow-xs ${
                                                    hasItems
                                                        ? 'bg-stone-900 hover:bg-stone-800 text-white'
                                                        : 'bg-amber-600 hover:bg-amber-700 text-white'
                                                }`}
                                            >
                                                <ListOrdered size={14} />
                                                <span>{hasItems ? `Edit Day ${day} Itinerary` : `+ Plan Day ${day} Itinerary`}</span>
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}

                            <button
                                type="button"
                                onClick={() => {
                                    const nextDayNum = (tripDetails.days || 1) + 1;
                                    addDay();
                                    setActiveDay(nextDayNum);
                                    toast.success(`Added Day ${nextDayNum}`);
                                }}
                                className="rounded-2xl border-2 border-dashed border-stone-300 hover:border-amber-400 bg-stone-50/50 hover:bg-amber-50/30 flex flex-col items-center justify-center p-6 text-center cursor-pointer transition-colors group min-h-[220px]"
                            >
                                <div className="size-12 rounded-full bg-stone-100 group-hover:bg-amber-100 text-stone-400 group-hover:text-amber-600 flex items-center justify-center mb-3 transition-colors">
                                    <Plus size={20} />
                                </div>
                                <h5 className="text-xs font-black uppercase tracking-wider text-stone-600 group-hover:text-amber-700">
                                    Add Day {(tripDetails.days || 1) + 1}
                                </h5>
                                <p className="text-[11px] text-stone-400 mt-1 max-w-[160px]">Extend itinerary by 1 night / 1 day</p>
                            </button>
                        </div>

                        {onOpenPricing && (
                            <div className="mt-6 flex justify-end">
                                <button
                                    type="button"
                                    onClick={onOpenPricing}
                                    className="px-6 py-3 bg-stone-900 hover:bg-black text-white rounded-xl font-black text-xs flex items-center gap-2 shadow-lg"
                                >
                                    <span>Continue to Pricing &amp; Margin</span>
                                    <ArrowRight size={14} />
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            ) : (
                <div className="flex-1 overflow-x-auto overflow-y-hidden">
                    <div className="flex h-full gap-4 p-6 w-max min-w-full">
                        {days.map(day => {
                            const { locationId, cityName } = getDayLocation(day);
                            return (
                                <DayColumn
                                    key={day}
                                    day={day}
                                    totalDays={tripDetails.days}
                                    theme={DAY_THEMES[(day - 1) % DAY_THEMES.length]}
                                    locationId={locationId}
                                    cityName={cityName}
                                    items={getItemsForDay(day)}
                                    meta={getDayMeta(day) || {}}
                                    allDays={days}
                                    onAdd={() => openServiceSelector(day)}
                                    onRemove={removeItem}
                                    onUpdate={updateItem}
                                    onUpdateMeta={meta => updateDayMeta(day, meta)}
                                    onClearDay={() => getItemsForDay(day).forEach(i => removeItem(i.id))}
                                    onRemoveDay={async () => {
                                        const dayItems = getItemsForDay(day);
                                        if (dayItems.length > 0) {
                                            const ok = await confirmAction({
                                                title: `Remove Day ${day}`,
                                                message: `Remove Day ${day} and its ${dayItems.length} scheduled item(s)? Subsequent days will shift up.`,
                                                confirmLabel: 'Remove Day',
                                                tone: 'danger',
                                            });
                                            if (!ok) return;
                                        }
                                        removeDay(day);
                                        toast.info(`Removed Day ${day}`);
                                    }}
                                    onDuplicateTo={targetDay => duplicateDay(day, targetDay)}
                                    onFocusDay={() => {
                                        setActiveDay(day);
                                        setEditingModalDay(day);
                                    }}
                                />
                            );
                        })}

                        <button
                            type="button"
                            className="w-64 shrink-0 rounded-2xl border-2 border-dashed border-stone-300 flex flex-col items-center justify-center gap-2 text-stone-400 hover:border-amber-400 hover:text-amber-500 transition-colors cursor-pointer"
                            onClick={() => {
                                const nextDayNum = (tripDetails.days || 1) + 1;
                                addDay();
                                setActiveDay(nextDayNum);
                                toast.success(`Added Day ${nextDayNum}`);
                            }}
                        >
                            <Plus size={20} className="opacity-50" />
                            <p className="text-xs font-bold uppercase tracking-widest text-center px-4">
                                Add Day {(tripDetails.days || 1) + 1}
                                <br />
                                <span className="text-[10px] font-medium normal-case">Extend trip by 1 night</span>
                            </p>
                        </button>
                    </div>
                </div>
            )}

            {editingModalDay !== null && (() => {
                const modalLoc = getDayLocation(editingModalDay);
                const prevModalLoc = editingModalDay > 1 ? getDayLocation(editingModalDay - 1) : undefined;
                return (
                    <DayEditorModal
                        key={editingModalDay}
                        day={editingModalDay}
                        totalDays={tripDetails.days}
                        theme={DAY_THEMES[(editingModalDay - 1) % DAY_THEMES.length]}
                        locationId={modalLoc.locationId}
                        cityName={modalLoc.cityName}
                        scheduledItem={modalLoc.scheduledItem}
                        prevScheduledCity={prevModalLoc?.cityName}
                        items={getItemsForDay(editingModalDay)}
                        meta={getDayMeta(editingModalDay) || {}}
                        allDays={days}
                        onClose={() => setEditingModalDay(null)}
                        onOpenService={sType => openServiceSelector(editingModalDay, sType)}
                        onRemove={removeItem}
                        onUpdate={updateItem}
                        onUpdateMeta={meta => updateDayMeta(editingModalDay, meta)}
                        onClearDay={() => getItemsForDay(editingModalDay).forEach(i => removeItem(i.id))}
                        onDuplicateTo={targetDay => duplicateDay(editingModalDay, targetDay)}
                        onPrevDay={() => {
                            const prev = Math.max(1, editingModalDay - 1);
                            setActiveDay(prev);
                            setEditingModalDay(prev);
                        }}
                        onNextDay={() => {
                            markDayComplete(editingModalDay);
                            if (editingModalDay < tripDetails.days) {
                                const next = editingModalDay + 1;
                                setActiveDay(next);
                                setEditingModalDay(next);
                                toast.success(`Day ${editingModalDay} saved! Now editing Day ${next}.`);
                            } else {
                                setEditingModalDay(null);
                                toast.success('All days completed!');
                                onOpenPricing?.();
                            }
                        }}
                        onFinish={() => {
                            markDayComplete(editingModalDay);
                            setEditingModalDay(null);
                            onOpenPricing?.();
                        }}
                    />
                );
            })()}

            {addingToDay !== null && (
                <ServiceSelector
                    day={addingToDay}
                    initialTab={addingServiceType}
                    suggestedLocationId={getDayLocation(addingToDay).locationId}
                    onClose={() => {
                        setAddingToDay(null);
                        setAddingServiceType(undefined);
                    }}
                />
            )}

            <AiCustomizerModal
                isOpen={showAiCustomizer}
                onClose={() => setShowAiCustomizer(false)}
                destinationName={destinationName}
                travelersText={guestStr}
                travelerCount={totalTravelers}
                daysCount={tripDetails.days}
                destinationsList={destinationsList}
                dayLocationMap={dayLocationMap}
                masterHotels={masterHotels || []}
                masterTransports={masterTransports || []}
                masterActivities={masterActivities || []}
                masterPlans={masterPlans || []}
                masterLocations={masterLocations || []}
                onGenerate={handleAutoGenerate}
                isGenerating={isGenerating}
            />

            <AiAutoPlanLoadingModal isOpen={isGenerating} />

            <PdfItineraryImportModal
                isOpen={showPdfImportModal}
                onClose={() => setShowPdfImportModal(false)}
            />
        </div>
    );
};
