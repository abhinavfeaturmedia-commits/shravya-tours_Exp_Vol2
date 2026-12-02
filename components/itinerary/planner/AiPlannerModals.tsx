import React, { useEffect, useId, useMemo, useState } from 'react';
import {
    Car, Check, Compass, Crown, Heart, Hotel, Landmark, Layers, Mountain,
    Sparkles, Users, Wand2, Waves, X
} from 'lucide-react';
import { NativeDialog } from '../../ui/NativeDialog';
import { getVehicleRecommendation, ScheduledDayLocation } from './plannerUtils';

const LOADING_MESSAGES = [
    'Initializing Shrawello intelligence with AI...',
    'Analyzing travel party & destination geography...',
    'Grouping master catalog hotels strictly by city...',
    'Sizing vehicle fleet matching passenger headcount...',
    'Structuring optimal morning-to-night flow & drive times...',
    'Polishing experiential brochure descriptions...',
];

export const AiAutoPlanLoadingModal: React.FC<{ isOpen: boolean }> = ({ isOpen }) => {
    const [messageIdx, setMessageIdx] = useState(0);
    const titleId = useId();

    useEffect(() => {
        if (!isOpen) return;
        const interval = setInterval(() => {
            setMessageIdx(prev => (prev + 1) % LOADING_MESSAGES.length);
        }, 2200);
        return () => clearInterval(interval);
    }, [isOpen]);

    return (
        <NativeDialog
            isOpen={isOpen}
            onClose={() => {}}
            closedBy="none"
            ariaLabelledBy={titleId}
            className="max-w-sm w-full rounded-3xl bg-white/95 border border-stone-200 shadow-2xl p-8 text-center overflow-hidden"
        >
            <div className="flex flex-col items-center justify-center relative">
                <div className="relative mb-6">
                    <div className="relative size-20 rounded-full bg-white flex items-center justify-center p-3 shadow-lg border border-stone-100">
                        <img src="/logo.png" alt="Shrawello Logo" className="size-14 object-contain" />
                    </div>
                </div>

                <div className="flex flex-col items-center gap-1 mb-5">
                    <span id={titleId} className="text-stone-900 font-extrabold text-xl tracking-wide">
                        SHRAWELLO
                    </span>
                    <span className="text-[11px] font-bold tracking-[0.22em] uppercase text-violet-600">
                        DMC Intelligence
                    </span>
                </div>

                <div className="h-12 flex items-center justify-center px-2">
                    <p className="text-sm font-medium text-stone-600" key={messageIdx}>
                        {LOADING_MESSAGES[messageIdx]}
                    </p>
                </div>

                <div className="mt-5 flex items-center justify-center gap-1.5" aria-hidden="true">
                    <span className="size-2 bg-violet-600 rounded-full animate-pulse" />
                    <span className="size-2 bg-indigo-600 rounded-full animate-pulse" />
                    <span className="size-2 bg-purple-600 rounded-full animate-pulse" />
                </div>
            </div>
        </NativeDialog>
    );
};

const TRIP_STYLES = [
    { id: 'Romantic / Honeymoon', label: 'Honeymoon & Romantic', icon: Heart, desc: 'Sunset cruises, scenic viewpoints, private dinners' },
    { id: 'Family with Kids', label: 'Family with Kids & Elders', icon: Users, desc: 'Kid-friendly, comfortable pace, minimal steep walking' },
    { id: 'Culture & Heritage', label: 'Culture, Heritage & Foodie', icon: Landmark, desc: 'Monuments, heritage trails, authentic local food' },
    { id: 'Adventure & Nature', label: 'Adventure & Outdoor Treks', icon: Mountain, desc: 'Thrilling trails, water sports, wildlife & nature' },
    { id: 'Leisure & Beach', label: 'Leisure, Beach & Wellness', icon: Waves, desc: 'Spas, coastal breezes, relaxed mornings & cafes' },
    { id: 'Luxury Signature', label: 'Ultra Luxury & Signature', icon: Crown, desc: '5-star resorts, private yachts, VIP concierge' },
];

const INTEREST_TAGS = [
    'Beaches & Coasts', 'UNESCO Heritage', 'Local Street Food', 'Fine Dining',
    'Water Sports', 'Mountain Viewpoints', 'Shopping & Bazaars', 'Nightlife & Lounges',
    'Ayurveda / Spa', 'Photography Spots', 'Wildlife Safari', 'Temple & Spiritual',
];

export interface AiCustomizerModalProps {
    isOpen: boolean;
    onClose: () => void;
    destinationName: string;
    travelersText: string;
    travelerCount: number;
    daysCount: number;
    destinationsList: Array<{ name: string; nights: number }>;
    dayLocationMap: ScheduledDayLocation[];
    masterHotels: any[];
    masterTransports: any[];
    masterActivities: any[];
    masterPlans: any[];
    masterLocations: any[];
    onGenerate: (opts: {
        tripStyle: string;
        pace: 'Relaxed' | 'Balanced' | 'Explorer';
        interests: string[];
        specialRequests: string;
        useMasterInventory: boolean;
    }) => Promise<void>;
    isGenerating: boolean;
}

export const AiCustomizerModal: React.FC<AiCustomizerModalProps> = ({
    isOpen,
    onClose,
    destinationName,
    travelerCount,
    daysCount,
    dayLocationMap,
    masterHotels,
    masterTransports,
    masterActivities,
    masterPlans,
    masterLocations,
    onGenerate,
    isGenerating,
}) => {
    const [tripStyle, setTripStyle] = useState('Culture & Heritage');
    const [pace, setPace] = useState<'Relaxed' | 'Balanced' | 'Explorer'>('Balanced');
    const [selectedInterests, setSelectedInterests] = useState<string[]>(['UNESCO Heritage', 'Local Street Food', 'Photography Spots']);
    const [specialRequests, setSpecialRequests] = useState('');
    const [useMasterInventory, setUseMasterInventory] = useState(true);

    const titleId = useId();
    const notesInputId = useId();
    const masterCheckboxId = useId();

    const recVehicle = useMemo(() => getVehicleRecommendation(travelerCount), [travelerCount]);

    const matchedTransport = useMemo(() => {
        const active = (masterTransports || []).filter(t => t.status !== 'Inactive');
        const sorted = [...active].sort((a, b) => (a.capacity || 4) - (b.capacity || 4));
        return sorted.find(t => (t.capacity || 4) >= travelerCount) || sorted[0] || null;
    }, [masterTransports, travelerCount]);

    const uniqueCities = useMemo<string[]>(() => {
        return Array.from(new Set(dayLocationMap.map(d => d.city).filter((c): c is string => Boolean(c))));
    }, [dayLocationMap]);

    const hotelsByCity = useMemo(() => {
        const map: Record<string, any[]> = {};
        uniqueCities.forEach(city => {
            map[city] = (masterHotels || []).filter(h => {
                if (!h || h.status === 'Inactive') return false;
                const loc = masterLocations?.find(l => String(l.id) === String(h.locationId));
                const cName = loc?.name || h.address || '';
                return cName.toLowerCase().includes(city.toLowerCase()) || city.toLowerCase().includes(cName.toLowerCase());
            });
        });
        return map;
    }, [uniqueCities, masterHotels, masterLocations]);

    const matchedActivitiesCount = useMemo(() => {
        return (masterActivities || []).filter(a => {
            if (!a || a.status === 'Inactive') return false;
            const loc = masterLocations?.find(l => String(l.id) === String(a.locationId));
            const cName = loc?.name || '';
            return uniqueCities.some(city => cName.toLowerCase().includes(city.toLowerCase()) || city.toLowerCase().includes(cName.toLowerCase()));
        }).length;
    }, [uniqueCities, masterActivities, masterLocations]);

    const matchingMasterPlan = useMemo(() => {
        return (masterPlans || []).find(p => {
            if (!p || p.status === 'Draft') return false;
            const loc = masterLocations?.find(l => String(l.id) === String(p.locationId));
            const planLoc = loc?.name || p.title || '';
            return uniqueCities.some(city => planLoc.toLowerCase().includes(city.toLowerCase()));
        }) || null;
    }, [uniqueCities, masterPlans, masterLocations]);

    const toggleInterest = (tag: string) => {
        setSelectedInterests(prev => (prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]));
    };

    const handleConfirm = () => {
        onGenerate({
            tripStyle,
            pace,
            interests: selectedInterests,
            specialRequests,
            useMasterInventory,
        });
    };

    return (
        <NativeDialog
            isOpen={isOpen}
            onClose={isGenerating ? () => {} : onClose}
            closedBy={isGenerating ? 'none' : 'any'}
            ariaLabelledBy={titleId}
            className="max-w-xl w-full max-h-[85vh] rounded-3xl bg-white border border-stone-200 shadow-2xl flex flex-col overflow-hidden"
        >
            {/* Header */}
            <div className="px-6 py-5 bg-gradient-to-r from-violet-600 via-indigo-600 to-purple-600 text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                    <div className="size-10 rounded-xl bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20">
                        <Sparkles size={20} className="text-amber-300" />
                    </div>
                    <div>
                        <h3 id={titleId} className="text-lg font-black tracking-tight">AI Itinerary Designer</h3>
                        <p className="text-xs text-violet-100 font-medium">
                            Craft a bespoke holiday for <span className="font-bold underline">{destinationName}</span>
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isGenerating}
                    aria-label="Close AI Designer"
                    className="size-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
                >
                    <X size={18} />
                </button>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1 text-stone-800 text-xs custom-scrollbar">
                {/* Master Catalog Intelligence Card */}
                <div className="bg-gradient-to-br from-violet-50/90 via-purple-50/40 to-amber-50/60 border border-violet-200/80 rounded-2xl p-4 space-y-3.5 shadow-sm">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                            <span className="p-1.5 rounded-lg bg-violet-600 text-white shadow-sm">
                                <Sparkles size={14} />
                            </span>
                            <div>
                                <h4 className="font-black text-xs text-violet-950">Smart Route &amp; Master Data Intelligence</h4>
                                <p className="text-[10px] text-violet-700/80">Pre-analyzed inventory matching your route and guest party</p>
                            </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-violet-100 text-violet-800 font-bold text-[10px]">
                            {daysCount}D · {travelerCount} Pax · {uniqueCities.length} City Leg{uniqueCities.length > 1 ? 's' : ''}
                        </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="bg-white/80 rounded-xl p-3 border border-violet-100 flex items-start gap-2.5">
                            <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600 shrink-0 mt-0.5">
                                <Car size={15} />
                            </div>
                            <div className="min-w-0">
                                <p className="text-[10px] font-black uppercase tracking-wider text-stone-400">Assigned Vehicle</p>
                                <p className="font-bold text-xs text-stone-900 truncate">
                                    {matchedTransport ? matchedTransport.name : recVehicle.category}
                                </p>
                                <p className="text-[10px] text-stone-500 mt-0.5">
                                    {matchedTransport
                                        ? `Capacity: ${matchedTransport.capacity} Pax · ₹${(matchedTransport.baseRate || 0).toLocaleString('en-IN')}/${matchedTransport.rateType === 'per_km' ? 'km' : 'day'}`
                                        : recVehicle.description}
                                </p>
                            </div>
                        </div>

                        <div className="bg-white/80 rounded-xl p-3 border border-violet-100 flex items-start gap-2.5">
                            <div className="p-2 rounded-lg bg-rose-50 text-rose-600 shrink-0 mt-0.5">
                                <Hotel size={15} />
                            </div>
                            <div className="min-w-0">
                                <p className="text-[10px] font-black uppercase tracking-wider text-stone-400">City Stays Partition</p>
                                <div className="flex flex-wrap gap-1 mt-1">
                                    {uniqueCities.map(city => {
                                        const count = hotelsByCity[city]?.length || 0;
                                        return (
                                            <span key={city} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 font-bold text-[10px] text-stone-700">
                                                {city}: {count > 0 ? `${count} Stay${count > 1 ? 's' : ''}` : 'Curated'}
                                            </span>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-violet-100/80 text-[11px] text-stone-600 font-medium">
                        <div className="flex items-center gap-1.5">
                            <Compass size={13} className="text-amber-600" />
                            <span>{matchedActivitiesCount > 0 ? `${matchedActivitiesCount} master activities detected` : 'Local sightseeing & experiences ready'}</span>
                        </div>
                        {matchingMasterPlan && (
                            <div className="flex items-center gap-1 text-violet-700 font-bold">
                                <Layers size={13} />
                                <span>Template: "{matchingMasterPlan.title}"</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* 1. Trip Style */}
                <div>
                    <span className="block text-[11px] font-black uppercase tracking-wider text-stone-500 mb-2.5">
                        1. Select Trip Style &amp; Vibe
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {TRIP_STYLES.map(style => {
                            const Icon = style.icon;
                            const isSelected = tripStyle === style.id;
                            return (
                                <button
                                    key={style.id}
                                    type="button"
                                    onClick={() => setTripStyle(style.id)}
                                    className={`text-left p-3 rounded-2xl border transition-all flex items-start gap-3 ${
                                        isSelected
                                            ? 'border-violet-600 bg-violet-50/60 ring-2 ring-violet-500/20'
                                            : 'border-stone-200 bg-stone-50/50 hover:bg-stone-100/50'
                                    }`}
                                >
                                    <div className={`p-2 rounded-xl shrink-0 ${isSelected ? 'bg-violet-600 text-white' : 'bg-stone-200 text-stone-600'}`}>
                                        <Icon size={16} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="font-bold text-xs text-stone-900">{style.label}</p>
                                        <p className="text-[10px] text-stone-500 mt-0.5 line-clamp-1">{style.desc}</p>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* 2. Travel Pace */}
                <div>
                    <span className="block text-[11px] font-black uppercase tracking-wider text-stone-500 mb-2">
                        2. Travel Pace &amp; Daily Density
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                        {(['Relaxed', 'Balanced', 'Explorer'] as const).map(p => (
                            <button
                                key={p}
                                type="button"
                                onClick={() => setPace(p)}
                                className={`py-2.5 px-3 rounded-xl font-bold text-xs border text-center transition-all ${
                                    pace === p
                                        ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                                        : 'bg-white border-stone-200 hover:bg-stone-50 text-stone-600'
                                }`}
                            >
                                {p === 'Relaxed' && '🌱 Relaxed (1-2)'}
                                {p === 'Balanced' && '⚖️ Balanced (2-3)'}
                                {p === 'Explorer' && '⚡ Explorer (3-4)'}
                            </button>
                        ))}
                    </div>
                </div>

                {/* 3. Interests */}
                <div>
                    <span className="block text-[11px] font-black uppercase tracking-wider text-stone-500 mb-2">
                        3. Highlights &amp; Interests
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                        {INTEREST_TAGS.map(tag => {
                            const active = selectedInterests.includes(tag);
                            return (
                                <button
                                    key={tag}
                                    type="button"
                                    onClick={() => toggleInterest(tag)}
                                    className={`px-3 py-1.5 rounded-full font-bold text-[11px] transition-all flex items-center gap-1 ${
                                        active
                                            ? 'bg-violet-600 text-white shadow-sm'
                                            : 'bg-stone-100 text-stone-600 hover:bg-stone-200 border border-stone-200/60'
                                    }`}
                                >
                                    {active && <Check size={11} />}
                                    {tag}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* 4. Special Instructions */}
                <div>
                    <label htmlFor={notesInputId} className="block text-[11px] font-black uppercase tracking-wider text-stone-500 mb-1.5">
                        4. Special Requests / Notes (Optional)
                    </label>
                    <input
                        id={notesInputId}
                        type="text"
                        placeholder="e.g. Include vegetarian stops, sunset cruise, avoid steep stairs"
                        value={specialRequests}
                        onChange={e => setSpecialRequests(e.target.value)}
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-2.5 text-xs text-stone-900 focus:ring-2 focus:ring-violet-500 outline-none font-medium"
                    />
                </div>

                {/* 5. Master Inventory Grounding */}
                <label
                    htmlFor={masterCheckboxId}
                    className="bg-amber-50/60 border border-amber-200/80 rounded-2xl p-3.5 flex items-center justify-between cursor-pointer"
                >
                    <div className="flex items-center gap-2.5">
                        <Compass className="size-5 text-amber-600 shrink-0" />
                        <div>
                            <p className="font-bold text-xs text-amber-900">Ground with Master Database</p>
                            <p className="text-[10px] text-amber-700">Matches agency hotels, activities &amp; vehicles with accurate catalog pricing</p>
                        </div>
                    </div>
                    <input
                        id={masterCheckboxId}
                        type="checkbox"
                        checked={useMasterInventory}
                        onChange={e => setUseMasterInventory(e.target.checked)}
                        className="size-4 rounded text-violet-600 focus:ring-violet-500 cursor-pointer"
                    />
                </label>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 bg-stone-50 border-t border-stone-200 flex items-center justify-between shrink-0">
                <span className="text-[11px] font-bold text-stone-400 flex items-center gap-1">
                    <Wand2 size={12} className="text-violet-500" /> Server AI Proxy Ready
                </span>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isGenerating}
                        className="px-4 py-2.5 rounded-xl border border-stone-200 text-stone-600 font-bold text-xs hover:bg-stone-100"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleConfirm}
                        disabled={isGenerating}
                        className="px-5 py-2.5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white font-bold text-xs rounded-xl shadow-lg transition-all flex items-center gap-1.5 disabled:opacity-50"
                    >
                        <Sparkles size={13} />
                        Generate Itinerary
                    </button>
                </div>
            </div>
        </NativeDialog>
    );
};

export const AiDayRegenerateModal: React.FC<{
    isOpen: boolean;
    onClose: () => void;
    dayNumber: number;
    destinationName: string;
    cityName?: string;
    onRegenerate: (instruction: string) => Promise<void>;
    isProcessing: boolean;
}> = ({ isOpen, onClose, dayNumber, destinationName, cityName, onRegenerate, isProcessing }) => {
    const [instruction, setInstruction] = useState('');
    const titleId = useId();
    const inputId = useId();

    return (
        <NativeDialog
            isOpen={isOpen}
            onClose={isProcessing ? () => {} : onClose}
            closedBy={isProcessing ? 'none' : 'any'}
            ariaLabelledBy={titleId}
            className="max-w-md w-full rounded-2xl bg-white border border-stone-200 shadow-2xl p-6 space-y-4"
        >
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <span className="p-2 rounded-xl bg-violet-50 text-violet-600">
                        <Sparkles size={18} />
                    </span>
                    <div>
                        <h4 id={titleId} className="font-bold text-sm text-stone-900">
                            Regenerate Day {dayNumber}
                        </h4>
                        <p className="text-[11px] text-stone-400">
                            Re-plan in <span className="font-bold text-stone-600">{cityName || destinationName}</span>
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isProcessing}
                    aria-label="Close Regenerate Day dialog"
                    className="text-stone-400 hover:text-stone-600 p-1"
                >
                    <X size={16} />
                </button>
            </div>

            <div>
                <label htmlFor={inputId} className="block text-[11px] font-bold uppercase text-stone-500 mb-1.5">
                    What would you like to change for Day {dayNumber}?
                </label>
                <textarea
                    id={inputId}
                    rows={3}
                    value={instruction}
                    onChange={e => setInstruction(e.target.value)}
                    placeholder="e.g. Focus on scenic nature viewpoints and authentic local lunch."
                    className="w-full bg-stone-50 border border-stone-200 rounded-xl p-3 text-xs text-stone-900 outline-none focus:ring-2 focus:ring-violet-500 font-medium"
                    autoFocus
                />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isProcessing}
                    className="px-3.5 py-2 rounded-xl border border-stone-200 text-stone-600 font-bold text-xs hover:bg-stone-50"
                >
                    Cancel
                </button>
                <button
                    type="button"
                    onClick={() => onRegenerate(instruction)}
                    disabled={!instruction.trim() || isProcessing}
                    className="px-4 py-2 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow transition-all flex items-center gap-1.5"
                >
                    <Wand2 size={13} />
                    {isProcessing ? 'Re-planning…' : `Re-plan Day ${dayNumber}`}
                </button>
            </div>
        </NativeDialog>
    );
};
