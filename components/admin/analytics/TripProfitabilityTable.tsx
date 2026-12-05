import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, ExternalLink, Search } from 'lucide-react';
import { Booking, Package } from '../../../types';
import { Pagination, usePagination } from '../../ui/Pagination';
import {
    downloadSafeCsv,
    extractDestinationLabel,
    formatCalendarDateShort,
    getActiveSupplierCost,
    getBookingNetPaid,
} from '../../../utils/financeMetrics';
import { formatPrice } from '../../../utils/packageUtils';

type SortField = 'date' | 'revenue' | 'cogs' | 'profit' | 'margin';

interface TripProfitabilityTableProps {
    bookings: Partial<Booking>[];
    packages: Package[];
    showMargins: boolean;
    canExport: boolean;
    onOpenLedger: (bookingId: string) => void;
}

interface ComputedTripRow {
    id: string;
    customer: string;
    title: string;
    destination: string;
    date: string;
    status: string;
    revenue: number;
    cogs: number;
    profit: number;
    marginPct: number;
}

/**
 * Accessible, sortable, paginated per-trip profitability ledger that strips cancelled supplier COGS.
 */
export const TripProfitabilityTable: React.FC<TripProfitabilityTableProps> = ({
    bookings,
    packages,
    showMargins,
    canExport,
    onOpenLedger,
}) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [sortField, setSortField] = useState<SortField>('date');
    const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

    const rows = useMemo<ComputedTripRow[]>(() => {
        return (bookings || [])
            .filter(b => b && b.status !== 'Cancelled')
            .map(b => {
                const revenue = getBookingNetPaid(b);
                const cogs = getActiveSupplierCost(b);
                const profit = revenue - cogs;
                const marginPct = revenue > 0 ? Math.round((profit / revenue) * 100) : 0;
                return {
                    id: String(b.id || ''),
                    customer: String(b.customer || 'Walk-in Guest'),
                    title: String(b.title || 'Custom Package'),
                    destination: extractDestinationLabel(b, packages),
                    date: String(b.date || b.createdAt || ''),
                    status: String(b.status || 'Confirmed'),
                    revenue,
                    cogs,
                    profit,
                    marginPct,
                };
            });
    }, [bookings, packages]);

    const filteredRows = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return rows;
        return rows.filter(
            r =>
                r.id.toLowerCase().includes(q) ||
                r.customer.toLowerCase().includes(q) ||
                r.title.toLowerCase().includes(q) ||
                r.destination.toLowerCase().includes(q)
        );
    }, [rows, searchQuery]);

    const sortedRows = useMemo(() => {
        const copy = [...filteredRows];
        copy.sort((a, b) => {
            let cmp = 0;
            if (sortField === 'date') {
                cmp = a.date.localeCompare(b.date);
            } else if (sortField === 'revenue') {
                cmp = a.revenue - b.revenue;
            } else if (sortField === 'cogs') {
                cmp = a.cogs - b.cogs;
            } else if (sortField === 'profit') {
                cmp = a.profit - b.profit;
            } else if (sortField === 'margin') {
                cmp = a.marginPct - b.marginPct;
            }
            return sortDir === 'asc' ? cmp : -cmp;
        });
        return copy;
    }, [filteredRows, sortField, sortDir]);

    const { paginateData, paginationProps, setCurrentPage } = usePagination(sortedRows.length, 10);
    const paginatedRows = paginateData<ComputedTripRow>(sortedRows);

    const toggleSort = (field: SortField) => {
        if (sortField === field) {
            setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortField(field);
            setSortDir('desc');
        }
        setCurrentPage(1);
    };

    const renderSortIcon = (field: SortField) => {
        if (sortField !== field) return <ArrowUpDown className="w-3.5 h-3.5 opacity-45" aria-hidden="true" />;
        return sortDir === 'asc' ? (
            <ArrowUp className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
        ) : (
            <ArrowDown className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
        );
    };

    const handleExportTable = () => {
        const headers = showMargins
            ? ['Booking ID', 'Guest', 'Trip', 'Destination', 'Departure Date', 'Status', 'Net Paid (INR)', 'Direct COGS (INR)', 'Net Profit (INR)', 'Margin %']
            : ['Booking ID', 'Guest', 'Trip', 'Destination', 'Departure Date', 'Status', 'Net Paid (INR)'];

        const exportRows = sortedRows.map(r =>
            showMargins
                ? [r.id, r.customer, r.title, r.destination, formatCalendarDateShort(r.date), r.status, r.revenue, r.cogs, r.profit, `${r.marginPct}%`]
                : [r.id, r.customer, r.title, r.destination, formatCalendarDateShort(r.date), r.status, r.revenue]
        );
        downloadSafeCsv(headers, exportRows, 'trip-profitability-ledger.csv');
    };

    return (
        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
                        Trip Profitability Ledger
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Verified net collections vs active supplier commitments ({sortedRows.length} active bookings)
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="search"
                            aria-label="Search trip profitability ledger"
                            value={searchQuery}
                            onChange={e => {
                                setSearchQuery(e.target.value);
                                setCurrentPage(1);
                            }}
                            placeholder="Search booking, guest, destination..."
                            className="pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/40 w-64 max-w-full"
                        />
                    </div>
                    {canExport && (
                        <button
                            type="button"
                            onClick={handleExportTable}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                        >
                            <Download className="w-3.5 h-3.5" />
                            Export Ledger
                        </button>
                    )}
                </div>
            </div>

            {paginatedRows.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No active bookings match your filter criteria.
                </div>
            ) : (
                <>
                    {/* Mobile Card Stack */}
                    <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                        {paginatedRows.map(r => (
                            <div key={r.id} className="p-4 space-y-2.5">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                            {r.customer}
                                        </p>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                            #{r.id} · {r.title}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onOpenLedger(r.id)}
                                        className="text-xs font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 shrink-0"
                                    >
                                        Ledger
                                        <ExternalLink className="w-3 h-3" />
                                    </button>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                                    <div>
                                        <span className="text-slate-400 block">Collected</span>
                                        <span className="font-bold text-slate-900 dark:text-white">
                                            {formatPrice(r.revenue)}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-slate-400 block">Departure</span>
                                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                                            {formatCalendarDateShort(r.date)}
                                        </span>
                                    </div>
                                    {showMargins && (
                                        <>
                                            <div>
                                                <span className="text-slate-400 block">Direct COGS</span>
                                                <span className="font-semibold text-slate-700 dark:text-slate-300">
                                                    {formatPrice(r.cogs)}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="text-slate-400 block">Net Profit</span>
                                                <span
                                                    className={`font-black ${
                                                        r.profit < 0
                                                            ? 'text-rose-600 dark:text-rose-400'
                                                            : 'text-emerald-600 dark:text-emerald-400'
                                                    }`}
                                                >
                                                    {r.profit < 0
                                                        ? `-${formatPrice(Math.abs(r.profit))}`
                                                        : formatPrice(r.profit)}{' '}
                                                    ({r.marginPct}%)
                                                </span>
                                            </div>
                                        </>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Desktop Accessible Table */}
                    <div
                        role="region"
                        tabIndex={0}
                        aria-label="Trip profitability ledger table"
                        className="hidden md:block overflow-x-auto"
                    >
                        <table className="w-full text-sm text-left">
                            <caption className="visually-hidden">
                                Per-trip collected revenue, active supplier cost, and net profit margin ledger
                            </caption>
                            <thead className="bg-slate-50 dark:bg-slate-800/70 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                                <tr>
                                    <th scope="col" className="py-3 px-5 font-bold">
                                        Booking & Guest
                                    </th>
                                    <th scope="col" className="py-3 px-4 font-bold">
                                        Destination
                                    </th>
                                    <th
                                        scope="col"
                                        aria-sort={sortField === 'date' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                                        className="py-3 px-4 font-bold"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => toggleSort('date')}
                                            aria-description="Sortable"
                                            className="inline-flex items-center gap-1 font-bold uppercase hover:text-slate-800 dark:hover:text-white"
                                        >
                                            Departure
                                            {renderSortIcon('date')}
                                        </button>
                                    </th>
                                    <th
                                        scope="col"
                                        aria-sort={sortField === 'revenue' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                                        className="py-3 px-4 font-bold text-right"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => toggleSort('revenue')}
                                            aria-description="Sortable"
                                            className="inline-flex items-center justify-end gap-1 font-bold uppercase hover:text-slate-800 dark:hover:text-white ml-auto"
                                        >
                                            Collected
                                            {renderSortIcon('revenue')}
                                        </button>
                                    </th>
                                    {showMargins && (
                                        <>
                                            <th
                                                scope="col"
                                                aria-sort={sortField === 'cogs' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                                                className="py-3 px-4 font-bold text-right"
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort('cogs')}
                                                    aria-description="Sortable"
                                                    className="inline-flex items-center justify-end gap-1 font-bold uppercase hover:text-slate-800 dark:hover:text-white ml-auto"
                                                >
                                                    Direct COGS
                                                    {renderSortIcon('cogs')}
                                                </button>
                                            </th>
                                            <th
                                                scope="col"
                                                aria-sort={sortField === 'profit' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                                                className="py-3 px-4 font-bold text-right"
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort('profit')}
                                                    aria-description="Sortable"
                                                    className="inline-flex items-center justify-end gap-1 font-bold uppercase hover:text-slate-800 dark:hover:text-white ml-auto"
                                                >
                                                    Net Profit
                                                    {renderSortIcon('profit')}
                                                </button>
                                            </th>
                                            <th
                                                scope="col"
                                                aria-sort={sortField === 'margin' ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                                                className="py-3 px-4 font-bold text-right"
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => toggleSort('margin')}
                                                    aria-description="Sortable"
                                                    className="inline-flex items-center justify-end gap-1 font-bold uppercase hover:text-slate-800 dark:hover:text-white ml-auto"
                                                >
                                                    Margin
                                                    {renderSortIcon('margin')}
                                                </button>
                                            </th>
                                        </>
                                    )}
                                    <th scope="col" className="py-3 px-5 font-bold text-right">
                                        Action
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {paginatedRows.map(r => (
                                    <tr
                                        key={r.id}
                                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                                    >
                                        <th scope="row" className="py-3.5 px-5 font-normal text-left">
                                            <div className="font-bold text-slate-900 dark:text-white">{r.customer}</div>
                                            <div className="text-xs text-slate-500 dark:text-slate-400">
                                                <span className="font-mono">#{r.id}</span> · {r.title}
                                            </div>
                                        </th>
                                        <td className="py-3.5 px-4 text-xs font-semibold text-slate-700 dark:text-slate-300">
                                            {r.destination}
                                        </td>
                                        <td className="py-3.5 px-4 text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                            {formatCalendarDateShort(r.date)}
                                        </td>
                                        <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                            {formatPrice(r.revenue)}
                                        </td>
                                        {showMargins && (
                                            <>
                                                <td className="py-3.5 px-4 text-right font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                                    {formatPrice(r.cogs)}
                                                </td>
                                                <td
                                                    className={`py-3.5 px-4 text-right font-mono font-bold whitespace-nowrap ${
                                                        r.profit < 0
                                                            ? 'text-rose-600 dark:text-rose-400'
                                                            : 'text-emerald-600 dark:text-emerald-400'
                                                    }`}
                                                >
                                                    {r.profit < 0
                                                        ? `-${formatPrice(Math.abs(r.profit))}`
                                                        : formatPrice(r.profit)}
                                                </td>
                                                <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                                    <span
                                                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold ${
                                                            r.profit < 0
                                                                ? 'bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300'
                                                                : r.marginPct >= 20
                                                                ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300'
                                                                : 'bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300'
                                                        }`}
                                                    >
                                                        {r.revenue > 0 ? `${r.marginPct}%` : '—'}
                                                    </span>
                                                </td>
                                            </>
                                        )}
                                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                                            <button
                                                type="button"
                                                onClick={() => onOpenLedger(r.id)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition-colors"
                                            >
                                                Ledger
                                                <ExternalLink className="w-3 h-3" />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className="p-4 border-t border-slate-100 dark:border-slate-800">
                        <Pagination {...paginationProps} />
                    </div>
                </>
            )}
        </section>
    );
};
