import React, { useId, useState } from 'react';
import { calculateSellPrice, useItinerary } from '../ItineraryContext';
import { useData } from '../../../context/DataContext';
import { LeadBriefContext } from '../ItineraryWizard';
import {
    MapPin, Calendar, ArrowRight, Check, Sparkles, CheckCircle2,
    BedDouble, Utensils, FileText, BookOpen, Layers, ExternalLink, Trash2, Users, Plus, RefreshCw
} from 'lucide-react';
import {
    MasterLocation, MasterLocationType, ROOM_SHARING_OPTIONS, MEAL_PLAN_DESCRIPTIONS,
    MealPlanCode, MasterTermsTemplate
} from '../../../types';
import { api } from '../../../src/lib/api';
import { generateInclusionsExclusions } from '../../../src/lib/gemini';
import { PdfItineraryImportModal } from '../modals/PdfItineraryImportModal';
import { toast } from 'sonner';
import { confirmAction } from '../../ui/ConfirmDialog';
import BrandDatePicker from '../../ui/BrandDatePicker';
import { cleanHtmlToPlainText, GuestSelector, ListEditor, QuickAddLocationModal } from '../details/TripDetailsShared';
import { RouteLegsCard } from '../details/RouteLegsCard';
import { ClientLeadQuoteCard } from '../details/ClientLeadQuoteCard';
import { CatalogMarketingCard } from '../details/CatalogMarketingCard';
import { TermsTemplateModal } from '../details/TermsTemplateModal';
import { MasterPlanImportModal } from '../details/MasterPlanImportModal';
import { UpgradesAndPoliciesCard } from '../details/UpgradesAndPoliciesCard';

interface Props {
    leadBrief?: LeadBriefContext | null;
    onDone?: () => void;
}

export const StepTripDetails: React.FC<Props> = ({ leadBrief, onDone }) => {
    const { tripDetails, updateTripDetails, items, updateItem, grandTotal, formatCurrency } = useItinerary();
    const { masterLocations, addMasterLocation, masterMealPlans, masterTermsTemplates, masterPlans } = useData();

    const [isGeneratingIncExc, setIsGeneratingIncExc] = useState(false);
    const [showQuickAddModal, setShowQuickAddModal] = useState(false);
    const [showPdfImportModal, setShowPdfImportModal] = useState(false);
    const [showMasterPlanModal, setShowMasterPlanModal] = useState(false);
    const [showTermsModal, setShowTermsModal] = useState(false);
    const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([]);

    const startDateId = useId();
    const extraBedInputId = useId();
    const termsTextareaId = useId();

    const activeTermsTemplates = (masterTermsTemplates || []).filter(t => t.status === 'Active');
    const existingHotels = items.filter(i => i.type === 'hotel');

    const isTemplateInTerms = (tmpl: MasterTermsTemplate) => {
        const current = tripDetails.termsAndConditions || '';
        if (!current.trim()) return false;
        const cleanContent = cleanHtmlToPlainText(tmpl.content);
        const titleLine = `${tmpl.title}:`;
        return current.includes(cleanContent) || (Boolean(tmpl.title) && current.includes(titleLine));
    };

    const handleToggleSingleTemplate = (tmpl: MasterTermsTemplate) => {
        const cleanContent = cleanHtmlToPlainText(tmpl.content);
        const tmplBlock = `${tmpl.title}:\n${cleanContent}`;
        const current = tripDetails.termsAndConditions || '';

        if (current.includes(tmplBlock)) {
            updateTripDetails({ termsAndConditions: current.replace(tmplBlock, '').replace(/\n{3,}/g, '\n\n').trim() });
            toast.info(`Removed "${tmpl.title}"`);
        } else if (current.includes(cleanContent)) {
            updateTripDetails({ termsAndConditions: current.replace(cleanContent, '').replace(/\n{3,}/g, '\n\n').trim() });
            toast.info(`Removed "${tmpl.title}"`);
        } else {
            updateTripDetails({ termsAndConditions: current.trim() ? `${current.trim()}\n\n${tmplBlock}` : tmplBlock });
            toast.success(`Appended "${tmpl.title}"`);
        }
    };

    const handleLoadDefaultTerms = (mode: 'append' | 'replace' = 'append') => {
        const defaults = activeTermsTemplates.filter(t => t.isDefault);
        if (defaults.length === 0) {
            toast.info('No default policy templates found in Masters.');
            return;
        }

        const combinedDefaults = defaults.map(t => `${t.title}:\n${cleanHtmlToPlainText(t.content)}`).join('\n\n');
        const current = tripDetails.termsAndConditions || '';

        if (mode === 'replace' || !current.trim()) {
            updateTripDetails({ termsAndConditions: combinedDefaults });
            toast.success(`Loaded ${defaults.length} default policy templates`);
        } else {
            const toAppend = defaults.filter(d => !isTemplateInTerms(d));
            if (toAppend.length === 0) {
                toast.info('All default policies are already included.');
                return;
            }
            const appendText = toAppend.map(t => `${t.title}:\n${cleanHtmlToPlainText(t.content)}`).join('\n\n');
            updateTripDetails({ termsAndConditions: `${current.trim()}\n\n${appendText}` });
            toast.success(`Appended ${toAppend.length} default policy template(s)`);
        }
    };

    const handleApplySelectedTemplates = (mode: 'append' | 'replace' = 'append') => {
        const chosen = activeTermsTemplates.filter(t => selectedTemplateIds.includes(t.id));
        if (chosen.length === 0) {
            toast.warning('Select at least one template to apply.');
            return;
        }
        const combined = chosen.map(t => `${t.title}:\n${cleanHtmlToPlainText(t.content)}`).join('\n\n');
        const current = tripDetails.termsAndConditions || '';
        updateTripDetails({
            termsAndConditions: mode === 'replace' || !current.trim() ? combined : `${current.trim()}\n\n${combined}`,
        });
        toast.success(`Applied ${chosen.length} template(s)`);
        setShowTermsModal(false);
    };

    const handleQuickAddLocation = async (
        name: string,
        type: MasterLocationType = 'City',
        region: string = 'India',
        country: string = 'India'
    ): Promise<string | null> => {
        const id = `LOC-${Date.now()}`;
        const newLoc: MasterLocation = {
            id,
            name: name.trim(),
            type,
            region: region.trim() || 'India',
            country: country.trim() || 'India',
            status: 'Active',
        };
        try {
            await addMasterLocation(newLoc);
            toast.success(`Added "${newLoc.name}" to Master Locations!`);
            return id;
        } catch (err: any) {
            toast.error(`Failed to add location: ${err.message}`);
            return null;
        }
    };

    const handleSyncDefaultsToHotels = async () => {
        if (existingHotels.length === 0) return;
        const ok = await confirmAction({
            title: 'Sync Room & Meal Defaults to Hotels?',
            message: `Update all ${existingHotels.length} existing hotel item(s) on the Day Planner to use "${tripDetails.roomSharing || 'Double'}" sharing, "${tripDetails.mealPlanCode || 'CP'}" meal plan, and ${tripDetails.roomsCount || 1} room(s)?`,
            confirmLabel: 'Sync Hotels',
            tone: 'primary',
        });
        if (!ok) return;

        const targetQty = Math.max(1, tripDetails.roomsCount || 1);
        existingHotels.forEach(hotel => {
            updateItem(hotel.id, {
                roomSharing: tripDetails.roomSharing || 'Double',
                mealPlanId: tripDetails.mealPlanId || tripDetails.mealPlanCode || hotel.mealPlanId,
                quantity: targetQty,
                sellPrice: calculateSellPrice(hotel.netCost, hotel.baseMarkupPercent, hotel.extraMarkupFlat, targetQty),
            });
        });
        toast.success(`Synced defaults across ${existingHotels.length} hotel item(s)!`);
    };

    const handleGenerateIncExc = async () => {
        let destName = '';
        if (tripDetails.destinations && tripDetails.destinations.length > 0) {
            destName = tripDetails.destinations
                .map(d => masterLocations?.find(l => String(l.id) === String(d.locationId))?.name || d.locationId)
                .filter(Boolean)
                .join(' - ');
        }
        if (!destName) {
            destName = masterLocations?.find(l => String(l.id) === String(tripDetails.destination))?.name || tripDetails.destination;
        }
        if (!destName) {
            toast.error('Please choose a destination first.');
            return;
        }
        setIsGeneratingIncExc(true);
        const toastId = toast.loading('Generating tailored Inclusions & Exclusions with AI...');
        try {
            const res = await generateInclusionsExclusions(destName, tripDetails.days, items, tripDetails.theme);
            if (res) {
                let inc = res.included && Array.isArray(res.included) ? [...res.included] : [];
                const exc = res.notIncluded && Array.isArray(res.notIncluded) ? [...res.notIncluded] : [];

                inc = inc.filter(item => !item.toLowerCase().includes('breakfast') && !item.toLowerCase().includes('meal'));
                const mpCode = tripDetails.mealPlanCode || 'CP';
                if (mpCode === 'MAP') {
                    inc.unshift('Daily Breakfast & Dinner at all hotel stays (MAP Plan)');
                } else if (mpCode === 'CP') {
                    inc.unshift('Daily Buffet / Continental Breakfast at all hotel stays (CP Plan)');
                } else if (mpCode === 'AP') {
                    inc.unshift('All Daily Meals Included: Breakfast, Lunch & Dinner (AP Plan)');
                } else if (mpCode === 'AI') {
                    inc.unshift('All-Inclusive Dining: Breakfast, Lunch, Dinner, Snacks & Drinks (AI Plan)');
                } else if (mpCode === 'EP') {
                    exc.unshift('Daily meals and restaurant charges (Room-Only EP Plan)');
                }

                if (tripDetails.roomSharing === 'Triple') {
                    const extraNote = tripDetails.extraBedNotes || 'Triple sharing with 1 extra bed / rollaway mattress included';
                    if (!inc.some(i => i.toLowerCase().includes('triple'))) {
                        inc.unshift(`Accommodation on Triple Sharing basis (${extraNote})`);
                    }
                } else if (tripDetails.roomSharing === 'Quad') {
                    if (!inc.some(i => i.toLowerCase().includes('quad'))) {
                        inc.unshift('Accommodation on Quad Sharing basis (Family room / 4 guests setup)');
                    }
                }

                updateTripDetails({ included: inc, notIncluded: exc });
                toast.success('Inclusions & Exclusions tailored to your room & meal plan!', { id: toastId });
            }
        } catch (err: any) {
            toast.error(err.message || 'Failed to generate terms', { id: toastId });
        } finally {
            setIsGeneratingIncExc(false);
        }
    };

    const handleNext = () => {
        if (!tripDetails.title?.trim()) {
            toast.error('Please enter a Trip Title.');
            return;
        }
        const legs = tripDetails.destinations || [];
        const hasDestination = legs.some(d => d.locationId) || tripDetails.destination;
        if (!hasDestination) {
            toast.error('Please select at least one destination.');
            return;
        }
        if (legs.some(d => !d.locationId)) {
            toast.error('All destination legs must have a location selected.');
            return;
        }
        if (!tripDetails.startDate) {
            toast.error('Please select a start date.');
            return;
        }
        if ((tripDetails.adults || 0) < 1) {
            toast.error('At least 1 adult is required.');
            return;
        }
        onDone?.();
    };

    const hasTitle = Boolean(tripDetails.title && tripDetails.title.trim().length > 0);
    const hasDestinations = Boolean(
        (tripDetails.destinations && tripDetails.destinations.some(d => d.locationId)) ||
        tripDetails.destination
    );
    const hasDates = Boolean(tripDetails.startDate);
    const hasTerms = Boolean(tripDetails.termsAndConditions && tripDetails.termsAndConditions.trim().length > 0);

    const destinationNames = (tripDetails.destinations && tripDetails.destinations.length > 0)
        ? tripDetails.destinations.map(d => masterLocations?.find(l => String(l.id) === String(d.locationId))?.name || d.locationId).filter(Boolean)
        : tripDetails.destination
            ? [masterLocations?.find(l => String(l.id) === String(tripDetails.destination))?.name || tripDetails.destination]
            : [];
    const routeString = destinationNames.length > 0 ? destinationNames.join(' → ') : 'No destinations selected';

    const getFormattedDateRange = () => {
        if (!tripDetails.startDate) return '─';
        try {
            const start = new Date(tripDetails.startDate);
            const end = new Date(start);
            end.setDate(end.getDate() + Math.max(1, tripDetails.days) - 1);
            const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
            if (tripDetails.days === 1 || tripDetails.nights === 0) return `${fmt(start)} (1-Day)`;
            return `${fmt(start)} – ${fmt(end)}`;
        } catch {
            return tripDetails.startDate;
        }
    };

    const totalGuests = (tripDetails.adults || 0) + (tripDetails.children || 0);
    const sharingCap = tripDetails.roomSharing === 'Triple' ? 3 : tripDetails.roomSharing === 'Single' ? 1 : tripDetails.roomSharing === 'Quad' ? 4 : 2;
    const computedRooms = tripDetails.roomsCount || Math.max(1, Math.ceil((tripDetails.adults || 2) / sharingCap));

    return (
        <div className="min-h-full p-4 sm:p-6 md:p-8 flex flex-col max-w-7xl mx-auto">
            {/* Page Header */}
            <div className="mb-6">
                <div className="flex items-center gap-2 mb-1">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black tracking-widest bg-amber-100 text-amber-900 uppercase">
                        Step 1 of 5 · Trip Setup
                    </span>
                    <span className="text-xs font-semibold text-stone-400">Itinerary Foundation</span>
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-stone-900 leading-tight">
                    Define Itinerary Foundation &amp; Route
                </h2>
                <p className="text-xs sm:text-sm text-stone-500 mt-1">
                    Link a client/lead, set route legs, load reusable Master Plans or import a supplier PDF.
                </p>

                {/* Quick Import Strip (PDF + Master Plans) */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-r from-amber-500/15 via-amber-50 to-indigo-500/10 border border-amber-300/80 shadow-xs">
                    <div className="flex items-center gap-3">
                        <div className="size-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                            <FileText size={20} />
                        </div>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="text-xs font-black text-stone-900">Fast-Start Blueprints</h4>
                                <span className="text-[10px] font-black uppercase tracking-wider bg-amber-200/80 text-amber-900 px-2 py-0.5 rounded-full">
                                    1-Click Populate
                                </span>
                            </div>
                            <p className="text-[11px] text-stone-600 mt-0.5">
                                Start from a saved Master Plan template or upload a DMC quotation PDF / WhatsApp quote.
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setShowMasterPlanModal(true)}
                            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-sm active:scale-95 transition-all"
                        >
                            <Layers size={13} />
                            <span>Master Plans ({(masterPlans || []).length})</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowPdfImportModal(true)}
                            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs shadow-sm active:scale-95 transition-all"
                        >
                            <Sparkles size={13} />
                            <span>Import PDF / WhatsApp</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* Main 12-Column Grid */}
            <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start w-full">
                <div className="lg:col-span-7 xl:col-span-8 space-y-5">
                    {/* Client / Lead Brief & Quote Config */}
                    <ClientLeadQuoteCard leadBrief={leadBrief} />

                    {/* CARD 1: Route & Identity */}
                    <RouteLegsCard
                        masterLocations={masterLocations || []}
                        onQuickAddLocation={name => handleQuickAddLocation(name)}
                        onOpenQuickAddModal={() => setShowQuickAddModal(true)}
                    />

                    {/* CARD 2: Schedule & Travel Party */}
                    <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-xs space-y-5">
                        <div className="flex items-center justify-between border-b border-stone-100 pb-3.5">
                            <div className="flex items-center gap-2.5">
                                <div className="size-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-200/60">
                                    <Calendar size={17} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black text-stone-900">Schedule &amp; Travel Party</h3>
                                    <p className="text-[11px] text-stone-400">Set the tour departure date and guest breakdown.</p>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <label htmlFor={startDateId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
                                    <Calendar size={12} className="text-indigo-500" /> Departure Start Date *
                                </label>
                                <BrandDatePicker
                                    id={startDateId}
                                    value={tripDetails.startDate}
                                    onChange={val => updateTripDetails({ startDate: val })}
                                    showQuickActions={true}
                                    className="w-full"
                                />
                            </div>

                            <div>
                                <GuestSelector
                                    adults={tripDetails.adults || 2}
                                    childrenCount={tripDetails.children || 0}
                                    onChange={(a, c) => {
                                        const cap = sharingCap;
                                        const recRooms = Math.max(1, Math.ceil(a / cap));
                                        updateTripDetails({ adults: a, children: c, roomsCount: recRooms });
                                    }}
                                />
                            </div>
                        </div>
                    </div>

                    {/* CARD 3: Accommodation & Meal Plan Configuration */}
                    <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-xs space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3.5">
                            <div className="flex items-center gap-2.5">
                                <div className="size-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200/60">
                                    <BedDouble size={17} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black text-stone-900">Accommodation &amp; Meal Plan Defaults</h3>
                                    <p className="text-[11px] text-stone-400">Configure default room sharing, room count, and meal inclusions.</p>
                                </div>
                            </div>
                            {existingHotels.length > 0 && (
                                <button
                                    type="button"
                                    onClick={handleSyncDefaultsToHotels}
                                    className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[11px] font-black flex items-center gap-1.5 transition-all"
                                >
                                    <RefreshCw size={12} /> Sync to {existingHotels.length} Existing Hotel{existingHotels.length > 1 ? 's' : ''}
                                </button>
                            )}
                        </div>

                        <div className="space-y-2.5">
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-black uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
                                    <Users size={12} className="text-amber-500" /> Room Sharing / Occupancy Type *
                                </span>
                                <span className="text-[10px] font-semibold text-stone-400">
                                    Party: {tripDetails.adults || 0}A{tripDetails.children ? ` + ${tripDetails.children}C` : ''} ({totalGuests} Guests)
                                </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                {ROOM_SHARING_OPTIONS.map(opt => {
                                    const isSelected = (tripDetails.roomSharing || 'Double') === opt.id;
                                    const isTriple = opt.id === 'Triple';
                                    const isRecommendedFor3 = isTriple && (totalGuests === 3 || (totalGuests > 0 && totalGuests % 3 === 0));

                                    return (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => {
                                                const recRooms = Math.max(1, Math.ceil((tripDetails.adults || 2) / opt.capacity));
                                                updateTripDetails({
                                                    roomSharing: opt.id,
                                                    roomsCount: recRooms,
                                                    extraBedNotes: isTriple ? '1 Rollaway Bed / Extra Mattress with clean linen for 3rd guest' : '',
                                                });
                                            }}
                                            className={`relative text-left p-3 rounded-xl border transition-all flex flex-col justify-between ${
                                                isSelected
                                                    ? 'bg-amber-50/70 border-amber-400 ring-2 ring-amber-400/20 shadow-xs'
                                                    : 'bg-stone-50/60 border-stone-200 hover:border-amber-300 hover:bg-white'
                                            }`}
                                        >
                                            {isRecommendedFor3 && (
                                                <span className="absolute -top-2 right-2 px-1.5 py-0.5 bg-amber-500 text-white text-[8px] font-black rounded uppercase tracking-wider">
                                                    Recommended
                                                </span>
                                            )}
                                            <div>
                                                <div className="flex items-center justify-between mb-1">
                                                    <span className={`text-xs font-black ${isSelected ? 'text-amber-950' : 'text-stone-800'}`}>
                                                        {opt.shortLabel}
                                                    </span>
                                                    <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                                                        isSelected ? 'bg-amber-200 text-amber-900' : 'bg-stone-200/70 text-stone-600'
                                                    }`}>
                                                        {opt.capacity} Pax
                                                    </span>
                                                </div>
                                                <p className="text-[10px] text-stone-500 leading-tight">{opt.description}</p>
                                            </div>
                                            <div className="mt-2 pt-1.5 border-t border-stone-200/60 flex items-center justify-between text-[9px] font-bold text-stone-400">
                                                <span className="truncate pr-1">{opt.bedSetup}</span>
                                                {isSelected && <Check size={12} className="text-amber-600 stroke-[3] shrink-0" />}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Children-aware room calculation bar */}
                            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-stone-50 rounded-xl border border-stone-200/80 text-xs">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-stone-700">Calculated Rooms:</span>
                                    <span className="px-2 py-0.5 rounded-md bg-stone-900 text-white font-black text-[11px]">
                                        {computedRooms} {tripDetails.roomSharing || 'Double'} Room{computedRooms > 1 ? 's' : ''}
                                    </span>
                                    {(tripDetails.children || 0) > 0 && (
                                        <span className="text-[11px] font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                            +{tripDetails.children} Child{(tripDetails.children || 0) > 1 ? 'ren' : ''} (confirm extra mattress policy below)
                                        </span>
                                    )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="text-[10px] font-black uppercase text-stone-400">Total Rooms:</span>
                                    <button
                                        type="button"
                                        aria-label="Decrease rooms count"
                                        onClick={() => updateTripDetails({ roomsCount: Math.max(1, computedRooms - 1) })}
                                        className="size-6 bg-white border border-stone-200 rounded flex items-center justify-center font-bold text-xs hover:bg-stone-100"
                                    >
                                        -
                                    </button>
                                    <span className="w-5 text-center font-black text-stone-800 text-xs tabular-nums">
                                        {computedRooms}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label="Increase rooms count"
                                        onClick={() => updateTripDetails({ roomsCount: computedRooms + 1 })}
                                        className="size-6 bg-white border border-stone-200 rounded flex items-center justify-center font-bold text-xs hover:bg-stone-100"
                                    >
                                        +
                                    </button>
                                </div>
                            </div>

                            {(tripDetails.roomSharing === 'Triple' || (tripDetails.children || 0) > 0) && (
                                <div className="space-y-1.5 p-3 rounded-xl bg-amber-50/60 border border-amber-200/70">
                                    <label htmlFor={extraBedInputId} className="text-[10px] font-black uppercase tracking-wider text-amber-900 block">
                                        Bedding / Extra Mattress Note (for Vouchers &amp; Invoices)
                                    </label>
                                    <input
                                        id={extraBedInputId}
                                        type="text"
                                        value={tripDetails.extraBedNotes ?? (tripDetails.roomSharing === 'Triple' ? '1 Rollaway Bed / Extra Mattress with clean linen for 3rd guest' : '')}
                                        onChange={e => updateTripDetails({ extraBedNotes: e.target.value })}
                                        placeholder="e.g. 1 Extra Mattress with linen for child / 3rd adult"
                                        className="w-full bg-white border border-amber-200 rounded-lg px-3 py-1.5 text-xs font-bold text-amber-950 focus:ring-2 focus:ring-amber-400 outline-none"
                                    />
                                </div>
                            )}
                        </div>

                        {/* Package Meal Plan Selection */}
                        <div className="space-y-2 pt-2 border-t border-stone-100">
                            <span className="text-[10px] font-black uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
                                <Utensils size={12} className="text-amber-500" /> Package Meal Plan *
                            </span>

                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                                {[
                                    { code: 'CP', name: 'Continental Plan', sub: 'Breakfast Included', tag: 'Standard' },
                                    { code: 'MAP', name: 'Modified American', sub: 'Breakfast & Dinner', tag: 'Most Popular' },
                                    { code: 'AP', name: 'American Plan', sub: 'All 3 Meals Included', tag: 'Full Board' },
                                    { code: 'EP', name: 'European Plan', sub: 'Room Only', tag: 'Budget' },
                                    { code: 'AI', name: 'All Inclusive', sub: 'Meals & Drinks', tag: 'Resort' },
                                ].map(mp => {
                                    const isSelected = (tripDetails.mealPlanCode || 'CP') === mp.code;
                                    const matchedMaster = masterMealPlans?.find(m => m.code === mp.code);
                                    return (
                                        <button
                                            key={mp.code}
                                            type="button"
                                            onClick={() => updateTripDetails({
                                                mealPlanCode: mp.code as MealPlanCode,
                                                mealPlanId: matchedMaster?.id,
                                            })}
                                            className={`text-left p-2.5 rounded-xl border transition-all flex flex-col justify-between ${
                                                isSelected
                                                    ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-400/20 shadow-xs'
                                                    : 'bg-stone-50/70 border-stone-200 hover:border-amber-300 hover:bg-white'
                                            }`}
                                        >
                                            <div>
                                                <div className="flex items-center justify-between gap-1 mb-0.5">
                                                    <span className={`text-xs font-black ${isSelected ? 'text-amber-950' : 'text-stone-900'}`}>
                                                        {mp.code}
                                                    </span>
                                                    <span className={`text-[8px] font-black uppercase px-1 py-0.2 rounded ${
                                                        isSelected ? 'bg-amber-500 text-white' : 'bg-stone-200/80 text-stone-500'
                                                    }`}>
                                                        {mp.tag}
                                                    </span>
                                                </div>
                                                <p className="text-[10px] font-bold text-stone-700 leading-tight">{mp.name}</p>
                                            </div>
                                            <p className="text-[9px] text-stone-500 mt-1.5 pt-1 border-t border-stone-200/50">{mp.sub}</p>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* Visual Presentation, Theme & Catalog Marketing */}
                    <CatalogMarketingCard />

                    {/* Inclusions & Exclusions */}
                    <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-xs space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 pb-3.5">
                            <div className="flex items-center gap-2.5">
                                <div className="size-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200/60">
                                    <CheckCircle2 size={17} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black text-stone-900">Package Inclusions &amp; Exclusions</h3>
                                    <p className="text-[11px] text-stone-400">Specify deliverables tailored to your room &amp; meal selection.</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={handleGenerateIncExc}
                                disabled={isGeneratingIncExc}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs disabled:opacity-50 self-start sm:self-auto"
                            >
                                <Sparkles size={12} className={isGeneratingIncExc ? 'animate-spin' : ''} />
                                {isGeneratingIncExc ? 'Generating Terms…' : 'AI Auto-Suggest Terms'}
                            </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <ListEditor
                                title="What's Included"
                                items={tripDetails.included || []}
                                onChange={list => updateTripDetails({ included: list })}
                                placeholder="e.g. Daily Breakfast, Private Innova..."
                                color="emerald"
                            />
                            <ListEditor
                                title="What's Excluded"
                                items={tripDetails.notIncluded || []}
                                onChange={list => updateTripDetails({ notIncluded: list })}
                                placeholder="e.g. Airfare, Monument Entry Fees..."
                                color="rose"
                            />
                        </div>
                    </div>

                    {/* Terms & Conditions */}
                    <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-xs space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 pb-3.5">
                            <div className="flex items-center gap-2.5">
                                <div className="size-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200/60">
                                    <FileText size={17} />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-sm font-black text-stone-900">Package Terms &amp; Conditions</h3>
                                        {hasTerms && (
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                Active
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[11px] text-stone-400">Insert standard policies from Masters or edit custom clauses.</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                                <button
                                    type="button"
                                    onClick={() => handleLoadDefaultTerms('append')}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-bold border border-stone-200"
                                >
                                    <Sparkles size={12} className="text-amber-500" /> Load Defaults
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const applied = activeTermsTemplates.filter(t => isTemplateInTerms(t)).map(t => t.id);
                                        setSelectedTemplateIds(applied);
                                        setShowTermsModal(true);
                                    }}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold shadow-xs"
                                >
                                    <BookOpen size={12} /> Choose from Masters ({activeTermsTemplates.length})
                                </button>
                                {hasTerms && (
                                    <button
                                        type="button"
                                        aria-label="Clear Terms and Conditions"
                                        onClick={async () => {
                                            const ok = await confirmAction({
                                                title: 'Clear Terms & Conditions',
                                                message: 'Are you sure you want to clear all terms and conditions for this package?',
                                                confirmLabel: 'Clear Terms',
                                                tone: 'danger',
                                            });
                                            if (ok) {
                                                updateTripDetails({ termsAndConditions: '' });
                                                toast.info('Terms cleared');
                                            }
                                        }}
                                        className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                )}
                            </div>
                        </div>

                        {activeTermsTemplates.length > 0 && (
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] font-bold text-stone-500">
                                    <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-stone-400">
                                        <Layers size={11} /> Quick-Toggle Master Policies
                                    </span>
                                    <a
                                        href="/admin/masters?tab=terms"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[11px] text-amber-600 hover:text-amber-700 font-semibold flex items-center gap-1 hover:underline"
                                    >
                                        Manage Masters <ExternalLink size={10} />
                                    </a>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                    {activeTermsTemplates.map(tmpl => {
                                        const applied = isTemplateInTerms(tmpl);
                                        return (
                                            <button
                                                key={tmpl.id}
                                                type="button"
                                                onClick={() => handleToggleSingleTemplate(tmpl)}
                                                className={`flex items-center gap-1.5 text-xs font-bold px-2.5 py-1.5 rounded-xl border transition-all ${
                                                    applied
                                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs'
                                                        : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                                                }`}
                                            >
                                                {applied ? <Check size={12} className="text-emerald-600 stroke-[3]" /> : <Plus size={12} className="text-stone-400" />}
                                                <span>{tmpl.title}</span>
                                                {tmpl.isDefault && (
                                                    <span className="text-[9px] px-1 rounded bg-stone-200 text-stone-700 font-black">Default</span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        <div>
                            <label htmlFor={termsTextareaId} className="sr-only">Package Terms &amp; Conditions Text</label>
                            <textarea
                                id={termsTextareaId}
                                rows={5}
                                value={tripDetails.termsAndConditions || ''}
                                onChange={e => updateTripDetails({ termsAndConditions: e.target.value })}
                                placeholder="Write package terms, cancellation deadlines, or payment rules..."
                                className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-3 text-xs font-medium text-stone-700 leading-relaxed focus:bg-white focus:ring-2 focus:ring-amber-400 outline-none resize-y font-mono"
                            />
                        </div>
                    </div>

                    {/* Optional Upgrades, Payment Schedule & Cancellation Terms */}
                    <UpgradesAndPoliciesCard masterLocations={masterLocations || []} />

                    {/* Mobile CTA */}
                    <div className="lg:hidden pt-2 pb-4">
                        <button
                            type="button"
                            onClick={handleNext}
                            className="w-full py-4 bg-stone-900 hover:bg-black text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 shadow-xl"
                        >
                            Continue to Day Planner <ArrowRight size={16} />
                        </button>
                    </div>
                </div>

                {/* ── RIGHT COLUMN: Sticky Live Preview ──────────────────────── */}
                <div className="hidden lg:block lg:col-span-5 xl:col-span-4 sticky top-6 space-y-4">
                    <div className="bg-white rounded-3xl border border-stone-200 shadow-xs overflow-hidden flex flex-col">
                        <div className="h-44 w-full relative overflow-hidden bg-stone-900 group">
                            <img
                                src={tripDetails.coverImage || 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?q=80&w=1000&auto=format&fit=crop'}
                                alt="Tour cover preview"
                                className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-500 ease-out"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-stone-950/90 via-stone-950/30 to-transparent p-4 flex flex-col justify-between">
                                <div className="flex items-center justify-between">
                                    <span className="px-2.5 py-1 bg-white/20 backdrop-blur-md rounded-full text-[10px] font-black uppercase tracking-wider text-white border border-white/20 flex items-center gap-1.5">
                                        <Sparkles size={11} className="text-amber-300" /> Live Preview
                                    </span>
                                    <span className="px-2.5 py-1 bg-stone-900/80 backdrop-blur-md rounded-full text-[10px] font-black text-amber-400 border border-stone-700">
                                        {tripDetails.nights === 0 ? '1 Day Excursion' : `${tripDetails.nights}N / ${tripDetails.days}D`}
                                    </span>
                                </div>
                                <h3 className="text-base font-black text-white leading-snug line-clamp-2 drop-shadow-sm">
                                    {tripDetails.title || 'Untitled Itinerary'}
                                </h3>
                            </div>
                        </div>

                        <div className="p-5 space-y-4 flex-1">
                            <div className="space-y-1">
                                <p className="text-[10px] font-black uppercase tracking-wider text-stone-400">Planned Route</p>
                                <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800 flex-wrap">
                                    <MapPin size={13} className="text-rose-500 shrink-0" />
                                    <span className="truncate">{routeString}</span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-stone-100">
                                <div className="bg-stone-50 rounded-xl p-2.5 border border-stone-100">
                                    <span className="text-[9px] font-black uppercase text-stone-400 block">Dates</span>
                                    <span className="text-xs font-bold text-stone-800 truncate block">
                                        {tripDetails.startDate ? getFormattedDateRange() : 'Date not set'}
                                    </span>
                                </div>
                                <div className="bg-stone-50 rounded-xl p-2.5 border border-stone-100">
                                    <span className="text-[9px] font-black uppercase text-stone-400 block">Travelers</span>
                                    <span className="text-xs font-bold text-stone-800 block">{totalGuests} Guests</span>
                                </div>
                                <div className="bg-stone-50 rounded-xl p-2.5 border border-stone-100">
                                    <span className="text-[9px] font-black uppercase text-stone-400 block">Accommodation</span>
                                    <span className="text-xs font-black text-stone-800 truncate block">
                                        {computedRooms}× {tripDetails.roomSharing || 'Double'}
                                    </span>
                                </div>
                                <div className="bg-stone-50 rounded-xl p-2.5 border border-stone-100">
                                    <span className="text-[9px] font-black uppercase text-stone-400 block">Estimated Quote</span>
                                    <span className="text-xs font-black text-amber-700 truncate block tabular-nums">
                                        {formatCurrency(grandTotal)}
                                    </span>
                                </div>
                            </div>

                            <div className="space-y-2 pt-2 border-t border-stone-100">
                                <p className="text-[10px] font-black uppercase tracking-wider text-stone-400">Trip Setup Checklist</p>
                                <div className="space-y-1.5 text-xs font-semibold">
                                    {[
                                        { ok: hasTitle, label: 'Itinerary Title Defined' },
                                        { ok: hasDestinations, label: 'Destinations Selected' },
                                        { ok: hasDates, label: 'Start Date Picked' },
                                        { ok: hasTerms, label: 'Terms & Conditions Set' },
                                    ].map(row => (
                                        <div key={row.label} className="flex items-center gap-2">
                                            {row.ok ? (
                                                <Check size={14} className="text-emerald-600 stroke-[3]" />
                                            ) : (
                                                <span className="size-3.5 rounded-full border border-stone-300 inline-block" />
                                            )}
                                            <span className={row.ok ? 'text-stone-700 font-bold' : 'text-stone-400'}>{row.label}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="pt-3 border-t border-stone-100">
                                <button
                                    type="button"
                                    onClick={handleNext}
                                    className="w-full py-3.5 bg-stone-900 hover:bg-black text-white rounded-xl font-black text-sm flex items-center justify-center gap-2 shadow-lg transition-all active:scale-95"
                                >
                                    Save &amp; Continue to Day Planner <ArrowRight size={16} />
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <QuickAddLocationModal
                isOpen={showQuickAddModal}
                onClose={() => setShowQuickAddModal(false)}
                onAdd={handleQuickAddLocation}
                onSuccessSelect={newId => {
                    const legs = tripDetails.destinations || [];
                    const emptyIdx = legs.findIndex(l => !l.locationId);
                    if (emptyIdx !== -1) {
                        const newDests = [...legs];
                        newDests[emptyIdx] = { ...newDests[emptyIdx], locationId: newId };
                        updateTripDetails({
                            destinations: newDests,
                            ...(emptyIdx === 0 ? { destination: newId } : {}),
                        });
                    } else {
                        const newDests = [...legs, { locationId: newId, nights: tripDetails.nights === 0 ? 0 : 1, order: legs.length }];
                        const totalNights = newDests.reduce((acc, d) => acc + (d.nights || 0), 0);
                        updateTripDetails({
                            destinations: newDests,
                            nights: totalNights,
                            days: totalNights === 0 ? 1 : totalNights + 1,
                        });
                    }
                }}
            />

            <MasterPlanImportModal
                isOpen={showMasterPlanModal}
                onClose={() => setShowMasterPlanModal(false)}
                onApplied={() => onDone?.()}
            />

            <PdfItineraryImportModal
                isOpen={showPdfImportModal}
                onClose={() => setShowPdfImportModal(false)}
            />

            <TermsTemplateModal
                isOpen={showTermsModal}
                onClose={() => setShowTermsModal(false)}
                activeTermsTemplates={activeTermsTemplates}
                selectedTemplateIds={selectedTemplateIds}
                setSelectedTemplateIds={setSelectedTemplateIds}
                isTemplateInTerms={isTemplateInTerms}
                onApplySelected={handleApplySelectedTemplates}
            />
        </div>
    );
};
