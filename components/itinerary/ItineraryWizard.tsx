import React, { useEffect, useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useItinerary } from './ItineraryContext';
import { useData } from '../../context/DataContext';
import { api } from '../../src/lib/api';
import { StepDayPlanner } from './steps/StepDayPlanner';
import { StepTripDetails } from './steps/StepTripDetails';
import { StepPricing } from './steps/StepPricing';
import { StepReview } from './steps/StepReview';
import { StepFAQs } from './steps/StepFAQs';
import {
    MapPin, DollarSign, Send,
    Save, ChevronLeft, ChevronRight, Sparkles, CalendarDays, Users, Tag, HelpCircle, Loader2, Globe, Lock, Layers
} from 'lucide-react';
import type { Package } from '../../types';
import type { SavedBrowserDraftSummary } from '../../src/lib/itineraryDraftStorage';
import { ItineraryLauncherModal } from './modals/ItineraryLauncherModal';
import { confirmAction } from '../ui/ConfirmDialog';
import { toast } from 'sonner';

// ─── Types ────────────────────────────────────────────────────────────────────
type ActivePanel = 'details' | 'board' | 'faqs' | 'pricing' | 'review';

interface SidebarItem {
    id: ActivePanel;
    stepNum: number;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
}

export interface LeadBriefContext {
    id: string;
    name: string;
    destination?: string;
    budget?: string;
    preferences?: string;
    startDate?: string;
    endDate?: string;
    pax?: string;
}

// ─── True 5-Step Sidebar Nav Items ────────────────────────────────────────────
const NAV_ITEMS: SidebarItem[] = [
    { id: 'details', stepNum: 1, label: '1. Trip Setup',     shortLabel: 'Setup',   icon: <MapPin size={17} /> },
    { id: 'board',   stepNum: 2, label: '2. Day Planner',    shortLabel: 'Days',    icon: <CalendarDays size={17} /> },
    { id: 'faqs',    stepNum: 3, label: '3. Traveler FAQs',  shortLabel: 'FAQs',    icon: <HelpCircle size={17} /> },
    { id: 'pricing', stepNum: 4, label: '4. Quote & Margin', shortLabel: 'Pricing', icon: <DollarSign size={17} /> },
    { id: 'review',  stepNum: 5, label: '5. Review & Send',  shortLabel: 'Publish', icon: <Send size={17} /> },
];

// ─── Tier Badge (INR base threshold) ──────────────────────────────────────────
function getTier(grandTotalINR: number): { label: string; cls: string } {
    const val = Number(grandTotalINR) || 0;
    if (val > 200000) return { label: 'HIGH-END TIER', cls: 'bg-amber-50 text-amber-700 border border-amber-300' };
    if (val > 50000) return { label: 'MID-RANGE TIER', cls: 'bg-blue-50 text-blue-700 border border-blue-300' };
    return { label: 'BUDGET TIER', cls: 'bg-emerald-50 text-emerald-700 border border-emerald-300' };
}

interface WizardContentProps {
    leadBrief: LeadBriefContext | null;
    onSyncSavedUrl: (packageId: string) => void;
    onClearedUrlReset: () => void;
    onOpenLauncher: () => void;
    requestedPanel?: { panel: ActivePanel; nonce: number } | null;
}

// ─── Main Wizard Shell ────────────────────────────────────────────────────────
const WizardContent: React.FC<WizardContentProps> = ({
    leadBrief,
    onSyncSavedUrl,
    onClearedUrlReset,
    onOpenLauncher,
    requestedPanel,
}) => {
    const {
        tripDetails,
        updateTripDetails,
        grandTotal,
        editPackageId,
        setStep,
        items,
        clearDraft,
        isDirty,
        formatCurrency,
    } = useItinerary();
    const { masterLocations } = useData();

    const primaryDestKey = tripDetails.destinations?.[0]?.locationId || tripDetails.destination || '';
    const destinationName = masterLocations?.find(
        l => String(l.id) === String(primaryDestKey) || (l.name && l.name.toLowerCase() === String(primaryDestKey).toLowerCase())
    )?.name || primaryDestKey || '';

    const [activePanel, setActivePanel] = useState<ActivePanel>(() => (
        editPackageId || items.length > 0 ? 'board' : 'details'
    ));

    useEffect(() => {
        if (requestedPanel?.panel) {
            setActivePanel(requestedPanel.panel);
        }
    }, [requestedPanel]);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
    const [editingTitle, setEditingTitle] = useState(false);
    const titleRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (editingTitle && titleRef.current) titleRef.current.focus();
    }, [editingTitle]);

    const tier = getTier(grandTotal);

    // Format date range for top bar
    const formatDateRange = () => {
        if (!tripDetails.startDate) return '─';
        const start = new Date(tripDetails.startDate);
        if (Number.isNaN(start.getTime())) return tripDetails.startDate;
        const end = new Date(start);
        end.setDate(end.getDate() + Math.max(1, tripDetails.days) - 1);
        const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
        if (tripDetails.days === 1 || tripDetails.nights === 0) {
            return `${fmt(start)} (1D)`;
        }
        return `${fmt(start)} – ${fmt(end)}`;
    };

    // Warn only when unsaved edits exist
    useEffect(() => {
        if (!isDirty) return;
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [isDirty]);

    // Sync crisp 1..5 step index
    useEffect(() => {
        const nav = NAV_ITEMS.find(n => n.id === activePanel);
        if (nav) setStep(nav.stepNum);
    }, [activePanel, setStep]);

    const statusBadgeClass =
        tripDetails.itineraryStatus === 'Confirmed'
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : tripDetails.itineraryStatus === 'Sent'
                ? 'bg-sky-50 text-sky-700 border-sky-200'
                : 'bg-stone-100 text-stone-600 border-stone-200';

    return (
        <div className="h-[calc(100vh-64px)] flex flex-col overflow-hidden bg-[#F5F0E8] font-sans pb-16 md:pb-0">
            {/* ── TOP BAR ──────────────────────────────────────────────── */}
            <header className="shrink-0 flex items-center justify-between gap-2 md:gap-3 px-3 md:px-5 h-16 bg-white border-b border-stone-200 shadow-xs z-20">
                {/* Left: Logo + Editable Title */}
                <div className="flex items-center gap-2.5 min-w-0 shrink-0">
                    <div className="size-9 rounded-xl bg-amber-500 flex items-center justify-center shrink-0 shadow-xs text-white">
                        <Sparkles size={17} />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-black uppercase tracking-widest text-stone-400 leading-tight">
                                {editPackageId ? 'Editing Package' : 'New Itinerary'}
                            </span>
                            {tripDetails.clientName && (
                                <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded truncate max-w-[120px]">
                                    For: {tripDetails.clientName}
                                </span>
                            )}
                        </div>
                        {editingTitle ? (
                            <input
                                ref={titleRef}
                                aria-label="Itinerary title"
                                value={tripDetails.title}
                                onChange={e => updateTripDetails({ title: e.target.value })}
                                onBlur={() => setEditingTitle(false)}
                                onKeyDown={e => e.key === 'Enter' && setEditingTitle(false)}
                                className="text-sm md:text-base font-black text-stone-900 bg-transparent border-0 border-b-2 border-amber-400 outline-none w-44 md:w-64 py-0"
                            />
                        ) : (
                            <button
                                type="button"
                                onClick={() => setEditingTitle(true)}
                                title="Click to rename itinerary"
                                className="text-left text-sm md:text-base font-black text-stone-900 truncate max-w-[180px] md:max-w-xs cursor-pointer hover:text-amber-600 transition-colors leading-tight block"
                            >
                                {tripDetails.title || 'Untitled Itinerary'}
                            </button>
                        )}
                    </div>
                </div>

                {/* Center: Meta pills */}
                <div className="hidden lg:flex items-center gap-2 mx-2 min-w-0 shrink overflow-hidden">
                    {tripDetails.startDate && (
                        <span className="flex items-center gap-1.5 text-[11px] font-bold text-stone-600 bg-stone-100 px-2.5 py-1.5 rounded-lg border border-stone-200 shrink-0">
                            <CalendarDays size={12} className="text-amber-500" />
                            {formatDateRange()}
                        </span>
                    )}
                    {destinationName && (
                        <span className="flex items-center gap-1.5 text-[11px] font-bold text-stone-600 bg-stone-100 px-2.5 py-1.5 rounded-lg border border-stone-200 max-w-[160px] truncate">
                            <MapPin size={12} className="text-rose-500 shrink-0" />
                            <span className="truncate">{destinationName}</span>
                        </span>
                    )}
                    <span className="flex items-center gap-1.5 text-[11px] font-bold text-stone-600 bg-stone-100 px-2.5 py-1.5 rounded-lg border border-stone-200 shrink-0">
                        <Users size={12} className="text-indigo-500" />
                        {(tripDetails.adults || 0) + (tripDetails.children || 0)} Pax
                    </span>
                    <span className={`text-[11px] font-bold px-2.5 py-1.5 rounded-lg border shrink-0 ${statusBadgeClass}`}>
                        {tripDetails.itineraryStatus || 'Draft'}
                    </span>
                    <span
                        className={`hidden xl:flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2.5 py-1.5 rounded-lg border shrink-0 ${
                            tripDetails.isPublicCatalog
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-stone-100 text-stone-500 border-stone-200'
                        }`}
                        title={tripDetails.isPublicCatalog ? 'Listed on public website catalog' : 'Private client quote'}
                    >
                        {tripDetails.isPublicCatalog ? <Globe size={11} /> : <Lock size={11} />}
                        {tripDetails.isPublicCatalog ? 'Public' : 'Private'}
                    </span>
                    <span className={`hidden xl:flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-lg shrink-0 ${tier.cls}`}>
                        <Tag size={12} />
                        {tier.label}
                    </span>
                </div>

                {/* Right: Quote total + Actions */}
                <div className="ml-auto flex items-center gap-2 shrink-0">
                    <div className="hidden sm:flex flex-col items-end pr-2 border-r border-stone-200">
                        <span className="text-[9px] font-black uppercase tracking-wider text-stone-400">Quote Total</span>
                        <span className="text-sm font-black text-stone-900 tabular-nums leading-tight">
                            {formatCurrency(grandTotal)}
                        </span>
                    </div>

                    <button
                        type="button"
                        onClick={onOpenLauncher}
                        className="text-xs font-bold px-2.5 md:px-3 py-2 rounded-lg bg-stone-100 text-stone-700 hover:bg-stone-200 transition-all flex items-center gap-1.5"
                        title="Open New / Old Drafts / Duplicate Package launcher"
                    >
                        <Layers size={14} className="text-indigo-600" />
                        <span className="hidden md:inline">Drafts &amp; Clone</span>
                    </button>

                    <button
                        type="button"
                        onClick={async () => {
                            const ok = await confirmAction({
                                title: 'Start New Itinerary',
                                message: 'Are you sure you want to start a new itinerary? This will clear all current unsaved data.',
                                confirmLabel: 'Clear Draft',
                                tone: 'warning',
                            });
                            if (ok) {
                                clearDraft();
                                onClearedUrlReset();
                                setActivePanel('details');
                            }
                        }}
                        className="text-xs font-bold px-2.5 md:px-3 py-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-all"
                        title="Clear draft and start fresh"
                    >
                        <span className="md:hidden"><span className="material-symbols-outlined text-[16px]">delete_sweep</span></span>
                        <span className="hidden md:inline">Start Fresh</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActivePanel('board')}
                        className={`text-xs font-bold px-3 py-2 rounded-lg transition-all ${
                            activePanel === 'board'
                                ? 'bg-stone-900 text-white shadow'
                                : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                        }`}
                    >
                        Board
                    </button>

                    <button
                        type="button"
                        onClick={() => setActivePanel('review')}
                        className="flex items-center gap-1.5 text-xs font-bold px-3 md:px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white shadow transition-all active:scale-95"
                    >
                        <Save size={14} />
                        <span className="hidden md:inline">{editPackageId ? 'Review & Update' : 'Review & Save'}</span>
                        <span className="md:hidden">Save</span>
                    </button>
                </div>
            </header>

            {/* ── BODY (sidebar + main) ─────────────────────────────── */}
            <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
                {/* ── SIDEBAR / TAB BAR ──────────────────────────────────── */}
                <aside
                    aria-label="Itinerary builder workflow steps"
                    className={`
                        flex md:flex-col bg-white border-b md:border-b-0 md:border-r border-stone-200 shrink-0 transition-all duration-300 overflow-x-auto md:overflow-x-hidden hide-scrollbar
                        ${sidebarCollapsed ? 'md:w-14' : 'md:w-52'} w-full md:w-auto
                    `}
                >
                    <button
                        type="button"
                        onClick={() => setSidebarCollapsed(v => !v)}
                        aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                        className="hidden md:flex w-full items-center justify-end px-3 py-2.5 border-b border-stone-100 text-stone-400 hover:text-stone-700 hover:bg-stone-50 transition-colors text-[10px] font-bold gap-1"
                    >
                        {sidebarCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
                        {!sidebarCollapsed && <span>Collapse</span>}
                    </button>

                    <nav className="flex md:flex-col flex-1 py-1.5 md:py-2 md:overflow-y-auto px-2 md:px-0 gap-1 md:gap-0.5">
                        {NAV_ITEMS.map(item => {
                            const isActive = activePanel === item.id;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setActivePanel(item.id)}
                                    aria-current={isActive ? 'step' : undefined}
                                    title={sidebarCollapsed ? item.label : undefined}
                                    className={`
                                        w-auto md:w-full flex items-center gap-2 md:gap-3 px-3 md:px-4 py-2 md:py-2.5 text-xs md:text-sm font-bold transition-all whitespace-nowrap
                                        ${isActive
                                            ? 'bg-stone-900 text-white rounded-lg md:rounded-none'
                                            : 'text-stone-500 hover:bg-stone-50 hover:text-stone-800 rounded-lg md:rounded-none'
                                        }
                                        ${sidebarCollapsed ? 'md:justify-center' : ''}
                                    `}
                                >
                                    <span className="shrink-0">{item.icon}</span>
                                    <span className={`truncate ${sidebarCollapsed ? 'hidden md:hidden' : 'inline-block'}`}>
                                        <span className="md:hidden">{item.shortLabel}</span>
                                        <span className="hidden md:inline">{item.label}</span>
                                    </span>
                                </button>
                            );
                        })}
                    </nav>

                    {/* Bottom save-state badge (Desktop only) */}
                    {!sidebarCollapsed && (
                        <div className="hidden md:flex items-center justify-center gap-1.5 p-3 border-t border-stone-100 text-stone-500 text-[11px] font-bold">
                            <span
                                className={`size-2 rounded-full inline-block ${
                                    isDirty ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
                                }`}
                            />
                            <span>{isDirty ? 'Unsaved Local Draft' : 'Saved & Synced'}</span>
                        </div>
                    )}
                </aside>

                {/* ── MAIN CONTENT AREA ─────────────────────────────── */}
                <main className="flex-1 overflow-hidden relative">
                    <div className={`absolute inset-0 transition-opacity duration-200 ${activePanel === 'board' ? 'opacity-100 z-10 pointer-events-auto' : 'opacity-0 z-0 pointer-events-none'}`}>
                        <StepDayPlanner
                            onOpenPricing={() => setActivePanel('pricing')}
                            onOpenTripDetails={() => setActivePanel('details')}
                        />
                    </div>

                    {activePanel === 'details' && (
                        <div className="absolute inset-0 z-20 bg-[#F5F0E8] overflow-y-auto">
                            <StepTripDetails
                                leadBrief={leadBrief}
                                onDone={() => setActivePanel('board')}
                            />
                        </div>
                    )}

                    {activePanel === 'faqs' && (
                        <div className="absolute inset-0 z-20 bg-[#F5F0E8] overflow-y-auto">
                            <StepFAQs
                                onBack={() => setActivePanel('board')}
                                onDone={() => setActivePanel('pricing')}
                            />
                        </div>
                    )}

                    {activePanel === 'pricing' && (
                        <div className="absolute inset-0 z-20 bg-[#F5F0E8] overflow-y-auto">
                            <StepPricing
                                onBack={() => setActivePanel('faqs')}
                                onDone={() => setActivePanel('review')}
                            />
                        </div>
                    )}

                    {activePanel === 'review' && (
                        <div className="absolute inset-0 z-20 bg-[#F5F0E8] overflow-y-auto">
                            <StepReview
                                onBack={() => setActivePanel('pricing')}
                                onSaved={(savedId) => {
                                    if (savedId) onSyncSavedUrl(savedId);
                                    setActivePanel('board');
                                }}
                            />
                        </div>
                    )}
                </main>
            </div>
        </div>
    );
};

const buildLeadPrefillUpdates = (lead: any, masterLocations: any[], attachOnlyClientAndPax: boolean) => {
    let computedDays = 4;
    if (lead.startDate && lead.endDate) {
        const s = new Date(lead.startDate);
        const e = new Date(lead.endDate);
        if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime()) && e >= s) {
            const diffDays = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
            if (diffDays >= 1 && diffDays <= 45) computedDays = diffDays;
        }
    }
    const computedNights = Math.max(0, computedDays - 1);
    const todayStr = new Date().toISOString().split('T')[0];

    const clientFields = {
        clientName: lead.name,
        clientId: lead.id,
        startDate: lead.startDate || todayStr,
        adults: lead.paxAdult !== undefined ? lead.paxAdult : 2,
        children: lead.paxChild !== undefined ? lead.paxChild : 0,
        itineraryStatus: 'Draft' as const,
        isPublicCatalog: false,
    };

    if (attachOnlyClientAndPax) {
        return clientFields;
    }

    const rawDest = (lead.destination || '').trim().toLowerCase();
    const matchedLoc = rawDest
        ? (masterLocations || []).find(
            l => l.name.toLowerCase() === rawDest || rawDest.includes(l.name.toLowerCase()) || l.name.toLowerCase().includes(rawDest)
        )
        : undefined;

    return {
        ...clientFields,
        title: `${computedNights}N/${computedDays}D ${lead.destination || 'Custom'} Quote — ${lead.name}`.trim(),
        destination: matchedLoc?.name || lead.destination || '',
        destinations: matchedLoc ? [{ locationId: matchedLoc.id, nights: computedNights, order: 0 }] : undefined,
        days: computedDays,
        nights: computedNights,
    };
};

// ─── Named export wrapper (handles edit-mode loading & lead context prefill) ──
export const ItineraryWizard: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const editId = searchParams.get('edit');
    const leadId = searchParams.get('leadId');

    const { packages, masterLocations, leads } = useData();
    const { loadPackage, loadDraftSnapshot, clearDraft, updateTripDetails } = useItinerary();

    const packagesRef = useRef(packages);
    const masterLocationsRef = useRef(masterLocations);
    packagesRef.current = packages;
    masterLocationsRef.current = masterLocations;

    const loadedLeadIdRef = useRef<string | null>(null);
    const skipNextEditFetchRef = useRef<string | null>(null);
    const skipLauncherOnClearRef = useRef<boolean>(false);
    const prevEditIdRef = useRef<string | null>(editId);

    const [leadBrief, setLeadBrief] = useState<LeadBriefContext | null>(null);
    const [isLoadingPackage, setIsLoadingPackage] = useState<boolean>(() => Boolean(editId));
    const [showLauncher, setShowLauncher] = useState<boolean>(() => !editId);
    const [requestedPanel, setRequestedPanel] = useState<{ panel: ActivePanel; nonce: number } | null>(null);

    const switchPanel = (panel: ActivePanel) => {
        setRequestedPanel(prev => ({ panel, nonce: (prev?.nonce || 0) + 1 }));
    };

    // Re-open launcher when navigating cleanly from ?edit=<id> back to /admin/itinerary-builder
    useEffect(() => {
        if (editId) {
            setShowLauncher(false);
        } else if (prevEditIdRef.current && !skipLauncherOnClearRef.current) {
            setShowLauncher(true);
        }
        skipLauncherOnClearRef.current = false;
        prevEditIdRef.current = editId;
    }, [editId]);

    // Load full package record when ?edit=<id> is present
    useEffect(() => {
        if (!editId) {
            setIsLoadingPackage(false);
            return;
        }
        if (skipNextEditFetchRef.current === editId) {
            skipNextEditFetchRef.current = null;
            setIsLoadingPackage(false);
            return;
        }

        let cancelled = false;
        setIsLoadingPackage(true);

        api.getPackageById(editId)
            .then(fullPkg => {
                if (cancelled) return;
                const pkgToEdit = fullPkg || packagesRef.current.find(p => String(p.id) === String(editId));
                if (pkgToEdit) {
                    loadPackage(pkgToEdit, masterLocationsRef.current || []);
                } else {
                    toast.error('Could not load package details for editing.');
                }
            })
            .catch(err => {
                if (cancelled) return;
                console.error('[ItineraryWizard] Failed to fetch package by ID:', err);
                const pkgToEdit = packagesRef.current.find(p => String(p.id) === String(editId));
                if (pkgToEdit) {
                    loadPackage(pkgToEdit, masterLocationsRef.current || []);
                } else {
                    toast.error('Failed to load package. Please refresh and try again.');
                }
            })
            .finally(() => {
                if (!cancelled) setIsLoadingPackage(false);
            });

        return () => {
            cancelled = true;
        };
    }, [editId, loadPackage]);

    // Populate Lead Brief metadata when ?leadId=<id> is active
    useEffect(() => {
        if (editId || !leadId || leads.length === 0) {
            if (!leadId) setLeadBrief(null);
            return;
        }
        const lead = leads.find(l => String(l.id) === String(leadId));
        if (!lead) return;

        setLeadBrief({
            id: String(lead.id),
            name: lead.name,
            destination: lead.destination,
            budget: lead.budget,
            preferences: lead.preferences,
            startDate: lead.startDate,
            endDate: lead.endDate,
            pax: lead.pax || `${lead.paxAdult ?? 2} Adults${lead.paxChild ? `, ${lead.paxChild} Children` : ''}`,
        });
    }, [editId, leadId, leads]);

    const applyLeadToWorkspace = (attachOnlyClientAndPax: boolean) => {
        if (!leadId) return;
        const lead = leads.find(l => String(l.id) === String(leadId));
        if (!lead) return;
        loadedLeadIdRef.current = leadId;
        updateTripDetails(buildLeadPrefillUpdates(lead, masterLocationsRef.current || [], attachOnlyClientAndPax));
    };

    const handleLauncherBuildNew = async (hasConflictingDraft: boolean) => {
        if (hasConflictingDraft) {
            const ok = await confirmAction({
                title: 'Start Blank Itinerary?',
                message: 'You already have an unsaved browser draft in progress. Starting blank will clear that unsaved draft — or click Cancel to resume it from Old Drafts.',
                confirmLabel: 'Clear & Start New',
                cancelLabel: 'Cancel',
                tone: 'warning',
            });
            if (!ok) return;
        }

        clearDraft();
        if (editId) {
            skipLauncherOnClearRef.current = true;
            setSearchParams(leadId ? { leadId } : {}, { replace: true });
        }
        if (leadId) {
            applyLeadToWorkspace(false);
        }
        setShowLauncher(false);
        switchPanel('details');
    };

    const handleLauncherDismiss = () => {
        if (leadId && !loadedLeadIdRef.current) {
            applyLeadToWorkspace(false);
        }
        setShowLauncher(false);
    };

    const handleResumeBrowserDraft = (draft: SavedBrowserDraftSummary) => {
        loadDraftSnapshot(draft.snapshot);

        if (draft.kind === 'package' && draft.packageId) {
            skipNextEditFetchRef.current = draft.packageId;
            setSearchParams({ edit: draft.packageId }, { replace: true });
        } else if (draft.kind === 'lead' && draft.leadId) {
            loadedLeadIdRef.current = draft.leadId;
            setSearchParams({ leadId: draft.leadId }, { replace: true });
        } else if (editId || leadId) {
            skipLauncherOnClearRef.current = true;
            setSearchParams({}, { replace: true });
        }

        setShowLauncher(false);
        switchPanel(draft.itemCount > 0 ? 'board' : 'details');
        toast.success(`Resumed draft: ${draft.title}`);
    };

    const handleResumeDbDraft = async (pkg: Package) => {
        try {
            const fullPkg = (await api.getPackageById(pkg.id).catch(() => null)) || pkg;
            loadPackage(fullPkg, masterLocationsRef.current || []);
            skipNextEditFetchRef.current = pkg.id;
            setSearchParams({ edit: pkg.id }, { replace: true });
            setShowLauncher(false);
            const hasItems = Array.isArray(fullPkg.builderData?.items) && fullPkg.builderData.items.length > 0;
            switchPanel(hasItems ? 'board' : 'details');
            toast.success(`Opened saved draft: ${pkg.title}`);
        } catch (err) {
            console.error('[ItineraryWizard] Failed to open draft package:', err);
            toast.error('Could not load draft package details.');
        }
    };

    const handleDuplicatePackage = async (pkg: Package) => {
        try {
            const fullPkg = (await api.getPackageById(pkg.id).catch(() => null)) || pkg;
            if (!fullPkg.builderData) {
                toast.info(`Copied summary itinerary for "${pkg.title}". Review days & pricing before saving.`);
            }
            loadPackage(fullPkg, masterLocationsRef.current || [], { asDuplicate: true });

            if (editId) {
                skipLauncherOnClearRef.current = true;
                setSearchParams(leadId ? { leadId } : {}, { replace: true });
            }
            if (leadId) {
                applyLeadToWorkspace(true);
            }

            setShowLauncher(false);
            switchPanel('details');
            toast.success(`Duplicated "${pkg.title}" as a fresh copy`);
        } catch (err) {
            console.error('[ItineraryWizard] Failed to duplicate package:', err);
            toast.error('Could not duplicate package. Please try again.');
        }
    };

    if (isLoadingPackage) {
        return (
            <div className="h-[calc(100vh-64px)] flex flex-col items-center justify-center bg-[#F5F0E8] gap-3">
                <div className="size-12 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-lg">
                    <Loader2 size={24} className="animate-spin" />
                </div>
                <p className="text-sm font-black text-stone-800">Loading Package Itinerary…</p>
                <p className="text-xs text-stone-500">Fetching destination legs, stays, activities &amp; pricing</p>
            </div>
        );
    }

    return (
        <>
            <WizardContent
                leadBrief={leadBrief}
                onOpenLauncher={() => setShowLauncher(true)}
                requestedPanel={requestedPanel}
                onSyncSavedUrl={(savedId) => {
                    if (editId !== savedId) {
                        skipNextEditFetchRef.current = savedId;
                        setSearchParams({ edit: savedId }, { replace: true });
                    }
                }}
                onClearedUrlReset={() => {
                    loadedLeadIdRef.current = null;
                    setLeadBrief(null);
                    if (editId || leadId) {
                        skipLauncherOnClearRef.current = true;
                        setSearchParams({}, { replace: true });
                    }
                }}
            />

            <ItineraryLauncherModal
                isOpen={showLauncher}
                onClose={handleLauncherDismiss}
                leadBrief={leadBrief}
                packages={packages}
                masterLocations={masterLocations}
                onBuildNew={handleLauncherBuildNew}
                onResumeBrowserDraft={handleResumeBrowserDraft}
                onResumeDbDraft={handleResumeDbDraft}
                onDuplicatePackage={handleDuplicatePackage}
            />
        </>
    );
};
