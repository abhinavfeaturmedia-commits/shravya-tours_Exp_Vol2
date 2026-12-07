import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { api } from '../lib/api';
import { whatsappApi, WaConversationItem } from '../lib/whatsappApi';
import {
    Booking,
    Customer,
    Expense,
    FollowUp,
    Lead,
    Package,
    Proposal,
    StaffLeave,
    StaffMember,
    Task,
    TodayAttendanceResponse,
    Vendor,
} from '../../types';
import {
    addDaysToDateStr,
    daysBetween,
    getBookingReadiness,
    getTourProgress,
    parseDay,
    ReadinessLevel,
    resolveTourDuration,
    startOfToday,
    todayDateStr,
    toPlainDateYMD,
} from '../../utils/tourReadiness';
import {
    getBookingCreatedYMD,
    getBookingNetPaid,
    isUnpaidOperationalExpense,
} from '../../utils/financeMetrics';
import { buildCelebrationsList, buildWhatsAppChatUrl, CelebrationReminder } from '../../utils/celebrationUtils';
import { toast } from 'sonner';

export type BriefingMode = 'morning' | 'evening';

export type BriefingCategory =
    | 'all'
    | 'tasks'
    | 'trips'
    | 'sales'
    | 'money'
    | 'care';

export interface BriefingTaskOrFollowUpItem {
    id: string;
    kind: 'task' | 'followUp';
    title: string;
    subtitle: string;
    priority: 'Urgent' | 'High' | 'Medium' | 'Low';
    dueYmd: string;
    isOverdue: boolean;
    dueBadge: string;
    assigneeId?: string;
    assigneeName?: string;
    leadId?: string;
    bookingId?: string;
    phone?: string;
    followUpType?: FollowUp['type'];
    rawTask?: Task;
    rawFollowUp?: FollowUp;
}

export interface BriefingDepartureItem {
    booking: Booking;
    bookingRef: string;
    daysAway: number;
    dayLabel: 'Today' | 'Tomorrow' | 'In 2 Days';
    readinessLevel: ReadinessLevel;
    readinessLabel: string;
    warnings: string[];
    balanceDue: number;
    hasDriver: boolean;
}

export interface BriefingActiveTourItem {
    booking: Booking;
    currentDay: number;
    duration: number;
    percent: number;
    dayTitle: string;
    driverInfo: string | null;
    driverPhone: string | null;
    customerPhone: string;
}

export interface BriefingQuoteOrLeadItem {
    id: string;
    kind: 'cold_lead' | 'hot_no_quote' | 'stale_quote' | 'expiring_quote' | 'changes_requested' | 'trip_form_submitted';
    title: string;
    subtitle: string;
    badge: string;
    tone: 'rose' | 'amber' | 'purple' | 'indigo' | 'teal';
    route: string;
    whatsappUrl?: string | null;
}

export interface BriefingMoneyOrApprovalItem {
    id: string;
    kind: 'client_due' | 'payment_proof' | 'vendor_payable' | 'opex' | 'leave_approval' | 'reg_approval' | 'deletion_approval';
    title: string;
    subtitle: string;
    badge: string;
    amount?: number;
    isOverdue: boolean;
    route: string;
    whatsappUrl?: string | null;
}

export interface BriefingWhatsAppItem {
    id: string;
    name: string;
    preview: string;
    unreadCount: number;
    windowExpiringSoon: boolean;
    windowHoursLeft: number | null;
    route: string;
}

export interface TeamRemainingEntry {
    staffId: string;
    staffName: string;
    initials: string;
    color: string;
    pendingTasks: number;
    pendingFollowUps: number;
    total: number;
}

export interface TodaysWinsSummary {
    tasksCompleted: number;
    followUpsCompleted: number;
    proposalsSent: number;
    bookingsConfirmed: number;
}

export interface MonthlyPaceSummary {
    achievedAmount: number;
    targetAmount: number;
    closedBookings: number;
    targetBookings: number;
    pct: number;
    monthLabel: string;
}

function daysBetweenCalendar(fromYmd: string, toYmd: string): number {
    const [fy, fm, fd] = fromYmd.split('-').map(Number);
    const [ty, tm, td] = toYmd.split('-').map(Number);
    return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

function formatBookingRefCode(b: Booking): string {
    if (b.bookingNumber) return `BK-${String(b.bookingNumber).padStart(4, '0')}`;
    if (b.invoiceNo && b.invoiceNo.length <= 16) return `#${b.invoiceNo}`;
    return `#BK-${String(b.id || '').slice(0, 6).toUpperCase()}`;
}

export function parseShiftMinutes(timeStr?: string, fallbackMinutes = 18 * 60 + 30): number {
    if (!timeStr || !/^\d{1,2}:\d{2}/.test(timeStr)) return fallbackMinutes;
    const [h, m] = timeStr.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return fallbackMinutes;
    return h * 60 + m;
}

export function isEveningTimeWindow(shiftEnd?: string, now = new Date()): boolean {
    const shiftEndMins = parseShiftMinutes(shiftEnd, 18 * 60 + 30);
    // Start evening briefing 30 minutes before scheduled shift end (or 17:30 at earliest)
    const eveningStartMins = Math.min(shiftEndMins - 30, 18 * 60);
    const currentMins = now.getHours() * 60 + now.getMinutes();
    return currentMins >= Math.max(16 * 60, eveningStartMins);
}

export function useDailyBriefing(enabled = true) {
    const {
        bookings: globalBookings = [],
        leads: globalLeads = [],
        tasks: globalTasks = [],
        followUps: globalFollowUps = [],
        proposals: globalProposals = [],
        customers: globalCustomers = [],
        packages = [],
        vendors = [],
        expenses = [],
        updateTask,
        updateFollowUp,
    } = useData() as {
        bookings: Booking[];
        leads: Lead[];
        tasks: Task[];
        followUps: FollowUp[];
        proposals: Proposal[];
        customers: Customer[];
        packages: Package[];
        vendors: Vendor[];
        expenses: Expense[];
        updateTask?: (id: string, updates: Partial<Task>) => Promise<void>;
        updateFollowUp?: (id: string, updates: Partial<FollowUp>) => Promise<void>;
    };

    const {
        currentUser,
        staff = [],
        isAuthenticated,
        getModuleScope,
        canAccess,
        hasPermission,
    } = useAuth();

    const [attendanceSnapshot, setAttendanceSnapshot] = useState<TodayAttendanceResponse | null>(null);
    const [incentiveSummary, setIncentiveSummary] = useState<any>(null);
    const [unreadWaThreads, setUnreadWaThreads] = useState<WaConversationItem[]>([]);
    const [pendingLeaves, setPendingLeaves] = useState<StaffLeave[]>([]);
    const [pendingRegularizations, setPendingRegularizations] = useState<any[]>([]);
    const [pendingDeletions, setPendingDeletions] = useState<any[]>([]);
    const [isRefreshingExtras, setIsRefreshingExtras] = useState(false);

    const isAdminUser = currentUser?.userType === 'Admin';
    const myId = String(currentUser?.id || (currentUser as any)?.staffId || '');

    const effectiveScope = useMemo(() => {
        if (!currentUser || isAdminUser) return 'all';
        return getModuleScope
            ? getModuleScope('dashboard')
            : currentUser.queryScope === 'Show All Queries'
            ? 'all'
            : currentUser.queryScope === 'Show Department Queries'
            ? 'department'
            : 'assigned';
    }, [currentUser, isAdminUser, getModuleScope]);

    const canViewRevenueKpis = isAdminUser || canAccess('dashboard', 'view_revenue_kpis');
    const canViewLeads = isAdminUser || hasPermission('leads', 'view');
    const canViewBookings = isAdminUser || hasPermission('bookings', 'view') || hasPermission('operations', 'view');
    const canViewProposals = isAdminUser || hasPermission('proposals', 'view') || canViewLeads;
    const canViewCustomers = isAdminUser || hasPermission('customers', 'view');
    const canViewWhatsApp = isAdminUser || hasPermission('whatsapp_inbox', 'view');
    const canApproveLeaves = isAdminUser || canAccess('inbox', 'approve_leaves') || canAccess('attendance', 'approve_leaves');
    const canApprovePayments = isAdminUser || canAccess('inbox', 'approve_payments') || hasPermission('finance_verification', 'view');

    const deptStaffIds = useMemo(() => {
        if (!staff || !currentUser?.department) return [myId];
        return staff.filter(s => s.department === currentUser.department).map(s => String(s.id));
    }, [staff, currentUser?.department, myId]);

    const staffById = useMemo(() => {
        const m = new Map<string, StaffMember>();
        (staff || []).forEach(s => m.set(String(s.id), s));
        if (currentUser?.id) m.set(String(currentUser.id), currentUser);
        return m;
    }, [staff, currentUser]);

    const matchesScope = useCallback(
        (item: any) => {
            if (effectiveScope === 'all') return true;
            const assigned = item?.assignedTo ? String(item.assignedTo) : null;
            const staffIds: string[] = Array.isArray(item?.assignedStaffIds)
                ? item.assignedStaffIds.map(String)
                : item?.assignedStaffIds
                ? [String(item.assignedStaffIds)]
                : [];
            if (effectiveScope === 'department') {
                return (assigned ? deptStaffIds.includes(assigned) : false) || staffIds.some(id => deptStaffIds.includes(id));
            }
            return assigned === myId || staffIds.includes(myId);
        },
        [effectiveScope, deptStaffIds, myId]
    );

    const refreshSupplementalData = useCallback(async () => {
        if (!enabled || !isAuthenticated || !currentUser) return;
        setIsRefreshingExtras(true);
        try {
            const tasksToRun: Promise<void>[] = [
                api
                    .getTodayAttendance()
                    .then(res => setAttendanceSnapshot(res))
                    .catch(() => {}),
                api
                    .getMyIncentiveSummary()
                    .then(res => {
                        if (res?.data) setIncentiveSummary(res.data);
                    })
                    .catch(() => {}),
            ];

            if (canViewWhatsApp) {
                tasksToRun.push(
                    whatsappApi
                        .getConversations('unread')
                        .then(rows => setUnreadWaThreads(Array.isArray(rows) ? rows : []))
                        .catch(() => setUnreadWaThreads([]))
                );
            }

            if (canApproveLeaves) {
                tasksToRun.push(
                    api
                        .getStaffLeaves()
                        .then(rows => {
                            const list = Array.isArray(rows) ? rows : (rows as any)?.leaves || (rows as any)?.data || [];
                            setPendingLeaves(list.filter((l: StaffLeave) => l.status === 'Pending'));
                        })
                        .catch(() => setPendingLeaves([])),
                    api
                        .getPendingRegularizations()
                        .then(rows => setPendingRegularizations(Array.isArray(rows) ? rows : []))
                        .catch(() => setPendingRegularizations([]))
                );
            }

            if (isAdminUser) {
                tasksToRun.push(
                    api
                        .getDeletionRequests()
                        .then(rows => setPendingDeletions((rows || []).filter((r: any) => r.status === 'pending')))
                        .catch(() => setPendingDeletions([]))
                );
            }

            await Promise.all(tasksToRun);
        } finally {
            setIsRefreshingExtras(false);
        }
    }, [enabled, isAuthenticated, currentUser, canViewWhatsApp, canApproveLeaves, isAdminUser]);

    useEffect(() => {
        if (!enabled || !isAuthenticated) return;
        refreshSupplementalData();

        const onAttendanceSync = () => {
            api
                .getTodayAttendance()
                .then(res => setAttendanceSnapshot(res))
                .catch(() => {});
        };
        window.addEventListener('shrawello:attendance-updated', onAttendanceSync);
        return () => window.removeEventListener('shrawello:attendance-updated', onAttendanceSync);
    }, [enabled, isAuthenticated, refreshSupplementalData]);

    const today = todayDateStr();
    const tomorrow = addDaysToDateStr(today, 1) || today;
    const in48Hours = addDaysToDateStr(today, 2) || today;
    const in7Days = addDaysToDateStr(today, 7) || today;
    const threeDaysAgo = addDaysToDateStr(today, -3) || today;
    const oneDayAgo = addDaysToDateStr(today, -1) || today;

    const scopedLeads = useMemo(
        () => (effectiveScope === 'all' ? globalLeads : globalLeads.filter(matchesScope)),
        [globalLeads, effectiveScope, matchesScope]
    );

    const scopedBookings = useMemo(
        () => (effectiveScope === 'all' ? globalBookings : globalBookings.filter(matchesScope)),
        [globalBookings, effectiveScope, matchesScope]
    );

    const leadMap = useMemo(() => {
        const m = new Map<string, Lead>();
        for (const l of scopedLeads) m.set(String(l.id), l);
        return m;
    }, [scopedLeads]);

    // ─── 1. Tasks & Follow-ups (Due Today / Overdue + Completed Today) ───────
    const { dueTasksAndFollowUps, completedTasksTodayCount, completedFollowUpsTodayCount } = useMemo(() => {
        const items: BriefingTaskOrFollowUpItem[] = [];
        let tasksDoneToday = 0;
        let followUpsDoneToday = 0;

        for (const t of globalTasks || []) {
            if (t.category === 'checklist') continue; // Checklist tasks tracked under Departures
            const isAssigned = matchesScope(t) || String(t.assignedTo || '') === myId;
            if (!isAssigned) continue;

            if (t.status === 'Completed') {
                if (toPlainDateYMD(t.completedAt) === today) tasksDoneToday += 1;
                continue;
            }

            const dueYmd = toPlainDateYMD(t.dueDate);
            const isOverdue = t.status === 'Overdue' || Boolean(dueYmd && dueYmd < today);
            const isDueToday = dueYmd === today;
            if (!isOverdue && !isDueToday && t.priority !== 'Urgent') continue;

            const daysLate = dueYmd && dueYmd < today ? daysBetweenCalendar(dueYmd, today) : 0;
            const assignee = t.assignedTo ? staffById.get(String(t.assignedTo)) : undefined;

            items.push({
                id: `task-${t.id}`,
                kind: 'task',
                title: t.title,
                subtitle: t.description || (t.category ? `${t.category} task` : 'Assigned task'),
                priority: t.priority || 'Medium',
                dueYmd: dueYmd || today,
                isOverdue,
                dueBadge: isOverdue
                    ? daysLate > 0
                        ? `${daysLate}d Overdue`
                        : 'Overdue'
                    : isDueToday
                    ? 'Due Today'
                    : 'Urgent',
                assigneeId: t.assignedTo ? String(t.assignedTo) : undefined,
                assigneeName: assignee?.name,
                leadId: t.relatedLeadId,
                bookingId: t.relatedBookingId,
                rawTask: t,
            });
        }

        if (canViewLeads) {
            for (const f of globalFollowUps || []) {
                const hasScopedLead = f.leadId && leadMap.has(String(f.leadId));
                const isMine = myId && f.assignedTo && String(f.assignedTo) === myId;
                if (effectiveScope !== 'all' && !hasScopedLead && !isMine) continue;

                if (f.status === 'Done') {
                    if (toPlainDateYMD(f.completedAt) === today) followUpsDoneToday += 1;
                    continue;
                }
                if (f.status !== 'Pending' && f.status !== 'Scheduled' && f.status !== 'Overdue') continue;

                const fYmd = toPlainDateYMD(f.scheduledAt);
                if (!fYmd || fYmd > today) continue;

                const isOverdue = fYmd < today || f.status === 'Overdue';
                const daysLate = fYmd < today ? daysBetweenCalendar(fYmd, today) : 0;
                const lead = f.leadId ? leadMap.get(String(f.leadId)) : undefined;
                const assignee = f.assignedTo ? staffById.get(String(f.assignedTo)) : undefined;

                items.push({
                    id: `fu-${f.id}`,
                    kind: 'followUp',
                    title: `${f.type || 'Call'}: ${lead?.name || f.leadName || 'Lead Follow-Up'}`,
                    subtitle: f.description || f.notes || (lead?.destination ? `Enquiry for ${lead.destination}` : 'Scheduled follow-up'),
                    priority: f.priority || (isOverdue ? 'High' : 'Medium'),
                    dueYmd: fYmd,
                    isOverdue,
                    dueBadge: isOverdue ? (daysLate > 0 ? `${daysLate}d Overdue` : 'Overdue') : 'Due Today',
                    assigneeId: f.assignedTo ? String(f.assignedTo) : undefined,
                    assigneeName: assignee?.name,
                    leadId: f.leadId,
                    phone: lead?.whatsapp || lead?.phone,
                    followUpType: f.type,
                    rawFollowUp: f,
                });
            }
        }

        const priorityWeight: Record<string, number> = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
        items.sort((a, b) => {
            if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
            const pa = priorityWeight[a.priority] ?? 2;
            const pb = priorityWeight[b.priority] ?? 2;
            if (pa !== pb) return pa - pb;
            return a.dueYmd.localeCompare(b.dueYmd);
        });

        return {
            dueTasksAndFollowUps: items,
            completedTasksTodayCount: tasksDoneToday,
            completedFollowUpsTodayCount: followUpsDoneToday,
        };
    }, [globalTasks, globalFollowUps, matchesScope, myId, today, staffById, canViewLeads, leadMap, effectiveScope]);

    // ─── 2. Departures (Next 48h) + Live On-Tour Guests ─────────────────────
    const { departures48h, tomorrowBlockers, activeToursToday } = useMemo(() => {
        if (!canViewBookings) {
            return { departures48h: [] as BriefingDepartureItem[], tomorrowBlockers: [] as BriefingDepartureItem[], activeToursToday: [] as BriefingActiveTourItem[] };
        }

        const deps: BriefingDepartureItem[] = [];
        const active: BriefingActiveTourItem[] = [];
        const todayObj = startOfToday();

        for (const b of scopedBookings) {
            if (b.status === 'Cancelled' || b.liveStatus === 'Cancelled') continue;
            const bYmd = toPlainDateYMD(b.date);
            if (!bYmd) continue;

            const hasDriver = Boolean(
                (b as any).driverName ||
                    b.supplierBookings?.some(sb => sb.serviceType?.includes('Transport') && sb.driverName) ||
                    b.details?.includes('Driver:')
            );
            const netPaid = getBookingNetPaid(b);
            const balanceDue = Math.max(0, (Number(b.amount) || 0) - netPaid);

            // Departing within 48 hours
            if (bYmd >= today && bYmd <= in48Hours) {
                const daysAway = daysBetweenCalendar(today, bYmd);
                const readiness = getBookingReadiness(b);
                const warnings: string[] = [];

                if (!hasDriver) warnings.push('No Driver');
                if (readiness.level === 'critical' || readiness.level === 'at-risk') {
                    warnings.push(`Checklist: ${readiness.label}`);
                }
                if (canViewRevenueKpis && balanceDue > 0) {
                    warnings.push(`Bal ₹${balanceDue >= 1000 ? `${Math.round(balanceDue / 1000)}k` : balanceDue}`);
                }
                if (b.status === 'Pending') warnings.push('Pending Confirm');
                if (b.tripFormStatus === 'Sent' || b.tripFormStatus === 'Not Sent') {
                    warnings.push('Trip Form Pending');
                }

                deps.push({
                    booking: b,
                    bookingRef: formatBookingRefCode(b),
                    daysAway,
                    dayLabel: daysAway === 0 ? 'Today' : daysAway === 1 ? 'Tomorrow' : 'In 2 Days',
                    readinessLevel: readiness.level,
                    readinessLabel: readiness.label,
                    warnings,
                    balanceDue,
                    hasDriver,
                });
            }

            // Active live tour today
            const start = parseDay(b.date);
            if (start) {
                const { duration } = resolveTourDuration(b, packages);
                const endYmd = addDaysToDateStr(bYmd, duration - 1);
                const end = parseDay(endYmd);
                if (end && todayObj >= start && todayObj <= end) {
                    const { day: currentDay, percent } = getTourProgress(b.date, duration);
                    const pkg = (packages || []).find(p => p.id === b.packageId || p.title === b.title);
                    const dayItinerary = pkg?.itinerary?.[currentDay - 1];
                    const transportBooking = b.supplierBookings?.find(sb => sb.serviceType?.includes('Transport'));

                    active.push({
                        booking: b,
                        currentDay,
                        duration,
                        percent,
                        dayTitle: dayItinerary?.title || `Day ${currentDay} Schedule`,
                        driverInfo: (b as any).driverName || transportBooking?.driverName || null,
                        driverPhone: (b as any).driverPhone || transportBooking?.driverPhone || null,
                        customerPhone: (b as any).customerPhone || b.whatsapp || b.phone || '',
                    });
                }
            }
        }

        deps.sort((a, b) => a.daysAway - b.daysAway || b.warnings.length - a.warnings.length);

        const tomBlockers = deps.filter(
            d => (d.daysAway === 1 || d.daysAway === 0) && d.warnings.length > 0
        );

        return { departures48h: deps, tomorrowBlockers: tomBlockers, activeToursToday: active };
    }, [canViewBookings, scopedBookings, today, in48Hours, canViewRevenueKpis, packages]);

    // ─── 3. Hot Sales, Cold Leads & Quotes Needing Nudge ─────────────────────
    const { salesAndQuotesMorning, expiringQuotesEvening, proposalsSentTodayCount, bookingsCreatedTodayCount } = useMemo(() => {
        const morningItems: BriefingQuoteOrLeadItem[] = [];
        const expiringItems: BriefingQuoteOrLeadItem[] = [];
        let proposalsToday = 0;
        let bookingsToday = 0;

        for (const b of scopedBookings) {
            if (b.status !== 'Cancelled' && getBookingCreatedYMD(b) === today) {
                bookingsToday += 1;
            }
        }

        if (canViewProposals) {
            const leadProposalIds = new Set<string>();
            for (const p of globalProposals || []) {
                if (p.leadId) leadProposalIds.add(String(p.leadId));
                if (toPlainDateYMD(p.createdAt) === today) {
                    proposalsToday += 1;
                }

                const lead = p.leadId ? leadMap.get(String(p.leadId)) : undefined;
                if (effectiveScope !== 'all' && !lead) continue;
                if (lead && (lead.status === 'Converted' || lead.status === 'Cold')) continue;

                const validYmd = toPlainDateYMD(p.validUntil);
                if (p.status === 'Sent' && validYmd && (validYmd === today || validYmd === tomorrow)) {
                    const waUrl = lead
                        ? buildWhatsAppChatUrl(
                              lead.whatsapp || lead.phone,
                              `Hi ${lead.name}! Friendly reminder that your "${p.title}" quote is valid until ${validYmd === today ? 'today' : 'tomorrow'}. Would you like us to lock in the rooms?`
                          )
                        : null;
                    expiringItems.push({
                        id: `exp-prop-${p.id}`,
                        kind: 'expiring_quote',
                        title: lead?.name || p.title,
                        subtitle: `${p.title} • Expires ${validYmd === today ? 'Tonight' : 'Tomorrow'}`,
                        badge: validYmd === today ? 'Expires Today' : 'Expires Tomorrow',
                        tone: 'rose',
                        route: `/admin/proposals/${encodeURIComponent(p.id)}`,
                        whatsappUrl: waUrl,
                    });
                }

                if (p.status === 'Sent') {
                    const pYmd = toPlainDateYMD(p.createdAt);
                    if (pYmd && pYmd <= threeDaysAgo) {
                        const daysWaiting = Math.max(3, daysBetweenCalendar(pYmd, today));
                        const waUrl = lead
                            ? buildWhatsAppChatUrl(
                                  lead.whatsapp || lead.phone,
                                  `Hi ${lead.name}! Checking in on the "${p.title}" quote we shared ${daysWaiting} days ago. Would you like any tweaks to the hotels or price?`
                              )
                            : null;
                        morningItems.push({
                            id: `stale-prop-${p.id}`,
                            kind: 'stale_quote',
                            title: lead?.name || p.title,
                            subtitle: `${p.title} • Waiting ${daysWaiting}d for response`,
                            badge: `Quote ${daysWaiting}d ago`,
                            tone: 'purple',
                            route: `/admin/proposals/${encodeURIComponent(p.id)}`,
                            whatsappUrl: waUrl,
                        });
                    }
                }
            }

            // Package proposals where client requested changes
            for (const pkg of packages || []) {
                if (pkg.proposalStatus === 'Changes Requested') {
                    morningItems.push({
                        id: `pkg-chg-${pkg.id}`,
                        kind: 'changes_requested',
                        title: pkg.client_name || pkg.title,
                        subtitle: pkg.proposalFeedback || `Client requested changes on ${pkg.title}`,
                        badge: 'Changes Requested',
                        tone: 'rose',
                        route: `/admin/itinerary-builder?id=${encodeURIComponent(pkg.id)}`,
                    });
                }
            }

            if (canViewLeads) {
                for (const l of scopedLeads) {
                    if (l.status === 'Converted' || l.status === 'Cold') continue;
                    const waUrl = buildWhatsAppChatUrl(
                        l.whatsapp || l.phone,
                        `Hi ${l.name}! Thanks for planning your ${l.destination || 'trip'} with Shrawello Travel Hub. Let us know a good time for a quick 2-minute call!`
                    );

                    // Submitted Trip Form ready for review
                    if (l.tripFormStatus === 'Submitted') {
                        morningItems.push({
                            id: `tripform-${l.id}`,
                            kind: 'trip_form_submitted',
                            title: l.name,
                            subtitle: `${l.destination || 'Custom Trip'} • Guest submitted trip preferences form`,
                            badge: 'Form Submitted',
                            tone: 'teal',
                            route: `/admin/leads?id=${encodeURIComponent(l.id)}`,
                            whatsappUrl: waUrl,
                        });
                    }

                    // Hot lead with no proposal
                    if (l.status === 'Hot' && !leadProposalIds.has(String(l.id))) {
                        morningItems.push({
                            id: `hot-no-quote-${l.id}`,
                            kind: 'hot_no_quote',
                            title: l.name,
                            subtitle: `${l.destination || 'Trip'} • Hot lead still needs a proposal`,
                            badge: 'Hot • No Quote',
                            tone: 'amber',
                            route: `/admin/leads?id=${encodeURIComponent(l.id)}`,
                            whatsappUrl: waUrl,
                        });
                    }

                    // Untouched New lead >24h old
                    const addedYmd = toPlainDateYMD(l.addedOn);
                    if (l.status === 'New' && (!l.logs || l.logs.length === 0) && addedYmd && addedYmd <= oneDayAgo) {
                        const waitDays = Math.max(1, daysBetweenCalendar(addedYmd, today));
                        morningItems.push({
                            id: `cold-lead-${l.id}`,
                            kind: 'cold_lead',
                            title: l.name,
                            subtitle: `${l.destination || 'Enquiry'} • Untouched for ${waitDays}d`,
                            badge: `Untouched ${waitDays}d`,
                            tone: 'rose',
                            route: `/admin/leads?id=${encodeURIComponent(l.id)}`,
                            whatsappUrl: waUrl,
                        });
                    }
                }
            }
        }

        return {
            salesAndQuotesMorning: [...expiringItems, ...morningItems],
            expiringQuotesEvening: expiringItems,
            proposalsSentTodayCount: proposalsToday,
            bookingsCreatedTodayCount: bookingsToday,
        };
    }, [
        scopedBookings,
        today,
        tomorrow,
        threeDaysAgo,
        oneDayAgo,
        canViewProposals,
        canViewLeads,
        globalProposals,
        leadMap,
        effectiveScope,
        packages,
        scopedLeads,
    ]);

    // ─── 4. Money, Dues & Governance Approvals (RBAC-Gated) ──────────────────
    const { moneyAndApprovals, vendorPayablesDueSoonCount } = useMemo(() => {
        const items: BriefingMoneyOrApprovalItem[] = [];
        let vendorDueCount = 0;

        if (canViewRevenueKpis || canApprovePayments) {
            for (const b of scopedBookings) {
                if (b.status === 'Cancelled') continue;

                // Unverified payment proofs waiting on this booking
                const pendingTxs = (b.transactions || []).filter(t => t.status === 'Pending');
                for (const tx of pendingTxs) {
                    items.push({
                        id: `proof-${tx.id}`,
                        kind: 'payment_proof',
                        title: `Verify Payment: ${b.customer}`,
                        subtitle: `${formatBookingRefCode(b)} • ${tx.method} (${tx.reference || 'Receipt uploaded'})`,
                        badge: 'Verify Proof',
                        amount: Number(tx.amount) || 0,
                        isOverdue: false,
                        route: '/admin/finance-verification',
                    });
                }

                if (canViewRevenueKpis) {
                    const netPaid = getBookingNetPaid(b);
                    const bal = Math.max(0, (Number(b.amount) || 0) - netPaid);
                    const depYmd = toPlainDateYMD(b.date);

                    // Client balance due for departures <= 7 days or already started
                    if (bal > 0 && depYmd && depYmd <= in7Days) {
                        const isOverdue = depYmd < today;
                        const daysLeft = daysBetweenCalendar(today, depYmd);
                        const phone = (b as any).customerPhone || b.whatsapp || b.phone;
                        const waUrl = buildWhatsAppChatUrl(
                            phone,
                            `Namaste ${b.customer}! Friendly reminder from Shrawello Travel Hub regarding ₹${bal.toLocaleString('en-IN')} balance due for your "${b.title}" tour.`
                        );
                        items.push({
                            id: `due-${b.id}`,
                            kind: 'client_due',
                            title: `Client Balance: ${b.customer}`,
                            subtitle: `${b.title} • ${isOverdue ? 'Departure passed' : daysLeft === 0 ? 'Departs today' : `Departs in ${daysLeft}d`}`,
                            badge: isOverdue ? 'Overdue Due' : daysLeft <= 1 ? 'Urgent Due' : `Due in ${daysLeft}d`,
                            amount: bal,
                            isOverdue,
                            route: `/admin/bookings?id=${encodeURIComponent(b.id)}`,
                            whatsappUrl: waUrl,
                        });
                    }

                    // Vendor payables due <= 2 days
                    for (const sb of b.supplierBookings || []) {
                        if (sb.bookingStatus === 'Cancelled' || sb.paymentStatus === 'Paid') continue;
                        const rem = Math.max(0, (Number(sb.cost) || 0) - (Number(sb.paidAmount) || 0));
                        if (rem <= 0) continue;
                        const dueYmd = toPlainDateYMD(sb.paymentDueDate) || depYmd;
                        if (!dueYmd || dueYmd > in48Hours) continue;

                        vendorDueCount += 1;
                        const vendorObj = (vendors || []).find(v => String(v.id) === String(sb.vendorId));
                        items.push({
                            id: `vpay-${b.id}-${sb.id}`,
                            kind: 'vendor_payable',
                            title: `Pay Vendor: ${vendorObj?.name || sb.serviceType || 'Supplier'}`,
                            subtitle: `${formatBookingRefCode(b)} (${b.customer}) • ${dueYmd < today ? 'Overdue' : dueYmd === today ? 'Due Today' : 'Due Soon'}`,
                            badge: dueYmd < today ? 'Vendor Overdue' : 'Vendor Due',
                            amount: rem,
                            isOverdue: dueYmd < today,
                            route: `/admin/bookings?id=${encodeURIComponent(b.id)}`,
                        });
                    }
                }
            }

            // Company OPEX due (only company-wide scope)
            if (canViewRevenueKpis && effectiveScope === 'all') {
                for (const exp of expenses || []) {
                    if (!isUnpaidOperationalExpense(exp)) continue;
                    const amt = Number(exp.amount) || 0;
                    if (amt <= 0) continue;
                    const expYmd = toPlainDateYMD(exp.date);
                    if (expYmd && expYmd > in48Hours) continue;
                    items.push({
                        id: `opex-${exp.id}`,
                        kind: 'opex',
                        title: `OPEX Bill: ${exp.title}`,
                        subtitle: `${exp.category} • ${expYmd && expYmd < today ? 'Overdue bill' : 'Due now'}`,
                        badge: 'Unpaid OPEX',
                        amount: amt,
                        isOverdue: Boolean(expYmd && expYmd < today),
                        route: '/admin/expenses',
                    });
                }
            }
        }

        // Approvals queue
        if (canApproveLeaves && pendingLeaves.length > 0) {
            items.push({
                id: 'leaves-pending',
                kind: 'leave_approval',
                title: `${pendingLeaves.length} Pending Leave Request${pendingLeaves.length > 1 ? 's' : ''}`,
                subtitle: pendingLeaves
                    .slice(0, 2)
                    .map(l => `${l.staffName || 'Staff'} (${l.leaveType})`)
                    .join(', '),
                badge: 'HR Approval',
                isOverdue: false,
                route: '/admin/inbox',
            });
        }

        if (canApproveLeaves && pendingRegularizations.length > 0) {
            items.push({
                id: 'regs-pending',
                kind: 'reg_approval',
                title: `${pendingRegularizations.length} Attendance Regularization${pendingRegularizations.length > 1 ? 's' : ''}`,
                subtitle: 'Staff missed-punch requests awaiting review',
                badge: 'Attendance',
                isOverdue: false,
                route: '/admin/attendance',
            });
        }

        if (isAdminUser && pendingDeletions.length > 0) {
            items.push({
                id: 'del-pending',
                kind: 'deletion_approval',
                title: `${pendingDeletions.length} Pending Deletion Request${pendingDeletions.length > 1 ? 's' : ''}`,
                subtitle: 'Admin approval required before permanent delete',
                badge: 'Admin Review',
                isOverdue: false,
                route: '/admin/inbox',
            });
        }

        items.sort((a, b) => {
            if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
            return (b.amount || 0) - (a.amount || 0);
        });

        return { moneyAndApprovals: items, vendorPayablesDueSoonCount: vendorDueCount };
    }, [
        canViewRevenueKpis,
        canApprovePayments,
        scopedBookings,
        in7Days,
        in48Hours,
        today,
        vendors,
        effectiveScope,
        expenses,
        canApproveLeaves,
        pendingLeaves,
        pendingRegularizations,
        isAdminUser,
        pendingDeletions,
    ]);

    // ─── 5. Unread WhatsApp Threads (Especially expiring 24h windows) ────────
    const whatsAppActionItems = useMemo<BriefingWhatsAppItem[]>(() => {
        if (!canViewWhatsApp) return [];
        const nowMs = Date.now();
        return (unreadWaThreads || [])
            .filter(c => {
                if ((c.unread_count || 0) <= 0) return false;
                if (effectiveScope === 'assigned' && c.assigned_staff_id && String(c.assigned_staff_id) !== myId) {
                    return false;
                }
                return true;
            })
            .map(c => {
                const expMs = c.window_expires_at ? new Date(c.window_expires_at).getTime() : NaN;
                const hoursLeft = !Number.isNaN(expMs) && expMs > nowMs ? Math.round((expMs - nowMs) / 3_600_000) : null;
                return {
                    id: c.id,
                    name: c.display_name || c.profile_name || c.phone_e164 || 'WhatsApp Contact',
                    preview: c.last_message_preview || 'Unread customer message',
                    unreadCount: c.unread_count || 1,
                    windowExpiringSoon: Boolean(c.window_open && hoursLeft !== null && hoursLeft <= 6),
                    windowHoursLeft: hoursLeft,
                    route: `/admin/whatsapp-inbox?conv=${encodeURIComponent(c.id)}`,
                };
            })
            .slice(0, 6);
    }, [canViewWhatsApp, unreadWaThreads, effectiveScope, myId]);

    // ─── 6. Celebrations Today (Birthdays, Anniversaries, Trip Memories) ─────
    const celebrationsToday = useMemo<CelebrationReminder[]>(() => {
        if (!canViewCustomers) return [];
        return buildCelebrationsList(globalCustomers, globalBookings, 1).filter(c => c.daysAway === 0);
    }, [canViewCustomers, globalCustomers, globalBookings]);

    // ─── 7. Monthly Pace Summary ─────────────────────────────────────────────
    const monthlyPace = useMemo<MonthlyPaceSummary | null>(() => {
        if (!incentiveSummary) return null;
        const currentTarget = incentiveSummary?.targetsInfo?.currentMonth;
        const summaryBusiness = incentiveSummary?.currentMonthSummary
            ? parseFloat(String(incentiveSummary.currentMonthSummary.eligible_business || 0))
            : 0;
        const liveBusiness = incentiveSummary?.liveCurrentMonth
            ? Number(incentiveSummary.liveCurrentMonth.achievedBusiness || 0)
            : 0;
        const achievedAmount = Math.max(summaryBusiness, liveBusiness);
        const targetAmount =
            currentTarget?.isSet && Number(currentTarget?.targetAmount) > 0
                ? Number(currentTarget.targetAmount)
                : 500000;
        const targetBookings = currentTarget?.targetBookings > 0 ? Number(currentTarget.targetBookings) : 5;
        const closedBookings = incentiveSummary?.liveCurrentMonth
            ? Number(incentiveSummary.liveCurrentMonth.bookingCount || 0)
            : 0;
        return {
            achievedAmount,
            targetAmount,
            closedBookings,
            targetBookings,
            pct: targetAmount > 0 ? Math.round((achievedAmount / targetAmount) * 100) : 0,
            monthLabel: currentTarget?.monthYear || today.slice(0, 7),
        };
    }, [incentiveSummary, today]);

    // ─── 8. Evening Team Remaining Summary (Managers / Admins only) ──────────
    const teamRemainingSummary = useMemo<TeamRemainingEntry[]>(() => {
        if (!isAdminUser && effectiveScope === 'assigned') return [];
        const map = new Map<string, TeamRemainingEntry>();

        const ensureStaff = (staffIdStr: string) => {
            if (!map.has(staffIdStr)) {
                const st = staffById.get(staffIdStr);
                if (!st) return null;
                if (effectiveScope === 'department' && currentUser?.department && st.department !== currentUser.department) {
                    return null;
                }
                map.set(staffIdStr, {
                    staffId: staffIdStr,
                    staffName: st.name,
                    initials: st.initials || st.name.slice(0, 2).toUpperCase(),
                    color: st.color || 'indigo',
                    pendingTasks: 0,
                    pendingFollowUps: 0,
                    total: 0,
                });
            }
            return map.get(staffIdStr) || null;
        };

        for (const t of globalTasks || []) {
            if (t.category === 'checklist' || t.status === 'Completed' || !t.assignedTo) continue;
            const dueYmd = toPlainDateYMD(t.dueDate);
            if (dueYmd && dueYmd > today) continue;
            const entry = ensureStaff(String(t.assignedTo));
            if (entry) {
                entry.pendingTasks += 1;
                entry.total += 1;
            }
        }

        for (const f of globalFollowUps || []) {
            if ((f.status !== 'Pending' && f.status !== 'Scheduled' && f.status !== 'Overdue') || !f.assignedTo) continue;
            const fYmd = toPlainDateYMD(f.scheduledAt);
            if (!fYmd || fYmd > today) continue;
            const entry = ensureStaff(String(f.assignedTo));
            if (entry) {
                entry.pendingFollowUps += 1;
                entry.total += 1;
            }
        }

        return Array.from(map.values())
            .filter(e => e.total > 0)
            .sort((a, b) => b.total - a.total)
            .slice(0, 6);
    }, [isAdminUser, effectiveScope, staffById, currentUser?.department, globalTasks, globalFollowUps, today]);

    // ─── Inline Quick Actions ────────────────────────────────────────────────
    const markItemDone = useCallback(
        async (item: BriefingTaskOrFollowUpItem) => {
            const nowIso = new Date().toISOString();
            if (item.kind === 'task' && item.rawTask && updateTask) {
                await updateTask(item.rawTask.id, {
                    status: 'Completed',
                    completedAt: nowIso,
                    completedBy: currentUser?.name || 'Staff',
                });
                toast.success(`Task "${item.title}" marked done!`);
            } else if (item.kind === 'followUp' && item.rawFollowUp && updateFollowUp) {
                await updateFollowUp(item.rawFollowUp.id, {
                    status: 'Done',
                    completedAt: nowIso,
                });
            }
        },
        [updateTask, updateFollowUp, currentUser?.name]
    );

    const rescheduleItemToTomorrow = useCallback(
        async (item: BriefingTaskOrFollowUpItem) => {
            if (item.kind === 'task' && item.rawTask && updateTask) {
                await updateTask(item.rawTask.id, {
                    dueDate: tomorrow,
                    status: item.rawTask.status === 'Overdue' ? 'Pending' : item.rawTask.status,
                });
                toast.success(`Moved "${item.title}" to tomorrow (${tomorrow})`);
            } else if (item.kind === 'followUp' && item.rawFollowUp && updateFollowUp) {
                const tomorrowMorningIso = `${tomorrow}T09:30:00`;
                await updateFollowUp(item.rawFollowUp.id, {
                    scheduledAt: tomorrowMorningIso,
                    status: 'Scheduled',
                });
            }
        },
        [updateTask, updateFollowUp, tomorrow]
    );

    // ─── Counts & Mode Readiness ─────────────────────────────────────────────
    const morningTotalCount =
        dueTasksAndFollowUps.length +
        departures48h.length +
        salesAndQuotesMorning.length +
        moneyAndApprovals.length +
        whatsAppActionItems.length +
        celebrationsToday.length;

    const eveningTotalCount =
        dueTasksAndFollowUps.length +
        tomorrowBlockers.length +
        expiringQuotesEvening.length +
        whatsAppActionItems.length +
        moneyAndApprovals.filter(m => m.isOverdue || m.kind === 'payment_proof' || m.kind === 'vendor_payable' || m.kind === 'leave_approval' || m.kind === 'deletion_approval').length;

    const todaysWins: TodaysWinsSummary = {
        tasksCompleted: completedTasksTodayCount,
        followUpsCompleted: completedFollowUpsTodayCount,
        proposalsSent: proposalsSentTodayCount,
        bookingsConfirmed: bookingsCreatedTodayCount,
    };

    const shiftEndTime = attendanceSnapshot?.settings?.shift_end || '18:30';
    const currentAttendance = attendanceSnapshot?.currentAttendance || null;
    const isClockedIn = Boolean(
        currentAttendance &&
            currentAttendance.checkInTime &&
            currentAttendance.status !== 'Absent' &&
            !currentAttendance.checkOutTime
    );

    return {
        today,
        tomorrow,
        shiftEndTime,
        isClockedIn,
        currentAttendance,
        effectiveScope,
        isRefreshingExtras,
        refreshSupplementalData,
        // Buckets
        dueTasksAndFollowUps,
        departures48h,
        tomorrowBlockers,
        activeToursToday,
        salesAndQuotesMorning,
        expiringQuotesEvening,
        moneyAndApprovals,
        vendorPayablesDueSoonCount,
        whatsAppActionItems,
        celebrationsToday,
        monthlyPace,
        todaysWins,
        teamRemainingSummary,
        // Totals
        morningTotalCount,
        eveningTotalCount,
        // Actions
        markItemDone,
        rescheduleItemToTomorrow,
    };
}
