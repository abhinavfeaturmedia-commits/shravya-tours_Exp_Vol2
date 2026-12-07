import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { api } from '../src/lib/api';
import { StaffMember } from '../types';
import { toast } from 'sonner';
import { formatPrice, formatPriceCompact } from '../utils/packageUtils';
import { isLikelyEmailOrHandle } from '../utils/nameUtils';
import {
    parseDay, todayDateStr, addDaysToDateStr, startOfToday, daysBetween,
    resolveTourDuration, getTourProgress, toPlainDateYMD,
} from '../utils/tourReadiness';
import {
    extractDestinationLabel,
    formatCalendarDateShort,
    getBookingCreatedYMD,
    getBookingNetPaid,
    isUnpaidOperationalExpense,
    isVerifiedUnlinkedPayment,
} from '../utils/financeMetrics';
import BrandSelect from '../components/ui/BrandSelect';
import { BriefingSummaryStrip } from '../components/admin/BriefingSummaryStrip';
import { BriefingMode } from '../src/hooks/useDailyBriefing';
import { CelebrationsCard } from '../components/admin/CelebrationsCard';
import { buildFromCustomerLeadState } from '../utils/customerHistoryUtils';
import { DashboardCommandHeader } from '../components/admin/dashboard/DashboardCommandHeader';
import { MonthlyTargetCard } from '../components/admin/dashboard/MonthlyTargetCard';
import { RevenueOverviewCard } from '../components/admin/dashboard/RevenueOverviewCard';
import { DuePaymentsConsole, UnifiedDueItem } from '../components/admin/dashboard/DuePaymentsConsole';
import { RecentBookingsCard } from '../components/admin/dashboard/RecentBookingsCard';

export const AdminDashboard: React.FC = () => {
    const navigate = useNavigate();
    const {
        bookings: globalBookings, packages, leads: globalLeads, masterLocations,
        tasks, customers,
        getActiveMembershipForCustomer, expenses = [], vendors = [],
        unlinkedTransactions = [], isDataLoading = false,
    } = useData() as any;
    const outletCtx = useOutletContext<{
        briefingSummary?: {
            morningCount: number;
            eveningCount: number;
            dueTasksCount: number;
            departuresCount: number;
            salesCount: number;
            moneyCount: number;
            recommendedMode: BriefingMode;
            openBriefing: (mode: BriefingMode) => void;
        };
    } | null>();
    const { currentUser, staff, getModuleScope, canAccess, canViewCostMargins, hasPermission, refreshStaff } = useAuth();
    const [directoryStaff, setDirectoryStaff] = useState<StaffMember[]>([]);

    useEffect(() => {
        if ((staff || []).length <= 1) {
            refreshStaff();
        }
        api.getStaffDirectory(true)
            .then(setDirectoryStaff)
            .catch(() => {});
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const resolvedStaffList = useMemo(() => {
        const map = new Map<string, StaffMember>();
        (directoryStaff || []).forEach(s => map.set(String(s.id), s));
        (staff || []).forEach(s => map.set(String(s.id), s));
        if (currentUser?.id) map.set(String(currentUser.id), currentUser);
        return Array.from(map.values());
    }, [directoryStaff, staff, currentUser]);

    const [greeting, setGreeting] = useState('Welcome');
    const [salesTimeFilter, setSalesTimeFilter] = useState<'7' | '14' | '30'>('7');
    const [deletionRequests, setDeletionRequests] = useState<any[]>([]);
    const [isProcessingDel, setIsProcessingDel] = useState<string | null>(null);
    const [isAlertsExpanded, setIsAlertsExpanded] = useState(false);
    const [incentiveSummary, setIncentiveSummary] = useState<any>(null);
    const [isLoadingIncentives, setIsLoadingIncentives] = useState(true);
    const [duesTab, setDuesTab] = useState<'all' | 'receivables' | 'payables'>('all');
    const [duesHorizon, setDuesHorizon] = useState<'all' | '7d' | 'overdue'>('7d');
    const [showAllDues, setShowAllDues] = useState(false);
    const today = todayDateStr();

    // --- Granular RBAC Sub-Feature Gates ---
    const isAdminUser = currentUser?.userType === 'Admin';
    const canViewRevenueKpis = isAdminUser || canAccess('dashboard', 'view_revenue_kpis');
    const canViewCostMarginsFlag = isAdminUser || canViewCostMargins();
    const canViewTeamFeed = isAdminUser || canAccess('dashboard', 'view_team_feed');
    const canAccessQuickActions = isAdminUser || canAccess('dashboard', 'access_quick_actions');
    const canExportDashboard = isAdminUser || canAccess('analytics', 'export_charts');
    const canViewAnalytics = isAdminUser || hasPermission('analytics', 'view');

    useEffect(() => {
        setIsLoadingIncentives(true);
        api.getMyIncentiveSummary()
            .then(res => {
                if (res?.data) setIncentiveSummary(res.data);
            })
            .catch(err => console.warn('[AdminDashboard] Failed to fetch incentive summary:', err))
            .finally(() => setIsLoadingIncentives(false));
    }, [currentUser]);

    useEffect(() => {
        if (isAdminUser) {
            api.getDeletionRequests()
                .then(data => setDeletionRequests((data || []).filter((req: any) => req.status === 'pending')))
                .catch(console.error);
        }
    }, [isAdminUser]);

    const handleApproveDeletion = async (id: string) => {
        setIsProcessingDel(id);
        try {
            await api.approveDeletionRequest(id);
            setDeletionRequests(prev => prev.filter(req => req.id !== id));
            toast.success('Deletion request approved and item hard-deleted');
        } catch (error: any) {
            toast.error(error.message || 'Failed to approve');
        } finally {
            setIsProcessingDel(null);
        }
    };

    const handleRejectDeletion = async (id: string) => {
        setIsProcessingDel(id);
        try {
            await api.rejectDeletionRequest(id);
            setDeletionRequests(prev => prev.filter(req => req.id !== id));
            toast.success('Deletion request rejected');
        } catch (error: any) {
            toast.error(error.message || 'Failed to reject');
        } finally {
            setIsProcessingDel(null);
        }
    };

    // --- RBAC Scoping ---
    const effectiveScope = useMemo(() => {
        if (!currentUser || isAdminUser) return 'all';
        return getModuleScope ? getModuleScope('dashboard') : (
            currentUser.queryScope === 'Show All Queries' ? 'all' :
            currentUser.queryScope === 'Show Department Queries' ? 'department' : 'assigned'
        );
    }, [currentUser, isAdminUser, getModuleScope]);

    const myId = String(currentUser?.id || (currentUser as any)?.staffId || '');
    const deptStaffIds = useMemo(() => {
        if (!staff || !currentUser?.department) return [myId];
        return staff.filter(s => s.department === currentUser.department).map(s => String(s.id));
    }, [staff, currentUser?.department, myId]);

    const matchesRecordScope = (item: any) => {
        if (effectiveScope === 'all') return true;
        const assigned = item.assignedTo ? String(item.assignedTo) : null;
        const staffList: string[] = Array.isArray(item.assignedStaffIds)
            ? item.assignedStaffIds.map(String)
            : (item.assignedStaffIds ? [String(item.assignedStaffIds)] : []);

        if (effectiveScope === 'department') {
            return (assigned ? deptStaffIds.includes(assigned) : false) ||
                   staffList.some(id => deptStaffIds.includes(id)) ||
                   (assigned === myId);
        }
        return assigned === myId || staffList.includes(myId);
    };

    const bookings = useMemo(() => {
        if (effectiveScope === 'all') return globalBookings || [];
        return (globalBookings || []).filter(matchesRecordScope);
    }, [globalBookings, effectiveScope, deptStaffIds, myId]);

    const leads = useMemo(() => {
        if (effectiveScope === 'all') return globalLeads || [];
        return (globalLeads || []).filter(matchesRecordScope);
    }, [globalLeads, effectiveScope, deptStaffIds, myId]);

    // --- Core Business Intelligence Calculations ---
    const scopedUnlinkedTransactions = useMemo(() => {
        if (effectiveScope !== 'all') return [];
        return (unlinkedTransactions || []).filter(isVerifiedUnlinkedPayment);
    }, [unlinkedTransactions, effectiveScope]);

    const unlinkedVerifiedSum = useMemo(() => {
        return scopedUnlinkedTransactions.reduce((sum: number, t: any) => sum + (Number(t.amount) || 0), 0);
    }, [scopedUnlinkedTransactions]);

    const bookingRevenue = useMemo(() => {
        return bookings
            .filter(b => b.status !== 'Cancelled')
            .reduce((acc, b) => acc + getBookingNetPaid(b), 0);
    }, [bookings]);

    const totalRevenue = useMemo(() => bookingRevenue + unlinkedVerifiedSum, [bookingRevenue, unlinkedVerifiedSum]);

    const totalBookingValue = useMemo(() => {
        return bookings
            .filter(b => b.status !== 'Cancelled')
            .reduce((acc, b) => acc + (Number(b.amount) || 0), 0);
    }, [bookings]);

    const bookingsWithDues = useMemo(() => {
        return bookings.filter(b => b.status !== 'Cancelled' && ((Number(b.amount) || 0) - getBookingNetPaid(b)) > 0);
    }, [bookings]);

    const totalDuesAmount = useMemo(() => {
        return bookingsWithDues.reduce((sum, b) => sum + Math.max(0, (Number(b.amount) || 0) - getBookingNetPaid(b)), 0);
    }, [bookingsWithDues]);

    const activePackages = (packages || []).filter((p: any) => p.status === 'Active').length;

    const activeMembersCount = useMemo(() => {
        let count = 0;
        (customers || []).forEach((c: any) => {
            if (getActiveMembershipForCustomer(c.id)) count++;
        });
        return count;
    }, [customers, getActiveMembershipForCustomer]);

    const hotLeadsCount = leads.filter(l => l.status === 'Hot').length;
    const convertedLeadsCount = leads.filter(l => l.status === 'Converted').length;

    const ACTIVE_PIPELINE_STATUSES = ['New', 'Warm', 'Hot', 'Offer Sent'];
    const activeLeadsCount = leads.filter(l => ACTIVE_PIPELINE_STATUSES.includes(l.status)).length;
    const totalLeadsValue = leads
        .filter(l => ACTIVE_PIPELINE_STATUSES.includes(l.status))
        .reduce((sum, l) => sum + (l.potentialValue || 0), 0);

    const closedLeadsCount = leads.filter(l => l.status === 'Converted' || l.status === 'Cold').length;
    const winRate = closedLeadsCount > 0 ? Math.round((convertedLeadsCount / closedLeadsCount) * 100) : 0;
    const conversionRate = leads.length > 0 ? Math.round((convertedLeadsCount / leads.length) * 100) : 0;

    const pendingBookings = bookings.filter(b => b.status === 'Pending').length;

    const urgentTasksCount = useMemo(() => {
        return (tasks || []).filter((t: any) => {
            if (t.status === 'Completed') return false;
            if (effectiveScope !== 'all' && String(t.assignedTo || '') !== myId) return false;
            return t.priority === 'Urgent' || t.priority === 'High';
        }).length;
    }, [tasks, effectiveScope, myId]);

    const unassignedDriversCount = useMemo(() => {
        const todayObj = startOfToday();
        return bookings.filter(b => {
            if (b.status === 'Cancelled' || b.status === 'Completed') return false;
            const dep = parseDay(b.date);
            if (!dep) return false;
            const diffDays = daysBetween(todayObj, dep);
            const hasDriver = Boolean(
                b.driverName ||
                b.supplierBookings?.some((sb: any) => (sb.serviceType === 'Transport' || sb.serviceType?.includes('Transport')) && sb.driverName) ||
                b.details?.includes('Driver:')
            );
            return !hasDriver && diffDays >= -1 && diffDays <= 2;
        }).length;
    }, [bookings]);

    const thisWeekNewBookings = useMemo(() => {
        const weekAgoYmd = addDaysToDateStr(today, -7) || today;
        return bookings.filter(b => {
            if (b.status === 'Cancelled') return false;
            const createdYmd = getBookingCreatedYMD(b);
            return Boolean(createdYmd && createdYmd >= weekAgoYmd && createdYmd <= today);
        }).length;
    }, [bookings, today]);

    // Smart Alerts & Recommendations
    const smartAlerts = useMemo(() => {
        const alerts: { type: 'warning' | 'info' | 'success'; message: string; action: string; path: string }[] = [];

        if (hotLeadsCount > 0) {
            alerts.push({
                type: 'warning',
                message: `${hotLeadsCount} hot lead${hotLeadsCount > 1 ? 's' : ''} need immediate attention`,
                action: 'View Leads',
                path: '/admin/leads',
            });
        }

        if (canViewRevenueKpis && bookingsWithDues.length > 0) {
            alerts.push({
                type: 'warning',
                message: `${bookingsWithDues.length} booking${bookingsWithDues.length > 1 ? 's' : ''} pending payment (${formatPriceCompact(totalDuesAmount)} uncollected)`,
                action: 'Collect Payment',
                path: '/admin/bookings?status=payment_pending',
            });
        }

        if (pendingBookings > 3) {
            alerts.push({
                type: 'info',
                message: `${pendingBookings} bookings awaiting confirmation`,
                action: 'Review',
                path: '/admin/bookings?status=Pending',
            });
        }

        if (winRate > 25 && canViewAnalytics) {
            alerts.push({
                type: 'success',
                message: `Strong deal win rate: ${winRate}% on closed leads (${conversionRate}% overall conversion)!`,
                action: 'View Analytics',
                path: '/admin/analytics',
            });
        }

        return alerts;
    }, [hotLeadsCount, canViewRevenueKpis, bookingsWithDues.length, totalDuesAmount, pendingBookings, winRate, conversionRate, canViewAnalytics]);

    // Dynamic Activity Log
    const recentActivities = useMemo(() => {
        const getRelativeTime = (dateStr: string) => {
            const date = new Date(dateStr);
            if (isNaN(date.getTime())) return 'Recently';
            const diffMins = Math.floor((Date.now() - date.getTime()) / 60000);
            const diffHours = Math.floor(diffMins / 60);
            const diffDays = Math.floor(diffHours / 24);

            if (diffMins < 1) return 'Just now';
            if (diffMins < 60) return `${diffMins}m ago`;
            if (diffHours < 24) return `${diffHours}h ago`;
            if (diffDays < 7) return `${diffDays}d ago`;
            return formatCalendarDateShort(dateStr);
        };

        return [
            ...bookings.map(b => ({
                id: b.id,
                type: 'Booking',
                title: `Booking: ${b.customer}`,
                desc: `${b.title} - ${formatPrice(b.amount)}`,
                time: (b as any).createdAt || b.date,
                displayTime: getRelativeTime((b as any).createdAt || b.date),
                icon: 'airplane_ticket',
                color: b.status === 'Confirmed' ? 'text-green-500' : 'text-blue-500',
            })),
            ...leads.map(l => ({
                id: l.id,
                type: 'Lead',
                title: `Lead: ${l.name}`,
                desc: `${l.destination} (${l.status})`,
                time: l.addedOn,
                displayTime: getRelativeTime(l.addedOn),
                icon: l.status === 'Hot' ? 'local_fire_department' : 'person_add',
                color: l.status === 'Hot' ? 'text-red-500' : 'text-purple-500',
            })),
        ].sort((a, b) => new Date(b.time || 0).getTime() - new Date(a.time || 0).getTime()).slice(0, 5);
    }, [bookings, leads]);

    const masterDataStats = {
        locations: masterLocations?.length || 0,
    };

    // Sales Leaderboard (uses deal creation date instead of future departure date)
    const salesLeaderboard = useMemo(() => {
        const daysToSubtract = parseInt(salesTimeFilter, 10);
        const cutoffYmd = addDaysToDateStr(today, -daysToSubtract) || today;

        const validBookings = bookings.filter(b => {
            if (b.status === 'Cancelled') return false;
            const createdYmd = getBookingCreatedYMD(b);
            return Boolean(createdYmd && createdYmd >= cutoffYmd);
        });

        const salesMap = new Map<string, { count: number; revenue: number; name: string; initials: string; color: string }>();

        validBookings.forEach(b => {
            if (!b.assignedTo) return;
            const key = String(b.assignedTo);
            const existing = salesMap.get(key) || { count: 0, revenue: 0, name: b.assignedToName || `Former Staff (#${key})`, initials: b.assignedToInitials || 'FS', color: b.assignedToColor || 'slate' };
            if (existing.count === 0) {
                const st = resolvedStaffList.find(s => String(s.id) === key);
                if (st) {
                    existing.name = st.name;
                    existing.initials = st.initials;
                    existing.color = st.color;
                } else if (currentUser && String(currentUser.id) === key) {
                    existing.name = currentUser.name;
                    existing.initials = currentUser.initials;
                    existing.color = currentUser.color;
                } else if (b.assignedToName) {
                    existing.name = b.assignedToName;
                    existing.initials = b.assignedToInitials || b.assignedToName.slice(0, 2).toUpperCase();
                    existing.color = b.assignedToColor || 'indigo';
                }
            }
            existing.count += 1;
            existing.revenue += Number(b.amount) || 0;
            salesMap.set(key, existing);
        });

        return Array.from(salesMap.values())
            .sort((a, b) => (b.count !== a.count ? b.count - a.count : b.revenue - a.revenue))
            .slice(0, 5);
    }, [bookings, salesTimeFilter, resolvedStaffList, currentUser, today]);

    // Lead Conversion Funnel
    const leadFunnel = useMemo(() => {
        const counts = { New: 0, Warm: 0, Hot: 0, 'Offer Sent': 0, Converted: 0 };
        leads.forEach(l => {
            if (counts[l.status as keyof typeof counts] !== undefined) {
                counts[l.status as keyof typeof counts]++;
            }
        });
        const total = leads.length || 1;
        return [
            { stage: 'New', count: counts.New, color: 'from-blue-400 to-indigo-500', width: `${Math.round((counts.New / total) * 100)}%` },
            { stage: 'Warm', count: counts.Warm, color: 'from-amber-400 to-orange-500', width: `${Math.round((counts.Warm / total) * 100)}%` },
            { stage: 'Hot', count: counts.Hot, color: 'from-rose-400 to-red-500', width: `${Math.round((counts.Hot / total) * 100)}%` },
            { stage: 'Offer Sent', count: counts['Offer Sent'], color: 'from-purple-400 to-fuchsia-500', width: `${Math.round((counts['Offer Sent'] / total) * 100)}%` },
            { stage: 'Converted', count: counts.Converted, color: 'from-emerald-400 to-teal-500', width: `${Math.round((counts.Converted / total) * 100)}%` },
        ].filter(f => f.count > 0);
    }, [leads]);

    // Upcoming Departures (Next 14 Days)
    const upcomingDepartures = useMemo(() => {
        const todayObj = startOfToday();
        return bookings
            .filter(b => {
                if (b.status === 'Cancelled') return false;
                const dep = parseDay(b.date);
                if (!dep) return false;
                const diff = daysBetween(todayObj, dep);
                return diff >= 0 && diff <= 14;
            })
            .sort((a, b) => (parseDay(a.date)?.getTime() || 0) - (parseDay(b.date)?.getTime() || 0))
            .slice(0, 5);
    }, [bookings]);

    // Personal Action Queue (Assigned Tasks — strict normalized ID, no hardcoded Admin '1' leak)
    const myTaskQueue = useMemo(() => {
        return (tasks || [])
            .filter((t: any) => {
                if (String(t.assignedTo || '') !== myId) return false;
                return t.status === 'Pending' || t.status === 'In Progress' || t.status === 'Overdue';
            })
            .map((t: any) => ({
                id: t.id,
                title: t.title,
                desc: t.description || 'Action required',
                dueDateStr: toPlainDateYMD(t.dueDate) || '',
                color: t.status === 'Overdue' || t.priority === 'Urgent'
                    ? 'text-rose-500 bg-rose-50 dark:bg-rose-950/40'
                    : 'text-indigo-500 bg-indigo-50 dark:bg-indigo-950/40',
                link: '/admin/productivity',
            }))
            .sort((a: any, b: any) => (a.dueDateStr || '9999').localeCompare(b.dueDateStr || '9999'))
            .slice(0, 5);
    }, [tasks, myId]);

    // Top Destinations
    const topDestinations = useMemo(() => {
        const destMap = new Map<string, number>();
        bookings.forEach(b => {
            if (b.status !== 'Cancelled') {
                const dest = extractDestinationLabel(b, packages);
                destMap.set(dest, (destMap.get(dest) || 0) + 1);
            }
        });
        return Array.from(destMap.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 4);
    }, [bookings, packages]);

    // Today's Active Traveling Tours (Guest Program)
    const todaysActiveTours = useMemo(() => {
        const todayObj = startOfToday();

        return bookings
            .filter(b => {
                if (b.status === 'Cancelled' || b.liveStatus === 'Cancelled') return false;
                const start = parseDay(b.date);
                if (!start) return false;
                const { duration } = resolveTourDuration(b, packages);
                const endYmd = addDaysToDateStr(toPlainDateYMD(b.date), duration - 1);
                const end = parseDay(endYmd);
                if (!end) return false;
                return todayObj >= start && todayObj <= end;
            })
            .map(b => {
                const { duration } = resolveTourDuration(b, packages);
                const { day: currentDay, percent } = getTourProgress(b.date, duration);
                const pkg = (packages || []).find((p: any) => p.id === b.packageId || p.title === b.title);
                const dayItinerary = pkg?.itinerary?.[currentDay - 1];
                const transportBooking = b.supplierBookings?.find((sb: any) => sb.serviceType === 'Transport' || sb.serviceType?.includes('Transport'));
                return {
                    ...b,
                    currentDay,
                    duration,
                    percent,
                    dayTitle: dayItinerary?.title || `Day ${currentDay} Tour Schedule`,
                    driverInfo: b.driverName || transportBooking?.driverName || null,
                    driverPhone: b.driverPhone || transportBooking?.driverPhone || null,
                    customerPhone: (b as any).customerPhone || b.phone || '',
                };
            });
    }, [bookings, packages]);

    // Unified Due Payments & Obligations (Receivables + Supplier Payables + Unpaid Office OPEX)
    const unifiedDues = useMemo(() => {
        const todayObj = startOfToday();
        const items: UnifiedDueItem[] = [];

        bookings.forEach(b => {
            if (b.status === 'Cancelled') return;
            const netPaid = getBookingNetPaid(b);
            const balance = (Number(b.amount) || 0) - netPaid;
            if (balance > 0) {
                const depStr = toPlainDateYMD(b.date) || today;
                const depDate = parseDay(depStr) || todayObj;
                const daysUntilDue = daysBetween(todayObj, depDate);

                items.push({
                    id: `rec-${b.id}`,
                    type: 'receivable',
                    bookingId: b.id,
                    bookingTitle: b.title || 'Custom Tour',
                    partyName: b.customer || 'Guest',
                    partyPhone: (b as any).customerPhone || b.phone || '',
                    partyRole: 'Client Balance',
                    dueDate: depDate,
                    dueDateStr: depStr,
                    daysUntilDue,
                    totalAmount: Number(b.amount) || 0,
                    paidAmount: netPaid,
                    balanceDue: balance,
                    isOverdue: daysUntilDue < 0,
                });
            }

            if (b.supplierBookings) {
                b.supplierBookings.forEach((sb: any) => {
                    if (sb.bookingStatus === 'Cancelled' || sb.paymentStatus === 'Paid') return;
                    const rem = Math.max(0, (Number(sb.cost) || 0) - (Number(sb.paidAmount) || 0));
                    if (rem > 0) {
                        const dueStr = toPlainDateYMD(sb.paymentDueDate) || toPlainDateYMD(b.date) || today;
                        const dueDate = parseDay(dueStr) || todayObj;
                        const daysUntilDue = daysBetween(todayObj, dueDate);
                        const vendorObj = (vendors || []).find((v: any) => String(v.id) === String(sb.vendorId));
                        const vendorName = vendorObj?.name || sb.notes || `${sb.serviceType || 'Supplier'} Vendor`;

                        items.push({
                            id: `pay-${b.id}-${sb.id}`,
                            type: 'payable',
                            bookingId: b.id,
                            bookingTitle: b.title || 'Tour',
                            partyName: vendorName,
                            partyPhone: vendorObj?.phone || '',
                            partyRole: `${sb.serviceType || 'Supplier'} Payable`,
                            dueDate,
                            dueDateStr: dueStr,
                            daysUntilDue,
                            totalAmount: Number(sb.cost) || 0,
                            paidAmount: Number(sb.paidAmount) || 0,
                            balanceDue: rem,
                            isOverdue: daysUntilDue < 0,
                            supplierBookingId: sb.id,
                        });
                    }
                });
            }
        });

        // Include unpaid/pending office OPEX only when viewing company-wide payables
        if (effectiveScope === 'all') {
            (expenses || []).forEach((exp: any) => {
                if (!isUnpaidOperationalExpense(exp)) return;
                const amt = Number(exp.amount) || 0;
                if (amt <= 0) return;
                const dueStr = toPlainDateYMD(exp.date) || today;
                const dueDate = parseDay(dueStr) || todayObj;
                const daysUntilDue = daysBetween(todayObj, dueDate);

                items.push({
                    id: `opex-${exp.id}`,
                    type: 'opex',
                    bookingTitle: `${exp.category || 'Office'} Expense`,
                    partyName: exp.title || 'Office Bill',
                    partyRole: 'Office OPEX',
                    dueDate,
                    dueDateStr: dueStr,
                    daysUntilDue,
                    totalAmount: amt,
                    paidAmount: 0,
                    balanceDue: amt,
                    isOverdue: daysUntilDue < 0,
                });
            });
        }

        items.sort((a, b) => a.daysUntilDue - b.daysUntilDue);

        const totalReceivables = items.filter(i => i.type === 'receivable').reduce((s, i) => s + i.balanceDue, 0);
        const totalPayables = items.filter(i => i.type !== 'receivable').reduce((s, i) => s + i.balanceDue, 0);

        return {
            items,
            totalReceivables,
            totalPayables,
            netHorizon: totalReceivables - totalPayables,
            receivablesCount: items.filter(i => i.type === 'receivable').length,
            payablesCount: items.filter(i => i.type !== 'receivable').length,
            overdueCount: items.filter(i => i.isOverdue).length,
        };
    }, [bookings, vendors, expenses, effectiveScope, today]);

    const filteredDues = useMemo(() => {
        return unifiedDues.items.filter(item => {
            if (duesTab === 'receivables' && item.type !== 'receivable') return false;
            if (duesTab === 'payables' && item.type === 'receivable') return false;
            if (duesHorizon === '7d' && item.daysUntilDue > 7 && !item.isOverdue) return false;
            if (duesHorizon === 'overdue' && !item.isOverdue) return false;
            return true;
        });
    }, [unifiedDues, duesTab, duesHorizon]);

    const handleSendMorningBriefing = (tour: any) => {
        const phone = (tour.customerPhone || '').replace(/\D/g, '');
        if (!phone) {
            toast.error('No contact phone number recorded for this guest');
            return;
        }
        const driverText = tour.driverInfo ? ` Your assigned transport is with ${tour.driverInfo}${tour.driverPhone ? ` (${tour.driverPhone})` : ''}.` : '';
        const highlightText = tour.dayTitle ? ` Today's scheduled highlight: ${tour.dayTitle}.` : '';
        const message = `Good morning ${tour.customer}! ☀️\n\nWarm greetings from Shrawello Travel Hub! Today is Day ${tour.currentDay} of your ${tour.title || 'tour'}.${highlightText}${driverText}\n\nWe hope you have a delightful journey today. Feel free to message us here if you need anything at all! 🌟`;
        window.open(`https://wa.me/${phone.length === 10 ? '91' + phone : phone}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    };

    const handleSendPaymentReminder = (item: UnifiedDueItem) => {
        const phone = (item.partyPhone || '').replace(/\D/g, '');
        if (!phone) {
            toast.error('No contact number available for this booking');
            return;
        }
        const message = `Namaste ${item.partyName}! 🙏\n\nThis is a friendly reminder from Shrawello Travel Hub regarding your upcoming tour "${item.bookingTitle}".\n\n• Package Total: ${formatPrice(item.totalAmount)}\n• Paid so far: ${formatPrice(item.paidAmount)}\n• Pending Balance Due: ${formatPrice(item.balanceDue)}\n• Due Date: ${formatCalendarDateShort(item.dueDateStr)}\n\nKindly complete the balance payment and share the confirmation screenshot. Let us know if you need any assistance!`;
        window.open(`https://wa.me/${phone.length === 10 ? '91' + phone : phone}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
    };

    // Lead Source Performance
    const leadSourcesData = useMemo(() => {
        const sourceMap = new Map<string, { total: number; converted: number }>();
        leads.forEach(l => {
            const src = l.source || 'Other';
            const existing = sourceMap.get(src) || { total: 0, converted: 0 };
            existing.total += 1;
            if (l.status === 'Converted') existing.converted += 1;
            sourceMap.set(src, existing);
        });

        return Array.from(sourceMap.entries())
            .map(([source, stats]) => ({
                source,
                total: stats.total,
                rate: Math.round((stats.converted / stats.total) * 100),
            }))
            .sort((a, b) => b.total - a.total)
            .slice(0, 4);
    }, [leads]);

    useEffect(() => {
        const hour = new Date().getHours();
        if (hour < 12) setGreeting('Good Morning');
        else if (hour < 18) setGreeting('Good Afternoon');
        else setGreeting('Good Evening');
    }, []);

    const collectionRatePct = totalBookingValue > 0 ? Math.min(100, Math.round((bookingRevenue / totalBookingValue) * 100)) : 100;

    const resolvedHeaderUserName = useMemo(() => {
        if (!currentUser) return undefined;
        if (!isLikelyEmailOrHandle(currentUser.name, currentUser.email)) {
            return currentUser.name;
        }
        const matched = resolvedStaffList.find(s =>
            (currentUser.id && Number(s.id) === Number(currentUser.id)) ||
            (currentUser.email && s.email && s.email.toLowerCase() === currentUser.email.toLowerCase())
        );
        return matched && !isLikelyEmailOrHandle(matched.name, matched.email)
            ? matched.name
            : currentUser.name;
    }, [currentUser, resolvedStaffList]);

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-[1700px] mx-auto space-y-6">
            {/* 1. Executive Horizon Command Header */}
            <DashboardCommandHeader
                greeting={greeting}
                userName={resolvedHeaderUserName}
                userEmail={currentUser?.email}
                pendingBookings={pendingBookings}
                urgentTasksCount={urgentTasksCount}
                unassignedDriversCount={unassignedDriversCount}
                receivablesAmount={unifiedDues.totalReceivables}
                activeToursCount={todaysActiveTours.length}
                overdueDuesCount={unifiedDues.overdueCount}
                canViewRevenueKpis={canViewRevenueKpis}
                canAccessQuickActions={canAccessQuickActions}
                onJumpToOverdueDues={() => {
                    setDuesTab('all');
                    setDuesHorizon('overdue');
                    const el = document.getElementById('unified-dues-section');
                    if (el) el.scrollIntoView({ behavior: 'smooth' });
                }}
            />

            {/* Loading placeholder while initial records stream in */}
            {isDataLoading && globalBookings.length === 0 && globalLeads.length === 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse" aria-label="Loading dashboard data">
                    {[1, 2, 3, 4].map(n => (
                        <div key={n} className="h-28 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800" />
                    ))}
                </div>
            )}

            {/* 2. Monthly Target & Advance Next Month Quota Cockpit */}
            <MonthlyTargetCard incentiveSummary={incentiveSummary} isLoading={isLoadingIncentives} />

            {/* 3. 60-Second Morning & Evening Briefing Pop-Up Launcher + Celebrate/Re-Book */}
            <BriefingSummaryStrip
                morningCount={outletCtx?.briefingSummary?.morningCount ?? 0}
                eveningCount={outletCtx?.briefingSummary?.eveningCount ?? 0}
                dueTasksCount={outletCtx?.briefingSummary?.dueTasksCount ?? 0}
                departuresCount={outletCtx?.briefingSummary?.departuresCount ?? 0}
                salesCount={outletCtx?.briefingSummary?.salesCount ?? 0}
                moneyCount={outletCtx?.briefingSummary?.moneyCount ?? 0}
                recommendedMode={outletCtx?.briefingSummary?.recommendedMode ?? 'morning'}
                onOpenBriefing={(mode) => {
                    if (outletCtx?.briefingSummary?.openBriefing) {
                        outletCtx.briefingSummary.openBriefing(mode);
                    } else {
                        window.dispatchEvent(new CustomEvent('shrawello:open-briefing', { detail: { mode } }));
                    }
                }}
            />

            <CelebrationsCard
                customers={customers || []}
                bookings={globalBookings || []}
                compact
                onQuickInquiry={(cust) => navigate('/admin/leads', {
                    state: { fromCustomer: buildFromCustomerLeadState(cust) },
                })}
            />

            {/* 4. Interactive KPI Bento Cards (RBAC-aware) */}
            <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewRevenueKpis ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-4`}>
                {canViewRevenueKpis && (
                    <div
                        onClick={() => navigate('/admin/finance-verification')}
                        className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs hover:border-emerald-500/50 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                    >
                        <div>
                            <div className="flex items-center justify-between mb-3">
                                <div className="size-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold shadow-xs">
                                    <span className="material-symbols-outlined text-2xl" aria-hidden="true">payments</span>
                                </div>
                                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                                    {thisWeekNewBookings > 0 ? `+${thisWeekNewBookings} this week` : 'Live'}
                                </span>
                            </div>

                            <p className="text-slate-400 dark:text-slate-500 text-[10px] font-black uppercase tracking-wider">Revenue Collected</p>
                            <h3 className="text-2xl lg:text-3xl font-black text-slate-900 dark:text-white mt-0.5">
                                {formatPriceCompact(totalRevenue)}
                            </h3>
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
                            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 mb-1">
                                <span>Collection Rate</span>
                                <span className="text-emerald-600 dark:text-emerald-400 font-extrabold">{collectionRatePct}%</span>
                            </div>
                            <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${collectionRatePct}%` }} />
                            </div>
                            <p className="text-[10px] text-slate-400 mt-1 truncate">
                                of {formatPriceCompact(totalBookingValue)} invoiced • {formatPriceCompact(totalDuesAmount)} pending
                            </p>
                        </div>
                    </div>
                )}

                <div
                    onClick={() => navigate('/admin/memberships')}
                    className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs hover:border-amber-500/50 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                >
                    <div>
                        <div className="flex items-center justify-between mb-3">
                            <div className="size-11 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold shadow-xs">
                                <span className="material-symbols-outlined text-2xl" aria-hidden="true">workspace_premium</span>
                            </div>
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">Loyalty</span>
                        </div>
                        <p className="text-slate-400 dark:text-slate-500 text-[10px] font-black uppercase tracking-wider">Active Members</p>
                        <h3 className="text-2xl lg:text-3xl font-black text-slate-900 dark:text-white mt-0.5">{activeMembersCount}</h3>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] font-bold text-slate-500">
                        <span>VIP Tier Retention</span>
                        <span className="text-amber-600 font-extrabold">Active</span>
                    </div>
                </div>

                <div
                    onClick={() => navigate('/admin/leads')}
                    className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs hover:border-blue-500/50 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                >
                    <div>
                        <div className="flex items-center justify-between mb-3">
                            <div className="size-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold shadow-xs">
                                <span className="material-symbols-outlined text-2xl" aria-hidden="true">trending_up</span>
                            </div>
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300">
                                {winRate > 50 ? 'Above Avg' : 'Normal'}
                            </span>
                        </div>
                        <p className="text-slate-400 dark:text-slate-500 text-[10px] font-black uppercase tracking-wider">Deal Win Rate</p>
                        <h3 className="text-2xl lg:text-3xl font-black text-slate-900 dark:text-white mt-0.5">{winRate}%</h3>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
                        <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div className="h-full bg-blue-500 rounded-full" style={{ width: `${winRate}%` }} />
                        </div>
                        <p className="text-[10px] text-slate-400 mt-1 font-medium truncate">
                            {convertedLeadsCount} won of {closedLeadsCount} closed ({conversionRate}% total)
                        </p>
                    </div>
                </div>

                <div
                    onClick={() => navigate('/admin/leads')}
                    className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs hover:border-purple-500/50 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                >
                    <div>
                        <div className="flex items-center justify-between mb-3">
                            <div className="size-11 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center font-bold shadow-xs">
                                <span className="material-symbols-outlined text-2xl" aria-hidden="true">account_balance</span>
                            </div>
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300">
                                {hotLeadsCount} Hot
                            </span>
                        </div>
                        <p className="text-slate-400 dark:text-slate-500 text-[10px] font-black uppercase tracking-wider">Active Pipeline</p>
                        <h3 className="text-2xl lg:text-3xl font-black text-slate-900 dark:text-white mt-0.5">
                            {canViewRevenueKpis ? formatPriceCompact(totalLeadsValue) : `${activeLeadsCount} Active`}
                        </h3>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] font-bold text-slate-500">
                        <span>Active Enquiries</span>
                        <span className="text-purple-600 font-extrabold">{activeLeadsCount} leads</span>
                    </div>
                </div>

                <div
                    onClick={() => navigate('/admin/packages')}
                    className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs hover:border-rose-500/50 hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between"
                >
                    <div>
                        <div className="flex items-center justify-between mb-3">
                            <div className="size-11 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center font-bold shadow-xs">
                                <span className="material-symbols-outlined text-2xl" aria-hidden="true">travel_explore</span>
                            </div>
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300">Active</span>
                        </div>
                        <p className="text-slate-400 dark:text-slate-500 text-[10px] font-black uppercase tracking-wider">Tour Catalog</p>
                        <h3 className="text-2xl lg:text-3xl font-black text-slate-900 dark:text-white mt-0.5">{activePackages}</h3>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] font-bold text-slate-500">
                        <span>Destinations</span>
                        <span className="text-rose-600 font-extrabold">{masterDataStats.locations} places</span>
                    </div>
                </div>
            </div>

            {/* 5. Actionable Smart Alerts */}
            {smartAlerts.length > 0 && (
                <div className="space-y-2.5">
                    <div className="md:hidden">
                        <button
                            type="button"
                            onClick={() => setIsAlertsExpanded(!isAlertsExpanded)}
                            aria-expanded={isAlertsExpanded}
                            className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-800/40 font-bold text-xs text-indigo-900 dark:text-indigo-200"
                        >
                            <div className="flex items-center gap-2">
                                <span className="material-symbols-outlined text-indigo-600 text-[18px]" aria-hidden="true">notifications_active</span>
                                <span>{smartAlerts.length} Actionable Alerts</span>
                            </div>
                            <span className={`material-symbols-outlined transition-transform duration-300 ${isAlertsExpanded ? 'rotate-180' : ''}`} aria-hidden="true">expand_more</span>
                        </button>
                    </div>

                    <div className={`${isAlertsExpanded ? 'flex flex-col gap-2' : 'hidden'} md:grid md:grid-cols-2 gap-3`}>
                        {smartAlerts.map((alert, idx) => (
                            <div
                                key={idx}
                                className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all ${
                                    alert.type === 'warning'
                                        ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/50 text-amber-900 dark:text-amber-200'
                                        : alert.type === 'success'
                                        ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50 text-emerald-900 dark:text-emerald-200'
                                        : 'bg-blue-50/80 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800/50 text-blue-900 dark:text-blue-200'
                                }`}
                            >
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="material-symbols-outlined text-[20px] shrink-0" aria-hidden="true">
                                        {alert.type === 'warning' ? 'priority_high' : alert.type === 'success' ? 'verified' : 'info'}
                                    </span>
                                    <span className="font-bold text-xs truncate">{alert.message}</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => navigate(alert.path)}
                                    className="px-3 py-1 rounded-xl text-xs font-black bg-white dark:bg-slate-900 shadow-xs border border-slate-200 dark:border-slate-700 hover:bg-slate-50 transition-colors shrink-0 ml-2 cursor-pointer"
                                >
                                    {alert.action} →
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* 6. Main Split Grid: Left Operations & Financials / Right Radars */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                <div className="xl:col-span-2 flex flex-col gap-6">
                    {/* Today's Active Guest Program */}
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col">
                        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="size-10 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center font-bold shadow-xs">
                                    <span className="material-symbols-outlined text-2xl" aria-hidden="true">tour</span>
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-base font-black text-slate-900 dark:text-white">Today's Active Guest Program</h3>
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 text-[10px] font-black border border-emerald-200 dark:border-emerald-800">
                                            <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                                            {todaysActiveTours.length} Live on Tour
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-400 font-medium mt-0.5">Real-time daily tour progress, assigned transport &amp; 1-click morning briefing</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => navigate('/admin/operations?tab=guest-program')}
                                className="text-xs font-bold text-teal-600 hover:text-teal-700 flex items-center gap-1 group self-start sm:self-auto cursor-pointer"
                            >
                                <span>Open Operations Hub</span>
                                <span className="material-symbols-outlined text-[16px] transition-transform group-hover:translate-x-1" aria-hidden="true">arrow_forward</span>
                            </button>
                        </div>

                        {todaysActiveTours.length > 0 ? (
                            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                                {todaysActiveTours.slice(0, 4).map((tour) => (
                                    <div
                                        key={tour.id}
                                        className="p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-700/50 flex flex-col justify-between gap-3 hover:border-teal-500/40 transition-all group"
                                    >
                                        <div>
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <h4 className="font-black text-xs text-slate-900 dark:text-white truncate">{tour.customer}</h4>
                                                        <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                                                            {tour.paxCount || 2} Pax
                                                        </span>
                                                    </div>
                                                    <p className="text-[11px] text-slate-400 font-medium line-clamp-1 mt-0.5">{tour.title}</p>
                                                </div>
                                                <span className="px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 text-[10px] font-black shrink-0">
                                                    Day {tour.currentDay} of {tour.duration}
                                                </span>
                                            </div>

                                            <div className="mt-2.5">
                                                <div className="flex justify-between text-[10px] text-slate-400 font-semibold mb-1">
                                                    <span>Tour Progress</span>
                                                    <span>{tour.percent}%</span>
                                                </div>
                                                <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                                    <div className="h-full bg-gradient-to-r from-teal-500 to-emerald-500 rounded-full" style={{ width: `${tour.percent}%` }} />
                                                </div>
                                            </div>

                                            <div className="mt-3 p-2.5 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-100 dark:border-slate-800 text-[11px] space-y-1">
                                                <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-bold truncate">
                                                    <span className="material-symbols-outlined text-[14px] text-teal-500 shrink-0" aria-hidden="true">location_on</span>
                                                    <span className="truncate">{tour.dayTitle}</span>
                                                </div>
                                                <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 truncate">
                                                    <span className="material-symbols-outlined text-[14px] text-blue-500 shrink-0" aria-hidden="true">directions_car</span>
                                                    <span className="truncate">
                                                        {tour.driverInfo ? `Driver: ${tour.driverInfo}${tour.driverPhone ? ` (${tour.driverPhone})` : ''}` : 'No driver allocated'}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/50 dark:border-slate-700/50">
                                            <button
                                                type="button"
                                                onClick={() => handleSendMorningBriefing(tour)}
                                                className="flex-1 py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center justify-center gap-1.5 transition-all active:scale-95 shadow-xs cursor-pointer"
                                            >
                                                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">chat</span>
                                                <span>WhatsApp Morning Briefing</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => navigate('/admin/operations?tab=guest-program')}
                                                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-all cursor-pointer"
                                                aria-label={`View ${tour.customer} in Operations`}
                                                title="View in Operations"
                                            >
                                                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">visibility</span>
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="p-6 text-center flex flex-col items-center justify-center gap-2 text-slate-400">
                                <div className="size-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                                    <span className="material-symbols-outlined text-2xl" aria-hidden="true">luggage</span>
                                </div>
                                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No active traveler tours on the road today</p>
                                {upcomingDepartures.length > 0 ? (
                                    <p className="text-[11px] text-slate-400">
                                        Next departure: <strong className="text-slate-700 dark:text-slate-200">{upcomingDepartures[0].customer}</strong> departing on {formatCalendarDateShort(upcomingDepartures[0].date)}
                                    </p>
                                ) : (
                                    <p className="text-[11px] text-slate-400">All recent departures completed or scheduled for later weeks.</p>
                                )}
                                <button
                                    type="button"
                                    onClick={() => navigate('/admin/operations?tab=checklist-hub')}
                                    className="mt-2 text-xs font-bold text-teal-600 hover:underline cursor-pointer"
                                >
                                    Check 10-Point Pre-Tour Departure Readiness →
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Revenue Overview Chart (RBAC-gated) */}
                    {canViewRevenueKpis && (
                        <RevenueOverviewCard
                            bookings={bookings}
                            expenses={expenses}
                            unlinkedTransactions={scopedUnlinkedTransactions}
                            canViewCostMargins={canViewCostMarginsFlag}
                            canExport={canExportDashboard}
                        />
                    )}

                    {/* Recent Bookings (Responsive Desktop + Mobile) */}
                    <RecentBookingsCard bookings={bookings} canViewRevenueKpis={canViewRevenueKpis} />

                    {/* Reconciled Working Capital & Due Payments Console (RBAC-gated) */}
                    {canViewRevenueKpis && (
                        <DuePaymentsConsole
                            unifiedDues={unifiedDues}
                            filteredDues={filteredDues}
                            duesTab={duesTab}
                            setDuesTab={setDuesTab}
                            duesHorizon={duesHorizon}
                            setDuesHorizon={setDuesHorizon}
                            showAllDues={showAllDues}
                            setShowAllDues={setShowAllDues}
                            onSendReminder={handleSendPaymentReminder}
                        />
                    )}
                </div>

                {/* Right Rail */}
                <div className="flex flex-col gap-6">
                    {isAdminUser && deletionRequests.length > 0 && (
                        <div className="bg-rose-50/80 dark:bg-rose-950/30 p-5 rounded-3xl border border-rose-200 dark:border-rose-800/60 shadow-xs">
                            <div className="flex items-center justify-between mb-3">
                                <h4 className="font-black text-xs text-rose-900 dark:text-rose-200 flex items-center gap-1.5">
                                    <span className="material-symbols-outlined text-[16px] text-rose-600" aria-hidden="true">delete_sweep</span>
                                    <span>Pending Deletions ({deletionRequests.length})</span>
                                </h4>
                            </div>
                            <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
                                {deletionRequests.map((req) => (
                                    <div key={req.id} className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-rose-100 dark:border-rose-900/40 text-xs flex flex-col gap-2">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-bold text-slate-900 dark:text-white truncate">{req.record_name}</span>
                                            <span className="text-[9px] font-black uppercase text-rose-600 bg-rose-100 dark:bg-rose-950 px-1.5 py-0.5 rounded shrink-0">{req.table_name}</span>
                                        </div>
                                        <div className="flex gap-1.5">
                                            <button
                                                type="button"
                                                disabled={isProcessingDel === req.id}
                                                onClick={() => handleRejectDeletion(req.id)}
                                                className="flex-1 py-1 rounded-lg border border-slate-200 text-slate-600 text-[11px] font-bold disabled:opacity-50"
                                            >
                                                Reject
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isProcessingDel === req.id}
                                                onClick={() => handleApproveDeletion(req.id)}
                                                className="flex-1 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold disabled:opacity-50"
                                            >
                                                Approve
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* My Assigned Task Queue */}
                    <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
                        <div className="flex items-center justify-between mb-3.5">
                            <div className="flex items-center gap-2">
                                <span className="material-symbols-outlined text-rose-500 text-[18px]" aria-hidden="true">assignment</span>
                                <h4 className="font-black text-xs text-slate-900 dark:text-white">My Assigned Tasks</h4>
                            </div>
                            <span className="size-5 rounded-full bg-rose-100 text-rose-600 dark:bg-rose-900/50 dark:text-rose-400 text-[10px] font-black flex items-center justify-center">
                                {myTaskQueue.length}
                            </span>
                        </div>
                        <div className="space-y-2">
                            {myTaskQueue.length > 0 ? myTaskQueue.map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => navigate(item.link)}
                                    className="w-full text-left p-3 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer flex items-start gap-2.5 group"
                                >
                                    <div className={`mt-0.5 size-7 rounded-lg flex items-center justify-center ${item.color} shrink-0`}>
                                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">task_alt</span>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{item.title}</p>
                                        <p className="text-[11px] text-slate-400 line-clamp-1">{item.desc}</p>
                                    </div>
                                </button>
                            )) : (
                                <div className="p-5 text-center text-xs text-slate-400 font-medium">
                                    ✓ All assigned tasks caught up!
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Upcoming Departures */}
                    <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
                        <div className="flex justify-between items-center mb-3.5">
                            <div className="flex items-center gap-2">
                                <span className="material-symbols-outlined text-teal-500 text-[18px]" aria-hidden="true">flight_takeoff</span>
                                <h4 className="font-black text-xs text-slate-900 dark:text-white">Upcoming Departures</h4>
                            </div>
                            <span className="text-[10px] font-black text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full">Next 14d</span>
                        </div>
                        <div className="space-y-2.5">
                            {upcomingDepartures.length > 0 ? upcomingDepartures.map((dep) => {
                                const depDay = parseDay(dep.date);
                                const dLeft = depDay ? daysBetween(startOfToday(), depDay) : 0;
                                return (
                                    <button
                                        key={dep.id}
                                        type="button"
                                        onClick={() => navigate(`/admin/bookings?id=${encodeURIComponent(dep.id)}`)}
                                        className="w-full text-left flex items-center justify-between p-2.5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors text-xs cursor-pointer"
                                    >
                                        <div className="min-w-0 pr-2">
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{dep.customer}</p>
                                            <p className="text-[11px] text-slate-400 truncate">{extractDestinationLabel(dep, packages)}</p>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <p className="font-black text-teal-600 dark:text-teal-400">{formatCalendarDateShort(dep.date)}</p>
                                            <p className="text-[9px] font-bold text-slate-400 uppercase">{dLeft === 0 ? 'Today' : `${dLeft}d left`}</p>
                                        </div>
                                    </button>
                                );
                            }) : (
                                <div className="p-5 text-center text-xs text-slate-400 font-medium">
                                    No imminent departures in next 14 days.
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Top Sales Performers (Team Feed RBAC-gated) */}
                    {canViewTeamFeed && (
                        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
                            <div className="flex justify-between items-center mb-3">
                                <h4 className="font-black text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                                    <span className="material-symbols-outlined text-amber-500 text-[18px]" aria-hidden="true">emoji_events</span>
                                    <span>Top Sales Performers</span>
                                </h4>
                                <BrandSelect
                                    value={salesTimeFilter}
                                    labelText="Sales leaderboard window"
                                    onChange={(e) => setSalesTimeFilter(e.target.value as '7' | '14' | '30')}
                                    className="bg-slate-100 dark:bg-slate-800 border-none text-[10px] font-bold rounded-lg px-2 py-1 text-slate-600 dark:text-slate-300 cursor-pointer outline-none"
                                >
                                    <option value="7">7 Days</option>
                                    <option value="14">14 Days</option>
                                    <option value="30">30 Days</option>
                                </BrandSelect>
                            </div>
                            <div className="space-y-2">
                                {salesLeaderboard.length > 0 ? salesLeaderboard.map((user, i) => (
                                    <div key={i} className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-800/40 text-xs">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <div className="size-7 rounded-full bg-indigo-600 text-white font-bold flex items-center justify-center text-[10px] shrink-0">
                                                {user.initials}
                                            </div>
                                            <div className="min-w-0">
                                                <p className="font-bold text-slate-900 dark:text-white truncate">{user.name}</p>
                                                <p className="text-[10px] text-slate-400">{user.count} deals closed</p>
                                            </div>
                                        </div>
                                        {canViewRevenueKpis && (
                                            <span className="font-black text-indigo-600 dark:text-indigo-400 shrink-0">{formatPriceCompact(user.revenue)}</span>
                                        )}
                                    </div>
                                )) : (
                                    <p className="text-center text-xs text-slate-400 py-4">No deals recorded in the last {salesTimeFilter} days.</p>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Live System Activity (Team Feed RBAC-gated) */}
                    {canViewTeamFeed && (
                        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
                            <h4 className="font-black text-xs text-slate-900 dark:text-white mb-3">Live System Activity</h4>
                            <div className="space-y-3">
                                {recentActivities.map((item) => (
                                    <div key={`${item.type}-${item.id}`} className="flex items-start gap-2.5 text-xs">
                                        <span className={`material-symbols-outlined text-[16px] ${item.color} mt-0.5 shrink-0`} aria-hidden="true">{item.icon}</span>
                                        <div className="flex-1 min-w-0">
                                            <p className="font-bold text-slate-900 dark:text-white truncate">{item.title}</p>
                                            <p className="text-[10px] text-slate-400">{item.displayTime}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Lead Funnel */}
                    <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
                        <div className="flex items-center justify-between mb-3.5">
                            <div className="flex items-center gap-2">
                                <div className="size-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">filter_alt</span>
                                </div>
                                <div>
                                    <h4 className="font-black text-xs text-slate-900 dark:text-white">Lead Funnel</h4>
                                    <p className="text-[10px] text-slate-400">Pipeline conversion stages</p>
                                </div>
                            </div>
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200/50 dark:border-indigo-800/50">
                                {leads.length} Leads
                            </span>
                        </div>
                        <div className="space-y-3 pt-1">
                            {leadFunnel.map((stage) => (
                                <div key={stage.stage} className="space-y-1.5">
                                    <div className="flex items-center justify-between text-[11px] font-bold">
                                        <span className="text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                            <span className={`size-1.5 rounded-full bg-gradient-to-r ${stage.color}`} aria-hidden="true" />
                                            {stage.stage}
                                        </span>
                                        <div className="flex items-center gap-2">
                                            <span className="text-slate-400 font-semibold">{stage.width}</span>
                                            <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-black text-slate-700 dark:text-slate-300 tabular-nums">
                                                {stage.count}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                        <div className={`h-full rounded-full bg-gradient-to-r ${stage.color} transition-all duration-500`} style={{ width: stage.width }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Trending Destinations */}
                    <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
                        <div className="flex items-center justify-between mb-3.5">
                            <div className="flex items-center gap-2">
                                <div className="size-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">map</span>
                                </div>
                                <div>
                                    <h4 className="font-black text-xs text-slate-900 dark:text-white">Trending Destinations</h4>
                                    <p className="text-[10px] text-slate-400">Most booked tour circuits</p>
                                </div>
                            </div>
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200/50 dark:border-emerald-800/50">
                                Top Circuits
                            </span>
                        </div>
                        <div className="space-y-2">
                            {topDestinations.map((dest, i) => (
                                <div key={dest.name} className="flex items-center justify-between p-2.5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors text-xs">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <span className={`size-5 rounded-lg flex items-center justify-center text-[10px] font-black shrink-0 ${
                                            i === 0
                                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                                : i === 1
                                                ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                        }`}>
                                            #{i + 1}
                                        </span>
                                        <span className="font-bold text-slate-800 dark:text-slate-200 truncate">{dest.name}</span>
                                    </div>
                                    <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-200/50 dark:border-emerald-800/50 px-2 py-0.5 rounded-full shrink-0">
                                        {dest.count} tours
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Lead Acquisition Channels */}
                    <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
                        <div className="flex items-center justify-between mb-3.5">
                            <div className="flex items-center gap-2">
                                <div className="size-8 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">hub</span>
                                </div>
                                <div>
                                    <h4 className="font-black text-xs text-slate-900 dark:text-white">Lead Channels</h4>
                                    <p className="text-[10px] text-slate-400">Acquisition win rate</p>
                                </div>
                            </div>
                            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 dark:bg-purple-950 dark:text-purple-300 border border-purple-200/50 dark:border-purple-800/50">
                                Win Rates
                            </span>
                        </div>
                        <div className="space-y-2.5">
                            {leadSourcesData.map((src) => (
                                <div key={src.source} className="p-2.5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 text-xs space-y-1.5">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold text-slate-700 dark:text-slate-300 truncate">{src.source}</span>
                                        <span className="text-[11px] font-black text-purple-600 dark:text-purple-400 px-1.5 py-0.5 rounded-md bg-purple-100/70 dark:bg-purple-950/80">
                                            {src.rate}% win
                                        </span>
                                    </div>
                                    <div className="h-1.5 w-full bg-slate-200/60 dark:bg-slate-700/60 rounded-full overflow-hidden">
                                        <div className="h-full rounded-full bg-purple-500 transition-all duration-500" style={{ width: `${Math.min(100, Math.max(0, src.rate))}%` }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
