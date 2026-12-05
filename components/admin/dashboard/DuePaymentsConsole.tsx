import React from 'react';
import { useNavigate } from 'react-router-dom';
import BrandSelect from '../../ui/BrandSelect';
import { formatPrice, formatPriceCompact } from '../../../utils/packageUtils';
import { formatCalendarDateShort } from '../../../utils/financeMetrics';

export interface UnifiedDueItem {
    id: string;
    type: 'receivable' | 'payable' | 'opex';
    bookingId?: string;
    bookingTitle: string;
    partyName: string;
    partyPhone?: string;
    partyRole: string;
    dueDate: Date;
    dueDateStr: string;
    daysUntilDue: number;
    totalAmount: number;
    paidAmount: number;
    balanceDue: number;
    isOverdue: boolean;
    supplierBookingId?: string;
}

export interface UnifiedDuesSummary {
    items: UnifiedDueItem[];
    totalReceivables: number;
    totalPayables: number;
    netHorizon: number;
    receivablesCount: number;
    payablesCount: number;
    overdueCount: number;
}

export interface DuePaymentsConsoleProps {
    unifiedDues: UnifiedDuesSummary;
    filteredDues: UnifiedDueItem[];
    duesTab: 'all' | 'receivables' | 'payables';
    setDuesTab: (tab: 'all' | 'receivables' | 'payables') => void;
    duesHorizon: 'all' | '7d' | 'overdue';
    setDuesHorizon: (horizon: 'all' | '7d' | 'overdue') => void;
    showAllDues: boolean;
    setShowAllDues: (val: boolean) => void;
    onSendReminder: (item: UnifiedDueItem) => void;
}

/**
 * Combined Working Capital Radar + Due Payments & Financial Horizon Console.
 * Unifies Receivables, Vendor Payables, and Unpaid Office OPEX into one reconciled widget.
 */
export const DuePaymentsConsole: React.FC<DuePaymentsConsoleProps> = ({
    unifiedDues,
    filteredDues,
    duesTab,
    setDuesTab,
    duesHorizon,
    setDuesHorizon,
    showAllDues,
    setShowAllDues,
    onSendReminder,
}) => {
    const navigate = useNavigate();

    return (
        <section
            id="unified-dues-section"
            aria-label="Working Capital and Due Payments"
            className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col"
        >
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-black text-slate-900 dark:text-white">Working Capital &amp; Due Payments</h3>
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 text-[10px] font-black">
                            {filteredDues.length} shown
                        </span>
                    </div>
                    <p className="text-xs text-slate-400 font-medium mt-0.5">
                        Reconciled radar of pending client receivables, supplier payables &amp; unpaid office bills
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div
                        className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl"
                        role="tablist"
                        aria-label="Filter due payments by type"
                    >
                        {([
                            { id: 'all', label: `All Dues (${unifiedDues.items.length})`, activeCls: 'text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-500' },
                            { id: 'receivables', label: `Receivables (${unifiedDues.receivablesCount})`, activeCls: 'text-emerald-600 dark:text-emerald-400 border-b-2 border-emerald-500' },
                            { id: 'payables', label: `Payables (${unifiedDues.payablesCount})`, activeCls: 'text-amber-600 dark:text-amber-400 border-b-2 border-amber-500' },
                        ] as const).map(tab => (
                            <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                aria-selected={duesTab === tab.id}
                                onClick={() => setDuesTab(tab.id)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    duesTab === tab.id
                                        ? `bg-white dark:bg-slate-900 shadow-xs ${tab.activeCls}`
                                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    <BrandSelect
                        value={duesHorizon}
                        labelText="Filter due dates"
                        onChange={(e) => setDuesHorizon(e.target.value as 'all' | '7d' | 'overdue')}
                        className="bg-slate-100 dark:bg-slate-800 border-none text-xs font-bold rounded-xl px-2.5 py-1.5 text-slate-700 dark:text-slate-300 cursor-pointer outline-none"
                    >
                        <option value="7d">Due within 7 Days</option>
                        <option value="all">All Pending Dates</option>
                        <option value="overdue">Overdue Only ({unifiedDues.overdueCount})</option>
                    </BrandSelect>
                </div>
            </div>

            {/* Unified Cashflow Horizon Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 bg-slate-50/60 dark:bg-slate-800/30 border-b border-slate-100 dark:border-slate-800">
                <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">To Collect (Receivables)</p>
                        <h4 className="text-base font-black text-slate-900 dark:text-white mt-0.5">{formatPrice(unifiedDues.totalReceivables)}</h4>
                    </div>
                    <span className="material-symbols-outlined text-emerald-500 text-2xl" aria-hidden="true">call_received</span>
                </div>

                <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400">To Pay (Vendors + OPEX)</p>
                        <h4 className="text-base font-black text-slate-900 dark:text-white mt-0.5">{formatPrice(unifiedDues.totalPayables)}</h4>
                    </div>
                    <span className="material-symbols-outlined text-amber-500 text-2xl" aria-hidden="true">call_made</span>
                </div>

                <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">Net Working Capital</p>
                        <h4 className={`text-base font-black mt-0.5 ${unifiedDues.netHorizon >= 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {formatPrice(unifiedDues.netHorizon)}
                        </h4>
                    </div>
                    <span className="material-symbols-outlined text-indigo-500 text-2xl" aria-hidden="true">account_balance_wallet</span>
                </div>
            </div>

            {/* Due Items List */}
            <div>
                {filteredDues.length > 0 ? (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {(showAllDues ? filteredDues : filteredDues.slice(0, 6)).map((item) => {
                            const isRecv = item.type === 'receivable';
                            const isOpex = item.type === 'opex';
                            const dueLabel = item.isOverdue
                                ? `Overdue by ${Math.abs(item.daysUntilDue)}d`
                                : item.daysUntilDue === 0
                                ? 'Due today'
                                : `Due in ${item.daysUntilDue}d`;
                            const dueTone = item.isOverdue
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-400'
                                : item.daysUntilDue <= 7
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';

                            return (
                                <li key={item.id} className="px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                                    <div className="flex items-start gap-3">
                                        <div className={`size-9 rounded-xl flex items-center justify-center shrink-0 ${
                                            isRecv
                                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                                : isOpex
                                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                                : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                        }`}>
                                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                                                {isRecv ? 'person' : isOpex ? 'receipt_long' : 'store'}
                                            </span>
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-[13px] font-bold text-slate-900 dark:text-white truncate" title={item.partyName}>{item.partyName}</p>
                                            <p className="text-[11px] text-slate-400 truncate" title={item.bookingTitle}>{item.bookingTitle}</p>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <p className="text-[13px] font-black tabular-nums text-slate-900 dark:text-white">{formatPrice(item.balanceDue)}</p>
                                            <p className="text-[10px] text-slate-400 tabular-nums">of {formatPriceCompact(item.totalAmount)}</p>
                                        </div>
                                    </div>

                                    <div className="mt-2 pl-12 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                            isRecv
                                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                                                : isOpex
                                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
                                        }`}>
                                            {item.partyRole}
                                        </span>
                                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-black ${dueTone}`}>
                                            {dueLabel}
                                        </span>
                                        <span className="text-[10px] text-slate-400">
                                            {formatCalendarDateShort(item.dueDateStr)}
                                        </span>
                                        {isRecv && !item.isOverdue && item.daysUntilDue <= 7 && (
                                            <span className="text-[10px] font-black text-rose-600 dark:text-rose-400 inline-flex items-center gap-0.5">
                                                <span className="material-symbols-outlined text-[11px]" aria-hidden="true">flight_takeoff</span>
                                                Collect before travel
                                            </span>
                                        )}

                                        <div className="ml-auto">
                                            {isRecv ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onSendReminder(item)}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 text-[11px] font-bold transition-all active:scale-95 cursor-pointer"
                                                    title="Send 1-click WhatsApp reminder"
                                                >
                                                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">chat</span>
                                                    <span>Remind</span>
                                                </button>
                                            ) : isOpex ? (
                                                <button
                                                    type="button"
                                                    onClick={() => navigate('/admin/expenses')}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold transition-all active:scale-95 cursor-pointer"
                                                    title="Open Expenses page to settle OPEX"
                                                >
                                                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">receipt_long</span>
                                                    <span>Expenses</span>
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const params = new URLSearchParams();
                                                        if (item.bookingId) params.set('manageSuppliers', item.bookingId);
                                                        if (item.supplierBookingId) params.set('supplierBookingId', item.supplierBookingId);
                                                        navigate(`/admin/bookings?${params.toString()}`);
                                                    }}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold transition-all active:scale-95 cursor-pointer"
                                                    title="Manage supplier payments and allocations"
                                                >
                                                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">payments</span>
                                                    <span>Manage</span>
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <div className="p-8 text-center text-slate-400 text-xs">
                        <span className="material-symbols-outlined text-3xl mb-1 text-slate-300" aria-hidden="true">verified</span>
                        <p className="font-bold text-slate-700 dark:text-slate-300">No pending dues in this category</p>
                        <p className="text-[11px] text-slate-400">All customer payments and supplier balances are up to date for this horizon.</p>
                    </div>
                )}
            </div>

            {filteredDues.length > 6 && (
                <div className="p-3 border-t border-slate-100 dark:border-slate-800 text-center">
                    <button
                        type="button"
                        onClick={() => setShowAllDues(!showAllDues)}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-700 cursor-pointer"
                    >
                        {showAllDues ? 'Show Fewer Dues' : `View All ${filteredDues.length} Dues`}
                    </button>
                </div>
            )}
        </section>
    );
};
