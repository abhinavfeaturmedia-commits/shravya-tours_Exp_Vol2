import React from 'react';
import { useNavigate } from 'react-router-dom';
import { formatPriceCompact } from '../../../utils/packageUtils';

export interface MonthlyTargetCardProps {
    incentiveSummary: any;
    isLoading?: boolean;
}

const DEFAULT_TARGET_AMOUNT = 500000;
const DEFAULT_TARGET_BOOKINGS = 5;

/**
 * Displays the logged-in staff member's live current-month sales progress and next month's quota.
 */
export const MonthlyTargetCard: React.FC<MonthlyTargetCardProps> = ({ incentiveSummary, isLoading }) => {
    const navigate = useNavigate();

    if (isLoading && !incentiveSummary) {
        return (
            <div className="bg-white dark:bg-[#1A2633] rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm animate-pulse">
                <div className="h-14 rounded-2xl bg-slate-100 dark:bg-slate-800" />
            </div>
        );
    }

    const currentTarget = incentiveSummary?.targetsInfo?.currentMonth;
    const nextTarget = incentiveSummary?.targetsInfo?.nextMonth;
    const currentMonthSummary = incentiveSummary?.currentMonthSummary || null;
    const liveCurrentMonth = incentiveSummary?.liveCurrentMonth || null;

    const isTargetSet = Boolean(currentTarget?.isSet && Number(currentTarget?.targetAmount) > 0);
    const targetAmount = isTargetSet ? Number(currentTarget.targetAmount) : DEFAULT_TARGET_AMOUNT;
    const targetBookings = currentTarget?.targetBookings > 0 ? Number(currentTarget.targetBookings) : DEFAULT_TARGET_BOOKINGS;

    // Prefer live current-month bookings when finalized summary isn't generated yet
    const summaryBusiness = currentMonthSummary ? parseFloat(String(currentMonthSummary.eligible_business || 0)) : 0;
    const liveBusiness = liveCurrentMonth ? Number(liveCurrentMonth.achievedBusiness || 0) : 0;
    const eligibleAchieved = Math.max(summaryBusiness, liveBusiness);
    const closedCount = liveCurrentMonth ? Number(liveCurrentMonth.bookingCount || 0) : 0;

    const targetAchievementPct = targetAmount > 0 ? Math.round((eligibleAchieved / targetAmount) * 100) : 0;
    const currentMonthLabel = currentTarget?.monthYear || new Date().toISOString().slice(0, 7);

    return (
        <div className="bg-white dark:bg-[#1A2633] rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-5">
                {/* Left: Current Month Quota & Live Pacing */}
                <div className="flex-1 space-y-2.5">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                            <div className="size-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
                                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">target</span>
                            </div>
                            <div>
                                <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center flex-wrap gap-2">
                                    <span>My Monthly Sales Target ({currentMonthLabel})</span>
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                        targetAchievementPct >= 100
                                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                    }`}>
                                        {targetAchievementPct >= 100 ? 'Target Achieved' : `${targetAchievementPct}% Pacing`}
                                    </span>
                                    {!isTargetSet && (
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                            Default Benchmark
                                        </span>
                                    )}
                                </h2>
                                <p className="text-[11px] text-slate-400">
                                    {isTargetSet
                                        ? 'Live closed business this month calibrated against your assigned quota'
                                        : 'No custom quota published yet — showing standard benchmark (₹5L / 5 bookings)'}
                                </p>
                            </div>
                        </div>

                        <div className="text-right">
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                                {formatPriceCompact(eligibleAchieved)} <span className="text-slate-400 font-normal">/ {formatPriceCompact(targetAmount)}</span>
                            </div>
                            <div className="text-[11px] text-slate-400">
                                {closedCount} of {targetBookings} Bookings Closed
                            </div>
                        </div>
                    </div>

                    <div className="space-y-1">
                        <div
                            className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
                            role="progressbar"
                            aria-label="Monthly sales target progress"
                            aria-valuenow={Math.min(100, targetAchievementPct)}
                            aria-valuemin={0}
                            aria-valuemax={100}
                        >
                            <div
                                className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-500"
                                style={{ width: `${Math.min(100, Math.max(eligibleAchieved > 0 ? 3 : 0, targetAchievementPct))}%` }}
                            />
                        </div>
                    </div>
                </div>

                <div className="hidden lg:block w-px h-16 bg-slate-200 dark:bg-slate-800 shrink-0" />

                {/* Right: Next Month Target (25th Deadline Protocol) */}
                <div className="flex-1 lg:max-w-md bg-gradient-to-r from-indigo-50/70 to-purple-50/70 dark:from-indigo-950/30 dark:to-purple-950/20 p-3.5 rounded-2xl border border-indigo-100/80 dark:border-indigo-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="material-symbols-outlined text-[16px] text-indigo-500" aria-hidden="true">calendar_month</span>
                            <span className="text-xs font-black text-indigo-950 dark:text-indigo-200">
                                Next Month Target ({nextTarget?.monthYear || 'Upcoming'})
                            </span>
                            {nextTarget?.isSet ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                    Confirmed
                                </span>
                            ) : nextTarget?.isBeforeDeadline25th ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                    Deadline: 25th
                                </span>
                            ) : (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300">
                                    Pending Pub
                                </span>
                            )}
                        </div>
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                            Quota:{' '}
                            <span className="text-indigo-600 dark:text-indigo-400 font-black">
                                {nextTarget?.isSet ? formatPriceCompact(nextTarget.targetAmount) : 'Pending'}
                            </span>
                            {nextTarget?.isSet && ` • ${nextTarget.targetBookings} Bookings`}
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            {nextTarget?.isSet
                                ? 'Set on/before 25th by Super Admin.'
                                : nextTarget?.isBeforeDeadline25th
                                ? 'Target setting underway. Finalizes on/before 25th.'
                                : 'Awaiting Super Admin target confirmation.'}
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={() => navigate('/admin/my-incentives')}
                        className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shrink-0 transition-all shadow-sm active:scale-95 flex items-center justify-center gap-1 cursor-pointer"
                    >
                        <span>Incentives</span>
                        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">arrow_forward</span>
                    </button>
                </div>
            </div>
        </div>
    );
};
