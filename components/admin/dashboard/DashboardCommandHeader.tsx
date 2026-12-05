import React from 'react';
import { useNavigate } from 'react-router-dom';
import { formatPriceCompact } from '../../../utils/packageUtils';
import { extractFirstName } from '../../../utils/nameUtils';

export interface DashboardCommandHeaderProps {
    greeting: string;
    userName?: string;
    userEmail?: string;
    pendingBookings: number;
    urgentTasksCount: number;
    unassignedDriversCount: number;
    receivablesAmount: number;
    activeToursCount: number;
    overdueDuesCount: number;
    canViewRevenueKpis: boolean;
    canAccessQuickActions: boolean;
    onJumpToOverdueDues: () => void;
}

/**
 * Top executive cockpit header with live operational status chips and RBAC-gated quick actions.
 */
export const DashboardCommandHeader: React.FC<DashboardCommandHeaderProps> = ({
    greeting,
    userName,
    userEmail,
    pendingBookings,
    urgentTasksCount,
    unassignedDriversCount,
    receivablesAmount,
    activeToursCount,
    overdueDuesCount,
    canViewRevenueKpis,
    canAccessQuickActions,
    onJumpToOverdueDues,
}) => {
    const navigate = useNavigate();
    const firstName = extractFirstName(userName, userEmail, 'Team');

    return (
        <div className="relative overflow-hidden rounded-3xl bg-slate-900 dark:bg-slate-950 text-white shadow-xl border border-slate-800">
            <div className="absolute inset-0 bg-gradient-to-r from-indigo-950/90 via-slate-900/90 to-purple-950/80" />
            <div className="absolute -top-20 -right-20 w-80 h-80 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />

            <div className="relative z-10 p-5 sm:p-7 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-5">
                <div className="space-y-2.5 max-w-3xl">
                    <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-black uppercase tracking-wider text-emerald-400">
                            <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
                            Live Operating Cockpit
                        </span>
                        <span className="text-xs text-slate-400 font-medium">
                            · {new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                        </span>
                    </div>

                    <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white [text-wrap:balance]">
                        {greeting}, {firstName}.
                    </h1>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                            type="button"
                            onClick={() => navigate('/admin/bookings?status=Pending')}
                            className="px-2.5 py-1 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/15 border border-white/10 text-slate-200 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                        >
                            <span className="size-2 rounded-full bg-amber-400" aria-hidden="true" />
                            <span><strong className="text-white">{pendingBookings}</strong> Pending Bookings</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => navigate('/admin/inbox')}
                            className="px-2.5 py-1 rounded-xl text-xs font-bold bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-200 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                        >
                            <span className="material-symbols-outlined text-[14px] text-rose-400" aria-hidden="true">bolt</span>
                            <span><strong className="text-white">{urgentTasksCount}</strong> Urgent SLAs</span>
                        </button>

                        {unassignedDriversCount > 0 && (
                            <button
                                type="button"
                                onClick={() => navigate('/admin/operations?filter=unassigned')}
                                className="px-2.5 py-1 rounded-xl text-xs font-bold bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/30 text-blue-200 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[14px] text-blue-400" aria-hidden="true">local_taxi</span>
                                <span><strong className="text-white">{unassignedDriversCount}</strong> Drivers Needed</span>
                            </button>
                        )}

                        {canViewRevenueKpis && receivablesAmount > 0 && (
                            <button
                                type="button"
                                onClick={() => navigate('/admin/finance-verification')}
                                className="px-2.5 py-1 rounded-xl text-xs font-bold bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-200 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[14px] text-emerald-400" aria-hidden="true">payments</span>
                                <span><strong className="text-white">{formatPriceCompact(receivablesAmount)}</strong> Uncollected</span>
                            </button>
                        )}

                        {activeToursCount > 0 && (
                            <button
                                type="button"
                                onClick={() => navigate('/admin/operations?tab=guest-program')}
                                className="px-2.5 py-1 rounded-xl text-xs font-bold bg-teal-500/20 hover:bg-teal-500/30 border border-teal-500/30 text-teal-200 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[14px] text-teal-400" aria-hidden="true">tour</span>
                                <span><strong className="text-white">{activeToursCount}</strong> On-Tour</span>
                            </button>
                        )}

                        {canViewRevenueKpis && overdueDuesCount > 0 && (
                            <button
                                type="button"
                                onClick={onJumpToOverdueDues}
                                className="px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-200 flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[14px] text-amber-400" aria-hidden="true">notification_important</span>
                                <span><strong className="text-white">{overdueDuesCount}</strong> Overdue Dues</span>
                            </button>
                        )}
                    </div>
                </div>

                {canAccessQuickActions && (
                    <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto shrink-0">
                        <button
                            type="button"
                            onClick={() => navigate('/admin/itinerary-builder')}
                            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl font-bold text-xs shadow-lg shadow-emerald-600/20 transition-all active:scale-95 cursor-pointer"
                        >
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add_circle</span>
                            <span>Create Package</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => navigate('/admin/leads')}
                            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 bg-white/10 hover:bg-white/15 text-white border border-white/15 rounded-xl font-bold text-xs transition-all active:scale-95 cursor-pointer"
                        >
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">person_add</span>
                            <span>Add Lead</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => navigate('/admin/invoices/new')}
                            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 bg-white/10 hover:bg-white/15 text-white border border-white/15 rounded-xl font-bold text-xs transition-all active:scale-95 cursor-pointer"
                        >
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">receipt_long</span>
                            <span>New Invoice</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => navigate('/admin/inbox')}
                            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600/80 hover:bg-indigo-600 text-white border border-indigo-500/40 rounded-xl font-bold text-xs transition-all active:scale-95 cursor-pointer"
                        >
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">inbox</span>
                            <span>Inbox Hub</span>
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};
