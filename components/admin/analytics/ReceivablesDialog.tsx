import React, { useMemo, useState } from 'react';
import { ExternalLink, Search, Wallet, X } from 'lucide-react';
import { NativeDialog } from '../../ui/NativeDialog';
import { formatCalendarDateShort } from '../../../utils/financeMetrics';
import { formatPrice } from '../../../utils/packageUtils';

export interface ReceivableBookingRow {
    id: string;
    customer: string;
    title: string;
    date: string;
    amount: number;
    paid: number;
    balanceDue: number;
}

interface ReceivablesDialogProps {
    isOpen: boolean;
    onClose: () => void;
    totalPendingAmount: number;
    rows: ReceivableBookingRow[];
    onSelectBooking: (bookingId: string) => void;
}

/**
 * Accessible native modal showing customer bookings with outstanding receivables.
 */
export const ReceivablesDialog: React.FC<ReceivablesDialogProps> = ({
    isOpen,
    onClose,
    totalPendingAmount,
    rows,
    onSelectBooking,
}) => {
    const [searchQuery, setSearchQuery] = useState('');

    const filteredRows = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const sorted = [...rows].sort((a, b) => b.balanceDue - a.balanceDue);
        if (!q) return sorted;
        return sorted.filter(
            r =>
                r.customer.toLowerCase().includes(q) ||
                r.id.toLowerCase().includes(q) ||
                r.title.toLowerCase().includes(q)
        );
    }, [rows, searchQuery]);

    const filteredTotal = useMemo(
        () => filteredRows.reduce((sum, r) => sum + r.balanceDue, 0),
        [filteredRows]
    );

    return (
        <NativeDialog
            isOpen={isOpen}
            onClose={onClose}
            ariaLabelledBy="receivables-dialog-title"
            closedBy="any"
            className="w-[95vw] max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-0 overflow-hidden"
        >
            <div className="flex flex-col max-h-[85vh]">
                {/* Modal Header */}
                <div className="flex items-start justify-between gap-4 p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70">
                    <div className="flex items-start gap-3">
                        <div className="size-10 rounded-xl bg-amber-50 dark:bg-amber-900/25 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                            <Wallet className="w-5 h-5" />
                        </div>
                        <div>
                            <h2
                                id="receivables-dialog-title"
                                className="text-lg font-black text-slate-900 dark:text-white tracking-tight"
                            >
                                Pending Collections & Receivables
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {rows.length} {rows.length === 1 ? 'booking has' : 'bookings have'} unpaid guest balance totaling{' '}
                                <span className="font-bold text-amber-600 dark:text-amber-400">
                                    {formatPrice(totalPendingAmount)}
                                </span>
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close receivables dialog"
                        className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* Filter Bar */}
                <div className="px-5 sm:px-6 py-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <label htmlFor="receivables-search" className="visually-hidden">
                        Search pending bookings
                    </label>
                    <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            id="receivables-search"
                            type="search"
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            placeholder="Filter by guest name, booking ID, or trip..."
                            className="w-full pl-9 pr-4 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/40"
                        />
                    </div>
                </div>

                {/* Receivables List */}
                <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-3">
                    {filteredRows.length === 0 ? (
                        <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                            {rows.length === 0
                                ? 'All active bookings in the selected scope are fully collected.'
                                : 'No matching pending receivables found.'}
                        </div>
                    ) : (
                        filteredRows.map(row => (
                            <div
                                key={row.id}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 hover:border-amber-300 dark:hover:border-amber-700 transition-colors"
                            >
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                            {row.customer}
                                        </span>
                                        <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                            #{row.id}
                                        </span>
                                        <span className="text-xs text-slate-500 dark:text-slate-400">
                                            • {formatCalendarDateShort(row.date)}
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-1">
                                        {row.title}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                                        Invoice {formatPrice(row.amount)} · Collected {formatPrice(row.paid)}
                                    </p>
                                </div>

                                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                                    <span className="text-base font-black text-amber-600 dark:text-amber-400">
                                        {formatPrice(row.balanceDue)} due
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => onSelectBooking(row.id)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
                                    >
                                        Open Ledger
                                        <ExternalLink className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>
                        ))
                    )}
                </div>

                {/* Modal Footer */}
                <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                        Showing <strong className="text-slate-800 dark:text-slate-200">{filteredRows.length}</strong> of {rows.length} · Filtered Due:{' '}
                        <strong className="text-amber-600 dark:text-amber-400">{formatPrice(filteredTotal)}</strong>
                    </span>
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-1.5 rounded-lg text-xs font-bold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                        Close
                    </button>
                </div>
            </div>
        </NativeDialog>
    );
};
