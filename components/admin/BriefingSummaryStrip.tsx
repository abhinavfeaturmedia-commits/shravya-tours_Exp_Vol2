import React from 'react';
import { Moon, Sun, Clock, AlertTriangle, CheckCircle2, ArrowUpRight } from 'lucide-react';
import { BriefingMode } from '../../src/hooks/useDailyBriefing';

export interface BriefingSummaryStripProps {
    morningCount: number;
    eveningCount: number;
    dueTasksCount: number;
    departuresCount: number;
    salesCount: number;
    moneyCount: number;
    recommendedMode: BriefingMode;
    onOpenBriefing: (mode: BriefingMode) => void;
}

/**
 * Compact 1-row dashboard launcher replacing the heavy static MorningHuddleCard.
 * Opens the unified 60-Second Morning or Evening Briefing modal on click.
 */
export const BriefingSummaryStrip: React.FC<BriefingSummaryStripProps> = ({
    morningCount,
    eveningCount,
    dueTasksCount,
    departuresCount,
    salesCount,
    moneyCount,
    recommendedMode,
    onOpenBriefing,
}) => {
    const isMorning = recommendedMode === 'morning';

    return (
        <section
            aria-label="60-Second Morning and Evening Briefing Launcher"
            className="bg-white dark:bg-[#1A2633] rounded-2xl px-4 sm:px-5 py-3.5 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        >
            <div className="flex items-center gap-3 min-w-0">
                <div
                    className={`size-9 rounded-xl text-white flex items-center justify-center shadow-xs shrink-0 ${
                        isMorning
                            ? 'bg-gradient-to-br from-amber-500 to-orange-500'
                            : 'bg-gradient-to-br from-indigo-600 to-purple-600'
                    }`}
                >
                    {isMorning ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
                </div>
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-black text-slate-900 dark:text-white">
                            60-Second Morning &amp; Evening Briefings
                        </h2>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {dueTasksCount + departuresCount + salesCount + moneyCount === 0 ? (
                                <>
                                    <CheckCircle2 size={11} className="text-emerald-500" aria-hidden="true" />
                                    <span>All Caught Up</span>
                                </>
                            ) : (
                                <>
                                    <AlertTriangle size={11} className="text-amber-500" aria-hidden="true" />
                                    <span>{dueTasksCount} Tasks/Calls · {departuresCount} Trips · {salesCount} Leads/Quotes</span>
                                </>
                            )}
                        </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        Open your pop-up briefing anytime to review today’s tasks, urgent departures, quotes, or evening remaining items.
                    </p>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                    type="button"
                    onClick={() => onOpenBriefing('morning')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                        isMorning
                            ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm hover:opacity-95'
                            : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/50 hover:bg-amber-100'
                    }`}
                >
                    <Sun size={14} aria-hidden="true" />
                    <span>Morning Briefing</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-black/10 dark:bg-white/15">
                        {morningCount}
                    </span>
                    <ArrowUpRight size={13} aria-hidden="true" />
                </button>

                <button
                    type="button"
                    onClick={() => onOpenBriefing('evening')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                        !isMorning
                            ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-sm hover:opacity-95'
                            : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/50 hover:bg-indigo-100'
                    }`}
                >
                    <Moon size={14} aria-hidden="true" />
                    <span>Evening Briefing</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-black/10 dark:bg-white/15">
                        {eveningCount}
                    </span>
                    <Clock size={13} aria-hidden="true" />
                </button>
            </div>
        </section>
    );
};
