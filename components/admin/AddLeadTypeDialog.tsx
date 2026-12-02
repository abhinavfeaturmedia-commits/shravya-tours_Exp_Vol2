import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
    UserPlus, UserCheck, Search, ArrowLeft, X, Phone, Mail, MapPin, Sparkles, Loader2
} from 'lucide-react';
import { NativeDialog } from '../ui/NativeDialog';
import { Customer } from '../../types';
import { api, LeadLookupCustomer, mapCustomerToLookup } from '../../src/lib/api';
import { normalisePhone } from '../../utils/phoneUtils';

export interface AddLeadTypeDialogProps {
    isOpen: boolean;
    initialStep?: 'choose' | 'returning';
    cachedCustomers?: Customer[];
    onClose: () => void;
    onSelectNewLead: () => void;
    onSelectReturningCustomer: (customer: LeadLookupCustomer) => void;
}

const CUSTOMER_TYPE_BADGE: Record<string, string> = {
    VIP: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 border-purple-200 dark:border-purple-700/50',
    Returning: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 border-amber-200 dark:border-amber-700/50',
    New: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
};

/**
 * Two-step native <dialog> modal shown when clicking "Add Lead":
 * 1) Choose "New Lead" vs "Returning Customer"
 * 2) Search & pick an existing customer by phone number, name, or email.
 */
export const AddLeadTypeDialog: React.FC<AddLeadTypeDialogProps> = ({
    isOpen,
    initialStep = 'choose',
    cachedCustomers = [],
    onClose,
    onSelectNewLead,
    onSelectReturningCustomer,
}) => {
    const titleId = useId();
    const searchInputId = useId();
    const statusId = useId();
    const searchInputRef = useRef<HTMLInputElement>(null);

    const [step, setStep] = useState<'choose' | 'returning'>(initialStep);
    const [searchQuery, setSearchQuery] = useState('');
    const [serverResults, setServerResults] = useState<LeadLookupCustomer[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [lookupError, setLookupError] = useState<string | null>(null);

    // Reset state whenever dialog opens
    useEffect(() => {
        if (isOpen) {
            setStep(initialStep);
            setSearchQuery('');
            setLookupError(null);
        }
    }, [isOpen, initialStep]);

    // Move focus to the search input when switching into the returning customer view
    useEffect(() => {
        if (isOpen && step === 'returning') {
            const timer = setTimeout(() => {
                searchInputRef.current?.focus();
            }, 40);
            return () => clearTimeout(timer);
        }
    }, [isOpen, step]);

    // Query live customer lookup endpoint when viewing the returning customer picker
    useEffect(() => {
        if (!isOpen || step !== 'returning') return;

        let cancelled = false;
        setIsSearching(true);
        setLookupError(null);

        const delay = searchQuery.trim() ? 220 : 0;
        const timer = setTimeout(async () => {
            try {
                const res = await api.lookupCustomerForLead({ q: searchQuery.trim() });
                if (!cancelled) {
                    setServerResults(res.customers || []);
                }
            } catch (err: any) {
                if (!cancelled) {
                    setLookupError(err?.message || 'Unable to search live customers');
                }
            } finally {
                if (!cancelled) {
                    setIsSearching(false);
                }
            }
        }, delay);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [isOpen, step, searchQuery]);

    // Instant client-side filter over cachedCustomers (useful while server query resolves or if offline)
    const localMatches = useMemo(() => {
        if (step !== 'returning' || !cachedCustomers.length) return [];
        const q = searchQuery.trim().toLowerCase();
        const qDigits = normalisePhone(searchQuery);

        const filtered = q
            ? cachedCustomers.filter((c) => {
                const textMatch =
                    (c.name || '').toLowerCase().includes(q) ||
                    (c.email || '').toLowerCase().includes(q) ||
                    (c.location || '').toLowerCase().includes(q);
                const phoneDigitsMatch = qDigits.length >= 3 && [c.phone, c.altPhone, c.whatsapp]
                    .some((num) => normalisePhone(num).includes(qDigits) || (num || '').replace(/\D/g, '').includes(qDigits));
                return textMatch || phoneDigitsMatch;
            })
            : [...cachedCustomers].sort((a, b) => (Number(b.bookingsCount) || 0) - (Number(a.bookingsCount) || 0));

        return filtered.slice(0, 20).map((c) => mapCustomerToLookup(c));
    }, [step, cachedCustomers, searchQuery]);

    // Merge server results first (authoritative) + any extra local matches by ID
    const displayedCustomers = useMemo(() => {
        const byId = new Map<string, LeadLookupCustomer>();
        serverResults.forEach((c) => byId.set(c.id, c));
        localMatches.forEach((c) => {
            if (!byId.has(c.id)) byId.set(c.id, c);
        });
        return Array.from(byId.values()).slice(0, 20);
    }, [serverResults, localMatches]);

    const statusMessage = isSearching
        ? 'Searching customers...'
        : `${displayedCustomers.length} ${displayedCustomers.length === 1 ? 'customer' : 'customers'} available`;

    return (
        <NativeDialog
            isOpen={isOpen}
            onClose={onClose}
            ariaLabelledBy={titleId}
            closedBy="any"
            className="w-[calc(100%-1.5rem)] max-w-xl max-h-[90dvh] p-0 m-auto bg-white dark:bg-[#1A2633] text-slate-900 dark:text-white rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
        >
            <div className="flex flex-col max-h-[90dvh]">
                {/* Header */}
                <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-start gap-3 min-w-0">
                        {step === 'returning' && (
                            <button
                                type="button"
                                onClick={() => setStep('choose')}
                                aria-label="Back to lead type selection"
                                className="mt-0.5 p-2 -ml-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                                <ArrowLeft size={18} aria-hidden="true" />
                            </button>
                        )}
                        <div className="min-w-0">
                            <h1 id={titleId} className="text-lg font-black text-slate-900 dark:text-white leading-snug">
                                {step === 'choose' ? 'Create Lead' : 'Select Returning Customer'}
                            </h1>
                            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                                {step === 'choose'
                                    ? 'Is this a brand-new inquiry or an existing customer coming back?'
                                    : 'Search by phone number, name, or email to auto-fill their profile.'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close dialog"
                        className="p-2 -mr-2 -mt-1 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                    >
                        <X size={20} aria-hidden="true" />
                    </button>
                </div>

                {/* Body */}
                {step === 'choose' ? (
                    <div className="p-6 space-y-3">
                        <button
                            type="button"
                            autoFocus
                            onClick={onSelectNewLead}
                            className="w-full text-left p-4 sm:p-5 rounded-2xl border-2 border-slate-200 dark:border-slate-700 hover:border-primary dark:hover:border-primary bg-slate-50/70 dark:bg-slate-900/40 hover:bg-primary/5 dark:hover:bg-primary/10 transition-all group flex items-start gap-4"
                        >
                            <div className="size-12 rounded-2xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                                <UserPlus size={24} aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-base font-black text-slate-900 dark:text-white">
                                        New Lead
                                    </span>
                                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
                                        Fresh Inquiry
                                    </span>
                                </div>
                                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                    First-time traveler or new contact. Phone numbers are checked automatically so you won&apos;t miss an old customer.
                                </p>
                            </div>
                        </button>

                        <button
                            type="button"
                            onClick={() => setStep('returning')}
                            className="w-full text-left p-4 sm:p-5 rounded-2xl border-2 border-slate-200 dark:border-slate-700 hover:border-amber-500 dark:hover:border-amber-400 bg-slate-50/70 dark:bg-slate-900/40 hover:bg-amber-50/60 dark:hover:bg-amber-900/15 transition-all group flex items-start gap-4"
                        >
                            <div className="size-12 rounded-2xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                                <UserCheck size={24} aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-base font-black text-slate-900 dark:text-white">
                                        Returning Customer
                                    </span>
                                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                                        Auto-Fill Profile
                                    </span>
                                </div>
                                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                    Pick an existing customer right here to auto-fill their phone, email, and addresses and keep their history linked.
                                </p>
                            </div>
                        </button>
                    </div>
                ) : (
                    <div className="flex flex-col flex-1 min-h-0">
                        <search className="px-6 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
                            <label
                                htmlFor={searchInputId}
                                className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5"
                            >
                                Search Customer by Phone or Name
                            </label>
                            <div className="relative">
                                <Search
                                    size={18}
                                    aria-hidden="true"
                                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                                />
                                <input
                                    ref={searchInputRef}
                                    id={searchInputId}
                                    name="customer_search"
                                    type="search"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Type phone (e.g. 9876543210), name, or email..."
                                    aria-describedby={statusId}
                                    autoCorrect="off"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    enterKeyHint="search"
                                    className="w-full pl-10 pr-10 py-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-primary/50 outline-none"
                                />
                                {isSearching && (
                                    <Loader2
                                        size={16}
                                        aria-hidden="true"
                                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-primary animate-spin"
                                    />
                                )}
                            </div>
                            <p id={statusId} role="status" aria-live="polite" className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                                {lookupError && displayedCustomers.length === 0 ? lookupError : statusMessage}
                            </p>
                        </search>

                        <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-3 space-y-2 max-h-[50dvh]">
                            {displayedCustomers.length === 0 && !isSearching ? (
                                <div className="text-center py-8 px-4 rounded-2xl bg-slate-50 dark:bg-slate-900/40 border border-dashed border-slate-200 dark:border-slate-700">
                                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                                        {searchQuery.trim()
                                            ? `No customer found matching "${searchQuery.trim()}"`
                                            : 'No customers found yet'}
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                        Try searching with the last 10 digits of their phone number, or start a New Lead instead.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={onSelectNewLead}
                                        className="mt-4 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-dark transition-colors"
                                    >
                                        <UserPlus size={14} aria-hidden="true" />
                                        Continue as New Lead
                                    </button>
                                </div>
                            ) : (
                                <ul className="space-y-2" role="list">
                                    {displayedCustomers.map((customer) => {
                                        const badgeCls = CUSTOMER_TYPE_BADGE[customer.type] || CUSTOMER_TYPE_BADGE.New;
                                        return (
                                            <li key={customer.id}>
                                                <button
                                                    type="button"
                                                    onClick={() => onSelectReturningCustomer(customer)}
                                                    className="w-full text-left p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/50 hover:border-amber-400 dark:hover:border-amber-500 hover:bg-amber-50/40 dark:hover:bg-amber-900/10 transition-all flex items-center gap-3.5 group"
                                                >
                                                    <div className="size-10 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-black text-sm flex items-center justify-center shrink-0">
                                                        {(customer.name || '?').charAt(0).toUpperCase()}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                                                {customer.name || 'Unnamed Customer'}
                                                            </span>
                                                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase tracking-wide ${badgeCls}`}>
                                                                {customer.type || 'Customer'}
                                                            </span>
                                                            {customer.bookingsCount > 0 && (
                                                                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                                                    · {customer.bookingsCount} {customer.bookingsCount === 1 ? 'trip' : 'trips'}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-1">
                                                            {customer.phone && (
                                                                <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                                                                    <Phone size={12} aria-hidden="true" className="text-slate-400" />
                                                                    {customer.phone}
                                                                </span>
                                                            )}
                                                            {customer.altPhone && customer.altPhone !== customer.phone && (
                                                                <span className="text-[11px] text-slate-400">
                                                                    Alt: {customer.altPhone}
                                                                </span>
                                                            )}
                                                            {customer.email && (
                                                                <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                                                                    <Mail size={12} aria-hidden="true" className="text-slate-400 shrink-0" />
                                                                    <span className="truncate">{customer.email}</span>
                                                                </span>
                                                            )}
                                                            {customer.location && (
                                                                <span className="inline-flex items-center gap-1 truncate">
                                                                    <MapPin size={12} aria-hidden="true" className="text-slate-400 shrink-0" />
                                                                    {customer.location}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <span className="shrink-0 text-xs font-bold text-amber-700 dark:text-amber-400 group-hover:translate-x-0.5 transition-transform">
                                                        Select →
                                                    </span>
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </div>

                        <div className="px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-between gap-3">
                            <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                                <Sparkles size={13} aria-hidden="true" className="text-amber-500 shrink-0" />
                                Can&apos;t find them in past customers?
                            </span>
                            <button
                                type="button"
                                onClick={onSelectNewLead}
                                className="text-xs font-bold text-primary hover:underline shrink-0 py-1.5 px-2"
                            >
                                Create New Lead instead →
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </NativeDialog>
    );
};
