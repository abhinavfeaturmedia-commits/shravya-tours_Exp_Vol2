import React, { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Booking } from '../../../types';
import { formatPrice } from '../../../utils/packageUtils';
import { daysBetween, parseDay, startOfToday } from '../../../utils/tourReadiness';
import { formatCalendarDateShort } from '../../../utils/financeMetrics';

export interface RecentBookingsCardProps {
    bookings: Booking[];
    canViewRevenueKpis: boolean;
}

/**
 * Responsive Recent Bookings & Tours widget with both accessible desktop table and mobile cards.
 * Excludes cancelled bookings and sorts newest bookings first.
 */
export const RecentBookingsCard: React.FC<RecentBookingsCardProps> = ({ bookings, canViewRevenueKpis }) => {
    const navigate = useNavigate();

    const recentBookings = useMemo(() => {
        return (bookings || [])
            .filter(b => b.status !== 'Cancelled')
            .slice()
            .sort((a, b) => {
                const ta = new Date((a as any).createdAt || a.date || 0).getTime();
                const tb = new Date((b as any).createdAt || b.date || 0).getTime();
                return tb - ta;
            })
            .slice(0, 5);
    }, [bookings]);

    const today = startOfToday();

    const getDaysLeftLabel = (dateStr?: string) => {
        const dep = parseDay(dateStr);
        if (!dep) return 'Scheduled';
        const diff = daysBetween(today, dep);
        if (diff > 0) return `Starts in ${diff}d`;
        if (diff === 0) return 'Starts Today';
        return 'Completed';
    };

    const getPaymentBadgeCls = (payment?: string) => {
        if (payment === 'Paid') {
            return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800';
        }
        if (payment === 'Deposit') {
            return 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-400 border border-blue-200 dark:border-blue-800';
        }
        return 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400 border border-rose-200 dark:border-rose-800';
    };

    return (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-white">Recent Bookings &amp; Tours</h3>
                    <p className="text-xs text-slate-400 font-medium mt-0.5">Latest active reservations and payment progress</p>
                </div>
                <Link to="/admin/bookings" className="text-xs font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 group">
                    <span>All Bookings</span>
                    <span className="material-symbols-outlined text-[16px] transition-transform group-hover:translate-x-1" aria-hidden="true">arrow_forward</span>
                </Link>
            </div>

            {recentBookings.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                    No active bookings found yet.
                </div>
            ) : (
                <>
                    {/* Mobile Card List (< md) */}
                    <ul className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                        {recentBookings.map((row) => (
                            <li key={row.id} className="p-4 space-y-2 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                                <div className="flex items-start justify-between gap-2">
                                    <button
                                        type="button"
                                        onClick={() => navigate(`/admin/bookings?id=${encodeURIComponent(row.id)}`)}
                                        className="min-w-0 flex-1 text-left"
                                    >
                                        <p className="font-bold text-slate-900 dark:text-white text-xs truncate">{row.customer}</p>
                                        <p className="text-[11px] text-slate-400 truncate">{row.title}</p>
                                    </button>
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${getPaymentBadgeCls(row.payment)}`}>
                                        ● {row.payment}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between text-xs pt-1">
                                    <span className="text-slate-500 font-medium">
                                        {formatCalendarDateShort(row.date)} · <span className="text-[11px] text-slate-400">{getDaysLeftLabel(row.date)}</span>
                                    </span>
                                    <div className="flex items-center gap-2">
                                        {canViewRevenueKpis && (
                                            <span className="font-black text-slate-900 dark:text-white">{formatPrice(row.amount)}</span>
                                        )}
                                        {row.phone && (
                                            <a
                                                href={`https://wa.me/${row.phone.replace(/\D/g, '')}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="p-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-600 inline-flex items-center justify-center"
                                                aria-label={`WhatsApp ${row.customer}`}
                                            >
                                                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">chat</span>
                                            </a>
                                        )}
                                    </div>
                                </div>
                            </li>
                        ))}
                    </ul>

                    {/* Desktop Table (>= md) */}
                    <div className="hidden md:block overflow-x-auto" tabIndex={0} role="region" aria-label="Recent bookings and tours">
                        <table className="w-full text-left text-xs">
                            <caption className="visually-hidden">Latest 5 active bookings and payment statuses</caption>
                            <thead className="bg-slate-50/80 dark:bg-slate-800/50 text-[10px] font-black uppercase tracking-wider text-slate-400">
                                <tr>
                                    <th scope="col" className="px-5 py-3.5">Customer &amp; Tour</th>
                                    <th scope="col" className="px-5 py-3.5">Departure</th>
                                    {canViewRevenueKpis && <th scope="col" className="px-5 py-3.5">Gross Amount</th>}
                                    <th scope="col" className="px-5 py-3.5 text-right">Payment</th>
                                    <th scope="col" className="px-5 py-3.5 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                {recentBookings.map((row) => (
                                    <tr
                                        key={row.id}
                                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors group cursor-pointer"
                                        onClick={() => navigate(`/admin/bookings?id=${encodeURIComponent(row.id)}`)}
                                    >
                                        <td className="px-5 py-3.5">
                                            <div className="flex items-center gap-3">
                                                <div className="size-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black flex items-center justify-center text-xs shrink-0">
                                                    {row.customer?.charAt(0) || 'C'}
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="font-bold text-slate-900 dark:text-white text-xs truncate">{row.customer}</p>
                                                    <p className="text-[11px] text-slate-400 line-clamp-1">{row.title}</p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-5 py-3.5">
                                            <p className="font-bold text-slate-700 dark:text-slate-300">{formatCalendarDateShort(row.date)}</p>
                                            <p className="text-[10px] text-slate-400">{getDaysLeftLabel(row.date)}</p>
                                        </td>
                                        {canViewRevenueKpis && (
                                            <td className="px-5 py-3.5 font-black text-slate-900 dark:text-white">
                                                {formatPrice(row.amount)}
                                            </td>
                                        )}
                                        <td className="px-5 py-3.5 text-right">
                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${getPaymentBadgeCls(row.payment)}`}>
                                                ● {row.payment}
                                            </span>
                                        </td>
                                        <td className="px-5 py-3.5 text-right">
                                            {row.phone && (
                                                <a
                                                    href={`https://wa.me/${row.phone.replace(/\D/g, '')}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="p-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-600 inline-flex items-center justify-center transition-colors"
                                                    aria-label={`WhatsApp ${row.customer}`}
                                                    title="WhatsApp Customer"
                                                >
                                                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">chat</span>
                                                </a>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </div>
    );
};
