import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    AlertTriangle,
    ArrowUpRight,
    Award,
    Briefcase,
    Cake,
    Calendar,
    Car,
    Check,
    CheckCircle2,
    Clock,
    CreditCard,
    FileClock,
    Flame,
    Heart,
    LogOut,
    MessageCircle,
    Moon,
    PhoneCall,
    RefreshCw,
    ShieldCheck,
    Sparkles,
    Sun,
    Users,
    X,
} from 'lucide-react';
import {
    BriefingCategory,
    BriefingMode,
    BriefingTaskOrFollowUpItem,
    useDailyBriefing,
} from '../../src/hooks/useDailyBriefing';
import { extractFirstName } from '../../utils/nameUtils';
import { formatPriceCompact } from '../../utils/packageUtils';
import { buildWhatsAppChatUrl } from '../../utils/celebrationUtils';

export interface DailyBriefingModalProps {
    isOpen: boolean;
    mode: BriefingMode;
    onModeChange: (nextMode: BriefingMode) => void;
    onClose: () => void;
    onSnooze: (mode: BriefingMode) => void;
    onSilenceToday: (mode: BriefingMode) => void;
    onClockOut?: () => Promise<void>;
    briefing: ReturnType<typeof useDailyBriefing>;
    userName?: string;
    userEmail?: string;
    isClockOutFlow?: boolean;
}

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
    if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
    if (
        typeof window === 'undefined' ||
        !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
        !document.body
    ) {
        return false;
    }
    const probe = document.createElement('div');
    probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = 'none';
    cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
    probe.remove();
    return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
    return (
        typeof window !== 'undefined' &&
        Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
        canTransitionDisplay()
    );
}

async function closeTopLayerDialog(el: HTMLDialogElement) {
    if (!el.open) return;
    if (!supportsTopLayerExit()) {
        el.setAttribute('data-closing', '');
        const animations = el.getAnimations({ subtree: true });
        if (animations.length > 0) {
            await Promise.race([
                Promise.allSettled(animations.map(a => a.finished)),
                new Promise(r => setTimeout(r, 320)),
            ]);
        }
        if (!el.hasAttribute('data-closing')) return;
        el.removeAttribute('data-closing');
    }
    el.close();
}

const PRIORITY_BADGE: Record<string, string> = {
    Urgent: 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300',
    High: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
    Medium: 'bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300',
    Low: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
};

const SALES_TONE_BADGE: Record<string, string> = {
    rose: 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300',
    amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
    purple: 'bg-purple-100 text-purple-700 dark:bg-purple-950/70 dark:text-purple-300',
    indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300',
    teal: 'bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300',
};

export const DailyBriefingModal: React.FC<DailyBriefingModalProps> = ({
    isOpen,
    mode,
    onModeChange,
    onClose,
    onSnooze,
    onSilenceToday,
    onClockOut,
    briefing,
    userName,
    userEmail,
    isClockOutFlow = false,
}) => {
    const navigate = useNavigate();
    const dialogRef = useRef<HTMLDialogElement>(null);
    const morningBtnRef = useRef<HTMLButtonElement>(null);
    const eveningBtnRef = useRef<HTMLButtonElement>(null);
    const pressedOutsideRef = useRef(false);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    const titleId = useId();
    const [activeCategory, setActiveCategory] = useState<BriefingCategory>('all');
    const [busyItemId, setBusyItemId] = useState<string | null>(null);
    const [isClockingOut, setIsClockingOut] = useState(false);

    const firstName = extractFirstName(userName, userEmail, 'Team');

    // Sync open/close state with native showModal() and top-layer exit animation
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (isOpen) {
            setActiveCategory('all');
            dialog.removeAttribute('data-closing');
            if (!dialog.open) {
                dialog.showModal();
                (mode === 'morning' ? morningBtnRef.current : eveningBtnRef.current)?.focus();
            }
            briefing.refreshSupplementalData();
        } else if (dialog.open) {
            closeTopLayerDialog(dialog);
        }
    }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

    // Light-dismiss fallback for browsers lacking <dialog closedby="any">
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

        const isOutside = (e: PointerEvent) => {
            const r = dialog.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };

        const onPointerDown = (e: PointerEvent) => {
            pressedOutsideRef.current = isOutside(e);
        };

        const onPointerUp = (e: PointerEvent) => {
            if (pressedOutsideRef.current && isOutside(e)) {
                closeTopLayerDialog(dialog);
            }
            pressedOutsideRef.current = false;
        };

        dialog.addEventListener('pointerdown', onPointerDown);
        dialog.addEventListener('pointerup', onPointerUp);
        return () => {
            dialog.removeEventListener('pointerdown', onPointerDown);
            dialog.removeEventListener('pointerup', onPointerUp);
        };
    }, [isOpen]);

    const requestClose = useCallback(() => {
        const dialog = dialogRef.current;
        if (dialog && dialog.open) {
            closeTopLayerDialog(dialog);
        } else {
            onCloseRef.current();
        }
    }, []);

    const handleJump = useCallback(
        (path: string) => {
            requestClose();
            navigate(path);
        },
        [navigate, requestClose]
    );

    const handleMarkDone = async (item: BriefingTaskOrFollowUpItem) => {
        setBusyItemId(item.id);
        try {
            await briefing.markItemDone(item);
        } finally {
            setBusyItemId(null);
        }
    };

    const handleMoveTomorrow = async (item: BriefingTaskOrFollowUpItem) => {
        setBusyItemId(item.id);
        try {
            await briefing.rescheduleItemToTomorrow(item);
        } finally {
            setBusyItemId(null);
        }
    };

    const handleSendGuestBriefing = (tour: (typeof briefing.activeToursToday)[number]) => {
        const driverText = tour.driverInfo
            ? ` Your assigned transport is with ${tour.driverInfo}${tour.driverPhone ? ` (${tour.driverPhone})` : ''}.`
            : '';
        const highlightText = tour.dayTitle ? ` Today's scheduled highlight: ${tour.dayTitle}.` : '';
        const message = `Good morning ${tour.booking.customer}! ☀️\n\nWarm greetings from Shrawello Travel Hub! Today is Day ${tour.currentDay} of your ${tour.booking.title || 'tour'}.${highlightText}${driverText}\n\nHave a delightful journey today! 🌟`;
        const waUrl = buildWhatsAppChatUrl(tour.customerPhone, message);
        if (waUrl) window.open(waUrl, '_blank', 'noopener,noreferrer');
    };

    const handleClockOutClick = async () => {
        if (!onClockOut) return;
        setIsClockingOut(true);
        try {
            await onClockOut();
            requestClose();
        } finally {
            setIsClockingOut(false);
        }
    };

    const isMorning = mode === 'morning';

    const categoryChips = useMemo(() => {
        if (isMorning) {
            return [
                { key: 'all' as BriefingCategory, label: 'All', count: briefing.morningTotalCount },
                { key: 'tasks' as BriefingCategory, label: 'Tasks & Calls', count: briefing.dueTasksAndFollowUps.length },
                {
                    key: 'trips' as BriefingCategory,
                    label: 'Trips & Ops',
                    count: briefing.departures48h.length + briefing.activeToursToday.length,
                },
                { key: 'sales' as BriefingCategory, label: 'Sales & Quotes', count: briefing.salesAndQuotesMorning.length },
                { key: 'money' as BriefingCategory, label: 'Money & Approvals', count: briefing.moneyAndApprovals.length },
                {
                    key: 'care' as BriefingCategory,
                    label: 'WhatsApp & Care',
                    count: briefing.whatsAppActionItems.length + briefing.celebrationsToday.length,
                },
            ];
        }
        const eveningMoneyCount = briefing.moneyAndApprovals.filter(
            m =>
                m.isOverdue ||
                m.kind === 'payment_proof' ||
                m.kind === 'vendor_payable' ||
                m.kind === 'leave_approval' ||
                m.kind === 'deletion_approval'
        ).length;
        return [
            { key: 'all' as BriefingCategory, label: 'All Remaining', count: briefing.eveningTotalCount },
            { key: 'tasks' as BriefingCategory, label: 'Still Due', count: briefing.dueTasksAndFollowUps.length },
            { key: 'trips' as BriefingCategory, label: 'Tomorrow Ops', count: briefing.tomorrowBlockers.length },
            { key: 'sales' as BriefingCategory, label: 'Expiring Quotes', count: briefing.expiringQuotesEvening.length },
            { key: 'money' as BriefingCategory, label: 'Money & Approvals', count: eveningMoneyCount },
            { key: 'care' as BriefingCategory, label: 'Unread WhatsApp', count: briefing.whatsAppActionItems.length },
        ];
    }, [isMorning, briefing]);

    const showSection = (cat: BriefingCategory) => activeCategory === 'all' || activeCategory === cat;

    const eveningMoneyItems = useMemo(
        () =>
            briefing.moneyAndApprovals.filter(
                m =>
                    m.isOverdue ||
                    m.kind === 'payment_proof' ||
                    m.kind === 'vendor_payable' ||
                    m.kind === 'leave_approval' ||
                    m.kind === 'deletion_approval'
            ),
        [briefing.moneyAndApprovals]
    );

    const morningHeroHeading = (() => {
        const hr = new Date().getHours();
        const salutation = hr < 12 ? 'Good Morning' : hr < 17 ? 'Good Afternoon' : 'Hello';
        return `${salutation}, ${firstName}! — 60s Morning Briefing`;
    })();

    const eveningHeroHeading = isClockOutFlow
        ? `Before You Clock Out, ${firstName} — 60s Evening Check`
        : `Evening Wrap-Up, ${firstName}! — 60s Evening Briefing`;

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            {...({ closedby: 'any' } as any)}
            onCancel={e => {
                if (!supportsTopLayerExit()) {
                    e.preventDefault();
                    closeTopLayerDialog(e.currentTarget);
                }
            }}
            onClose={() => {
                if (dialogRef.current) dialogRef.current.returnValue = '';
                onCloseRef.current();
            }}
            className="briefing-dialog rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200/90 dark:border-slate-800 shadow-2xl"
        >
            {/* Keep flex container inside <dialog> so closed dialog never overrides display: none */}
            <div className="flex flex-col max-h-[calc(100dvh-2rem)]">
                {/* ─── Top Header ─── */}
                <header
                    className={`shrink-0 px-5 sm:px-6 pt-5 pb-4 border-b border-slate-200/80 dark:border-slate-800 ${
                        isMorning
                            ? 'bg-gradient-to-r from-amber-50 via-orange-50/70 to-indigo-50/70 dark:from-amber-950/35 dark:via-slate-900 dark:to-indigo-950/30'
                            : 'bg-gradient-to-r from-indigo-50 via-slate-100/80 to-purple-50/70 dark:from-indigo-950/50 dark:via-slate-900 dark:to-purple-950/30'
                    }`}
                >
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                            <div
                                className={`size-11 rounded-2xl flex items-center justify-center text-white shadow-md shrink-0 ${
                                    isMorning
                                        ? 'bg-gradient-to-br from-amber-500 to-orange-500 shadow-orange-500/20'
                                        : 'bg-gradient-to-br from-indigo-600 to-purple-600 shadow-indigo-500/25'
                                }`}
                            >
                                {isMorning ? <Sun size={22} aria-hidden="true" /> : <Moon size={22} aria-hidden="true" />}
                            </div>
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                                        {new Date().toLocaleDateString('en-IN', {
                                            weekday: 'long',
                                            day: 'numeric',
                                            month: 'short',
                                        })}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700">
                                        {briefing.effectiveScope === 'all'
                                            ? 'Company-Wide View'
                                            : briefing.effectiveScope === 'department'
                                            ? 'Department View'
                                            : 'My Assigned View'}
                                    </span>
                                </div>
                                <h1
                                    id={titleId}
                                    className="text-base sm:text-xl font-black text-slate-900 dark:text-white mt-0.5 leading-snug"
                                >
                                    {isMorning ? morningHeroHeading : eveningHeroHeading}
                                </h1>
                                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                                    {isMorning
                                        ? 'Here are today’s tasks, urgent departures, waiting quotes, and important items to check first.'
                                        : 'See what you finished today, tasks still remaining or due, and urgent checks for tomorrow morning.'}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                            <button
                                type="button"
                                onClick={() => briefing.refreshSupplementalData()}
                                title="Refresh briefing data"
                                aria-label="Refresh briefing data"
                                className="size-8 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-white/80 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                            >
                                <RefreshCw
                                    size={16}
                                    className={briefing.isRefreshingExtras ? 'animate-spin' : ''}
                                    aria-hidden="true"
                                />
                            </button>
                            <button
                                type="button"
                                onClick={requestClose}
                                aria-label="Close daily briefing"
                                className="size-8 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-white/80 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                            >
                                <X size={18} aria-hidden="true" />
                            </button>
                        </div>
                    </div>

                    {/* Morning / Evening Switcher + Category Filter Pills */}
                    <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="inline-flex p-1 rounded-2xl bg-white/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 shadow-xs self-start">
                            <button
                                ref={morningBtnRef}
                                type="button"
                                onClick={() => onModeChange('morning')}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                                    isMorning
                                        ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                <Sun size={14} aria-hidden="true" />
                                <span>Morning</span>
                                <span
                                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                                        isMorning
                                            ? 'bg-white/25 text-white'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    {briefing.morningTotalCount}
                                </span>
                            </button>
                            <button
                                ref={eveningBtnRef}
                                type="button"
                                onClick={() => onModeChange('evening')}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                                    !isMorning
                                        ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-sm'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                <Moon size={14} aria-hidden="true" />
                                <span>Evening</span>
                                <span
                                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                                        !isMorning
                                            ? 'bg-white/25 text-white'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    {briefing.eveningTotalCount}
                                </span>
                            </button>
                        </div>

                        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                            {categoryChips.map(chip => {
                                const isActive = activeCategory === chip.key;
                                return (
                                    <button
                                        key={chip.key}
                                        type="button"
                                        onClick={() => setActiveCategory(chip.key)}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer border ${
                                            isActive
                                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white shadow-xs'
                                                : 'bg-white/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800'
                                        }`}
                                    >
                                        <span>{chip.label}</span>
                                        <span
                                            className={`px-1.5 py-0.2 rounded-full text-[9px] font-black ${
                                                isActive
                                                    ? 'bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900'
                                                    : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            {chip.count}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </header>

                {/* ─── Scrollable Body ─── */}
                <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-5 bg-slate-50/60 dark:bg-[#0B1116]">
                    {/* MORNING MODE */}
                    {isMorning ? (
                        <>
                            {/* Monthly Target Pace Strip */}
                            {briefing.monthlyPace && (
                                <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="size-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                            <Award size={16} aria-hidden="true" />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                                                Monthly Goal ({briefing.monthlyPace.monthLabel}):{' '}
                                                <span className="text-emerald-600 dark:text-emerald-400">
                                                    {briefing.monthlyPace.pct}%
                                                </span>{' '}
                                                ({formatPriceCompact(briefing.monthlyPace.achievedAmount)} /{' '}
                                                {formatPriceCompact(briefing.monthlyPace.targetAmount)})
                                            </p>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                {briefing.monthlyPace.closedBookings} of {briefing.monthlyPace.targetBookings}{' '}
                                                bookings closed this month
                                            </p>
                                        </div>
                                    </div>
                                    <div className="w-full sm:w-44 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden shrink-0">
                                        <div
                                            className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all"
                                            style={{ width: `${Math.min(100, Math.max(4, briefing.monthlyPace.pct))}%` }}
                                        />
                                    </div>
                                </div>
                            )}

                            {briefing.morningTotalCount === 0 ? (
                                <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-center space-y-3">
                                    <div className="size-14 rounded-2xl bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center">
                                        <Sparkles size={26} aria-hidden="true" />
                                    </div>
                                    <h2 className="text-base font-black text-slate-900 dark:text-white">
                                        All Clear for Today!
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                                        No overdue tasks, urgent departures, stale quotes, or pending dues need immediate action right now.
                                    </p>
                                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                                        <button
                                            type="button"
                                            onClick={() => handleJump('/admin/leads')}
                                            className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition-colors cursor-pointer"
                                        >
                                            Open Leads CRM →
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleJump('/admin/bookings')}
                                            className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                                        >
                                            View Bookings →
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    {/* Section 1: Today's Tasks & Follow-up Calls */}
                                    {showSection('tasks') && briefing.dueTasksAndFollowUps.length > 0 && (
                                        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                    <PhoneCall size={16} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
                                                    <span>Today’s Tasks &amp; Follow-Up Calls</span>
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                                                        {briefing.dueTasksAndFollowUps.length}
                                                    </span>
                                                </h2>
                                                <button
                                                    type="button"
                                                    onClick={() => handleJump('/admin/productivity')}
                                                    className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                                >
                                                    <span>Open Tasks</span>
                                                    <ArrowUpRight size={13} aria-hidden="true" />
                                                </button>
                                            </div>

                                            <div className="space-y-2">
                                                {briefing.dueTasksAndFollowUps.slice(0, 8).map(item => {
                                                    const waUrl = item.phone
                                                        ? buildWhatsAppChatUrl(
                                                              item.phone,
                                                              `Hi! Following up from Shrawello Travel Hub regarding your travel plans.`
                                                          )
                                                        : null;
                                                    const destRoute = item.leadId
                                                        ? `/admin/leads?id=${encodeURIComponent(item.leadId)}`
                                                        : item.bookingId
                                                        ? `/admin/bookings?id=${encodeURIComponent(item.bookingId)}`
                                                        : '/admin/productivity';
                                                    return (
                                                        <div
                                                            key={item.id}
                                                            className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                                        >
                                                            <div className="min-w-0 flex-1">
                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                    <span
                                                                        className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                                                            item.isOverdue
                                                                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                                                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                                                        }`}
                                                                    >
                                                                        {item.dueBadge}
                                                                    </span>
                                                                    <span
                                                                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                                                            PRIORITY_BADGE[item.priority] || PRIORITY_BADGE.Medium
                                                                        }`}
                                                                    >
                                                                        {item.priority}
                                                                    </span>
                                                                    {item.assigneeName && (
                                                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                                                                            {item.assigneeName}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <p className="text-xs font-bold text-slate-900 dark:text-white mt-1 truncate">
                                                                    {item.title}
                                                                </p>
                                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                                    {item.subtitle}
                                                                </p>
                                                            </div>

                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                <button
                                                                    type="button"
                                                                    disabled={busyItemId === item.id}
                                                                    onClick={() => handleMarkDone(item)}
                                                                    title="Mark Done"
                                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                                                                >
                                                                    <Check size={13} aria-hidden="true" />
                                                                    <span>Done</span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={busyItemId === item.id}
                                                                    onClick={() => handleMoveTomorrow(item)}
                                                                    title="Move to Tomorrow 9:30 AM"
                                                                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                                                                >
                                                                    <Calendar size={12} aria-hidden="true" />
                                                                    <span>Tomorrow</span>
                                                                </button>
                                                                {waUrl && (
                                                                    <a
                                                                        href={waUrl}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        title="Message on WhatsApp"
                                                                        aria-label={`Message ${item.title} on WhatsApp`}
                                                                        className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 transition-colors"
                                                                    >
                                                                        <MessageCircle size={14} aria-hidden="true" />
                                                                    </a>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleJump(destRoute)}
                                                                    title="Open item"
                                                                    aria-label={`Open ${item.title}`}
                                                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                                                                >
                                                                    <ArrowUpRight size={14} aria-hidden="true" />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </section>
                                    )}

                                    {/* Section 2: Trips Leaving in 48h & Active Guests Today */}
                                    {showSection('trips') &&
                                        (briefing.departures48h.length > 0 || briefing.activeToursToday.length > 0) && (
                                            <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                                                <div className="flex items-center justify-between gap-2">
                                                    <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                        <Car size={16} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                                                        <span>Departures (Next 48h) &amp; Live Guest Tours</span>
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                                            {briefing.departures48h.length + briefing.activeToursToday.length}
                                                        </span>
                                                    </h2>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleJump('/admin/operations')}
                                                        className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                                    >
                                                        <span>Operations Board</span>
                                                        <ArrowUpRight size={13} aria-hidden="true" />
                                                    </button>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                                    {briefing.departures48h.slice(0, 6).map(dep => (
                                                        <button
                                                            key={dep.booking.id}
                                                            type="button"
                                                            onClick={() =>
                                                                handleJump(`/admin/bookings?id=${encodeURIComponent(dep.booking.id)}`)
                                                            }
                                                            className="text-left p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 hover:border-amber-400 transition-colors cursor-pointer space-y-1.5"
                                                        >
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                    {dep.booking.customer} · {dep.bookingRef}
                                                                </span>
                                                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 shrink-0">
                                                                    {dep.dayLabel}
                                                                </span>
                                                            </div>
                                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                                {dep.booking.title}
                                                            </p>
                                                            <div className="flex flex-wrap gap-1 pt-0.5">
                                                                {dep.warnings.length > 0 ? (
                                                                    dep.warnings.map(w => (
                                                                        <span
                                                                            key={w}
                                                                            className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                                                                        >
                                                                            {w}
                                                                        </span>
                                                                    ))
                                                                ) : (
                                                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                                                                        Ready to Depart
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </button>
                                                    ))}

                                                    {briefing.activeToursToday.slice(0, 4).map(tour => (
                                                        <div
                                                            key={`live-${tour.booking.id}`}
                                                            className="p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/25 border border-teal-200/70 dark:border-teal-800/50 flex flex-col justify-between gap-2"
                                                        >
                                                            <div>
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                        On Tour: {tour.booking.customer}
                                                                    </span>
                                                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300 shrink-0">
                                                                        Day {tour.currentDay}/{tour.duration}
                                                                    </span>
                                                                </div>
                                                                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                                                                    {tour.dayTitle}
                                                                    {tour.driverInfo ? ` • Driver: ${tour.driverInfo}` : ''}
                                                                </p>
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                {tour.customerPhone && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleSendGuestBriefing(tour)}
                                                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                                                                    >
                                                                        <MessageCircle size={12} aria-hidden="true" />
                                                                        <span>Send Guest Morning Note</span>
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleJump('/admin/operations?tab=guest-program')}
                                                                    className="text-[10px] font-bold text-teal-700 dark:text-teal-300 hover:underline ml-auto cursor-pointer"
                                                                >
                                                                    Open Ops →
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </section>
                                        )}

                                    {/* Section 3: Hot Leads, Trip Forms & Quotes Waiting */}
                                    {showSection('sales') && briefing.salesAndQuotesMorning.length > 0 && (
                                        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                    <Flame size={16} className="text-purple-600 dark:text-purple-400" aria-hidden="true" />
                                                    <span>Hot Leads, Trip Forms &amp; Waiting Quotes</span>
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                                                        {briefing.salesAndQuotesMorning.length}
                                                    </span>
                                                </h2>
                                                <button
                                                    type="button"
                                                    onClick={() => handleJump('/admin/proposals')}
                                                    className="text-[11px] font-bold text-purple-600 dark:text-purple-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                                >
                                                    <span>All Proposals</span>
                                                    <ArrowUpRight size={13} aria-hidden="true" />
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                {briefing.salesAndQuotesMorning.slice(0, 6).map(item => (
                                                    <div
                                                        key={item.id}
                                                        className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-2"
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() => handleJump(item.route)}
                                                            className="min-w-0 flex-1 text-left cursor-pointer group"
                                                        >
                                                            <div className="flex items-center gap-1.5">
                                                                <span
                                                                    className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                                                                        SALES_TONE_BADGE[item.tone] || SALES_TONE_BADGE.purple
                                                                    }`}
                                                                >
                                                                    {item.badge}
                                                                </span>
                                                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                                                                    {item.title}
                                                                </span>
                                                            </div>
                                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                                                                {item.subtitle}
                                                            </p>
                                                        </button>
                                                        {item.whatsappUrl && (
                                                            <a
                                                                href={item.whatsappUrl}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                title="Nudge on WhatsApp"
                                                                aria-label={`Follow up with ${item.title} on WhatsApp`}
                                                                className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 shrink-0"
                                                            >
                                                                <MessageCircle size={15} aria-hidden="true" />
                                                            </a>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </section>
                                    )}

                                    {/* Section 4: Money, Dues & Governance Approvals */}
                                    {showSection('money') && briefing.moneyAndApprovals.length > 0 && (
                                        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                    <CreditCard size={16} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                                    <span>Payments, Vendor Bills &amp; Approvals</span>
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                                                        {briefing.moneyAndApprovals.length}
                                                    </span>
                                                </h2>
                                                <button
                                                    type="button"
                                                    onClick={() => handleJump('/admin/inbox')}
                                                    className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                                >
                                                    <span>Inbox Hub</span>
                                                    <ArrowUpRight size={13} aria-hidden="true" />
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                {briefing.moneyAndApprovals.slice(0, 6).map(item => (
                                                    <div
                                                        key={item.id}
                                                        className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-2"
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() => handleJump(item.route)}
                                                            className="min-w-0 flex-1 text-left cursor-pointer group"
                                                        >
                                                            <div className="flex items-center gap-1.5">
                                                                <span
                                                                    className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                                                                        item.isOverdue
                                                                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                                                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                                                    }`}
                                                                >
                                                                    {item.badge}
                                                                </span>
                                                                {item.amount ? (
                                                                    <span className="text-[11px] font-black text-slate-900 dark:text-white">
                                                                        ₹{item.amount.toLocaleString('en-IN')}
                                                                    </span>
                                                                ) : null}
                                                            </div>
                                                            <p className="text-xs font-bold text-slate-900 dark:text-white truncate mt-1 group-hover:text-indigo-600">
                                                                {item.title}
                                                            </p>
                                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                                {item.subtitle}
                                                            </p>
                                                        </button>
                                                        {item.whatsappUrl && (
                                                            <a
                                                                href={item.whatsappUrl}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                title="Send payment reminder"
                                                                aria-label={`Send payment reminder for ${item.title}`}
                                                                className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 shrink-0"
                                                            >
                                                                <MessageCircle size={15} aria-hidden="true" />
                                                            </a>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </section>
                                    )}

                                    {/* Section 5: Unread WhatsApp + Today's Celebrations */}
                                    {showSection('care') &&
                                        (briefing.whatsAppActionItems.length > 0 || briefing.celebrationsToday.length > 0) && (
                                            <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                                                <div className="flex items-center justify-between gap-2">
                                                    <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                        <Heart size={16} className="text-rose-500" aria-hidden="true" />
                                                        <span>Unread WhatsApp &amp; Today’s Celebrations</span>
                                                    </h2>
                                                    {briefing.whatsAppActionItems.length > 0 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleJump('/admin/whatsapp-inbox')}
                                                            className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                                        >
                                                            <span>WhatsApp CRM</span>
                                                            <ArrowUpRight size={13} aria-hidden="true" />
                                                        </button>
                                                    )}
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                    {briefing.whatsAppActionItems.map(wa => (
                                                        <button
                                                            key={wa.id}
                                                            type="button"
                                                            onClick={() => handleJump(wa.route)}
                                                            className="text-left p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/40 hover:border-emerald-400 transition-colors cursor-pointer"
                                                        >
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                    💬 {wa.name}
                                                                </span>
                                                                <span
                                                                    className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                                                                        wa.windowExpiringSoon
                                                                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                                                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                                                    }`}
                                                                >
                                                                    {wa.windowExpiringSoon
                                                                        ? `${wa.windowHoursLeft}h Window Left`
                                                                        : `${wa.unreadCount} Unread`}
                                                                </span>
                                                            </div>
                                                            <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-1">
                                                                {wa.preview}
                                                            </p>
                                                        </button>
                                                    ))}

                                                    {briefing.celebrationsToday.map(cel => {
                                                        const waUrl = buildWhatsAppChatUrl(
                                                            cel.phone,
                                                            cel.suggestedWhatsAppText
                                                        );
                                                        return (
                                                            <div
                                                                key={cel.id}
                                                                className="p-3 rounded-xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-800/40 flex items-center justify-between gap-2"
                                                            >
                                                                <div className="min-w-0">
                                                                    <div className="flex items-center gap-1.5">
                                                                        <Cake
                                                                            size={13}
                                                                            className="text-rose-500 shrink-0"
                                                                            aria-hidden="true"
                                                                        />
                                                                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                            {cel.title}
                                                                        </span>
                                                                    </div>
                                                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                                                        {cel.badgeLabel} · {cel.subtitle}
                                                                    </p>
                                                                </div>
                                                                {waUrl && (
                                                                    <a
                                                                        href={waUrl}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0 inline-flex items-center gap-1"
                                                                    >
                                                                        <MessageCircle size={12} aria-hidden="true" />
                                                                        <span>Greet</span>
                                                                    </a>
                                                                )}
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </section>
                                        )}
                                </>
                            )}
                        </>
                    ) : (
                        /* EVENING MODE */
                        <>
                            {/* 1. Today's Wins Banner */}
                            <section className="rounded-2xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-indigo-500/10 border border-emerald-200/70 dark:border-emerald-800/40 p-4 space-y-2.5">
                                <h2 className="text-xs font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                    <Sparkles size={14} aria-hidden="true" />
                                    <span>What Got Finished Today</span>
                                </h2>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-center">
                                        <p className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                                            {briefing.todaysWins.tasksCompleted}
                                        </p>
                                        <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Tasks Done</p>
                                    </div>
                                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-center">
                                        <p className="text-lg font-black text-blue-600 dark:text-blue-400">
                                            {briefing.todaysWins.followUpsCompleted}
                                        </p>
                                        <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Calls Closed</p>
                                    </div>
                                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-center">
                                        <p className="text-lg font-black text-purple-600 dark:text-purple-400">
                                            {briefing.todaysWins.proposalsSent}
                                        </p>
                                        <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Quotes Sent</p>
                                    </div>
                                    <div className="p-2.5 rounded-xl bg-white/90 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-center">
                                        <p className="text-lg font-black text-indigo-600 dark:text-indigo-400">
                                            {briefing.todaysWins.bookingsConfirmed}
                                        </p>
                                        <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400">New Bookings</p>
                                    </div>
                                </div>
                            </section>

                            {briefing.eveningTotalCount === 0 ? (
                                <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-center space-y-3">
                                    <div className="size-14 rounded-2xl bg-indigo-100 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 mx-auto flex items-center justify-center">
                                        <CheckCircle2 size={28} aria-hidden="true" />
                                    </div>
                                    <h2 className="text-base font-black text-slate-900 dark:text-white">
                                        Zero Loose Ends — Great Work Today!
                                    </h2>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                                        All tasks due today are cleared, tomorrow’s departures look ready, and no urgent messages are waiting.
                                    </p>
                                </div>
                            ) : (
                                <>
                                    {/* 2. Still Remaining & Still Due Today */}
                                    {showSection('tasks') && briefing.dueTasksAndFollowUps.length > 0 && (
                                        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-rose-200/70 dark:border-rose-900/40 p-4 space-y-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                    <Clock size={16} className="text-rose-500" aria-hidden="true" />
                                                    <span>Tasks &amp; Calls Still Remaining / Still Due</span>
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                                                        {briefing.dueTasksAndFollowUps.length}
                                                    </span>
                                                </h2>
                                                <button
                                                    type="button"
                                                    onClick={() => handleJump('/admin/productivity')}
                                                    className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                                >
                                                    <span>Full Task Board</span>
                                                    <ArrowUpRight size={13} aria-hidden="true" />
                                                </button>
                                            </div>

                                            <div className="space-y-2">
                                                {briefing.dueTasksAndFollowUps.slice(0, 8).map(item => {
                                                    const destRoute = item.leadId
                                                        ? `/admin/leads?id=${encodeURIComponent(item.leadId)}`
                                                        : item.bookingId
                                                        ? `/admin/bookings?id=${encodeURIComponent(item.bookingId)}`
                                                        : '/admin/productivity';
                                                    return (
                                                        <div
                                                            key={item.id}
                                                            className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                                        >
                                                            <div className="min-w-0 flex-1">
                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                    <span
                                                                        className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                                                            item.isOverdue
                                                                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                                                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                                                        }`}
                                                                    >
                                                                        {item.dueBadge}
                                                                    </span>
                                                                    {item.assigneeName && (
                                                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                                                                            {item.assigneeName}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <p className="text-xs font-bold text-slate-900 dark:text-white mt-1 truncate">
                                                                    {item.title}
                                                                </p>
                                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                                    {item.subtitle}
                                                                </p>
                                                            </div>

                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                <button
                                                                    type="button"
                                                                    disabled={busyItemId === item.id}
                                                                    onClick={() => handleMarkDone(item)}
                                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                                                                >
                                                                    <Check size={13} aria-hidden="true" />
                                                                    <span>Did It</span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={busyItemId === item.id}
                                                                    onClick={() => handleMoveTomorrow(item)}
                                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                                                                >
                                                                    <Calendar size={12} aria-hidden="true" />
                                                                    <span>Move to Tomorrow</span>
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleJump(destRoute)}
                                                                    aria-label={`Open ${item.title}`}
                                                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                                                                >
                                                                    <ArrowUpRight size={14} aria-hidden="true" />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </section>
                                    )}

                                    {/* 3. Tomorrow Morning Danger Check (Departures with Blockers + Expiring Quotes) */}
                                    {showSection('trips') && briefing.tomorrowBlockers.length > 0 && (
                                        <section className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/50 p-4 space-y-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <h2 className="text-xs sm:text-sm font-black text-amber-950 dark:text-amber-200 flex items-center gap-2">
                                                    <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                                                    <span>Protect Tomorrow Morning — Urgent Departure Checks</span>
                                                </h2>
                                                <button
                                                    type="button"
                                                    onClick={() => handleJump('/admin/operations')}
                                                    className="text-[11px] font-bold text-amber-800 dark:text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                                >
                                                    <span>Fix in Operations</span>
                                                    <ArrowUpRight size={13} aria-hidden="true" />
                                                </button>
                                            </div>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                                {briefing.tomorrowBlockers.map(dep => (
                                                    <button
                                                        key={dep.booking.id}
                                                        type="button"
                                                        onClick={() =>
                                                            handleJump(`/admin/bookings?id=${encodeURIComponent(dep.booking.id)}`)
                                                        }
                                                        className="text-left p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-amber-800/40 hover:border-amber-500 transition-colors cursor-pointer space-y-1.5"
                                                    >
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                {dep.booking.customer} · {dep.bookingRef}
                                                            </span>
                                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 shrink-0">
                                                                {dep.dayLabel}
                                                            </span>
                                                        </div>
                                                        <div className="flex flex-wrap gap-1">
                                                            {dep.warnings.map(w => (
                                                                <span
                                                                    key={w}
                                                                    className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                                                                >
                                                                    {w}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    </button>
                                                ))}
                                            </div>
                                        </section>
                                    )}

                                    {/* 4. Expiring Quotes + Urgent Payments & Approvals Left Unreviewed */}
                                    {((showSection('sales') && briefing.expiringQuotesEvening.length > 0) ||
                                        (showSection('money') && eveningMoneyItems.length > 0)) && (
                                        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                                            <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                <ShieldCheck size={16} className="text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                                                <span>Expiring Quotes, Payments &amp; Pending Approvals</span>
                                            </h2>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                {showSection('sales') &&
                                                    briefing.expiringQuotesEvening.map(q => (
                                                        <button
                                                            key={q.id}
                                                            type="button"
                                                            onClick={() => handleJump(q.route)}
                                                            className="text-left p-3 rounded-xl bg-purple-50/60 dark:bg-purple-950/20 border border-purple-200/70 dark:border-purple-800/40 cursor-pointer"
                                                        >
                                                            <div className="flex items-center gap-1.5">
                                                                <FileClock size={13} className="text-purple-600" aria-hidden="true" />
                                                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                    {q.title}
                                                                </span>
                                                                <span className="ml-auto px-1.5 py-0.5 rounded text-[9px] font-black bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 shrink-0">
                                                                    {q.badge}
                                                                </span>
                                                            </div>
                                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                                                                {q.subtitle}
                                                            </p>
                                                        </button>
                                                    ))}

                                                {showSection('money') &&
                                                    eveningMoneyItems.slice(0, 6).map(item => (
                                                        <button
                                                            key={item.id}
                                                            type="button"
                                                            onClick={() => handleJump(item.route)}
                                                            className="text-left p-3 rounded-xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 cursor-pointer"
                                                        >
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                    {item.title}
                                                                </span>
                                                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 shrink-0">
                                                                    {item.amount ? `₹${item.amount.toLocaleString('en-IN')}` : item.badge}
                                                                </span>
                                                            </div>
                                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                                                                {item.subtitle}
                                                            </p>
                                                        </button>
                                                    ))}
                                            </div>
                                        </section>
                                    )}

                                    {/* 5. Unanswered WhatsApp Messages */}
                                    {showSection('care') && briefing.whatsAppActionItems.length > 0 && (
                                        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                                            <div className="flex items-center justify-between">
                                                <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                    <MessageCircle size={16} className="text-emerald-600" aria-hidden="true" />
                                                    <span>Unanswered WhatsApp Messages ({briefing.whatsAppActionItems.length})</span>
                                                </h2>
                                                <button
                                                    type="button"
                                                    onClick={() => handleJump('/admin/whatsapp-inbox')}
                                                    className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                                                >
                                                    Open WhatsApp CRM →
                                                </button>
                                            </div>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                {briefing.whatsAppActionItems.map(wa => (
                                                    <button
                                                        key={wa.id}
                                                        type="button"
                                                        onClick={() => handleJump(wa.route)}
                                                        className="text-left p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/40 cursor-pointer"
                                                    >
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                {wa.name}
                                                            </span>
                                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
                                                                {wa.windowExpiringSoon
                                                                    ? `${wa.windowHoursLeft}h Window Left`
                                                                    : `${wa.unreadCount} Unread`}
                                                            </span>
                                                        </div>
                                                        <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-1">
                                                            {wa.preview}
                                                        </p>
                                                    </button>
                                                ))}
                                            </div>
                                        </section>
                                    )}

                                    {/* 6. Team Remaining Summary (Managers & Admins only) */}
                                    {activeCategory === 'all' && briefing.teamRemainingSummary.length > 0 && (
                                        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                                            <div className="flex items-center justify-between">
                                                <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                                                    <Users size={16} className="text-indigo-500" aria-hidden="true" />
                                                    <span>Team Remaining Today</span>
                                                </h2>
                                                <button
                                                    type="button"
                                                    onClick={() => handleJump('/admin/team-performance')}
                                                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                                >
                                                    Team Performance →
                                                </button>
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                                {briefing.teamRemainingSummary.map(member => (
                                                    <div
                                                        key={member.staffId}
                                                        className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between gap-2"
                                                    >
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <div className="size-7 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                                                                {member.initials}
                                                            </div>
                                                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                                {member.staffName}
                                                            </span>
                                                        </div>
                                                        <span className="text-[10px] font-extrabold text-rose-600 dark:text-rose-400 shrink-0">
                                                            {member.pendingTasks}T · {member.pendingFollowUps}C
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        </section>
                                    )}
                                </>
                            )}
                        </>
                    )}
                </div>

                {/* ─── Sticky Footer Controls ─── */}
                <footer className="shrink-0 px-5 sm:px-6 py-3.5 bg-white dark:bg-slate-900 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => onSnooze(mode)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        >
                            <Clock size={14} aria-hidden="true" />
                            <span>Snooze 1 hr</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => onSilenceToday(mode)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                            <span>Don’t auto-open today</span>
                        </button>
                    </div>

                    <div className="flex items-center gap-2 ml-auto">
                        {!isMorning && briefing.isClockedIn && onClockOut ? (
                            <>
                                <button
                                    type="button"
                                    onClick={requestClose}
                                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                >
                                    Keep Working
                                </button>
                                <button
                                    type="button"
                                    disabled={isClockingOut}
                                    onClick={handleClockOutClick}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-rose-600 to-orange-600 hover:opacity-95 shadow-md transition-all cursor-pointer disabled:opacity-50"
                                >
                                    <LogOut size={14} aria-hidden="true" />
                                    <span>{isClockingOut ? 'Clocking Out...' : 'Wrap Up & Clock Out'}</span>
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                onClick={requestClose}
                                className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-extrabold text-white shadow-md transition-all cursor-pointer ${
                                    isMorning
                                        ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-95'
                                        : 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:opacity-95'
                                }`}
                            >
                                <Briefcase size={14} aria-hidden="true" />
                                <span>{isMorning ? 'Start My Day' : 'Done Reviewing'}</span>
                            </button>
                        )}
                    </div>
                </footer>
            </div>
        </dialog>
    );
};
