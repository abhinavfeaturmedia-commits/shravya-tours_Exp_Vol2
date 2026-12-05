import React, { createContext, useContext, useState, ReactNode, useMemo, useCallback, useEffect } from 'react';
import {
    MasterHotel,
    MasterActivity,
    MasterTransport,
    CurrencyCode,
    TaxConfig,
    TaxMode,
    DEFAULT_TAX_CONFIG,
    RoomSharingType,
    MealPlanCode,
    ItineraryAddonItem,
    PaymentScheduleStep,
    CancellationPolicyTier,
} from '../../types';
import {
    DEFAULT_CANCELLATION_TIERS,
    DEFAULT_PAYMENT_SCHEDULE,
} from '../../utils/itineraryPdfShared';
import {
    DEFAULT_CURRENCY_RATES,
    CURRENCY_SYMBOLS as SHARED_CURRENCY_SYMBOLS,
    CurrencyRateMap,
    convertFromINR,
    formatCurrencyAmount,
} from '../../utils/currencyUtils';
import { normalizeTimeTo24h, parseTimeToMinutes } from '../../utils/timeUtils';
import { useSettings } from '../../context/SettingsContext';
import {
    SavedDraftSnapshot,
    isMeaningfulDraft,
    buildDuplicateTitle,
} from '../../src/lib/itineraryDraftStorage';

// --- Types ---

export interface FAQItem {
    id?: string;
    q: string;
    a: string;
}

export type ServiceType = 'flight' | 'hotel' | 'activity' | 'transport' | 'note' | 'visa' | 'guide' | 'other';

export interface ItineraryItem {
    id: string;
    type: ServiceType;
    day: number;
    title: string;
    description?: string;

    // Pricing fields
    netCost: number;
    baseMarkupPercent: number;
    extraMarkupFlat: number;
    sellPrice: number; // Computed: (netCost * (1 + baseMarkupPercent/100) + extraMarkupFlat) * quantity
    quantity: number;

    // Specifics
    time?: string;
    duration?: string;

    // Master Data Link (masterData NOT persisted — resolved dynamically by masterId)
    masterId?: string;
    masterData?: MasterHotel | MasterActivity | MasterTransport | any;
    roomTypeId?: string;
    mealPlanId?: string;
    roomSharing?: RoomSharingType;
    order?: number;

    // Flight specifics
    fromLocation?: string;
    toLocation?: string;
    airline?: string;
    flightNumber?: string;

    // DMC / Supplier specifics (consumed by luxury PDF fleet & hotel tables)
    hotelDetails?: {
        hotelName?: string;
        roomType?: string;
        mealPlan?: string;
        starRating?: string;
    };
    transportDetails?: {
        vehicleType?: string;
        serviceMode?: 'Private' | 'SIC' | 'Self-Drive';
    };
}

export interface DayMeta {
    theme?: string;
    image?: string;
    notes?: string;
    location?: string;
    dayRole?: 'arrival' | 'sightseeing' | 'transfer' | 'leisure' | 'departure';
    startCity?: string;
    endCity?: string;
    overnightCity?: string;
    hotelName?: string;
}

export interface TripDestination {
    locationId: string;
    nights: number;
    order: number;
}

export interface TripDetails {
    title: string;
    startDate: string;
    days: number;
    nights: number;
    destination: string; // Legacy fallback / Primary destination
    destinations?: TripDestination[]; // Multi-Destination array
    coverImage: string;
    gallery: string[];   // Additional package-level photo gallery
    adults: number;
    children: number;
    included: string[];
    notIncluded: string[];
    // Itinerary V2 fields
    clientName?: string;          // Client this itinerary is built for
    clientId?: string;            // Linked lead/customer ID
    itineraryStatus?: string;     // Draft | Sent | Confirmed
    validityDays?: number;        // Quote validity in days (0 = no expiry)
    termsAndConditions?: string;  // Per-itinerary T&C text
    roomSharing?: RoomSharingType; // Tour package default room sharing
    mealPlanId?: string;          // Tour package default meal plan ID
    mealPlanCode?: MealPlanCode;  // Tour package default meal plan code (e.g. 'MAP', 'CP')
    roomsCount?: number;          // Calculated or custom room count
    extraBedNotes?: string;       // Extra mattress/bed arrangement notes
    // V3 Sales & Catalog fields
    pricingMode?: 'group' | 'per_person';
    discountAmount?: number;      // Flat discount in INR before tax
    discountNote?: string;
    overview?: string;
    description?: string;
    theme?: string;
    tag?: string;
    highlights?: string[];
    addons?: ItineraryAddonItem[];
    includeOptionalUpgrades?: boolean;
    paymentSchedule?: PaymentScheduleStep[];
    cancellationTiers?: CancellationPolicyTier[];
    isPublicCatalog?: boolean;    // False = Private client quote (Inactive), True = Active public catalog
    completedDays?: number[];     // Persisted day completion badges
}

// Re-export currency constants for backward compatibility
export const CURRENCY_RATES: Record<CurrencyCode, number> = DEFAULT_CURRENCY_RATES;
export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = SHARED_CURRENCY_SYMBOLS;

export const createSafeId = (prefix: string = 'item'): string => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `${prefix}-${crypto.randomUUID()}`;
    }
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
};

export { normalizeTimeTo24h, parseTimeToMinutes };

// Helper to calculate sell price
export const calculateSellPrice = (netCost: number, baseMarkupPercent: number, extraMarkupFlat: number, quantity: number = 1): number => {
    const markedUp = netCost * (1 + baseMarkupPercent / 100) + extraMarkupFlat;
    return Math.round(markedUp * quantity * 100) / 100;
};

export const resolveTaxMode = (taxConfig?: TaxConfig): TaxMode => {
    if (!taxConfig) return 'total';
    if (taxConfig.taxMode === 'total' || taxConfig.taxMode === 'markup' || taxConfig.taxMode === 'none') {
        return taxConfig.taxMode;
    }
    return taxConfig.gstOnTotal ? 'total' : 'none';
};

interface ItineraryContextType {
    // State
    step: number;
    tripDetails: TripDetails;
    items: ItineraryItem[];
    currency: CurrencyCode;
    fxRates: CurrencyRateMap;
    taxConfig: TaxConfig;
    packageMarkupPercent: number;
    packageMarkupFlat: number;
    dayMeta: Record<number, DayMeta>;
    faqs: FAQItem[];
    extraBuilderData: Record<string, any>;
    isDirty: boolean;

    // Computed
    subtotal: number;
    totalNetCost: number;
    itemMarkupTotal: number;
    packageMarkupAmount: number;
    discountAmount: number;
    preTaxTotal: number;
    taxAmount: number;
    grandTotal: number;

    // Derived
    editPackageId?: string;
    setEditPackageId: (id?: string) => void;

    // Actions
    setStep: (step: number) => void;
    updateTripDetails: (details: Partial<TripDetails>) => void;
    addDay: () => void;
    removeDay: (dayToRemove: number) => void;
    addItem: (item: Omit<ItineraryItem, 'sellPrice'>) => void;
    updateItem: (id: string, updates: Partial<Omit<ItineraryItem, 'sellPrice'>>) => void;
    removeItem: (id: string) => void;
    replaceAllItems: (items: Omit<ItineraryItem, 'sellPrice'>[]) => void;
    reorderItems: (destDay: number, sourceId: string, destIndex: number) => void;
    sortDayByTime: (day: number) => void;
    duplicateDay: (sourceDay: number, targetDay: number) => void;
    setCurrency: (currency: CurrencyCode) => void;
    setCustomFxRate: (currency: CurrencyCode, rateFromInr: number) => void;
    updateTaxConfig: (config: Partial<TaxConfig>) => void;
    setPackageMarkup: (percent: number, flat: number) => void;
    applyCategoryMarkup: (type: ServiceType | 'all', percent: number) => void;
    loadPackage: (pkg: any, masterLocations?: any[], options?: { asDuplicate?: boolean }) => void;
    loadDraftSnapshot: (snapshot: SavedDraftSnapshot) => void;
    clearDraft: () => void;
    markSaved: () => void;
    setFaqs: React.Dispatch<React.SetStateAction<FAQItem[]>>;

    // Helpers
    getItemsForDay: (day: number) => ItineraryItem[];
    getDayMeta: (day: number) => DayMeta;
    updateDayMeta: (day: number, meta: DayMeta) => void;
    updateExtraBuilderData: (patch: Record<string, any> | ((prev: Record<string, any>) => Record<string, any>)) => void;
    moveItem: (id: string, direction: 'up' | 'down') => void;
    formatCurrency: (amount: number) => string;
    convertCurrency: (amountInINR: number) => number;
}

// --- Context ---

const ItineraryContext = createContext<ItineraryContextType | undefined>(undefined);

export const useItinerary = () => {
    const context = useContext(ItineraryContext);
    if (!context) {
        throw new Error('useItinerary must be used within an ItineraryProvider');
    }
    return context;
};

// --- URL & Draft Scoping Helpers ---

const getUrlQueryParam = (key: string): string | null => {
    try {
        const searchParams = new URLSearchParams(window.location.search);
        const fromSearch = searchParams.get(key);
        if (fromSearch) return fromSearch;
        const hash = window.location.hash || '';
        const qIdx = hash.indexOf('?');
        if (qIdx !== -1) {
            return new URLSearchParams(hash.slice(qIdx + 1)).get(key);
        }
    } catch {
        // Ignore URL parsing errors
    }
    return null;
};

const getDraftStorageKey = (): string => {
    const editId = getUrlQueryParam('edit');
    if (editId) return `itinerary_draft_pkg_${editId}`;
    const leadId = getUrlQueryParam('leadId');
    if (leadId) return `itinerary_draft_lead_${leadId}`;
    return 'itinerary_draft_new';
};

const createDefaultTripDetails = (): TripDetails => ({
    title: '',
    startDate: new Date().toISOString().split('T')[0],
    days: 4,
    nights: 3,
    destination: '',
    coverImage: 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?q=80&w=2070&auto=format&fit=crop',
    gallery: [],
    adults: 2,
    children: 0,
    included: ['Premium accommodation', 'Daily breakfast & dinner', 'Private transfers', 'Entry tickets', 'Expert guide'],
    notIncluded: ['Airfare (International)', 'Personal expenses', 'Camera fees', 'Optional activities', 'Insurance'],
    clientName: '',
    clientId: '',
    itineraryStatus: 'Draft',
    validityDays: 7,
    termsAndConditions: '',
    roomSharing: 'Double',
    mealPlanCode: 'CP',
    roomsCount: 1,
    extraBedNotes: '',
    pricingMode: 'group',
    discountAmount: 0,
    discountNote: '',
    overview: '',
    description: '',
    theme: 'Custom',
    tag: '',
    highlights: [],
    addons: [],
    includeOptionalUpgrades: true,
    paymentSchedule: DEFAULT_PAYMENT_SCHEDULE.map(s => ({ ...s })),
    cancellationTiers: DEFAULT_CANCELLATION_TIERS.map(t => ({ ...t })),
    isPublicCatalog: false,
    completedDays: [],
});

export const ItineraryProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const { settings } = useSettings();

    const savedDraft = useMemo(() => {
        try {
            const urlEditId = getUrlQueryParam('edit');
            // Only auto-hydrate on mount when directly editing a specific package (?edit=<id>).
            // Clean or lead-based opens show the startup launcher first without overwriting saved drafts.
            if (!urlEditId) return null;
            const scopedKey = getDraftStorageKey();
            const raw = localStorage.getItem(scopedKey);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (String(parsed?.editPackageId || '') !== String(urlEditId)) {
                return null;
            }
            return parsed;
        } catch {
            return null;
        }
    }, []);

    const [step, setStep] = useState(savedDraft?.step || 1);
    const [items, setItems] = useState<ItineraryItem[]>(savedDraft?.items || []);
    const [dayMeta, setDayMeta] = useState<Record<number, DayMeta>>(savedDraft?.dayMeta || {});
    const [currency, setCurrencyState] = useState<CurrencyCode>(savedDraft?.currency || 'INR');
    const [customFxRates, setCustomFxRates] = useState<CurrencyRateMap>(savedDraft?.customFxRates || {});
    const [taxConfig, setTaxConfig] = useState<TaxConfig>(savedDraft?.taxConfig || DEFAULT_TAX_CONFIG);
    const [packageMarkupPercent, setPackageMarkupPercent] = useState<number>(Number(savedDraft?.packageMarkupPercent) || 0);
    const [packageMarkupFlat, setPackageMarkupFlat] = useState<number>(Number(savedDraft?.packageMarkupFlat) || 0);
    const [editPackageId, setEditPackageId] = useState<string | undefined>(savedDraft?.editPackageId || undefined);
    const [faqs, setFaqsState] = useState<FAQItem[]>(() =>
        (savedDraft?.faqs || []).map((f: FAQItem, idx: number) => ({
            ...f,
            id: f.id || `faq-${idx}-${Date.now()}`,
        }))
    );
    const [extraBuilderData, setExtraBuilderData] = useState<Record<string, any>>(savedDraft?.extraBuilderData || {});
    const [tripDetails, setTripDetails] = useState<TripDetails>(() =>
        savedDraft?.tripDetails
            ? { ...createDefaultTripDetails(), ...savedDraft.tripDetails }
            : createDefaultTripDetails()
    );
    const [isDirty, setIsDirty] = useState<boolean>(Boolean(savedDraft?.isDirty));

    // Merge global FX rates from SettingsContext with per-itinerary overrides
    const fxRates = useMemo<CurrencyRateMap>(() => ({
        ...DEFAULT_CURRENCY_RATES,
        ...(settings?.finance?.fxRates || {}),
        ...(customFxRates || {}),
    }), [settings?.finance?.fxRates, customFxRates]);

    // Auto-save to scoped localStorage only once the workspace holds real user changes
    useEffect(() => {
        const urlEditId = getUrlQueryParam('edit');
        if (urlEditId && String(editPackageId || '') !== String(urlEditId)) {
            return;
        }
        const draft: SavedDraftSnapshot = {
            step,
            items,
            dayMeta,
            currency,
            customFxRates,
            taxConfig,
            packageMarkupPercent,
            packageMarkupFlat,
            editPackageId,
            tripDetails,
            faqs,
            extraBuilderData,
            isDirty,
            savedAt: new Date().toISOString(),
        };
        if (!isMeaningfulDraft(draft)) {
            return;
        }
        const storageKey = editPackageId
            ? `itinerary_draft_pkg_${editPackageId}`
            : getDraftStorageKey();
        try {
            localStorage.setItem(storageKey, JSON.stringify(draft));
        } catch {
            // Ignore localStorage quota or private-browsing errors safely
        }
    }, [step, items, dayMeta, currency, customFxRates, taxConfig, packageMarkupPercent, packageMarkupFlat, editPackageId, tripDetails, faqs, extraBuilderData, isDirty]);

    // Currency helpers
    const convertCurrency = useCallback((amountInINR: number | string): number => {
        return convertFromINR(amountInINR, currency, fxRates);
    }, [currency, fxRates]);

    const formatCurrency = useCallback((amount: number | string): string => {
        return formatCurrencyAmount(amount, currency, fxRates);
    }, [currency, fxRates]);

    const setCurrency = useCallback((nextCurrency: CurrencyCode) => {
        setCurrencyState(nextCurrency);
        setIsDirty(true);
    }, []);

    const setCustomFxRate = useCallback((curr: CurrencyCode, rateFromInr: number) => {
        if (curr === 'INR' || !Number.isFinite(rateFromInr) || rateFromInr <= 0) return;
        setCustomFxRates(prev => ({ ...prev, [curr]: rateFromInr }));
        setIsDirty(true);
    }, []);

    const setFaqs: React.Dispatch<React.SetStateAction<FAQItem[]>> = useCallback((updater) => {
        setFaqsState(prev => {
            const next = typeof updater === 'function' ? updater(prev) : updater;
            return next.map(f => ({ ...f, id: f.id || createSafeId('faq') }));
        });
        setIsDirty(true);
    }, []);

    // Calculate totals
    const billableItems = useMemo(
        () => items.filter(i => i.type !== 'note' && i.type !== 'other'),
        [items]
    );

    const totalNetCost = useMemo(() => {
        return billableItems.reduce((sum, item) => sum + ((Number(item.netCost) || 0) * (Number(item.quantity) || 1)), 0);
    }, [billableItems]);

    const subtotal = useMemo(() => {
        return billableItems.reduce((sum, item) => sum + (Number(item.sellPrice) || 0), 0);
    }, [billableItems]);

    const itemMarkupTotal = useMemo(() => {
        return Math.max(0, subtotal - totalNetCost);
    }, [subtotal, totalNetCost]);

    // Package-level markup: applied on top of item subtotal, before discount & tax
    const packageMarkupAmount = useMemo(() => {
        const safeSubtotal = Number(subtotal) || 0;
        const safePercent = Number(packageMarkupPercent) || 0;
        const safeFlat = Number(packageMarkupFlat) || 0;
        return Math.round(safeSubtotal * (safePercent / 100)) + safeFlat;
    }, [subtotal, packageMarkupPercent, packageMarkupFlat]);

    const discountAmount = useMemo(() => {
        return Math.max(0, Number(tripDetails.discountAmount) || 0);
    }, [tripDetails.discountAmount]);

    const preTaxTotal = useMemo(() => {
        return Math.max(0, (Number(subtotal) || 0) + (Number(packageMarkupAmount) || 0) - discountAmount);
    }, [subtotal, packageMarkupAmount, discountAmount]);

    const taxAmount = useMemo(() => {
        const mode = resolveTaxMode(taxConfig);
        if (mode === 'none') return 0;

        const { cgstPercent, sgstPercent, igstPercent, tcsPercent } = taxConfig || {};
        const totalMargin = Math.max(0, itemMarkupTotal + (Number(packageMarkupAmount) || 0) - discountAmount);
        const taxableBase = mode === 'markup' ? totalMargin : preTaxTotal;

        const cgst = taxableBase * ((Number(cgstPercent) || 0) / 100);
        const sgst = taxableBase * ((Number(sgstPercent) || 0) / 100);
        const igst = taxableBase * ((Number(igstPercent) || 0) / 100);
        const tcs = taxableBase * ((Number(tcsPercent) || 0) / 100);

        return Math.round((cgst + sgst + igst + tcs) * 100) / 100;
    }, [preTaxTotal, itemMarkupTotal, packageMarkupAmount, discountAmount, taxConfig]);

    const grandTotal = useMemo(() => {
        const safePreTax = Number(preTaxTotal) || 0;
        const safeTax = Number(taxAmount) || 0;
        return Math.round((safePreTax + safeTax) * 100) / 100;
    }, [preTaxTotal, taxAmount]);

    const setPackageMarkup = useCallback((percent: number | string, flat: number | string) => {
        setPackageMarkupPercent(Number(percent) || 0);
        setPackageMarkupFlat(Number(flat) || 0);
        setIsDirty(true);
    }, []);

    const applyCategoryMarkup = useCallback((type: ServiceType | 'all', percent: number) => {
        const safePct = Number(percent) || 0;
        setItems(prev => prev.map(item => {
            if (item.type === 'note' || item.type === 'other') return item;
            if (type !== 'all' && item.type !== type) return item;
            const netCost = Number(item.netCost) || 0;
            const quantity = Number(item.quantity) || 1;
            const extraMarkupFlat = Number(item.extraMarkupFlat) || 0;
            return {
                ...item,
                baseMarkupPercent: safePct,
                sellPrice: calculateSellPrice(netCost, safePct, extraMarkupFlat, quantity),
            };
        }));
        setIsDirty(true);
    }, []);

    const updateTripDetails = useCallback((details: Partial<TripDetails>) => {
        setTripDetails(prev => {
            const next = { ...prev, ...details };
            if (details.days !== undefined && details.nights === undefined) next.nights = Math.max(0, next.days - 1);
            if (details.nights !== undefined && details.days === undefined) next.days = next.nights + 1;
            return next;
        });
        setIsDirty(true);
    }, []);

    const addDay = useCallback(() => {
        setTripDetails(prev => {
            const currentDays = Math.max(1, Number(prev.days) || 1);
            const currentNights = prev.nights !== undefined ? Math.max(0, Number(prev.nights)) : Math.max(0, currentDays - 1);
            const nextNights = currentNights + 1;
            const nextDays = nextNights + 1;

            const currentDests = Array.isArray(prev.destinations) ? prev.destinations : [];
            let nextDests: TripDestination[];
            if (currentDests.length > 0) {
                nextDests = currentDests.map((d, idx) =>
                    idx === currentDests.length - 1
                        ? { ...d, nights: Math.max(0, Number(d.nights) || 0) + 1 }
                        : d
                );
            } else {
                nextDests = [{
                    locationId: prev.destination || '',
                    nights: nextNights,
                    order: 0,
                }];
            }

            return {
                ...prev,
                destinations: nextDests,
                nights: nextNights,
                days: nextDays,
            };
        });
        setIsDirty(true);
    }, []);

    const removeDay = useCallback((dayToRemove: number) => {
        setTripDetails(prev => {
            const currentDays = Math.max(1, Number(prev.days) || 1);
            if (currentDays <= 1) return prev;

            const currentNights = prev.nights !== undefined ? Math.max(0, Number(prev.nights)) : Math.max(0, currentDays - 1);
            const currentDests = Array.isArray(prev.destinations) ? [...prev.destinations] : [];

            let nextDests = currentDests;
            let nextNights = Math.max(0, currentNights - 1);
            let nextDestination = prev.destination;

            if (currentDests.length > 0) {
                let cursorDay = 1;
                let targetLegIdx = -1;
                for (let i = 0; i < currentDests.length; i++) {
                    const legNights = Math.max(0, Number(currentDests[i].nights) || 0);
                    const legSpan = legNights === 0 ? 1 : legNights;
                    if (dayToRemove >= cursorDay && dayToRemove < cursorDay + legSpan) {
                        targetLegIdx = i;
                        break;
                    }
                    cursorDay += legSpan;
                }
                if (targetLegIdx === -1) {
                    for (let i = currentDests.length - 1; i >= 0; i--) {
                        if ((Number(currentDests[i].nights) || 0) > 0) {
                            targetLegIdx = i;
                            break;
                        }
                    }
                    if (targetLegIdx === -1) targetLegIdx = currentDests.length - 1;
                }

                const targetLeg = currentDests[targetLegIdx];
                const targetNights = Math.max(0, Number(targetLeg.nights) || 0);

                if (targetNights > 1) {
                    nextDests = currentDests.map((d, idx) =>
                        idx === targetLegIdx ? { ...d, nights: targetNights - 1 } : d
                    );
                } else if (currentDests.length > 1) {
                    nextDests = currentDests
                        .filter((_, idx) => idx !== targetLegIdx)
                        .map((d, idx) => ({ ...d, order: idx }));
                    if (targetLegIdx === 0 && nextDests.length > 0) {
                        nextDestination = nextDests[0].locationId;
                    }
                } else {
                    nextDests = [{ ...targetLeg, nights: 0 }];
                }

                nextNights = nextDests.reduce((acc, d) => acc + Math.max(0, Number(d.nights) || 0), 0);
            }

            const nextDays = nextNights === 0 ? 1 : nextNights + 1;
            const shiftedCompleted = (prev.completedDays || [])
                .filter(d => d !== dayToRemove)
                .map(d => (d > dayToRemove ? d - 1 : d));

            return {
                ...prev,
                destination: nextDestination,
                destinations: nextDests,
                nights: nextNights,
                days: nextDays,
                completedDays: shiftedCompleted,
            };
        });

        setItems(prev =>
            prev
                .filter(item => item.day !== dayToRemove)
                .map(item => (item.day > dayToRemove ? { ...item, day: item.day - 1 } : item))
        );

        setDayMeta(prev => {
            const next: Record<number, DayMeta> = {};
            Object.entries(prev).forEach(([k, val]) => {
                const d = Number(k);
                if (d < dayToRemove) next[d] = val;
                else if (d > dayToRemove) next[d - 1] = val;
            });
            return next;
        });
        setIsDirty(true);
    }, []);

    const addItem = useCallback((item: Omit<ItineraryItem, 'sellPrice'>) => {
        const netCost = Number(item.netCost) || 0;
        const quantity = Math.max(1, Number(item.quantity) || 1);
        const baseMarkupPercent = Number(item.baseMarkupPercent) || 0;
        const extraMarkupFlat = Number(item.extraMarkupFlat) || 0;

        const sellPrice = calculateSellPrice(netCost, baseMarkupPercent, extraMarkupFlat, quantity);
        const { masterData, ...safeItem } = item as any;
        safeItem.netCost = netCost;
        safeItem.quantity = quantity;
        safeItem.baseMarkupPercent = baseMarkupPercent;
        safeItem.extraMarkupFlat = extraMarkupFlat;
        if (safeItem.time) safeItem.time = normalizeTimeTo24h(safeItem.time);

        setItems(prev => {
            const dayItemCount = prev.filter(i => i.day === item.day).length;
            return [...prev, { ...safeItem, sellPrice, order: item.order ?? dayItemCount }];
        });
        setIsDirty(true);
    }, []);

    const updateItem = useCallback((id: string, updates: Partial<Omit<ItineraryItem, 'sellPrice'>>) => {
        setItems(prev => prev.map(item => {
            if (item.id !== id) return item;
            const updated = { ...item, ...updates };
            updated.netCost = Number(updated.netCost) || 0;
            updated.quantity = Math.max(1, Number(updated.quantity) || 1);
            updated.baseMarkupPercent = Number(updated.baseMarkupPercent) || 0;
            updated.extraMarkupFlat = Number(updated.extraMarkupFlat) || 0;
            if (updates.time !== undefined) {
                updated.time = normalizeTimeTo24h(updates.time);
            }
            updated.sellPrice = calculateSellPrice(updated.netCost, updated.baseMarkupPercent, updated.extraMarkupFlat, updated.quantity);
            return updated;
        }));
        setIsDirty(true);
    }, []);

    const removeItem = useCallback((id: string) => {
        setItems(prev => prev.filter(item => item.id !== id));
        setIsDirty(true);
    }, []);

    const replaceAllItems = useCallback((newItems: Omit<ItineraryItem, 'sellPrice'>[]) => {
        setItems(newItems.map((item, idx) => {
            const { masterData, ...safeItem } = item as any;
            const netCost = Number(item.netCost) || 0;
            const quantity = Math.max(1, Number(item.quantity) || 1);
            const baseMarkupPercent = Number(item.baseMarkupPercent) || 0;
            const extraMarkupFlat = Number(item.extraMarkupFlat) || 0;
            return {
                ...safeItem,
                netCost,
                quantity,
                baseMarkupPercent,
                extraMarkupFlat,
                time: safeItem.time ? normalizeTimeTo24h(safeItem.time) : safeItem.time,
                order: safeItem.order ?? idx,
                sellPrice: calculateSellPrice(netCost, baseMarkupPercent, extraMarkupFlat, quantity),
            };
        }));
        setIsDirty(true);
    }, []);

    // Duplicate items AND day metadata (theme, image, logistics notes) into targetDay
    const duplicateDay = useCallback((sourceDay: number, targetDay: number) => {
        setItems(prev => {
            const sourceDayItems = prev
                .filter(i => i.day === sourceDay)
                .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            if (sourceDayItems.length === 0) return prev;
            const existingCount = prev.filter(i => i.day === targetDay).length;
            const duplicates: ItineraryItem[] = sourceDayItems.map((item, idx) => ({
                ...item,
                id: createSafeId('dup'),
                day: targetDay,
                order: existingCount + idx,
            }));
            return [...prev, ...duplicates];
        });
        setDayMeta(prev => {
            const src = prev[sourceDay];
            if (!src) return prev;
            return {
                ...prev,
                [targetDay]: { ...src },
            };
        });
        setIsDirty(true);
    }, []);

    // Pure immutable reorder across or within days
    const reorderItems = useCallback((destDay: number, sourceId: string, destIndex: number) => {
        setItems(prev => {
            const sourceItem = prev.find(i => i.id === sourceId);
            if (!sourceItem) return prev;

            const sourceDay = sourceItem.day;
            const movedClone: ItineraryItem = { ...sourceItem, day: destDay };
            const remaining = prev.filter(i => i.id !== sourceId);

            const destDayItems = remaining
                .filter(i => i.day === destDay)
                .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            const clampedIndex = Math.max(0, Math.min(destIndex, destDayItems.length));
            destDayItems.splice(clampedIndex, 0, movedClone);
            const destOrderMap = new Map<string, number>();
            destDayItems.forEach((item, idx) => destOrderMap.set(item.id, idx));

            const sourceOrderMap = new Map<string, number>();
            if (sourceDay !== destDay) {
                remaining
                    .filter(i => i.day === sourceDay)
                    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                    .forEach((item, idx) => sourceOrderMap.set(item.id, idx));
            }

            return [
                ...remaining.map(item => {
                    if (item.day === destDay && destOrderMap.has(item.id)) {
                        return { ...item, order: destOrderMap.get(item.id) };
                    }
                    if (sourceDay !== destDay && item.day === sourceDay && sourceOrderMap.has(item.id)) {
                        return { ...item, order: sourceOrderMap.get(item.id) };
                    }
                    return item;
                }),
                { ...movedClone, order: destOrderMap.get(movedClone.id) },
            ];
        });
        setIsDirty(true);
    }, []);

    const sortDayByTime = useCallback((day: number) => {
        setItems(prev => {
            const dayItems = prev
                .filter(i => i.day === day)
                .sort((a, b) => {
                    const diff = parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time);
                    return diff !== 0 ? diff : ((a.order ?? 0) - (b.order ?? 0));
                });
            const orderMap = new Map<string, number>();
            dayItems.forEach((item, idx) => orderMap.set(item.id, idx));
            return prev.map(p => (p.day === day && orderMap.has(p.id) ? { ...p, order: orderMap.get(p.id) } : p));
        });
        setIsDirty(true);
    }, []);

    const getItemsForDay = useCallback((day: number) => {
        return items
            .filter(i => i.day === day)
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }, [items]);

    const getDayMeta = useCallback((day: number) => dayMeta[day] || {}, [dayMeta]);

    const updateDayMeta = useCallback((day: number, meta: DayMeta) => {
        setDayMeta(prev => ({ ...prev, [day]: { ...prev[day], ...meta } }));
        setIsDirty(true);
    }, []);

    const updateExtraBuilderData = useCallback(
        (patch: Record<string, any> | ((prev: Record<string, any>) => Record<string, any>)) => {
            setExtraBuilderData(prev => {
                if (typeof patch === 'function') {
                    return patch(prev || {}) || {};
                }
                return { ...(prev || {}), ...(patch || {}) };
            });
            setIsDirty(true);
        },
        []
    );

    const moveItem = useCallback((id: string, direction: 'up' | 'down') => {
        setItems(prev => {
            const targetItem = prev.find(i => i.id === id);
            if (!targetItem) return prev;

            const dayItems = prev
                .filter(i => i.day === targetItem.day)
                .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

            const index = dayItems.findIndex(i => i.id === id);
            if (index === -1) return prev;

            const swapTarget = direction === 'up' ? index - 1 : index + 1;
            if (swapTarget < 0 || swapTarget >= dayItems.length) return prev;

            const reorderedDayItems = [...dayItems];
            [reorderedDayItems[index], reorderedDayItems[swapTarget]] = [reorderedDayItems[swapTarget], reorderedDayItems[index]];

            const orderMap = new Map<string, number>();
            reorderedDayItems.forEach((item, idx) => orderMap.set(item.id, idx));

            return prev.map(p => (orderMap.has(p.id) ? { ...p, order: orderMap.get(p.id) } : p));
        });
        setIsDirty(true);
    }, []);

    const updateTaxConfig = useCallback((config: Partial<TaxConfig>) => {
        setTaxConfig(prev => {
            const next = { ...prev, ...config };
            if (config.taxMode !== undefined) {
                next.gstOnTotal = config.taxMode === 'total';
            } else if (config.gstOnTotal !== undefined) {
                next.taxMode = config.gstOnTotal ? 'total' : 'none';
            }
            return next;
        });
        setIsDirty(true);
    }, []);

    const markSaved = useCallback(() => {
        setIsDirty(false);
    }, []);

    const loadPackage = useCallback((pkg: any, masterLocations?: any[], options?: { asDuplicate?: boolean }) => {
        const asDuplicate = Boolean(options?.asDuplicate);
        const todayStr = new Date().toISOString().split('T')[0];

        setEditPackageId(asDuplicate ? undefined : pkg.id);
        setStep(1);

        const resolveLocId = (val?: string) => {
            if (!val) return '';
            const found = masterLocations?.find(
                (l: any) => String(l.id) === String(val) || (l.name && l.name.toLowerCase() === String(val).toLowerCase())
            );
            return found?.id ? String(found.id) : String(val);
        };

        if (pkg.builderData) {
            const td = pkg.builderData.tripDetails || {};
            const safeDays = Math.max(1, Number(td.days) || Number(pkg.days) || 1);
            const safeNights = td.nights !== undefined
                ? Math.max(0, Number(td.nights))
                : Math.max(0, safeDays - 1);
            const resolvedPrimaryDest = resolveLocId(td.destination || pkg.location);

            let normalizedDestinations: TripDestination[] = Array.isArray(td.destinations)
                ? td.destinations.map((d: any, idx: number) => ({
                    locationId: resolveLocId(d.locationId),
                    nights: Math.max(0, Number(d.nights) ?? 0),
                    order: d.order ?? idx,
                }))
                : [];

            if (normalizedDestinations.length === 0 && (resolvedPrimaryDest || safeNights > 0)) {
                normalizedDestinations = [{
                    locationId: resolvedPrimaryDest,
                    nights: safeNights,
                    order: 0,
                }];
            }

            const resolvedCover = (td.coverImage || pkg.image || '').trim();
            setTripDetails({
                ...createDefaultTripDetails(),
                ...td,
                title: asDuplicate ? buildDuplicateTitle(td.title || pkg.title) : (td.title || pkg.title || ''),
                startDate: asDuplicate ? todayStr : (td.startDate || todayStr),
                days: safeDays,
                nights: safeNights,
                destination: resolvedPrimaryDest || normalizedDestinations[0]?.locationId || '',
                destinations: normalizedDestinations,
                termsAndConditions: td.termsAndConditions || pkg.terms_and_conditions || '',
                gallery: (td.gallery ?? []).filter((u: string) => u && u.trim() !== resolvedCover),
                pricingMode: td.pricingMode || pkg.pricingMode || 'group',
                overview: td.overview ?? pkg.overview ?? '',
                description: td.description ?? pkg.description ?? '',
                theme: td.theme ?? pkg.theme ?? 'Custom',
                tag: td.tag ?? pkg.tag ?? '',
                highlights: Array.isArray(td.highlights) ? td.highlights : (pkg.highlights?.map((h: any) => h.label).filter(Boolean) || []),
                addons: Array.isArray(td.addons) && td.addons.length > 0 ? td.addons : (Array.isArray(pkg.addons) ? pkg.addons : []),
                includeOptionalUpgrades: td.includeOptionalUpgrades ?? true,
                paymentSchedule: Array.isArray(td.paymentSchedule) && td.paymentSchedule.length > 0
                    ? td.paymentSchedule
                    : DEFAULT_PAYMENT_SCHEDULE.map(s => ({ ...s })),
                cancellationTiers: Array.isArray(td.cancellationTiers) && td.cancellationTiers.length > 0
                    ? td.cancellationTiers
                    : DEFAULT_CANCELLATION_TIERS.map(t => ({ ...t })),
                clientName: asDuplicate ? '' : (td.clientName ?? pkg.client_name ?? ''),
                clientId: asDuplicate ? '' : (td.clientId ?? pkg.client_id ?? ''),
                itineraryStatus: asDuplicate ? 'Draft' : (td.itineraryStatus ?? pkg.itinerary_status ?? 'Draft'),
                isPublicCatalog: asDuplicate ? false : (td.isPublicCatalog ?? (pkg.status === 'Active')),
                completedDays: asDuplicate ? [] : (Array.isArray(td.completedDays) ? td.completedDays : []),
            });
            setItems((pkg.builderData.items || []).map((item: any, idx: number) => ({
                ...item,
                id: asDuplicate ? createSafeId('dup') : (item.id || createSafeId('itm')),
                time: item.time ? normalizeTimeTo24h(item.time) : item.time,
                order: item.order ?? idx,
                sellPrice: calculateSellPrice(
                    Number(item.netCost) || 0,
                    Number(item.baseMarkupPercent) || 0,
                    Number(item.extraMarkupFlat) || 0,
                    Math.max(1, Number(item.quantity) || 1)
                ),
            })));
            setDayMeta(pkg.builderData.dayMeta || {});
            setCurrencyState(pkg.builderData.currency || 'INR');
            setCustomFxRates(pkg.builderData.customFxRates || {});
            const loadedTax = pkg.builderData.taxConfig || DEFAULT_TAX_CONFIG;
            setTaxConfig({
                ...DEFAULT_TAX_CONFIG,
                ...loadedTax,
                taxMode: resolveTaxMode(loadedTax),
            });
            setPackageMarkupPercent(Number(pkg.builderData.packageMarkupPercent) || 0);
            setPackageMarkupFlat(Number(pkg.builderData.packageMarkupFlat) || 0);
            setFaqsState((pkg.builderData.faqs || []).map((f: FAQItem, idx: number) => ({
                ...f,
                id: asDuplicate ? `faq-${idx}-${Date.now()}` : (f.id || `faq-${idx}-${Date.now()}`),
            })));

            const {
                tripDetails: _td,
                items: _it,
                dayMeta: _dm,
                currency: _cur,
                customFxRates: _fx,
                taxConfig: _tc,
                packageMarkupPercent: _pmp,
                packageMarkupFlat: _pmf,
                faqs: _f,
                ...restBuilderData
            } = pkg.builderData;
            setExtraBuilderData(restBuilderData || {});
        } else {
            const resolvedDestId = resolveLocId(pkg.location);
            const guestsMatch = pkg.groupSize?.match(/(\d+)/);
            const guests = guestsMatch ? parseInt(guestsMatch[1]) : 2;
            const safeDays = Math.max(
                1,
                Number(pkg.days) || (Array.isArray(pkg.itinerary) && pkg.itinerary.length > 0 ? pkg.itinerary.length : 1)
            );
            const safeNights = Math.max(0, safeDays - 1);

            const fallbackDestinations: TripDestination[] = (resolvedDestId || safeNights > 0)
                ? [{ locationId: resolvedDestId, nights: safeNights, order: 0 }]
                : [];

            setTripDetails({
                ...createDefaultTripDetails(),
                title: asDuplicate ? buildDuplicateTitle(pkg.title) : (pkg.title || ''),
                startDate: todayStr,
                days: safeDays,
                nights: safeNights,
                destination: resolvedDestId,
                destinations: fallbackDestinations,
                coverImage: pkg.image || 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?q=80&w=2070&auto=format&fit=crop',
                gallery: Array.isArray(pkg.gallery) ? pkg.gallery.filter((u: string) => u && u !== pkg.image) : [],
                adults: guests,
                children: 0,
                included: pkg.included || ['Premium accommodation', 'Daily breakfast & dinner', 'Private transfers', 'Entry tickets', 'Expert guide'],
                notIncluded: pkg.notIncluded || ['Airfare (International)', 'Personal expenses', 'Camera fees', 'Optional activities', 'Insurance'],
                termsAndConditions: pkg.terms_and_conditions || '',
                roomSharing: 'Double',
                mealPlanCode: 'CP',
                roomsCount: Math.max(1, Math.ceil(guests / 2)),
                pricingMode: pkg.pricingMode || 'group',
                overview: pkg.overview || '',
                description: pkg.description || '',
                theme: pkg.theme || 'Custom',
                tag: pkg.tag || '',
                highlights: pkg.highlights?.map((h: any) => h.label).filter(Boolean) || [],
                addons: Array.isArray(pkg.addons) ? pkg.addons : [],
                includeOptionalUpgrades: true,
                paymentSchedule: DEFAULT_PAYMENT_SCHEDULE.map(s => ({ ...s })),
                cancellationTiers: DEFAULT_CANCELLATION_TIERS.map(t => ({ ...t })),
                isPublicCatalog: asDuplicate ? false : (pkg.status === 'Active'),
            });

            const restoredDayMeta: Record<number, DayMeta> = {};
            const newItems: ItineraryItem[] = [];
            (pkg.itinerary || []).forEach((dayObj: any, idx: number) => {
                const dayNum = Number(dayObj.day) || (idx + 1);
                if (dayObj.title) {
                    restoredDayMeta[dayNum] = { theme: dayObj.title };
                }
                if (Array.isArray(dayObj.items) && dayObj.items.length > 0) {
                    dayObj.items.forEach((rawItem: any, itemIdx: number) => {
                        const { masterData, ...safeItem } = rawItem || {};
                        const netCost = Number(safeItem.netCost) || 0;
                        const baseMarkupPercent = Number(safeItem.baseMarkupPercent) || 0;
                        const extraMarkupFlat = Number(safeItem.extraMarkupFlat) || 0;
                        const quantity = Math.max(1, Number(safeItem.quantity) || 1);
                        newItems.push({
                            ...safeItem,
                            id: asDuplicate ? createSafeId('dup') : (safeItem.id || createSafeId('mig')),
                            day: dayNum,
                            time: safeItem.time ? normalizeTimeTo24h(safeItem.time) : safeItem.time,
                            netCost,
                            baseMarkupPercent,
                            extraMarkupFlat,
                            quantity,
                            sellPrice: calculateSellPrice(netCost, baseMarkupPercent, extraMarkupFlat, quantity),
                            order: safeItem.order ?? itemIdx,
                        });
                    });
                } else {
                    newItems.push({
                        id: createSafeId(asDuplicate ? 'dup' : 'mig'),
                        type: 'activity',
                        day: dayNum,
                        title: dayObj.title || `Day ${dayNum}`,
                        description: dayObj.desc,
                        netCost: 0,
                        baseMarkupPercent: 0,
                        extraMarkupFlat: 0,
                        sellPrice: 0,
                        quantity: guests,
                        order: 0,
                    });
                }
            });

            const restoredSubtotal = newItems
                .filter(i => i.type !== 'note' && i.type !== 'other')
                .reduce((sum, i) => sum + (Number(i.sellPrice) || 0), 0);

            setItems(newItems);
            setDayMeta(restoredDayMeta);
            setCurrencyState('INR');
            setCustomFxRates({});
            setTaxConfig(DEFAULT_TAX_CONFIG);
            setPackageMarkupFlat(restoredSubtotal > 0 ? Math.max(0, (Number(pkg.price) || 0) - restoredSubtotal) : (Number(pkg.price) || 0));
            setPackageMarkupPercent(0);
            setFaqsState([]);
            setExtraBuilderData({});
        }
        setIsDirty(asDuplicate);
    }, []);

    const loadDraftSnapshot = useCallback((snapshot: SavedDraftSnapshot) => {
        if (!snapshot || typeof snapshot !== 'object') return;
        const loadedTax = snapshot.taxConfig || DEFAULT_TAX_CONFIG;
        setStep(snapshot.step || 1);
        setEditPackageId(snapshot.editPackageId ? String(snapshot.editPackageId) : undefined);
        setTripDetails({
            ...createDefaultTripDetails(),
            ...(snapshot.tripDetails || {}),
        });
        setItems((Array.isArray(snapshot.items) ? snapshot.items : []).map((item: any, idx: number) => ({
            ...item,
            id: item.id || createSafeId('drf'),
            time: item.time ? normalizeTimeTo24h(item.time) : item.time,
            order: item.order ?? idx,
            sellPrice: calculateSellPrice(
                Number(item.netCost) || 0,
                Number(item.baseMarkupPercent) || 0,
                Number(item.extraMarkupFlat) || 0,
                Math.max(1, Number(item.quantity) || 1)
            ),
        })));
        setDayMeta(snapshot.dayMeta || {});
        setCurrencyState((snapshot.currency as CurrencyCode) || 'INR');
        setCustomFxRates(snapshot.customFxRates || {});
        setTaxConfig({
            ...DEFAULT_TAX_CONFIG,
            ...loadedTax,
            taxMode: resolveTaxMode(loadedTax),
        });
        setPackageMarkupPercent(Number(snapshot.packageMarkupPercent) || 0);
        setPackageMarkupFlat(Number(snapshot.packageMarkupFlat) || 0);
        setFaqsState((Array.isArray(snapshot.faqs) ? snapshot.faqs : []).map((f: FAQItem, idx: number) => ({
            ...f,
            id: f.id || `faq-${idx}-${Date.now()}`,
        })));
        setExtraBuilderData(snapshot.extraBuilderData || {});
        setIsDirty(snapshot.isDirty ?? true);
    }, []);

    const clearDraft = useCallback(() => {
        try {
            localStorage.removeItem('itinerary_draft');
            localStorage.removeItem('itinerary_draft_new');
            localStorage.removeItem(getDraftStorageKey());
            if (editPackageId) {
                localStorage.removeItem(`itinerary_draft_pkg_${editPackageId}`);
            }
        } catch {
            // ignore storage errors
        }
        setStep(1);
        setItems([]);
        setDayMeta({});
        setCurrencyState('INR');
        setCustomFxRates({});
        setTaxConfig(DEFAULT_TAX_CONFIG);
        setPackageMarkupPercent(0);
        setPackageMarkupFlat(0);
        setEditPackageId(undefined);
        setFaqsState([]);
        setExtraBuilderData({});
        setTripDetails(createDefaultTripDetails());
        setIsDirty(false);
    }, [editPackageId]);

    const value = useMemo(() => ({
        step,
        setStep,
        setEditPackageId,
        tripDetails,
        items,
        currency,
        fxRates,
        taxConfig,
        packageMarkupPercent,
        packageMarkupFlat,
        subtotal,
        totalNetCost,
        itemMarkupTotal,
        packageMarkupAmount,
        discountAmount,
        preTaxTotal,
        taxAmount,
        grandTotal,
        editPackageId,
        isDirty,
        updateTripDetails,
        addDay,
        removeDay,
        addItem,
        updateItem,
        removeItem,
        replaceAllItems,
        reorderItems,
        sortDayByTime,
        duplicateDay,
        getItemsForDay,
        getDayMeta,
        updateDayMeta,
        updateExtraBuilderData,
        moveItem,
        setCurrency,
        setCustomFxRate,
        updateTaxConfig,
        setPackageMarkup,
        applyCategoryMarkup,
        loadPackage,
        loadDraftSnapshot,
        clearDraft,
        markSaved,
        formatCurrency,
        convertCurrency,
        dayMeta,
        faqs,
        setFaqs,
        extraBuilderData,
    }), [
        step, tripDetails, items, currency, fxRates, taxConfig, packageMarkupPercent, packageMarkupFlat,
        subtotal, totalNetCost, itemMarkupTotal, packageMarkupAmount, discountAmount, preTaxTotal, taxAmount, grandTotal,
        editPackageId, isDirty, updateTripDetails, addDay, removeDay, addItem, updateItem, removeItem, replaceAllItems,
        reorderItems, sortDayByTime, duplicateDay, getItemsForDay, getDayMeta, updateDayMeta, updateExtraBuilderData, moveItem, setCurrency,
        setCustomFxRate, updateTaxConfig, setPackageMarkup, applyCategoryMarkup, loadPackage, loadDraftSnapshot, clearDraft, markSaved,
        formatCurrency, convertCurrency, dayMeta, faqs, setFaqs, extraBuilderData,
    ]);

    return (
        <ItineraryContext.Provider value={value}>
            {children}
        </ItineraryContext.Provider>
    );
};
