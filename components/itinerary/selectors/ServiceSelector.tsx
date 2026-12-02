import React, { useState, useMemo } from 'react';
import { useData } from '../../../context/DataContext';
import { createSafeId, useItinerary, ItineraryItem, ServiceType } from '../ItineraryContext';
import { MasterHotel, MasterActivity, MasterTransport, MasterTransportType } from '../../../types';
import BrandSelect from '../../ui/BrandSelect';
import { NativeDialog } from '../../ui/NativeDialog';
import { 
    X, Search, Hotel, Bike, Car, Plane, StickyNote, Plus, MapPin, Star, 
    Clock, Users, ArrowRight, Shield, UserCheck, Globe, Save, CheckCircle2, 
    Sparkles, Building2, Layers, Check, Compass
} from 'lucide-react';

interface ServiceSelectorProps {
    day: number;
    onClose: () => void;
    initialTab?: ServiceType;
    suggestedLocationId?: string;
}

export const ServiceSelector: React.FC<ServiceSelectorProps> = ({ day, onClose, initialTab = 'hotel', suggestedLocationId }) => {
    const { addItem, tripDetails, items } = useItinerary();
    const {
        masterHotels, masterActivities, masterTransports, masterLocations,
        addMasterHotel, addMasterActivity, addMasterTransport,
        masterMealPlans, masterRoomTypes
    } = useData();

    const partySize = Math.max(1, (tripDetails.adults || 2) + (tripDetails.children || 0));

    const [activeTab, setActiveTab] = useState<ServiceType>(initialTab);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterScope, setFilterScope] = useState<'day' | 'trip' | 'all'>(() => (suggestedLocationId ? 'day' : 'trip'));

    // Filter Chips state
    const [hotelRatingFilter, setHotelRatingFilter] = useState<'all' | '5' | '4' | '3'>('all');
    const [transTypeFilter, setTransTypeFilter] = useState<'all' | MasterTransportType>('all');
    const [actCategoryFilter, setActCategoryFilter] = useState<'all' | 'Sightseeing' | 'Adventure' | 'Cultural' | 'Leisure'>('all');

    // Recently added items tracking for inline feedback
    const [recentlyAddedIds, setRecentlyAddedIds] = useState<string[]>([]);
    const [lastAddedTitle, setLastAddedTitle] = useState<string | null>(null);

    // Modal state for inline Master creation
    const [showMasterCreateModal, setShowMasterCreateModal] = useState<ServiceType | null>(null);

    // Form state for creating Master Hotel
    const [newHotelName, setNewHotelName] = useState('');
    const [newHotelLocation, setNewHotelLocation] = useState('');
    const [newHotelRating, setNewHotelRating] = useState('5');
    const [newHotelPrice, setNewHotelPrice] = useState('');
    const [newHotelAddress, setNewHotelAddress] = useState('');
    const [newHotelAmenities, setNewHotelAmenities] = useState('Pool, Wifi, Breakfast');

    // Form state for creating Master Activity/Service
    const [newActName, setNewActName] = useState('');
    const [newActLocation, setNewActLocation] = useState('');
    const [newActCost, setNewActCost] = useState('');
    const [newActDuration, setNewActDuration] = useState('2 Hours');
    const [newActCategory, setNewActCategory] = useState<'Sightseeing' | 'Adventure' | 'Cultural' | 'Leisure' | 'Other'>('Sightseeing');

    // Form state for creating Master Transport/Vehicle
    const [newTransName, setNewTransName] = useState('');
    const [newTransType, setNewTransType] = useState<MasterTransportType>('SUV');
    const [newTransCapacity, setNewTransCapacity] = useState('6');
    const [newTransBaseRate, setNewTransBaseRate] = useState('');
    const [newTransRateType, setNewTransRateType] = useState<'per_day' | 'per_km'>('per_day');

    // Form state for Flight details
    const [flightTitle, setFlightTitle] = useState('Flight: Departure to Destination');
    const [flightFrom, setFlightFrom] = useState('');
    const [flightTo, setFlightTo] = useState('');
    const [flightAirline, setFlightAirline] = useState('IndiGo');
    const [flightNo, setFlightNo] = useState('6E-512');
    const [flightDepTime, setFlightDepTime] = useState('10:30');
    const [flightDuration, setFlightDuration] = useState('2h 15m');
    const [flightCost, setFlightCost] = useState('4500');
    const [flightQty, setFlightQty] = useState(() => String(partySize));

    // Custom Note state
    const [customNoteTitle, setCustomNoteTitle] = useState('');
    const [customNoteText, setCustomNoteText] = useState('');

    // Custom-entry form state for visa/guide
    const [customTitle, setCustomTitle] = useState('');
    const [customCost, setCustomCost] = useState('');
    const [saveToMaster, setSaveToMaster] = useState(false);

    // Day Items Overview
    const dayItems = useMemo(() => (items || []).filter(i => i.day === day), [items, day]);
    const dayHotelsCount = useMemo(() => dayItems.filter(i => i.type === 'hotel').length, [dayItems]);
    const dayTransportsCount = useMemo(() => dayItems.filter(i => i.type === 'transport').length, [dayItems]);
    const dayActivitiesCount = useMemo(() => dayItems.filter(i => i.type === 'activity').length, [dayItems]);
    const dayTotalNetCost = useMemo(() => dayItems.reduce((sum, item) => sum + (item.netCost || 0) * (item.quantity || 1), 0), [dayItems]);

    // Collect day-specific AND full-trip location IDs/names bidirectionally
    const { tripLocationSet, dayLocationSet, dayLocationName } = useMemo(() => {
        const tripSet = new Set<string>();
        const daySet = new Set<string>();
        let dayLocName = '';

        const addLocationValue = (targetSet: Set<string>, val?: string) => {
            if (!val || typeof val !== 'string') return;
            const trimmed = val.trim();
            if (!trimmed) return;
            targetSet.add(trimmed);
            targetSet.add(trimmed.toLowerCase());

            (masterLocations || []).forEach(loc => {
                if (!loc) return;
                const locIdStr = loc.id ? String(loc.id) : '';
                const locNameStr = loc.name ? String(loc.name) : '';
                const idMatch = locIdStr && locIdStr.toLowerCase() === trimmed.toLowerCase();
                const nameMatch = locNameStr && locNameStr.toLowerCase() === trimmed.toLowerCase();
                if (idMatch || nameMatch) {
                    if (locIdStr) { targetSet.add(locIdStr); targetSet.add(locIdStr.toLowerCase()); }
                    if (locNameStr) { targetSet.add(locNameStr); targetSet.add(locNameStr.toLowerCase()); }
                    if (loc.region) { const regStr = String(loc.region); targetSet.add(regStr); targetSet.add(regStr.toLowerCase()); }
                }
            });
        };

        addLocationValue(tripSet, tripDetails?.destination);
        const legs = tripDetails?.destinations || [];
        legs.forEach(d => addLocationValue(tripSet, d?.locationId));

        if (suggestedLocationId) {
            addLocationValue(daySet, suggestedLocationId);
            const matchedDayLoc = (masterLocations || []).find(
                l => l && (String(l.id) === String(suggestedLocationId) || l.name?.toLowerCase() === String(suggestedLocationId).toLowerCase())
            );
            dayLocName = matchedDayLoc?.name || suggestedLocationId;
        }

        if (!dayLocName && legs.length > 0) {
            let accumulatedDays = 0;
            for (const leg of legs) {
                if (!leg) continue;
                accumulatedDays += Math.max(0, leg.nights ?? 0);
                if (day <= accumulatedDays + 1) {
                    const legLocId = leg.locationId ? String(leg.locationId).toLowerCase() : '';
                    const locObj = (masterLocations || []).find(l => l && (String(l.id || '') === leg.locationId || (l.name && String(l.name).toLowerCase() === legLocId)));
                    dayLocName = locObj?.name || leg.locationId || '';
                    addLocationValue(daySet, leg.locationId);
                    break;
                }
            }
        }

        if (!dayLocName && tripDetails?.destination) {
            const destStr = String(tripDetails.destination).toLowerCase();
            const primaryLoc = (masterLocations || []).find(l => l && (String(l.id || '') === tripDetails.destination || (l.name && String(l.name).toLowerCase() === destStr)));
            dayLocName = primaryLoc?.name || tripDetails.destination || '';
            addLocationValue(daySet, tripDetails.destination);
        }

        return { tripLocationSet: tripSet, dayLocationSet: daySet, dayLocationName: dayLocName };
    }, [tripDetails?.destination, tripDetails?.destinations, masterLocations, day, suggestedLocationId]);

    const getLocName = (locId?: string) => {
        if (!locId) return '—';
        const target = String(locId).toLowerCase();
        return masterLocations?.find(l => l && (String(l.id || '') === locId || (l.name && String(l.name).toLowerCase() === target)))?.name || locId || '—';
    };

    const matchesScopeLocation = (itemLocId?: string) => {
        if (filterScope === 'all') return true;
        if (!itemLocId) return true;
        const trimmed = String(itemLocId).trim();
        const activeSet = filterScope === 'day' && dayLocationSet.size > 0 ? dayLocationSet : tripLocationSet;
        if (activeSet.size === 0) return true;
        return activeSet.has(trimmed) || activeSet.has(trimmed.toLowerCase());
    };

    // Filtered lists
    const filteredHotels = useMemo(() => {
        const query = (searchTerm || '').toLowerCase();
        let active = (masterHotels ?? []).filter(h => h && h.status === 'Active' && (h.name || '').toLowerCase().includes(query));
        if (filterScope !== 'all') {
            active = active.filter(h => matchesScopeLocation(h.locationId));
        }
        if (hotelRatingFilter !== 'all') {
            const rNum = parseInt(hotelRatingFilter, 10);
            active = active.filter(h => Math.floor(h.rating) === rNum);
        }
        return active;
    }, [masterHotels, searchTerm, filterScope, tripLocationSet, dayLocationSet, hotelRatingFilter]);

    const filteredActivities = useMemo(() => {
        const query = (searchTerm || '').toLowerCase();
        let active = (masterActivities ?? []).filter(a => a && a.status === 'Active' && (a.name || '').toLowerCase().includes(query));
        if (filterScope !== 'all') {
            active = active.filter(a => matchesScopeLocation(a.locationId));
        }
        if (actCategoryFilter !== 'all') {
            active = active.filter(a => a.category === actCategoryFilter);
        }
        return active;
    }, [masterActivities, searchTerm, filterScope, tripLocationSet, dayLocationSet, actCategoryFilter]);

    const filteredTransports = useMemo(() => {
        const query = (searchTerm || '').toLowerCase();
        let active = (masterTransports ?? []).filter(t => t && t.status === 'Active' && (t.name || '').toLowerCase().includes(query));
        if (transTypeFilter !== 'all') {
            active = active.filter(t => t.type === transTypeFilter);
        }
        return active;
    }, [masterTransports, searchTerm, transTypeFilter]);

    // Continuous Add Handler
    const handleAdd = (item: Omit<ItineraryItem, 'sellPrice'>, masterKeyId?: string) => {
        addItem(item);
        if (masterKeyId) {
            setRecentlyAddedIds(prev => [masterKeyId, ...prev]);
        }
        setLastAddedTitle(item.title);
    };

    const createHotelItem = (hotel: MasterHotel): Omit<ItineraryItem, 'sellPrice'> => {
        const sharing = tripDetails.roomSharing || 'Double';
        const mealCode = tripDetails.mealPlanCode || 'CP';
        const matchedMeal = masterMealPlans?.find(m => m.code === mealCode);
        const mealId = tripDetails.mealPlanId || matchedMeal?.id || mealCode;
        const defaultRoomType = masterRoomTypes?.find(r => r.name.toLowerCase().includes('deluxe'))?.id || masterRoomTypes?.[0]?.id || '';
        const qty = tripDetails.roomsCount || 1;

        return {
            id: createSafeId('hotel'),
            type: 'hotel',
            day,
            title: hotel.name,
            description: `${hotel.rating}★ Hotel · ${getLocName(hotel.locationId)} · ${sharing} Sharing`,
            netCost: hotel.pricePerNight,
            baseMarkupPercent: 15,
            extraMarkupFlat: 0,
            quantity: qty,
            masterId: hotel.id,
            roomTypeId: defaultRoomType,
            mealPlanId: mealId,
            roomSharing: sharing,
            time: '14:00'
        };
    };

    const createActivityItem = (activity: MasterActivity): Omit<ItineraryItem, 'sellPrice'> => ({
        id: createSafeId('act'),
        type: 'activity',
        day,
        title: activity.name,
        description: `${activity.category} · ${activity.duration} · ${getLocName(activity.locationId)}`,
        netCost: activity.cost,
        baseMarkupPercent: 15,
        extraMarkupFlat: 0,
        quantity: 1,
        duration: activity.duration,
        masterId: activity.id,
        time: '10:00'
    });

    const createTransportItem = (transport: MasterTransport): Omit<ItineraryItem, 'sellPrice'> => {
        const isPerKm = transport.rateType
            ? transport.rateType === 'per_km'
            : ((transport.baseRate || 0) > 0 && (transport.baseRate || 0) < 100);
        const calculatedNetCost = isPerKm 
            ? Math.max(2200, (transport.baseRate || 15) * 80) 
            : (transport.baseRate || 3500);

        const desc = isPerKm 
            ? `${transport.type} (${transport.capacity} Seats) · ₹${transport.baseRate}/km (Std 80km Day Package)`
            : `${transport.type} (Capacity: ${transport.capacity} Seats) · Per-Day Rate`;

        return {
            id: createSafeId('trans'),
            type: 'transport',
            day,
            title: transport.name,
            description: desc,
            netCost: calculatedNetCost,
            baseMarkupPercent: 15,
            extraMarkupFlat: 0,
            quantity: 1,
            masterId: transport.id,
            time: '09:00'
        };
    };

    const createFlightItem = (): Omit<ItineraryItem, 'sellPrice'> => ({
        id: createSafeId('flight'),
        type: 'flight',
        day,
        title: flightTitle || `${flightAirline} ${flightNo}`,
        description: `${flightAirline} (${flightNo}) · ${flightDuration}${flightFrom && flightTo ? ` · ${flightFrom} → ${flightTo}` : ''}`,
        netCost: parseFloat(flightCost) || 0,
        baseMarkupPercent: 10,
        extraMarkupFlat: 0,
        quantity: Math.max(1, parseInt(flightQty, 10) || partySize),
        time: flightDepTime || '10:00',
        duration: flightDuration || '2h',
        fromLocation: flightFrom.trim() || undefined,
        toLocation: flightTo.trim() || undefined,
        airline: flightAirline.trim() || undefined,
        flightNumber: flightNo.trim() || undefined,
    });

    const createNoteItem = (customText?: string, titleText?: string): Omit<ItineraryItem, 'sellPrice'> => ({
        id: createSafeId('note'),
        type: 'note',
        day,
        title: titleText || 'Travel Note',
        description: customText || 'Add details here...',
        netCost: 0,
        baseMarkupPercent: 0,
        extraMarkupFlat: 0,
        quantity: 1
    });

    // Master Creation Submission Handlers
    const resetMasterForms = () => {
        setNewHotelName('');
        setNewHotelLocation('');
        setNewHotelRating('5');
        setNewHotelPrice('');
        setNewHotelAddress('');
        setNewHotelAmenities('Pool, Wifi, Breakfast');
        setNewActName('');
        setNewActLocation('');
        setNewActCost('');
        setNewActDuration('2 Hours');
        setNewActCategory('Sightseeing');
        setNewTransName('');
        setNewTransType('SUV');
        setNewTransCapacity('6');
        setNewTransBaseRate('');
        setNewTransRateType('per_day');
    };

    const handleCreateMasterHotel = async () => {
        if (!newHotelName.trim()) return;
        const locId = newHotelLocation || suggestedLocationId || tripDetails.destination || (masterLocations?.[0]?.id ?? '');
        const hotelObj: MasterHotel = {
            id: createSafeId('HTL'),
            name: newHotelName.trim(),
            locationId: locId,
            rating: parseFloat(newHotelRating) || 5,
            pricePerNight: parseFloat(newHotelPrice) || 0,
            amenities: newHotelAmenities.split(',').map(s => s.trim()).filter(Boolean),
            address: newHotelAddress.trim(),
            status: 'Active'
        };
        await addMasterHotel(hotelObj);
        handleAdd(createHotelItem(hotelObj), hotelObj.id);
        setShowMasterCreateModal(null);
        resetMasterForms();
    };

    const handleCreateMasterActivity = async () => {
        if (!newActName.trim()) return;
        const locId = newActLocation || suggestedLocationId || tripDetails.destination || (masterLocations?.[0]?.id ?? '');
        const actObj: MasterActivity = {
            id: createSafeId('ACT'),
            name: newActName.trim(),
            locationId: locId,
            duration: newActDuration.trim() || '2 Hours',
            cost: parseFloat(newActCost) || 0,
            category: newActCategory,
            status: 'Active'
        };
        await addMasterActivity(actObj);
        handleAdd(createActivityItem(actObj), actObj.id);
        setShowMasterCreateModal(null);
        resetMasterForms();
    };

    const handleCreateMasterTransport = async () => {
        if (!newTransName.trim()) return;
        const transObj: MasterTransport = {
            id: createSafeId('TRN'),
            name: newTransName.trim(),
            type: newTransType,
            capacity: parseInt(newTransCapacity) || 4,
            baseRate: parseFloat(newTransBaseRate) || 0,
            rateType: newTransRateType,
            status: 'Active'
        };
        await addMasterTransport(transObj);
        handleAdd(createTransportItem(transObj), transObj.id);
        setShowMasterCreateModal(null);
        resetMasterForms();
    };

    const handleAddCustom = async (type: 'visa' | 'guide') => {
        if (!customTitle.trim()) return;
        const costVal = parseFloat(customCost) || 0;

        if (saveToMaster) {
            const locId = suggestedLocationId || tripDetails.destination || (masterLocations?.[0]?.id ?? '');
            const actObj: MasterActivity = {
                id: createSafeId('ACT'),
                name: customTitle.trim(),
                locationId: locId,
                duration: type === 'visa' ? 'Instant' : 'Full Day',
                cost: costVal,
                category: type === 'visa' ? 'Other' : 'Leisure',
                status: 'Active'
            };
            await addMasterActivity(actObj);
        }

        handleAdd({
            id: createSafeId(type),
            type,
            day,
            title: customTitle.trim(),
            description: type === 'visa' ? 'Visa / Entry Fee' : 'Local Guide & Assistance',
            netCost: costVal,
            baseMarkupPercent: 10,
            extraMarkupFlat: 0,
            quantity: type === 'visa' ? partySize : 1,
            time: '09:00'
        });
        setCustomTitle('');
        setCustomCost('');
    };

    const tabs: { id: ServiceType; label: string; count?: number; icon: React.ReactNode }[] = [
        { id: 'hotel', label: 'Hotels', count: filteredHotels.length, icon: <Hotel size={14} /> },
        { id: 'transport', label: 'Transport', count: filteredTransports.length, icon: <Car size={14} /> },
        { id: 'activity', label: 'Activities', count: filteredActivities.length, icon: <Bike size={14} /> },
        { id: 'flight', label: 'Flight', icon: <Plane size={14} /> },
        { id: 'visa', label: 'Visa / Fees', icon: <Shield size={14} /> },
        { id: 'guide', label: 'Guide', icon: <UserCheck size={14} /> },
        { id: 'note', label: 'Notes & Tips', icon: <StickyNote size={14} /> },
    ];

    const notePresets = [
        { title: 'Hotel Check-in Policy', desc: 'Standard check-in time is 14:00. Early check-in subject to room availability.' },
        { title: 'Airport Placard Pick-up', desc: 'Uniformed driver will wait at arrival exit gate holding client name placard.' },
        { title: 'Monument Dress Code & IDs', desc: 'Carry original ID/Passport for all check-ins. Modest attire advised for shrines.' },
        { title: 'Baggage Transfer Notice', desc: 'Luggage will be transported directly from hotel to onward vehicle.' },
        { title: 'Evening Free for Shopping', desc: 'Explore local traditional bazaars and handicraft emporiums at leisure.' },
        { title: 'Checkout & Airport Drop', desc: 'Complete checkout by 11:00 AM before departure airport transfer.' }
    ];

    const showSearch = ['hotel', 'activity', 'transport'].includes(activeTab);
    const showDestFilter = ['hotel', 'activity'].includes(activeTab);
    const hasDestFilter = showDestFilter && (dayLocationSet.size > 0 || tripLocationSet.size > 0);
    const isFiltered = hasDestFilter && filterScope !== 'all';

    return (
        <NativeDialog
            isOpen={true}
            onClose={onClose}
            ariaLabel={`Add Services to Day ${day}`}
            className="max-w-2xl sm:max-w-3xl w-full max-h-[85vh] rounded-2xl bg-white dark:bg-[#121B22] border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        >

                {/* ── TOP HEADER BAR ── */}
                <div className="px-4 py-2.5 sm:px-5 sm:py-3 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center bg-slate-50/80 dark:bg-[#16222C] shrink-0">
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-0.5">
                            <span className="px-2 py-0.2 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-extrabold text-[10px] uppercase tracking-wide border border-amber-200 dark:border-amber-800">
                                Day {day} Itinerary
                            </span>
                            {dayLocationName && (
                                <span className="flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                                    <MapPin size={11} className="text-amber-500 shrink-0" /> {dayLocationName}
                                </span>
                            )}
                        </div>
                        <h3 className="font-black text-base sm:text-lg text-slate-900 dark:text-white flex items-center gap-2">
                            Add Services to Day {day}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                            Currently: <span className="font-bold text-slate-700 dark:text-slate-300">{dayItems.length} service{dayItems.length !== 1 ? 's' : ''}</span>
                            {dayHotelsCount > 0 && ` (${dayHotelsCount} Hotel)`}
                            {dayTransportsCount > 0 && ` (${dayTransportsCount} Cab)`}
                            {dayActivitiesCount > 0 && ` (${dayActivitiesCount} Activity)`}
                        </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {recentlyAddedIds.length > 0 && (
                            <div className="hidden sm:flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold animate-in fade-in">
                                <Check size={12} className="stroke-[3]" />
                                <span>{recentlyAddedIds.length} Added</span>
                            </div>
                        )}
                        <button 
                            onClick={onClose} 
                            className="size-8 sm:size-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center transition-colors text-slate-500 dark:text-slate-300 shadow-xs"
                            title="Close"
                        >
                            <X size={16} />
                        </button>
                    </div>
                </div>

                {/* ── CATEGORY PILL NAVIGATION TABS ── */}
                <div className="bg-white dark:bg-[#121B22] border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 py-1.5 overflow-x-auto no-scrollbar shrink-0">
                    <div className="flex items-center gap-1 min-w-max">
                        {tabs.map(tab => {
                            const isActive = activeTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    onClick={() => {
                                        setActiveTab(tab.id);
                                        setSearchTerm('');
                                        setFilterScope(suggestedLocationId ? 'day' : 'trip');
                                        setCustomTitle('');
                                        setCustomCost('');
                                        setShowMasterCreateModal(null);
                                    }}
                                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                                        isActive
                                            ? 'bg-indigo-600 text-white shadow-xs'
                                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                                    }`}
                                >
                                    {tab.icon}
                                    <span>{tab.label}</span>
                                    {tab.count !== undefined && (
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                                            isActive 
                                                ? 'bg-white/25 text-white' 
                                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                        }`}>
                                            {tab.count}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* ── TOOLBAR: SEARCH & SUB-FILTERS ── */}
                <div className="px-4 py-2 sm:px-5 sm:py-2.5 bg-slate-50/50 dark:bg-[#101820] border-b border-slate-200 dark:border-slate-800 shrink-0 space-y-2">
                    {showSearch && (
                        <div className="flex flex-col sm:flex-row gap-2">
                            {/* Search bar */}
                            <div className="relative flex-1">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                                <input
                                    placeholder={`Search ${activeTab === 'transport' ? 'vehicles (Sedan, Innova)...' : activeTab === 'hotel' ? 'hotels by name...' : 'activities...'}`}
                                    value={searchTerm}
                                    onChange={e => setSearchTerm(e.target.value)}
                                    className="w-full bg-white dark:bg-[#18232D] border border-slate-200 dark:border-slate-700 rounded-lg pl-9 pr-8 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500 shadow-xs"
                                    autoFocus
                                />
                                {searchTerm && (
                                    <button 
                                        onClick={() => setSearchTerm('')} 
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                    >
                                        <X size={13} />
                                    </button>
                                )}
                            </div>

                            {/* Add to Master DB Button */}
                            <button
                                onClick={() => setShowMasterCreateModal(activeTab)}
                                className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 font-bold rounded-lg text-xs flex items-center justify-center gap-1.5 shrink-0 transition-all shadow-xs"
                                title={`Add new ${activeTab} to system masters`}
                            >
                                <Plus size={14} className="stroke-[3]" />
                                <span>New {activeTab.charAt(0).toUpperCase() + activeTab.slice(1)} to Master</span>
                            </button>
                        </div>
                    )}

                    {/* SUB-FILTER CHIPS */}
                    {activeTab === 'hotel' && (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">Star:</span>
                                {[
                                    { id: 'all', label: 'All' },
                                    { id: '5', label: '⭐ 5 Star' },
                                    { id: '4', label: '⭐ 4 Star' },
                                    { id: '3', label: '⭐ 3 Star' },
                                ].map(f => (
                                    <button
                                        key={f.id}
                                        onClick={() => setHotelRatingFilter(f.id as any)}
                                        className={`px-2 py-0.5 text-[11px] font-bold rounded-md border transition-all ${
                                            hotelRatingFilter === f.id
                                                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-transparent shadow-xs'
                                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                        }`}
                                    >
                                        {f.label}
                                    </button>
                                ))}
                            </div>

                            {hasDestFilter && (
                                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0">
                                    {dayLocationSet.size > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setFilterScope('day')}
                                            className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all ${
                                                filterScope === 'day' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            Day: {dayLocationName || 'City'}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setFilterScope('trip')}
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all ${
                                            filterScope === 'trip' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        Route
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setFilterScope('all')}
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all ${
                                            filterScope === 'all' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        All
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'transport' && (
                        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pt-0.5">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">Category:</span>
                            {['all', 'Sedan', 'SUV', 'Tempo Traveller', 'Bus'].map(cat => (
                                <button
                                    key={cat}
                                    onClick={() => setTransTypeFilter(cat as any)}
                                    className={`px-2 py-0.5 text-[11px] font-bold rounded-md border transition-all ${
                                        transTypeFilter === cat
                                            ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-transparent shadow-xs'
                                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                    }`}
                                >
                                    {cat === 'all' ? 'All Vehicles' : cat}
                                </button>
                            ))}
                        </div>
                    )}

                    {activeTab === 'activity' && (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">Type:</span>
                                {['all', 'Sightseeing', 'Adventure', 'Cultural', 'Leisure'].map(cat => (
                                    <button
                                        key={cat}
                                        onClick={() => setActCategoryFilter(cat as any)}
                                        className={`px-2 py-0.5 text-[11px] font-bold rounded-md border transition-all ${
                                            actCategoryFilter === cat
                                                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-transparent shadow-xs'
                                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                        }`}
                                    >
                                        {cat === 'all' ? 'All Types' : cat}
                                    </button>
                                ))}
                            </div>

                            {hasDestFilter && (
                                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0">
                                    {dayLocationSet.size > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setFilterScope('day')}
                                            className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all ${
                                                filterScope === 'day' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            Day: {dayLocationName || 'City'}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setFilterScope('trip')}
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all ${
                                            filterScope === 'trip' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        Route
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setFilterScope('all')}
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all ${
                                            filterScope === 'all' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        All
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* ── MAIN CONTENT AREA (SLIM LIST VIEW - NO OVERFLOW OR DISTORTION) ── */}
                <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 bg-slate-100/50 dark:bg-[#0E151B]">

                    {/* 1. HOTELS LIST VIEW */}
                    {activeTab === 'hotel' && (
                        <div className="flex flex-col gap-2">
                            {filteredHotels.map(hotel => {
                                const isAdded = recentlyAddedIds.includes(hotel.id);
                                return (
                                    <div 
                                        key={hotel.id} 
                                        className={`bg-white dark:bg-[#18232D] px-3.5 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-3 group shadow-xs hover:shadow-sm ${
                                            isAdded 
                                                ? 'border-emerald-400 ring-1 ring-emerald-400/30 bg-emerald-50/20 dark:bg-emerald-950/10' 
                                                : 'border-slate-200/80 dark:border-slate-800 hover:border-indigo-500/50'
                                        }`}
                                    >
                                        {/* Left: Fixed-dimension Thumbnail + Hotel Info */}
                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                            {/* Thumbnail - FIXED 64px x 56px so it can NEVER distort */}
                                            <div className="w-16 h-14 min-w-[64px] min-h-[56px] max-w-[64px] max-h-[56px] rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0 overflow-hidden border border-slate-200/60 dark:border-slate-700 relative">
                                                {hotel.image ? (
                                                    <img src={hotel.image} className="w-full h-full object-cover block rounded-lg" alt={hotel.name} />
                                                ) : (
                                                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                                                        <Hotel size={18} />
                                                    </div>
                                                )}
                                            </div>

                                            {/* Info */}
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors truncate">
                                                        {hotel.name}
                                                    </h4>
                                                    <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 text-[10px] font-black flex items-center gap-0.5 shrink-0">
                                                        <Star size={9} className="fill-amber-400 text-amber-400" /> {hotel.rating}
                                                    </span>
                                                    {hotel.locationId && (
                                                        <span className="text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-0.5 truncate">
                                                            <MapPin size={10} className="text-amber-500 shrink-0" /> {getLocName(hotel.locationId)}
                                                        </span>
                                                    )}
                                                </div>
                                                
                                                {/* Inclusions & Sharing Badges */}
                                                <div className="flex items-center gap-1 mt-1 overflow-hidden max-h-5 flex-wrap">
                                                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border truncate ${
                                                        tripDetails.roomSharing === 'Triple'
                                                            ? 'text-amber-800 bg-amber-100 border-amber-300 font-black'
                                                            : 'text-stone-700 bg-stone-100 dark:bg-slate-800 border-stone-200 dark:border-slate-700'
                                                    }`}>
                                                        {tripDetails.roomSharing === 'Triple' ? '👥+1 Triple Sharing' : `${tripDetails.roomSharing || 'Double'} Sharing`}
                                                    </span>
                                                    <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 truncate">
                                                        🍽️ {tripDetails.mealPlanCode || 'CP'} Plan
                                                    </span>
                                                    {(hotel.amenities || ['Wifi', 'AC']).slice(0, 2).map((a, i) => (
                                                        <span key={i} className="text-[9px] font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200/60 dark:border-slate-700/60 truncate">
                                                            {a}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Right: Price & Add Button */}
                                        <div className="flex items-center gap-3 shrink-0 pl-1">
                                            <div className="text-right">
                                                <div className="font-black text-xs sm:text-sm text-slate-900 dark:text-white">
                                                    ₹{Math.round(hotel.pricePerNight || 0).toLocaleString('en-IN')}
                                                </div>
                                                <span className="text-[9px] font-bold text-slate-400 block">per night</span>
                                            </div>

                                            <button 
                                                onClick={() => handleAdd(createHotelItem(hotel), hotel.id)}
                                                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1 shadow-xs active:scale-95 whitespace-nowrap ${
                                                    isAdded
                                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                                        : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                                }`}
                                            >
                                                {isAdded ? (
                                                    <>
                                                        <Check size={12} className="stroke-[3]" /> Added
                                                    </>
                                                ) : (
                                                    <>
                                                        <Plus size={12} className="stroke-[3]" /> Add
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    {activeTab === 'hotel' && filteredHotels.length === 0 && (
                        <EmptyState
                            label={isFiltered ? `No hotels cataloged for ${dayLocationName || 'this destination'}` : 'No hotels found'}
                            sub={isFiltered ? 'Switch to "Show All" or create a new hotel in Masters' : 'Add hotel directly to Master database'}
                            onCreate={() => setShowMasterCreateModal('hotel')}
                            buttonLabel="Add New Hotel to Master"
                        />
                    )}

                    {/* 2. TRANSPORT LIST VIEW */}
                    {activeTab === 'transport' && (
                        <div className="flex flex-col gap-2">
                            {filteredTransports.map(trans => {
                                const isAdded = recentlyAddedIds.includes(trans.id);
                                const isPerKm = trans.rateType
                                    ? trans.rateType === 'per_km'
                                    : ((trans.baseRate || 0) > 0 && (trans.baseRate || 0) < 100);
                                const estPackage = isPerKm 
                                    ? Math.max(2200, (trans.baseRate || 15) * 80) 
                                    : (trans.baseRate || 3500);
                                const fitsParty = (trans.capacity || 4) >= partySize;

                                return (
                                    <div 
                                        key={trans.id} 
                                        className={`bg-white dark:bg-[#18232D] px-3.5 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-3 group shadow-xs hover:shadow-sm ${
                                            isAdded 
                                                ? 'border-emerald-400 ring-1 ring-emerald-400/30 bg-emerald-50/20 dark:bg-emerald-950/10' 
                                                : 'border-slate-200/80 dark:border-slate-800 hover:border-emerald-500/50'
                                        }`}
                                    >
                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                            <div className="w-14 h-12 min-w-[56px] min-h-[48px] max-w-[56px] max-h-[48px] rounded-lg bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-emerald-950/40 dark:to-teal-950/20 border border-emerald-100 dark:border-emerald-800/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                                                <Car size={20} />
                                            </div>

                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate">
                                                        {trans.name}
                                                    </h4>
                                                    <span className="px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold uppercase shrink-0">
                                                        {trans.type}
                                                    </span>
                                                    <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0">
                                                        <Users size={10} /> {trans.capacity} Seats
                                                    </span>
                                                    <span className={`text-[9px] font-black px-1.5 py-0.5 rounded border shrink-0 ${
                                                        fitsParty
                                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                            : 'bg-amber-50 text-amber-800 border-amber-200'
                                                    }`}>
                                                        {fitsParty ? `✓ Fits ${partySize} Pax` : `⚠ Tight for ${partySize} Pax`}
                                                    </span>
                                                </div>

                                                <p className="text-[10px] sm:text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 flex items-center gap-1.5 truncate">
                                                    <span>Air Conditioned</span>
                                                    <span>•</span>
                                                    <span>Chauffeur Included</span>
                                                </p>
                                            </div>
                                        </div>

                                        {/* Right: Rate & Add Button */}
                                        <div className="flex items-center gap-3 shrink-0 pl-1">
                                            <div className="text-right">
                                                {isPerKm ? (
                                                    <>
                                                        <div className="flex items-baseline justify-end gap-1 font-black text-xs sm:text-sm text-slate-900 dark:text-white">
                                                            <span>₹{trans.baseRate}</span>
                                                            <span className="text-[9px] font-bold text-slate-400">/ km</span>
                                                        </div>
                                                        <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 block">
                                                            Est. 80km: ₹{estPackage.toLocaleString('en-IN')}
                                                        </span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <div className="font-black text-xs sm:text-sm text-slate-900 dark:text-white">
                                                            ₹{Math.round(trans.baseRate || 0).toLocaleString('en-IN')}
                                                        </div>
                                                        <span className="text-[9px] font-bold text-slate-400 block">per day</span>
                                                    </>
                                                )}
                                            </div>

                                            <button 
                                                onClick={() => handleAdd(createTransportItem(trans), trans.id)}
                                                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1 shadow-xs active:scale-95 whitespace-nowrap ${
                                                    isAdded
                                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                                }`}
                                            >
                                                {isAdded ? (
                                                    <>
                                                        <Check size={12} className="stroke-[3]" /> Added
                                                    </>
                                                ) : (
                                                    <>
                                                        <Plus size={12} className="stroke-[3]" /> Add
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    {activeTab === 'transport' && filteredTransports.length === 0 && (
                        <EmptyState
                            label="No vehicles found matching filter"
                            sub="Add custom cabs, SUVs, or Tempo Travellers to Master database"
                            onCreate={() => setShowMasterCreateModal('transport')}
                            buttonLabel="Add New Vehicle to Master"
                        />
                    )}

                    {/* 3. ACTIVITIES LIST VIEW */}
                    {activeTab === 'activity' && (
                        <div className="flex flex-col gap-2">
                            {filteredActivities.map(act => {
                                const isAdded = recentlyAddedIds.includes(act.id);
                                return (
                                    <div 
                                        key={act.id} 
                                        className={`bg-white dark:bg-[#18232D] px-3.5 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-3 group shadow-xs hover:shadow-sm ${
                                            isAdded 
                                                ? 'border-emerald-400 ring-1 ring-emerald-400/30 bg-emerald-50/20 dark:bg-emerald-950/10' 
                                                : 'border-slate-200/80 dark:border-slate-800 hover:border-orange-500/50'
                                        }`}
                                    >
                                        {/* Left: Fixed Thumbnail + Info */}
                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                            <div className="w-16 h-14 min-w-[64px] min-h-[56px] max-w-[64px] max-h-[56px] rounded-lg bg-orange-50 dark:bg-orange-950/30 border border-orange-100 dark:border-orange-800/40 shrink-0 overflow-hidden flex items-center justify-center text-orange-500">
                                                {act.image ? (
                                                    <img src={act.image} className="w-full h-full object-cover block rounded-lg" alt={act.name} />
                                                ) : (
                                                    <Bike size={18} />
                                                )}
                                            </div>

                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white group-hover:text-orange-600 dark:group-hover:text-orange-400 transition-colors truncate">
                                                        {act.name}
                                                    </h4>
                                                    <span className="px-1.5 py-0.2 rounded bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 text-[10px] font-extrabold uppercase shrink-0">
                                                        {act.category}
                                                    </span>
                                                    <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0">
                                                        <Clock size={10} /> {act.duration}
                                                    </span>
                                                </div>

                                                <p className="text-[10px] sm:text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5 truncate">
                                                    <MapPin size={10} className="text-amber-500 shrink-0" /> {getLocName(act.locationId)}
                                                </p>
                                            </div>
                                        </div>

                                        {/* Right: Cost & Add Button */}
                                        <div className="flex items-center gap-3 shrink-0 pl-1">
                                            <div className="text-right">
                                                <div className="font-black text-xs sm:text-sm text-slate-900 dark:text-white">
                                                    ₹{Math.round(act.cost || 0).toLocaleString('en-IN')}
                                                </div>
                                                <span className="text-[9px] font-bold text-slate-400 block">per person</span>
                                            </div>

                                            <button 
                                                onClick={() => handleAdd(createActivityItem(act), act.id)}
                                                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all flex items-center gap-1 shadow-xs active:scale-95 whitespace-nowrap ${
                                                    isAdded
                                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                                        : 'bg-orange-600 hover:bg-orange-700 text-white'
                                                }`}
                                            >
                                                {isAdded ? (
                                                    <>
                                                        <Check size={12} className="stroke-[3]" /> Added
                                                    </>
                                                ) : (
                                                    <>
                                                        <Plus size={12} className="stroke-[3]" /> Add
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    {activeTab === 'activity' && filteredActivities.length === 0 && (
                        <EmptyState
                            label={isFiltered ? `No activities found in ${dayLocationName || 'this destination'}` : 'No activities found'}
                            sub={isFiltered ? 'Switch to "Show All" or create a new activity in Masters' : 'Add activity directly to Master database'}
                            onCreate={() => setShowMasterCreateModal('activity')}
                            buttonLabel="Add New Activity to Master"
                        />
                    )}

                    {/* 4. FLIGHT TAB */}
                    {activeTab === 'flight' && (
                        <div className="max-w-lg mx-auto py-3">
                            <div className="bg-white dark:bg-[#18232D] p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                                <div className="flex items-center gap-2.5 mb-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                                    <div className="size-10 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 rounded-xl flex items-center justify-center border border-blue-200 dark:border-blue-800">
                                        <Plane size={20} />
                                    </div>
                                    <div>
                                        <h4 className="font-black text-sm text-slate-900 dark:text-white">Schedule Flight for Day {day}</h4>
                                        <p className="text-[11px] text-slate-400">Configure departure, flight number, and net ticket cost.</p>
                                    </div>
                                </div>

                                <div className="space-y-2.5">
                                    <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Flight Route / Label</label>
                                        <input
                                            type="text"
                                            value={flightTitle}
                                            onChange={e => setFlightTitle(e.target.value)}
                                            placeholder="e.g. Flight: Delhi (DEL) to Jaipur (JAI)"
                                            className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
                                        />
                                    </div>

                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">From Airport / City</label>
                                            <input
                                                type="text"
                                                value={flightFrom}
                                                onChange={e => setFlightFrom(e.target.value)}
                                                placeholder="e.g. DEL (Delhi)"
                                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">To Airport / City</label>
                                            <input
                                                type="text"
                                                value={flightTo}
                                                onChange={e => setFlightTo(e.target.value)}
                                                placeholder="e.g. SXR (Srinagar)"
                                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Airline</label>
                                            <input
                                                type="text"
                                                value={flightAirline}
                                                onChange={e => setFlightAirline(e.target.value)}
                                                placeholder="e.g. IndiGo"
                                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Flight Number</label>
                                            <input
                                                type="text"
                                                value={flightNo}
                                                onChange={e => setFlightNo(e.target.value)}
                                                placeholder="e.g. 6E-512"
                                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Dep Time</label>
                                            <input
                                                type="time"
                                                value={flightDepTime}
                                                onChange={e => setFlightDepTime(e.target.value)}
                                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Duration</label>
                                            <input
                                                type="text"
                                                value={flightDuration}
                                                onChange={e => setFlightDuration(e.target.value)}
                                                placeholder="2h 15m"
                                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Per-Pax Cost (₹)</label>
                                            <input
                                                type="number"
                                                value={flightCost}
                                                onChange={e => setFlightCost(e.target.value)}
                                                placeholder="4500"
                                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Passengers</label>
                                            <input
                                                type="number"
                                                min={1}
                                                value={flightQty}
                                                onChange={e => setFlightQty(e.target.value)}
                                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none"
                                            />
                                        </div>
                                    </div>

                                    <button
                                        onClick={() => handleAdd(createFlightItem())}
                                        className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 mt-2"
                                    >
                                        <Plus size={14} strokeWidth={3} />
                                        <span>Add Flight ({flightQty} Pax) to Day {day}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* 5. VISA TAB */}
                    {activeTab === 'visa' && (
                        <CustomEntryForm
                            icon={<Shield size={24} />}
                            color="purple"
                            title="Add Visa / Border Permit Fee"
                            description="Add visa processing, border clearance, or monument entry permits."
                            valueName={customTitle}
                            valueCost={customCost}
                            onChangeName={setCustomTitle}
                            onChangeCost={setCustomCost}
                            saveToMaster={saveToMaster}
                            onToggleSaveToMaster={setSaveToMaster}
                            onAdd={() => handleAddCustom('visa')}
                            placeholder="e.g. Tourist E-Visa (Single Entry)"
                            day={day}
                        />
                    )}

                    {/* 6. GUIDE TAB */}
                    {activeTab === 'guide' && (
                        <CustomEntryForm
                            icon={<UserCheck size={24} />}
                            color="teal"
                            title="Add Local Guide / Escort"
                            description="Add a government-approved local escort or language interpreter."
                            valueName={customTitle}
                            valueCost={customCost}
                            onChangeName={setCustomTitle}
                            onChangeCost={setCustomCost}
                            saveToMaster={saveToMaster}
                            onToggleSaveToMaster={setSaveToMaster}
                            onAdd={() => handleAddCustom('guide')}
                            placeholder="e.g. Full Day English Speaking Escort"
                            day={day}
                        />
                    )}

                    {/* 7. NOTES & LOGISTICS TAB */}
                    {activeTab === 'note' && (
                        <div className="py-1 space-y-4">
                            {/* Custom Note Creation Box */}
                            <div className="bg-amber-50/70 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-amber-200 dark:border-slate-700 space-y-2.5">
                                <h3 className="text-xs font-black uppercase tracking-wider text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                                    <StickyNote size={13} /> Write Custom Note / Day Advisory
                                </h3>
                                <input
                                    type="text"
                                    value={customNoteTitle}
                                    onChange={e => setCustomNoteTitle(e.target.value)}
                                    placeholder="Note title (e.g. Early Morning Ferry Instructions)"
                                    className="w-full bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-400"
                                />
                                <textarea
                                    rows={2}
                                    value={customNoteText}
                                    onChange={e => setCustomNoteText(e.target.value)}
                                    placeholder="Enter custom logistics note, dress code, or timing reminder..."
                                    className="w-full bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 outline-none focus:ring-2 focus:ring-amber-400 resize-none"
                                />
                                <button
                                    type="button"
                                    disabled={!customNoteTitle.trim() && !customNoteText.trim()}
                                    onClick={() => {
                                        handleAdd(createNoteItem(customNoteText.trim() || customNoteTitle.trim(), customNoteTitle.trim() || 'Travel Note'));
                                        setCustomNoteTitle('');
                                        setCustomNoteText('');
                                    }}
                                    className="px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-white font-black text-xs rounded-xl flex items-center gap-1.5 shadow-xs"
                                >
                                    <Plus size={13} strokeWidth={3} /> Add Custom Note to Day {day}
                                </button>
                            </div>

                            <div className="text-center max-w-md mx-auto">
                                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-300">Or Pick a Quick Preset</h4>
                            </div>

                            <div className="flex flex-col gap-1.5">
                                {notePresets.map((preset, idx) => (
                                    <button
                                        key={idx}
                                        type="button"
                                        onClick={() => handleAdd(createNoteItem(preset.desc, preset.title))}
                                        className="w-full text-left bg-white dark:bg-[#18232D] px-3.5 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 hover:border-amber-400 hover:shadow-xs transition-all cursor-pointer group flex items-center justify-between gap-3"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <h5 className="font-bold text-xs text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors flex items-center gap-1.5">
                                                <Sparkles size={12} className="text-amber-500 shrink-0" />
                                                {preset.title}
                                            </h5>
                                            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">{preset.desc}</p>
                                        </div>
                                        <div className="shrink-0 text-right">
                                            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 group-hover:underline flex items-center gap-0.5">
                                                <Plus size={12} className="stroke-[3]" /> Add
                                            </span>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* ── STICKY BOTTOM ACTION DOCK ── */}
                <div className="px-4 py-2.5 sm:px-5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#16222C] flex items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 min-w-0">
                        <span className="size-2 rounded-full bg-emerald-500 animate-pulse shrink-0"></span>
                        <span className="truncate">
                            Day {day} Total: <span className="font-bold text-slate-900 dark:text-white">{dayItems.length} service{dayItems.length !== 1 ? 's' : ''}</span>
                            {' • '}
                            <span className="font-bold text-slate-900 dark:text-white">₹{dayTotalNetCost.toLocaleString('en-IN')}</span> Net
                        </span>
                        {lastAddedTitle && (
                            <span className="hidden md:inline text-emerald-600 dark:text-emerald-400 text-[10px] font-bold ml-1 truncate">
                                (Added: {lastAddedTitle})
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            onClick={onClose}
                            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-600 text-white dark:text-slate-950 font-bold text-xs rounded-xl shadow-xs transition-all flex items-center justify-center gap-1.5"
                        >
                            <Check size={13} className="stroke-[3]" />
                            <span>Done &amp; Return to Day {day}</span>
                        </button>
                    </div>
                </div>

            {/* ── INLINE MASTER CREATION SUB-MODAL ── */}
            <NativeDialog
                isOpen={Boolean(showMasterCreateModal)}
                onClose={() => setShowMasterCreateModal(null)}
                ariaLabel={`Add new ${showMasterCreateModal || 'service'} to Master catalog`}
                className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1A2633] shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 max-h-[85vh] flex flex-col"
            >
                {showMasterCreateModal && (
                    <>
                        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-[#0B1116]">
                            <div className="flex items-center gap-2">
                                <span className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600">
                                    <Building2 size={16} />
                                </span>
                                <h4 className="font-bold text-xs text-slate-900 dark:text-white">
                                    Add New {showMasterCreateModal.charAt(0).toUpperCase() + showMasterCreateModal.slice(1)} to Master DB
                                </h4>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowMasterCreateModal(null)}
                                aria-label="Close Master Creation Dialog"
                                className="size-7 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-400"
                            >
                                <X size={15} />
                            </button>
                        </div>

                        <div className="p-3.5 space-y-2.5 overflow-y-auto">
                            {/* HOTEL FORM */}
                            {showMasterCreateModal === 'hotel' && (
                                <>
                                    <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Hotel Name *</label>
                                        <input
                                            type="text"
                                            value={newHotelName}
                                            onChange={e => setNewHotelName(e.target.value)}
                                            placeholder="e.g. Taj Lake Palace"
                                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500"
                                            autoFocus
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Location</label>
                                        <BrandSelect
                                            value={newHotelLocation}
                                            onChange={e => setNewHotelLocation(e.target.value)}
                                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                        >
                                            <option value="">Select Location</option>
                                            {masterLocations.map(loc => (
                                                <option key={loc.id} value={loc.id}>{loc.name} ({loc.region})</option>
                                            ))}
                                        </BrandSelect>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Rating (Stars)</label>
                                            <BrandSelect
                                                value={newHotelRating}
                                                onChange={e => setNewHotelRating(e.target.value)}
                                                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                            >
                                                <option value="5">5 Star</option>
                                                <option value="4">4 Star</option>
                                                <option value="3">3 Star</option>
                                                <option value="2">2 Star</option>
                                            </BrandSelect>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Price / Night (₹)</label>
                                            <input
                                                type="number"
                                                value={newHotelPrice}
                                                onChange={e => setNewHotelPrice(e.target.value)}
                                                placeholder="e.g. 12000"
                                                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Address / Area</label>
                                        <input
                                            type="text"
                                            value={newHotelAddress}
                                            onChange={e => setNewHotelAddress(e.target.value)}
                                            placeholder="e.g. Pichola Lake, Udaipur"
                                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Amenities</label>
                                        <input
                                            type="text"
                                            value={newHotelAmenities}
                                            onChange={e => setNewHotelAmenities(e.target.value)}
                                            placeholder="Pool, Wifi, Spa"
                                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                        />
                                    </div>
                                    <button
                                        onClick={handleCreateMasterHotel}
                                        disabled={!newHotelName.trim()}
                                        className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 mt-2"
                                    >
                                        <Save size={13} /> Save to Master & Add to Day {day}
                                    </button>
                                </>
                            )}

                            {/* ACTIVITY FORM */}
                            {showMasterCreateModal === 'activity' && (
                                <>
                                    <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Activity Name *</label>
                                        <input
                                            type="text"
                                            value={newActName}
                                            onChange={e => setNewActName(e.target.value)}
                                            placeholder="e.g. Desert Safari & Cultural Night"
                                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500"
                                            autoFocus
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Location</label>
                                        <BrandSelect
                                            value={newActLocation}
                                            onChange={e => setNewActLocation(e.target.value)}
                                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                        >
                                            <option value="">Select Location</option>
                                            {masterLocations.map(loc => (
                                                <option key={loc.id} value={loc.id}>{loc.name} ({loc.region})</option>
                                            ))}
                                        </BrandSelect>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Cost (₹)</label>
                                            <input
                                                type="number"
                                                value={newActCost}
                                                onChange={e => setNewActCost(e.target.value)}
                                                placeholder="e.g. 2500"
                                                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Duration</label>
                                            <input
                                                type="text"
                                                value={newActDuration}
                                                onChange={e => setNewActDuration(e.target.value)}
                                                placeholder="e.g. 3 Hours"
                                                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Category</label>
                                        <BrandSelect
                                            value={newActCategory}
                                            onChange={e => setNewActCategory(e.target.value as any)}
                                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                        >
                                            <option value="Sightseeing">Sightseeing</option>
                                            <option value="Adventure">Adventure</option>
                                            <option value="Cultural">Cultural</option>
                                            <option value="Leisure">Leisure</option>
                                            <option value="Other">Other</option>
                                        </BrandSelect>
                                    </div>
                                    <button
                                        onClick={handleCreateMasterActivity}
                                        disabled={!newActName.trim()}
                                        className="w-full py-2.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 mt-2"
                                    >
                                        <Save size={13} /> Save to Master & Add to Day {day}
                                    </button>
                                </>
                            )}

                            {/* TRANSPORT FORM */}
                            {showMasterCreateModal === 'transport' && (
                                <>
                                    <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Vehicle Name *</label>
                                        <input
                                            type="text"
                                            value={newTransName}
                                            onChange={e => setNewTransName(e.target.value)}
                                            placeholder="e.g. Innova Crysta / Urbania"
                                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500"
                                            autoFocus
                                        />
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Vehicle Type</label>
                                            <BrandSelect
                                                value={newTransType}
                                                onChange={e => setNewTransType(e.target.value as any)}
                                                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                            >
                                                <option value="SUV">SUV</option>
                                                <option value="Sedan">Sedan</option>
                                                <option value="Tempo Traveller">Tempo Traveller</option>
                                                <option value="Bus">Bus</option>
                                                <option value="Hatchback">Hatchback</option>
                                            </BrandSelect>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Capacity (Seats)</label>
                                            <input
                                                type="number"
                                                value={newTransCapacity}
                                                onChange={e => setNewTransCapacity(e.target.value)}
                                                placeholder="e.g. 6"
                                                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                            />
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Rate Basis</label>
                                            <BrandSelect
                                                value={newTransRateType}
                                                onChange={e => setNewTransRateType(e.target.value as 'per_day' | 'per_km')}
                                                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                            >
                                                <option value="per_day">Per Day Charter</option>
                                                <option value="per_km">Per Kilometer (₹/km)</option>
                                            </BrandSelect>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                                                {newTransRateType === 'per_km' ? 'Rate per km (₹)' : 'Rate per Day (₹)'}
                                            </label>
                                            <input
                                                type="number"
                                                value={newTransBaseRate}
                                                onChange={e => setNewTransBaseRate(e.target.value)}
                                                placeholder={newTransRateType === 'per_km' ? 'e.g. 22' : 'e.g. 3500'}
                                                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold outline-none text-slate-900 dark:text-white"
                                            />
                                        </div>
                                    </div>
                                    <button
                                        onClick={handleCreateMasterTransport}
                                        disabled={!newTransName.trim()}
                                        className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 mt-2"
                                    >
                                        <Save size={13} /> Save to Master &amp; Add to Day {day}
                                    </button>
                                </>
                            )}
                        </div>
                    </>
                )}
            </NativeDialog>
        </NativeDialog>
    );
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

const EmptyState: React.FC<{
    label: string;
    sub: string;
    onCreate?: () => void;
    buttonLabel?: string;
}> = ({ label, sub, onCreate, buttonLabel }) => (
    <div className="text-center py-10 px-4">
        <div className="size-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-2.5">
            <Compass size={24} />
        </div>
        <p className="font-bold text-slate-700 dark:text-slate-300 text-xs sm:text-sm">{label}</p>
        <p className="text-[11px] text-slate-400 mt-0.5 mb-3 max-w-xs mx-auto">{sub}</p>
        {onCreate && (
            <button
                onClick={onCreate}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-lg shadow-xs transition-all inline-flex items-center gap-1 active:scale-95"
            >
                <Plus size={13} strokeWidth={3} />
                {buttonLabel || 'Add to Master Database'}
            </button>
        )}
    </div>
);

const CustomEntryForm: React.FC<{
    icon: React.ReactNode;
    color: 'purple' | 'teal';
    title: string;
    description: string;
    placeholder: string;
    valueName: string;
    valueCost: string;
    day: number;
    saveToMaster?: boolean;
    onToggleSaveToMaster?: (v: boolean) => void;
    onChangeName: (v: string) => void;
    onChangeCost: (v: string) => void;
    onAdd: () => void;
}> = ({ icon, color, title, description, placeholder, valueName, valueCost, day, saveToMaster, onToggleSaveToMaster, onChangeName, onChangeCost, onAdd }) => {
    const colorMap = {
        purple: 'bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-800',
        teal: 'bg-teal-50 dark:bg-teal-950/40 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-800',
    };
    const btnMap = {
        purple: 'bg-purple-600 hover:bg-purple-700 shadow-purple-600/20',
        teal: 'bg-teal-600 hover:bg-teal-700 shadow-teal-600/20',
    };

    return (
        <div className="max-w-md mx-auto py-3">
            <div className="bg-white dark:bg-[#18232D] p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                <div className="flex items-center gap-2.5 mb-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className={`size-10 rounded-xl flex items-center justify-center border ${colorMap[color]}`}>
                        {icon}
                    </div>
                    <div>
                        <h4 className="font-black text-sm text-slate-900 dark:text-white">{title}</h4>
                        <p className="text-[11px] text-slate-400">{description}</p>
                    </div>
                </div>

                <div className="space-y-2.5">
                    <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Service Description</label>
                        <input
                            type="text"
                            placeholder={placeholder}
                            value={valueName}
                            onChange={e => onChangeName(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 font-bold text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                            autoFocus
                        />
                    </div>
                    
                    <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Net Cost (₹)</label>
                        <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">₹</span>
                            <input
                                type="number"
                                placeholder="0 if included/free"
                                value={valueCost}
                                onChange={e => onChangeCost(e.target.value)}
                                className="w-full bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg pl-7 pr-3 py-1.5 font-bold text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                        </div>
                    </div>

                    {onToggleSaveToMaster && (
                        <label className="flex items-center gap-2 pt-0.5 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={saveToMaster || false}
                                onChange={e => onToggleSaveToMaster(e.target.checked)}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 size-3.5"
                            />
                            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Save to Master DB for future proposals</span>
                        </label>
                    )}

                    <button
                        onClick={onAdd}
                        disabled={!valueName.trim()}
                        className={`w-full py-2.5 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 disabled:opacity-40 mt-1.5 ${btnMap[color]}`}
                    >
                        <Plus size={14} className="stroke-[3]" /> Add to Day {day}
                    </button>
                </div>
            </div>
        </div>
    );
};
