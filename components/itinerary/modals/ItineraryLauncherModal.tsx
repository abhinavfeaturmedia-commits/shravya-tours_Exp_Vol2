import React, { useEffect, useMemo, useState } from 'react';
import {
    Sparkles,
    History,
    Copy,
    Search,
    X,
    ArrowLeft,
    ArrowRight,
    Trash2,
    Loader2,
    MapPin,
    CalendarDays,
    Users,
    Layers,
    Clock,
    Package as PackageIcon,
    UserCheck,
    AlertTriangle,
} from 'lucide-react';
import type { Package } from '../../../types';
import { NativeDialog } from '../../ui/NativeDialog';
import { confirmAction } from '../../ui/ConfirmDialog';
import {
    SavedBrowserDraftSummary,
    listSavedBrowserDrafts,
    deleteSavedBrowserDraft,
    isDbDraftPackage,
    formatRelativeSavedTime,
} from '../../../src/lib/itineraryDraftStorage';

export type LauncherView = 'home' | 'drafts' | 'duplicate';

export interface LauncherLeadBrief {
    id: string;
    name: string;
    destination?: string;
    pax?: string;
    budget?: string | number;
}

export interface ItineraryLauncherModalProps {
    isOpen: boolean;
    onClose: () => void;
    leadBrief?: LauncherLeadBrief | null;
    packages: Package[];
    masterLocations: any[];
    onBuildNew: (hasConflictingDraft: boolean) => Promise<void> | void;
    onResumeBrowserDraft: (draft: SavedBrowserDraftSummary) => void;
    onResumeDbDraft: (pkg: Package) => Promise<void>;
    onDuplicatePackage: (pkg: Package) => Promise<void>;
}

const DRAFT_BADGE_LABELS: Record<SavedBrowserDraftSummary['kind'], { label: string; badgeClass: string }> = {
    lead: {
        label: 'Lead Browser Draft',
        badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
    },
    package: {
        label: 'Unsaved Edit Draft',
        badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    },
    new: {
        label: 'Browser Auto-Save',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    },
};

export const ItineraryLauncherModal: React.FC<ItineraryLauncherModalProps> = ({
    isOpen,
    onClose,
    leadBrief,
    packages,
    masterLocations,
    onBuildNew,
    onResumeBrowserDraft,
    onResumeDbDraft,
    onDuplicatePackage,
}) => {
    const [view, setView] = useState<LauncherView>('home');
    const [searchQuery, setSearchQuery] = useState('');
    const [dupFilter, setDupFilter] = useState<'all' | 'active' | 'hidden'>('all');
    const [busyPkgId, setBusyPkgId] = useState<string | null>(null);
    const [draftVersion, setDraftVersion] = useState(0);

    // Reset back to the 3-choice home screen each time the dialog opens
    useEffect(() => {
        if (isOpen) {
            setView('home');
            setSearchQuery('');
            setDupFilter('all');
            setBusyPkgId(null);
            setDraftVersion(v => v + 1);
        }
    }, [isOpen]);

    const resolveLocationName = useMemo(() => {
        const map = new Map<string, string>();
        (masterLocations || []).forEach((loc: any) => {
            if (loc?.id && loc?.name) {
                map.set(String(loc.id), String(loc.name));
            }
        });
        return (val?: string | null) => {
            if (!val) return '';
            const str = String(val).trim();
            return map.get(str) || str;
        };
    }, [masterLocations]);

    const browserDrafts = useMemo(() => {
        if (!isOpen) return [];
        const all = listSavedBrowserDrafts(undefined, resolveLocationName);
        if (!leadBrief?.id) return all;
        // Put any browser draft saved for the currently opened lead at the very top
        return [...all].sort((a, b) => {
            const aMatch = a.leadId === leadBrief.id ? 0 : 1;
            const bMatch = b.leadId === leadBrief.id ? 0 : 1;
            return aMatch - bMatch;
        });
    }, [isOpen, draftVersion, leadBrief?.id, resolveLocationName]);

    const dbDraftPackages = useMemo(() => {
        return (packages || []).filter(isDbDraftPackage);
    }, [packages]);

    const matchingSlotDraft = useMemo(() => {
        if (leadBrief?.id) {
            return browserDrafts.find(d => d.storageKey === `itinerary_draft_lead_${leadBrief.id}`) || null;
        }
        return browserDrafts.find(
            d => d.storageKey === 'itinerary_draft_new' || d.storageKey === 'itinerary_draft'
        ) || null;
    }, [browserDrafts, leadBrief?.id]);

    const totalDraftsCount = browserDrafts.length + dbDraftPackages.length;
    const latestDraftTitle = browserDrafts[0]?.title || dbDraftPackages[0]?.title || '';

    const normalizedQuery = searchQuery.trim().toLowerCase();

    const filteredBrowserDrafts = useMemo(() => {
        if (!normalizedQuery) return browserDrafts;
        return browserDrafts.filter(d =>
            d.title.toLowerCase().includes(normalizedQuery) ||
            d.destination.toLowerCase().includes(normalizedQuery) ||
            d.clientName.toLowerCase().includes(normalizedQuery)
        );
    }, [browserDrafts, normalizedQuery]);

    const filteredDbDrafts = useMemo(() => {
        if (!normalizedQuery) return dbDraftPackages;
        return dbDraftPackages.filter(pkg => {
            const locName = resolveLocationName(pkg.location).toLowerCase();
            return (
                (pkg.title || '').toLowerCase().includes(normalizedQuery) ||
                locName.includes(normalizedQuery) ||
                (pkg.client_name || '').toLowerCase().includes(normalizedQuery) ||
                (pkg.theme || '').toLowerCase().includes(normalizedQuery)
            );
        });
    }, [dbDraftPackages, normalizedQuery, resolveLocationName]);

    const catalogCounts = useMemo(() => {
        const all = (packages || []).length;
        const active = (packages || []).filter(p => p.status === 'Active').length;
        return { all, active, hidden: Math.max(0, all - active) };
    }, [packages]);

    const filteredDuplicatePackages = useMemo(() => {
        return (packages || [])
            .filter(pkg => {
                if (dupFilter === 'active' && pkg.status !== 'Active') return false;
                if (dupFilter === 'hidden' && pkg.status === 'Active') return false;
                if (!normalizedQuery) return true;
                const locName = resolveLocationName(pkg.location).toLowerCase();
                return (
                    (pkg.title || '').toLowerCase().includes(normalizedQuery) ||
                    locName.includes(normalizedQuery) ||
                    (pkg.theme || '').toLowerCase().includes(normalizedQuery) ||
                    (pkg.tag || '').toLowerCase().includes(normalizedQuery) ||
                    (pkg.client_name || '').toLowerCase().includes(normalizedQuery)
                );
            })
            .sort((a, b) => {
                // Show Active catalog templates before private/archived ones when viewing All
                if (a.status === 'Active' && b.status !== 'Active') return -1;
                if (a.status !== 'Active' && b.status === 'Active') return 1;
                return (a.title || '').localeCompare(b.title || '');
            });
    }, [packages, dupFilter, normalizedQuery, resolveLocationName]);

    const handleDiscardBrowserDraft = async (draft: SavedBrowserDraftSummary) => {
        const confirmed = await confirmAction({
            title: 'Discard Browser Draft?',
            message: `Remove "${draft.title}" from this browser's auto-saved drafts? This cannot be undone.`,
            confirmLabel: 'Discard Draft',
            cancelLabel: 'Keep Draft',
            tone: 'danger',
        });
        if (!confirmed) return;
        deleteSavedBrowserDraft(draft.storageKey);
        setDraftVersion(v => v + 1);
    };

    const handleResumeDbDraftClick = async (pkg: Package) => {
        if (busyPkgId) return;
        setBusyPkgId(pkg.id);
        try {
            await onResumeDbDraft(pkg);
        } finally {
            setBusyPkgId(null);
        }
    };

    const handleDuplicatePkgClick = async (pkg: Package) => {
        if (busyPkgId) return;
        setBusyPkgId(pkg.id);
        try {
            await onDuplicatePackage(pkg);
        } finally {
            setBusyPkgId(null);
        }
    };

    const switchView = (next: LauncherView) => {
        setView(next);
        setSearchQuery('');
    };

    return (
        <NativeDialog
            isOpen={isOpen}
            onClose={onClose}
            ariaLabelledBy="itinerary-launcher-title"
            closedBy="any"
            className="w-[95vw] max-w-4xl max-h-[90vh] flex flex-col bg-white rounded-3xl shadow-2xl border border-stone-200/90 overflow-hidden"
        >
            {/* Header */}
            <header className="px-6 py-5 bg-gradient-to-r from-[#1A1816] via-[#26231F] to-[#1A1816] text-white shrink-0">
                <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                            {view !== 'home' && (
                                <button
                                    type="button"
                                    onClick={() => switchView('home')}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                                >
                                    <ArrowLeft size={14} /> Back
                                </button>
                            )}
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30 text-[11px] font-bold uppercase tracking-wider">
                                <Sparkles size={12} /> Itinerary Builder
                            </span>
                            {leadBrief && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-500/25 text-purple-200 border border-purple-400/40 text-[11px] font-semibold">
                                    <UserCheck size={12} /> Lead: {leadBrief.name}
                                    {leadBrief.destination ? ` · ${leadBrief.destination}` : ''}
                                </span>
                            )}
                        </div>
                        <h2 id="itinerary-launcher-title" className="text-xl sm:text-2xl font-bold tracking-tight mt-2 text-white">
                            {view === 'home' && 'How would you like to start this itinerary?'}
                            {view === 'drafts' && 'Resume a Saved Draft'}
                            {view === 'duplicate' && 'Duplicate an Existing Package'}
                        </h2>
                        <p className="text-sm text-stone-300 mt-1">
                            {view === 'home' && 'Start from scratch, continue an unfinished draft, or clone any existing tour package.'}
                            {view === 'drafts' && 'Pick up browser auto-saves or saved draft packages right where you left off.'}
                            {view === 'duplicate' && 'Choose any tour package to copy its days, hotels, and pricing into a brand-new draft.'}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close launcher and start blank itinerary"
                        className="size-9 rounded-xl bg-white/10 hover:bg-white/20 text-stone-200 hover:text-white flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Quick mode tabs when browsing Drafts or Duplicate Package */}
                <div
                    role="tablist"
                    aria-label="Itinerary start mode"
                    className="mt-4 flex items-center gap-2 flex-wrap"
                >
                    {[
                        { id: 'home' as const, label: 'All Options' },
                        { id: 'drafts' as const, label: `Old Drafts (${totalDraftsCount})` },
                        { id: 'duplicate' as const, label: `Existing Packages (${packages.length})` },
                    ].map(tab => {
                        const selected = view === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                aria-selected={selected}
                                onClick={() => switchView(tab.id)}
                                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                                    selected
                                        ? 'bg-amber-500 text-stone-950 shadow-sm'
                                        : 'bg-white/10 text-stone-200 hover:bg-white/20'
                                }`}
                            >
                                {tab.label}
                            </button>
                        );
                    })}
                </div>
            </header>

            {/* Main Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-6 bg-[#FBF9F5]">
                {view === 'home' && (
                    <div className="space-y-5">
                        {leadBrief && (
                            <div className="p-3.5 rounded-2xl bg-purple-50 border border-purple-200 flex items-center justify-between gap-3 flex-wrap">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="size-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0">
                                        <UserCheck size={18} />
                                    </div>
                                    <div className="text-xs sm:text-sm text-purple-950">
                                        <p className="font-bold">Creating quote for {leadBrief.name}</p>
                                        <p className="text-purple-700 text-xs">
                                            {leadBrief.pax || '2 Adults'}
                                            {leadBrief.destination ? ` · Preferred route: ${leadBrief.destination}` : ''}
                                            {' — choosing Build New or Duplicate Package keeps this lead attached.'}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            {/* Choice 1: Build New Itinerary */}
                            <article className="flex flex-col justify-between p-5 rounded-2xl bg-gradient-to-br from-emerald-50 via-white to-teal-50/70 border border-emerald-200 shadow-sm hover:shadow-md transition-all">
                                <div>
                                    <div className="flex items-center justify-between gap-2 mb-4">
                                        <div className="size-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
                                            <Sparkles size={20} />
                                        </div>
                                        <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                            Fresh Start
                                        </span>
                                    </div>
                                    <h3 className="text-lg font-bold text-stone-900">Build New Itinerary</h3>
                                    <p className="text-sm text-stone-600 mt-1.5 leading-relaxed">
                                        Open a clean blank itinerary or import a supplier / DMC PDF proposal from scratch.
                                    </p>
                                    {matchingSlotDraft && (
                                        <div className="mt-3 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                                            <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />
                                            <span>
                                                Unsaved draft found: <strong>{matchingSlotDraft.title}</strong>. Starting blank will clear it.
                                            </span>
                                        </div>
                                    )}
                                </div>
                                <footer className="mt-5 pt-3 border-t border-emerald-100">
                                    <button
                                        type="button"
                                        onClick={() => onBuildNew(Boolean(matchingSlotDraft))}
                                        className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                                    >
                                        Start Blank Itinerary <ArrowRight size={16} />
                                    </button>
                                </footer>
                            </article>

                            {/* Choice 2: Open Old Drafts */}
                            <article className="flex flex-col justify-between p-5 rounded-2xl bg-gradient-to-br from-amber-50 via-white to-orange-50/70 border border-amber-200 shadow-sm hover:shadow-md transition-all">
                                <div>
                                    <div className="flex items-center justify-between gap-2 mb-4">
                                        <div className="size-11 rounded-2xl bg-amber-500 text-stone-950 flex items-center justify-center shadow-sm">
                                            <History size={20} />
                                        </div>
                                        <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                                            totalDraftsCount > 0
                                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                                : 'bg-stone-100 text-stone-500 border-stone-200'
                                        }`}>
                                            {totalDraftsCount} {totalDraftsCount === 1 ? 'Draft' : 'Drafts'}
                                        </span>
                                    </div>
                                    <h3 className="text-lg font-bold text-stone-900">Continue Old Draft</h3>
                                    <p className="text-sm text-stone-600 mt-1.5 leading-relaxed">
                                        Resume browser auto-saved drafts or unfinished draft itineraries saved in your catalog.
                                    </p>
                                    {latestDraftTitle && (
                                        <p className="mt-3 text-xs text-stone-700 bg-white/90 border border-amber-200/80 rounded-xl px-3 py-2 truncate">
                                            Latest: <strong>{latestDraftTitle}</strong>
                                        </p>
                                    )}
                                </div>
                                <footer className="mt-5 pt-3 border-t border-amber-100">
                                    <button
                                        type="button"
                                        onClick={() => switchView('drafts')}
                                        className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2"
                                    >
                                        Browse Saved Drafts <ArrowRight size={16} />
                                    </button>
                                </footer>
                            </article>

                            {/* Choice 3: Duplicate Existing Package */}
                            <article className="flex flex-col justify-between p-5 rounded-2xl bg-gradient-to-br from-indigo-50 via-white to-violet-50/70 border border-indigo-200 shadow-sm hover:shadow-md transition-all">
                                <div>
                                    <div className="flex items-center justify-between gap-2 mb-4">
                                        <div className="size-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
                                            <Copy size={20} />
                                        </div>
                                        <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                                            {packages.length} Packages
                                        </span>
                                    </div>
                                    <h3 className="text-lg font-bold text-stone-900">Duplicate Existing Package</h3>
                                    <p className="text-sm text-stone-600 mt-1.5 leading-relaxed">
                                        Make a fresh editable copy of any existing tour package — keeping the original untouched.
                                    </p>
                                    <p className="mt-3 text-xs text-indigo-800 bg-white/90 border border-indigo-200/80 rounded-xl px-3 py-2">
                                        Copies all days, hotels, transfers &amp; markups into a new quote.
                                    </p>
                                </div>
                                <footer className="mt-5 pt-3 border-t border-indigo-100">
                                    <button
                                        type="button"
                                        onClick={() => switchView('duplicate')}
                                        className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                                    >
                                        Pick Package to Clone <ArrowRight size={16} />
                                    </button>
                                </footer>
                            </article>
                        </div>
                    </div>
                )}

                {view === 'drafts' && (
                    <div className="space-y-5">
                        {/* Search Drafts */}
                        <search aria-label="Filter saved drafts" className="relative">
                            <label htmlFor="launcher-draft-search" className="sr-only">Search saved drafts</label>
                            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                            <input
                                id="launcher-draft-search"
                                type="search"
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                placeholder="Search saved drafts by title, destination, or client name..."
                                className="w-full py-2.5 pl-10 pr-9 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 focus:outline-none"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    aria-label="Clear draft search"
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 size-6 rounded-full hover:bg-stone-100 text-stone-500 flex items-center justify-center"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </search>

                        {/* Section A: Browser Auto-Saved Drafts */}
                        <section aria-labelledby="browser-drafts-heading" className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <h3 id="browser-drafts-heading" className="text-xs font-black uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
                                    <Clock size={14} className="text-amber-600" />
                                    Unsaved Browser Drafts ({filteredBrowserDrafts.length})
                                </h3>
                                <span className="text-[11px] text-stone-400">Stored automatically in this browser</span>
                            </div>

                            {filteredBrowserDrafts.length === 0 ? (
                                <div className="p-5 rounded-2xl border border-dashed border-stone-300 bg-white/70 text-center text-sm text-stone-500">
                                    {normalizedQuery
                                        ? 'No browser drafts match your search.'
                                        : 'No unsaved browser drafts right now.'}
                                </div>
                            ) : (
                                <div className="space-y-2.5">
                                    {filteredBrowserDrafts.map(draft => {
                                        const badge = DRAFT_BADGE_LABELS[draft.kind];
                                        const isLeadMatch = Boolean(leadBrief?.id && draft.leadId === leadBrief.id);
                                        return (
                                            <article
                                                key={draft.storageKey}
                                                className={`p-4 rounded-2xl bg-white border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all hover:border-amber-300 ${
                                                    isLeadMatch ? 'border-purple-300 ring-2 ring-purple-100' : 'border-stone-200'
                                                }`}
                                            >
                                                <div className="min-w-0 space-y-1.5">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${badge.badgeClass}`}>
                                                            {badge.label}
                                                        </span>
                                                        {isLeadMatch && (
                                                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-600 text-white">
                                                                Current Lead Draft
                                                            </span>
                                                        )}
                                                        <span className="text-xs text-stone-400">
                                                            {formatRelativeSavedTime(draft.savedAt)}
                                                        </span>
                                                    </div>
                                                    <h4 className="text-base font-bold text-stone-900 truncate">{draft.title}</h4>
                                                    <div className="flex items-center gap-3 flex-wrap text-xs text-stone-600">
                                                        {draft.destination && (
                                                            <span className="inline-flex items-center gap-1">
                                                                <MapPin size={13} className="text-stone-400" /> {draft.destination}
                                                            </span>
                                                        )}
                                                        <span className="inline-flex items-center gap-1">
                                                            <CalendarDays size={13} className="text-stone-400" /> {draft.days}D / {draft.nights}N
                                                        </span>
                                                        <span className="inline-flex items-center gap-1">
                                                            <Layers size={13} className="text-stone-400" /> {draft.itemCount} services
                                                        </span>
                                                        <span className="inline-flex items-center gap-1">
                                                            <Users size={13} className="text-stone-400" /> {draft.adults}A{draft.children > 0 ? `, ${draft.children}C` : ''}
                                                        </span>
                                                        {draft.clientName && (
                                                            <span className="text-purple-700 font-semibold">Client: {draft.clientName}</span>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDiscardBrowserDraft(draft)}
                                                        aria-label={`Discard draft ${draft.title}`}
                                                        title="Discard this browser draft"
                                                        className="p-2.5 rounded-xl border border-stone-200 text-stone-500 hover:text-red-600 hover:bg-red-50 hover:border-red-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                                                    >
                                                        <Trash2 size={16} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => onResumeBrowserDraft(draft)}
                                                        className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
                                                    >
                                                        Resume Draft <ArrowRight size={14} />
                                                    </button>
                                                </div>
                                            </article>
                                        );
                                    })}
                                </div>
                            )}
                        </section>

                        {/* Section B: Saved Database Draft Packages */}
                        <section aria-labelledby="db-drafts-heading" className="space-y-2.5 pt-2">
                            <div className="flex items-center justify-between gap-2">
                                <h3 id="db-drafts-heading" className="text-xs font-black uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
                                    <PackageIcon size={14} className="text-indigo-600" />
                                    Saved Draft Packages in Database ({filteredDbDrafts.length})
                                </h3>
                                <span className="text-[11px] text-stone-400">Hidden / Draft itineraries from Packages</span>
                            </div>

                            {filteredDbDrafts.length === 0 ? (
                                <div className="p-5 rounded-2xl border border-dashed border-stone-300 bg-white/70 text-center text-sm text-stone-500">
                                    {normalizedQuery
                                        ? 'No saved draft packages match your search.'
                                        : 'No draft packages saved in the database yet.'}
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    {filteredDbDrafts.map(pkg => {
                                        const isLoading = busyPkgId === pkg.id;
                                        const locName = resolveLocationName(pkg.location);
                                        const days = Math.max(1, Number(pkg.days) || 1);
                                        const statusLabel = pkg.proposalStatus || pkg.itinerary_status || 'Draft';
                                        return (
                                            <article
                                                key={pkg.id}
                                                className="p-3.5 rounded-2xl bg-white border border-stone-200 shadow-sm hover:border-indigo-300 transition-all flex flex-col justify-between gap-3"
                                            >
                                                <div className="flex items-start gap-3">
                                                    {pkg.image ? (
                                                        <img
                                                            src={pkg.image}
                                                            alt=""
                                                            className="w-16 h-16 rounded-xl object-cover bg-stone-100 shrink-0"
                                                        />
                                                    ) : (
                                                        <div className="w-16 h-16 rounded-xl bg-stone-100 text-stone-400 flex items-center justify-center shrink-0">
                                                            <PackageIcon size={20} />
                                                        </div>
                                                    )}
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                                                {statusLabel}
                                                            </span>
                                                            {pkg.client_name && (
                                                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 truncate max-w-[140px]">
                                                                    {pkg.client_name}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <h4 className="text-sm font-bold text-stone-900 mt-1 line-clamp-1">{pkg.title}</h4>
                                                        <p className="text-xs text-stone-500 mt-0.5 truncate">
                                                            {locName || 'Custom Route'} · {days}D / {Math.max(0, days - 1)}N
                                                        </p>
                                                    </div>
                                                </div>
                                                <footer className="flex items-center justify-between gap-2 pt-2 border-t border-stone-100">
                                                    <span className="text-xs font-bold text-stone-700">
                                                        {Number(pkg.price) > 0 ? `₹${Number(pkg.price).toLocaleString('en-IN')}` : 'Price in builder'}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        disabled={Boolean(busyPkgId)}
                                                        onClick={() => handleResumeDbDraftClick(pkg)}
                                                        className="px-3.5 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900"
                                                    >
                                                        {isLoading ? (
                                                            <>
                                                                <Loader2 size={13} className="animate-spin" /> Loading...
                                                            </>
                                                        ) : (
                                                            <>
                                                                Open Draft <ArrowRight size={13} />
                                                            </>
                                                        )}
                                                    </button>
                                                </footer>
                                            </article>
                                        );
                                    })}
                                </div>
                            )}
                        </section>
                    </div>
                )}

                {view === 'duplicate' && (
                    <div className="space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <search aria-label="Search existing packages to duplicate" className="relative flex-1">
                                <label htmlFor="launcher-pkg-search" className="sr-only">Search packages to duplicate</label>
                                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                                <input
                                    id="launcher-pkg-search"
                                    type="search"
                                    value={searchQuery}
                                    onChange={e => setSearchQuery(e.target.value)}
                                    placeholder="Search packages by title, destination, theme, or client..."
                                    className="w-full py-2.5 pl-10 pr-9 rounded-xl border border-stone-300 bg-white text-sm text-stone-900 placeholder:text-stone-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                                />
                                {searchQuery && (
                                    <button
                                        type="button"
                                        onClick={() => setSearchQuery('')}
                                        aria-label="Clear package search"
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 size-6 rounded-full hover:bg-stone-100 text-stone-500 flex items-center justify-center"
                                    >
                                        <X size={14} />
                                    </button>
                                )}
                            </search>

                            <div className="flex items-center gap-1.5 bg-stone-100 p-1 rounded-xl shrink-0" role="group" aria-label="Filter packages by catalog status">
                                {[
                                    { id: 'all' as const, label: `All (${catalogCounts.all})` },
                                    { id: 'active' as const, label: `Published (${catalogCounts.active})` },
                                    { id: 'hidden' as const, label: `Quotes & Drafts (${catalogCounts.hidden})` },
                                ].map(opt => (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        aria-pressed={dupFilter === opt.id}
                                        onClick={() => setDupFilter(opt.id)}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                                            dupFilter === opt.id
                                                ? 'bg-white text-indigo-700 shadow-sm'
                                                : 'text-stone-600 hover:text-stone-900'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {filteredDuplicatePackages.length === 0 ? (
                            <div className="p-8 rounded-2xl border border-dashed border-stone-300 bg-white text-center space-y-2">
                                <p className="text-sm font-semibold text-stone-700">
                                    {normalizedQuery
                                        ? 'No existing packages match your search.'
                                        : 'No existing packages found to duplicate.'}
                                </p>
                                <p className="text-xs text-stone-500">
                                    You can start a blank itinerary instead or clear your search filter.
                                </p>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                                {filteredDuplicatePackages.map(pkg => {
                                    const isLoading = busyPkgId === pkg.id;
                                    const locName = resolveLocationName(pkg.location);
                                    const days = Math.max(1, Number(pkg.days) || 1);
                                    const nights = Math.max(0, days - 1);
                                    const isActive = pkg.status === 'Active';
                                    return (
                                        <article
                                            key={pkg.id}
                                            className="p-4 rounded-2xl bg-white border border-stone-200 shadow-sm hover:border-indigo-300 hover:shadow-md transition-all flex flex-col justify-between gap-3"
                                        >
                                            <div className="flex items-start gap-3.5">
                                                {pkg.image ? (
                                                    <img
                                                        src={pkg.image}
                                                        alt=""
                                                        className="w-20 h-20 rounded-xl object-cover bg-stone-100 shrink-0"
                                                    />
                                                ) : (
                                                    <div className="w-20 h-20 rounded-xl bg-indigo-50 text-indigo-400 flex items-center justify-center shrink-0">
                                                        <PackageIcon size={24} />
                                                    </div>
                                                )}
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                                            isActive
                                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                : 'bg-slate-100 text-slate-600 border-slate-200'
                                                        }`}>
                                                            {isActive ? 'Published' : 'Quote / Hidden'}
                                                        </span>
                                                        {pkg.theme && (
                                                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-stone-100 text-stone-600">
                                                                {pkg.theme}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <h4 className="text-sm font-bold text-stone-900 mt-1.5 line-clamp-2">{pkg.title}</h4>
                                                    <div className="flex items-center gap-2.5 text-xs text-stone-500 mt-1 flex-wrap">
                                                        {locName && (
                                                            <span className="inline-flex items-center gap-1">
                                                                <MapPin size={12} /> {locName}
                                                            </span>
                                                        )}
                                                        <span className="inline-flex items-center gap-1">
                                                            <CalendarDays size={12} /> {days}D / {nights}N
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>

                                            <footer className="flex items-center justify-between gap-3 pt-2.5 border-t border-stone-100">
                                                <div className="text-xs">
                                                    <span className="font-bold text-stone-900">
                                                        {Number(pkg.price) > 0
                                                            ? `₹${Number(pkg.price).toLocaleString('en-IN')}`
                                                            : 'Custom Price'}
                                                    </span>
                                                    {Number(pkg.price) > 0 && (
                                                        <span className="text-stone-400 ml-1">
                                                            {pkg.pricingMode === 'per_person' ? '/ person' : 'total'}
                                                        </span>
                                                    )}
                                                </div>
                                                <button
                                                    type="button"
                                                    disabled={Boolean(busyPkgId)}
                                                    onClick={() => handleDuplicatePkgClick(pkg)}
                                                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                                                >
                                                    {isLoading ? (
                                                        <>
                                                            <Loader2 size={13} className="animate-spin" /> Cloning...
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Copy size={13} /> Duplicate &amp; Edit
                                                        </>
                                                    )}
                                                </button>
                                            </footer>
                                        </article>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </NativeDialog>
    );
};
