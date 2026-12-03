import type { Package } from '../../types';

export interface StorageLike {
    length: number;
    key(index: number): string | null;
    getItem(key: string): string | null;
    removeItem(key: string): void;
}

export interface SavedDraftSnapshot {
    step?: number;
    items?: any[];
    dayMeta?: Record<number, any>;
    currency?: string;
    customFxRates?: Record<string, number>;
    taxConfig?: any;
    packageMarkupPercent?: number;
    packageMarkupFlat?: number;
    editPackageId?: string;
    tripDetails?: Record<string, any>;
    faqs?: any[];
    extraBuilderData?: Record<string, any>;
    isDirty?: boolean;
    savedAt?: string;
}

export type BrowserDraftKind = 'new' | 'lead' | 'package';

export interface SavedBrowserDraftSummary {
    storageKey: string;
    kind: BrowserDraftKind;
    packageId?: string;
    leadId?: string;
    title: string;
    destination: string;
    days: number;
    nights: number;
    adults: number;
    children: number;
    clientName: string;
    itemCount: number;
    savedAt: string | null;
    snapshot: SavedDraftSnapshot;
}

const getDefaultStorage = (): StorageLike | null => {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            return window.localStorage;
        }
    } catch {
        // Ignore private browsing / storage access errors
    }
    return null;
};

/**
 * Returns true when an itinerary draft contains real user edits rather than
 * an untouched blank default state.
 */
export const isMeaningfulDraft = (draft: any): boolean => {
    if (!draft || typeof draft !== 'object') return false;

    const items = Array.isArray(draft.items) ? draft.items : [];
    if (items.length > 0) return true;
    if (draft.editPackageId) return true;
    if (Array.isArray(draft.faqs) && draft.faqs.length > 0) return true;

    const td = draft.tripDetails && typeof draft.tripDetails === 'object' ? draft.tripDetails : {};
    if (String(td.title || '').trim()) return true;
    if (String(td.destination || '').trim()) return true;
    if (String(td.clientName || '').trim()) return true;
    if (String(td.overview || '').trim()) return true;
    if (String(td.description || '').trim()) return true;
    if (Array.isArray(td.destinations) && td.destinations.some((d: any) => String(d?.locationId || '').trim() !== '')) {
        return true;
    }
    if (Array.isArray(td.highlights) && td.highlights.some((h: any) => String(h || '').trim() !== '')) {
        return true;
    }

    if (Boolean(draft.isDirty)) {
        const daysChanged = td.days !== undefined && Number(td.days) !== 4;
        const adultsChanged = td.adults !== undefined && Number(td.adults) !== 2;
        const childrenAdded = Number(td.children) > 0;
        if (daysChanged || adultsChanged || childrenAdded) return true;
    }

    return false;
};

/**
 * Scans browser storage for meaningful itinerary builder auto-saved drafts
 * across new itineraries, lead-linked drafts, and package edit drafts.
 */
export const listSavedBrowserDrafts = (
    storage?: StorageLike | null,
    resolveDestinationName?: (idOrName: string) => string
): SavedBrowserDraftSummary[] => {
    const store = storage === undefined ? getDefaultStorage() : storage;
    if (!store) return [];

    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
        const k = store.key(i);
        if (!k) continue;
        if (
            k === 'itinerary_draft_new' ||
            k === 'itinerary_draft' ||
            k.startsWith('itinerary_draft_lead_') ||
            k.startsWith('itinerary_draft_pkg_')
        ) {
            keys.push(k);
        }
    }

    const hasScopedNewKey = keys.includes('itinerary_draft_new');
    const results: SavedBrowserDraftSummary[] = [];

    for (const key of keys) {
        // Skip redundant legacy global key if the scoped new draft key exists and is meaningful
        if (key === 'itinerary_draft' && hasScopedNewKey) {
            try {
                const newRaw = store.getItem('itinerary_draft_new');
                if (newRaw && isMeaningfulDraft(JSON.parse(newRaw))) {
                    continue;
                }
            } catch {
                // Fall through and inspect legacy key
            }
        }

        try {
            const raw = store.getItem(key);
            if (!raw) continue;
            const parsed = JSON.parse(raw) as SavedDraftSnapshot;
            if (!isMeaningfulDraft(parsed)) continue;

            let kind: BrowserDraftKind = 'new';
            let packageId: string | undefined;
            let leadId: string | undefined;

            if (key.startsWith('itinerary_draft_pkg_')) {
                kind = 'package';
                packageId = key.slice('itinerary_draft_pkg_'.length) || (parsed.editPackageId ? String(parsed.editPackageId) : undefined);
            } else if (key.startsWith('itinerary_draft_lead_')) {
                kind = 'lead';
                leadId = key.slice('itinerary_draft_lead_'.length) || undefined;
            } else if (parsed.editPackageId) {
                kind = 'package';
                packageId = String(parsed.editPackageId);
            }

            const td = parsed.tripDetails && typeof parsed.tripDetails === 'object' ? parsed.tripDetails : {};
            const rawDest = String(td.destination || td.destinations?.[0]?.locationId || '').trim();
            const resolvedDest = rawDest
                ? (resolveDestinationName ? resolveDestinationName(rawDest) : rawDest)
                : '';

            const days = Math.max(1, Number(td.days) || 4);
            const nights = td.nights !== undefined ? Math.max(0, Number(td.nights)) : Math.max(0, days - 1);
            const rawTitle = String(td.title || '').trim();
            const title = rawTitle || (resolvedDest ? `${days}D ${resolvedDest} Draft` : 'Untitled Draft');

            results.push({
                storageKey: key,
                kind,
                packageId,
                leadId,
                title,
                destination: resolvedDest,
                days,
                nights,
                adults: Math.max(1, Number(td.adults) || 2),
                children: Math.max(0, Number(td.children) || 0),
                clientName: String(td.clientName || '').trim(),
                itemCount: Array.isArray(parsed.items) ? parsed.items.length : 0,
                savedAt: typeof parsed.savedAt === 'string' && parsed.savedAt ? parsed.savedAt : null,
                snapshot: parsed,
            });
        } catch {
            // Ignore malformed storage entries safely
        }
    }

    return results.sort((a, b) => {
        const timeA = a.savedAt ? (Date.parse(a.savedAt) || 0) : 0;
        const timeB = b.savedAt ? (Date.parse(b.savedAt) || 0) : 0;
        if (timeB !== timeA) return timeB - timeA;
        if (a.kind !== b.kind) {
            const rank: Record<BrowserDraftKind, number> = { lead: 0, new: 1, package: 2 };
            return rank[a.kind] - rank[b.kind];
        }
        return a.title.localeCompare(b.title);
    });
};

/**
 * Deletes a browser auto-saved draft by key (and cleans up legacy key when discarding itinerary_draft_new).
 */
export const deleteSavedBrowserDraft = (storageKey: string, storage?: StorageLike | null): void => {
    const store = storage === undefined ? getDefaultStorage() : storage;
    if (!store || !storageKey) return;
    try {
        store.removeItem(storageKey);
        if (storageKey === 'itinerary_draft_new') {
            store.removeItem('itinerary_draft');
        }
    } catch {
        // Ignore storage errors safely
    }
};

/**
 * Identifies database packages that represent saved drafts / work-in-progress quotes.
 */
export const isDbDraftPackage = (
    pkg: Pick<Package, 'status' | 'itinerary_status' | 'proposalStatus'>
): boolean => {
    if (!pkg) return false;
    if (pkg.itinerary_status === 'Draft') return true;
    if (pkg.proposalStatus === 'Draft') return true;
    if (pkg.status === 'Inactive' && !pkg.proposalStatus) {
        return true;
    }
    return false;
};

/**
 * Generates a clean non-stacking copy title when duplicating an existing package.
 */
export const buildDuplicateTitle = (title?: string | null): string => {
    const clean = String(title || '').trim();
    if (!clean) return 'Untitled Package (Copy)';
    if (/\(Copy(?:\s+\d+)?\)$/i.test(clean)) return clean;
    return `${clean} (Copy)`;
};

/**
 * Human-readable relative saved time for browser draft cards.
 */
export const formatRelativeSavedTime = (iso?: string | null, nowMs: number = Date.now()): string => {
    if (!iso) return 'Saved in browser';
    const parsed = Date.parse(iso);
    if (!Number.isFinite(parsed)) return 'Saved in browser';
    const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
    if (diffSec < 60) return 'Saved just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `Saved ${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `Saved ${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay === 1) return 'Saved yesterday';
    if (diffDay < 7) return `Saved ${diffDay}d ago`;
    try {
        return `Saved ${new Date(parsed).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
    } catch {
        return 'Saved earlier';
    }
};
