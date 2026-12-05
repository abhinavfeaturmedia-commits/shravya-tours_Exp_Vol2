import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ComposedChart, Line } from 'recharts';
import { toast } from 'sonner';
import BrandSelect from '../../ui/BrandSelect';
import { Booking, Expense } from '../../../types';
import { formatPrice, formatPriceCompact } from '../../../utils/packageUtils';
import {
    downloadSafeCsv,
    getActiveSupplierCost,
    getBookingCreatedYMD,
    getBookingNetPaid,
    getTransactionDateYMD,
    isActiveOperationalExpense,
    isVerifiedUnlinkedPayment,
    MONTH_SHORT_NAMES,
} from '../../../utils/financeMetrics';
import { toPlainDateYMD } from '../../../utils/tourReadiness';

export interface RevenueOverviewCardProps {
    bookings: Booking[];
    expenses: Expense[];
    unlinkedTransactions: any[];
    canViewCostMargins: boolean;
    canExport: boolean;
}

/**
 * Interactive monthly Revenue, Invoiced, and Profit Margin chart card.
 * Supports switching between Cash-Date attribution (when money was received) and Trip-Date attribution.
 */
export const RevenueOverviewCard: React.FC<RevenueOverviewCardProps> = ({
    bookings,
    expenses,
    unlinkedTransactions,
    canViewCostMargins,
    canExport,
}) => {
    const navigate = useNavigate();
    const [selectedYear, setSelectedYear] = useState<'This Year' | 'Last Year'>('This Year');
    const [chartMetricMode, setChartMetricMode] = useState<'collected' | 'comparison' | 'profit'>('collected');
    const [attributionMode, setAttributionMode] = useState<'cash' | 'trip'>('cash');

    const effectiveChartMode = !canViewCostMargins && chartMetricMode === 'profit' ? 'collected' : chartMetricMode;

    const revenueAnalytics = useMemo(() => {
        const yearOffset = selectedYear === 'Last Year' ? 1 : 0;
        const targetYear = new Date().getFullYear() - yearOffset;
        const prevYear = targetYear - 1;

        const monthlyData = MONTH_SHORT_NAMES.map((m, idx) => ({
            name: m,
            revenue: 0,
            bookingValue: 0,
            vendorCosts: 0,
            opex: 0,
            grossProfit: 0,
            netProfit: 0,
            bookings: 0,
            monthIndex: idx,
        }));

        let totalYearCollected = 0;
        let totalYearBookingCollected = 0;
        let totalYearInvoiced = 0;
        let totalYearVendorCosts = 0;
        let totalYearOpex = 0;
        let prevYearCollected = 0;

        for (const b of bookings || []) {
            if (b.status === 'Cancelled') continue;
            const vCost = getActiveSupplierCost(b);
            const inv = Number(b.amount) || 0;
            const netPaid = getBookingNetPaid(b);

            if (attributionMode === 'trip') {
                const tripYmd = toPlainDateYMD(b.date);
                if (tripYmd) {
                    const y = Number(tripYmd.slice(0, 4));
                    const m = Number(tripYmd.slice(5, 7)) - 1;
                    if (y === targetYear && m >= 0 && m < 12) {
                        monthlyData[m].revenue += netPaid;
                        monthlyData[m].bookingValue += inv;
                        monthlyData[m].vendorCosts += vCost;
                        monthlyData[m].bookings += 1;
                        totalYearCollected += netPaid;
                        totalYearBookingCollected += netPaid;
                        totalYearInvoiced += inv;
                        totalYearVendorCosts += vCost;
                    } else if (y === prevYear) {
                        prevYearCollected += netPaid;
                    }
                }
            } else {
                // Cash-Date Attribution: Invoiced/COGS on booking creation date; Cash Collected on verified payment dates
                const createdYmd = getBookingCreatedYMD(b) || toPlainDateYMD(b.date);
                if (createdYmd) {
                    const y = Number(createdYmd.slice(0, 4));
                    const m = Number(createdYmd.slice(5, 7)) - 1;
                    if (y === targetYear && m >= 0 && m < 12) {
                        monthlyData[m].bookingValue += inv;
                        monthlyData[m].vendorCosts += vCost;
                        monthlyData[m].bookings += 1;
                        totalYearInvoiced += inv;
                        totalYearVendorCosts += vCost;
                    }
                }

                const txs = b.transactions || [];
                if (txs.length > 0) {
                    for (const t of txs) {
                        if (t.status !== 'Verified') continue;
                        const amt = Number(t.amount) || 0;
                        const signed = t.type === 'Payment' ? amt : t.type === 'Refund' ? -amt : 0;
                        if (signed === 0) continue;
                        const txYmd = getTransactionDateYMD(t) || createdYmd;
                        if (!txYmd) continue;
                        const ty = Number(txYmd.slice(0, 4));
                        const tm = Number(txYmd.slice(5, 7)) - 1;
                        if (ty === targetYear && tm >= 0 && tm < 12) {
                            monthlyData[tm].revenue += signed;
                            totalYearCollected += signed;
                            totalYearBookingCollected += signed;
                        } else if (ty === prevYear) {
                            prevYearCollected += signed;
                        }
                    }
                } else if (netPaid > 0 && createdYmd) {
                    const cy = Number(createdYmd.slice(0, 4));
                    const cm = Number(createdYmd.slice(5, 7)) - 1;
                    if (cy === targetYear && cm >= 0 && cm < 12) {
                        monthlyData[cm].revenue += netPaid;
                        totalYearCollected += netPaid;
                        totalYearBookingCollected += netPaid;
                    } else if (cy === prevYear) {
                        prevYearCollected += netPaid;
                    }
                }
            }
        }

        // Clamp individual month cash buckets to >= 0 after refunds if needed, keeping totals accurate
        for (const tx of unlinkedTransactions || []) {
            if (!isVerifiedUnlinkedPayment(tx)) continue;
            const txYmd = getTransactionDateYMD(tx);
            if (!txYmd) continue;
            const txYear = Number(txYmd.slice(0, 4));
            const month = Number(txYmd.slice(5, 7)) - 1;
            const amt = Number(tx.amount) || 0;

            if (txYear === targetYear && month >= 0 && month < 12) {
                monthlyData[month].revenue += amt;
                totalYearCollected += amt;
            } else if (txYear === prevYear) {
                prevYearCollected += amt;
            }
        }

        for (const exp of expenses || []) {
            if (!isActiveOperationalExpense(exp)) continue;
            const expYmd = toPlainDateYMD(exp.date);
            if (!expYmd) continue;
            const expYear = Number(expYmd.slice(0, 4));
            const month = Number(expYmd.slice(5, 7)) - 1;
            const amt = Number(exp.amount) || 0;

            if (expYear === targetYear && month >= 0 && month < 12) {
                monthlyData[month].opex += amt;
                totalYearOpex += amt;
            }
        }

        // Preserve true negative margins instead of clamping grossProfit to 0
        monthlyData.forEach(m => {
            m.grossProfit = m.bookingValue - m.vendorCosts;
            m.netProfit = m.grossProfit - m.opex;
        });

        const totalYearGrossProfit = totalYearInvoiced - totalYearVendorCosts;
        const totalYearNetProfit = totalYearGrossProfit - totalYearOpex;

        const yoyGrowth = prevYearCollected > 0
            ? Math.round(((totalYearCollected - prevYearCollected) / prevYearCollected) * 100)
            : totalYearCollected > 0 ? 100 : 0;

        const collectionEfficiency = totalYearInvoiced > 0
            ? Math.min(100, Math.round((totalYearBookingCollected / totalYearInvoiced) * 100))
            : 100;

        let peakMonth = monthlyData[0];
        monthlyData.forEach(m => {
            if (m.revenue > peakMonth.revenue) peakMonth = m;
        });

        return {
            monthlyData,
            totalYearCollected,
            totalYearInvoiced,
            totalYearVendorCosts,
            totalYearOpex,
            totalYearGrossProfit,
            totalYearNetProfit,
            yoyGrowth,
            collectionEfficiency,
            peakMonth,
            targetYear,
        };
    }, [bookings, expenses, unlinkedTransactions, selectedYear, attributionMode]);

    const handleExportRevenueCSV = () => {
        const headers = canViewCostMargins
            ? ['Month', 'Cash Collected (INR)', 'Gross Invoiced (INR)', 'Vendor Costs (INR)', 'Office OPEX (INR)', 'Gross Margin (INR)', 'True Net Profit (INR)', 'Bookings Count']
            : ['Month', 'Cash Collected (INR)', 'Gross Invoiced (INR)', 'Bookings Count'];
        const rows = revenueAnalytics.monthlyData.map(d => (
            canViewCostMargins
                ? [d.name, d.revenue, d.bookingValue, d.vendorCosts, d.opex, d.grossProfit, d.netProfit, d.bookings]
                : [d.name, d.revenue, d.bookingValue, d.bookings]
        ));
        downloadSafeCsv(headers, rows, `Revenue_Overview_${selectedYear.replace(/\s+/g, '_')}.csv`);
        toast.success('Revenue report exported to CSV!');
    };

    const handleChartPointClick = (dataState: any) => {
        if (dataState?.activePayload?.length) {
            const pointData = dataState.activePayload[0].payload;
            navigate(`/admin/bookings?month=${encodeURIComponent(pointData.name)}&year=${revenueAnalytics.targetYear}&dateBasis=${attributionMode}`);
            toast.info(`Filtered bookings for ${pointData.name} ${revenueAnalytics.targetYear}`);
        }
    };

    const CustomTooltip = ({ active, payload, label }: any) => {
        if (!active || !payload?.length) return null;
        const d = payload[0].payload;
        const eff = d.bookingValue > 0 ? Math.min(100, Math.round((d.revenue / d.bookingValue) * 100)) : 100;

        return (
            <div className="bg-slate-900/95 backdrop-blur-xl p-4 rounded-2xl border border-slate-700/80 shadow-2xl text-white z-50 min-w-[250px] animate-in fade-in zoom-in-95">
                <div className="flex items-center justify-between border-b border-slate-700/60 pb-2 mb-3">
                    <p className="font-bold text-sm tracking-wide text-indigo-300">{label} {revenueAnalytics.targetYear}</p>
                    <span className="text-[10px] font-extrabold bg-indigo-500/30 text-indigo-200 px-2 py-0.5 rounded-full border border-indigo-500/30">
                        {d.bookings} {d.bookings === 1 ? 'Booking' : 'Bookings'}
                    </span>
                </div>

                <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5 text-slate-300">
                            <span className="size-2.5 rounded-full bg-indigo-500 ring-2 ring-indigo-500/30" />
                            <span>Collected Cash</span>
                        </span>
                        <span className="font-black text-indigo-400">{formatPrice(d.revenue)}</span>
                    </div>

                    <div className="flex items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5 text-slate-300">
                            <span className="size-2.5 rounded-full bg-amber-400 ring-2 ring-amber-400/30" />
                            <span>Gross Invoiced</span>
                        </span>
                        <span className="font-bold text-amber-300">{formatPrice(d.bookingValue)}</span>
                    </div>

                    {canViewCostMargins && d.vendorCosts > 0 && (
                        <div className="flex items-center justify-between gap-4">
                            <span className="flex items-center gap-1.5 text-slate-300">
                                <span className="size-2.5 rounded-full bg-slate-400 ring-2 ring-slate-400/30" />
                                <span>Vendor Dues</span>
                            </span>
                            <span className="font-medium text-slate-300">{formatPrice(d.vendorCosts)}</span>
                        </div>
                    )}

                    {canViewCostMargins && d.opex > 0 && (
                        <div className="flex items-center justify-between gap-4">
                            <span className="flex items-center gap-1.5 text-slate-300">
                                <span className="size-2.5 rounded-full bg-rose-400 ring-2 ring-rose-400/30" />
                                <span>Office OPEX</span>
                            </span>
                            <span className="font-bold text-rose-400">-{formatPrice(d.opex)}</span>
                        </div>
                    )}

                    {canViewCostMargins && (
                        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-800/60">
                            <span className="flex items-center gap-1.5 text-slate-300">
                                <span className="size-2.5 rounded-full bg-emerald-400 ring-2 ring-emerald-400/30" />
                                <span>True Net Profit</span>
                            </span>
                            <span className={`font-black ${d.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {formatPrice(d.netProfit)}
                            </span>
                        </div>
                    )}

                    <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-400">
                        <span>Collection Rate</span>
                        <span className="font-extrabold text-white">{eff}%</span>
                    </div>
                </div>

                <div className="mt-3 pt-2 border-t border-slate-800/80 text-[10px] text-indigo-300 font-semibold flex items-center justify-center gap-1">
                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">touch_app</span>
                    <span>Click point to filter bookings</span>
                </div>
            </div>
        );
    };

    return (
        <div className="bg-white dark:bg-slate-900 p-5 lg:p-7 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col gap-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800/80 pb-4">
                <div>
                    <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-lg font-black text-slate-900 dark:text-white">Revenue Overview</h3>
                        {revenueAnalytics.yoyGrowth !== 0 && (
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full flex items-center gap-0.5 ${
                                revenueAnalytics.yoyGrowth > 0
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                            }`}>
                                <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                                    {revenueAnalytics.yoyGrowth > 0 ? 'trending_up' : 'trending_down'}
                                </span>
                                {revenueAnalytics.yoyGrowth > 0 ? `+${revenueAnalytics.yoyGrowth}%` : `${revenueAnalytics.yoyGrowth}%`} YoY
                            </span>
                        )}
                    </div>
                    <p className="text-slate-400 text-xs font-medium mt-0.5">
                        {attributionMode === 'cash'
                            ? 'Grouped by actual payment & booking creation date'
                            : 'Grouped by guest tour departure date'}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl" role="group" aria-label="Chart date grouping">
                        <button
                            type="button"
                            onClick={() => setAttributionMode('cash')}
                            className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                attributionMode === 'cash'
                                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                            }`}
                            title="Count money in the month it was paid"
                        >
                            Cash Date
                        </button>
                        <button
                            type="button"
                            onClick={() => setAttributionMode('trip')}
                            className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                attributionMode === 'trip'
                                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                            }`}
                            title="Count revenue in the month the trip departs"
                        >
                            Trip Date
                        </button>
                    </div>

                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl" role="group" aria-label="Chart metric view">
                        <button
                            type="button"
                            onClick={() => setChartMetricMode('collected')}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                effectiveChartMode === 'collected'
                                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            Cash Collected
                        </button>
                        <button
                            type="button"
                            onClick={() => setChartMetricMode('comparison')}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                effectiveChartMode === 'comparison'
                                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            Invoiced
                        </button>
                        {canViewCostMargins && (
                            <button
                                type="button"
                                onClick={() => setChartMetricMode('profit')}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                    effectiveChartMode === 'profit'
                                        ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-xs'
                                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                Margin
                            </button>
                        )}
                    </div>

                    <BrandSelect
                        value={selectedYear}
                        labelText="Select year"
                        onChange={(e) => setSelectedYear(e.target.value as 'This Year' | 'Last Year')}
                        className="bg-slate-100 dark:bg-slate-800 border-none text-xs font-bold rounded-xl px-2.5 py-1.5 text-slate-700 dark:text-slate-300 cursor-pointer outline-none"
                    >
                        <option value="This Year">This Year ({new Date().getFullYear()})</option>
                        <option value="Last Year">Last Year ({new Date().getFullYear() - 1})</option>
                    </BrandSelect>

                    {canExport && (
                        <button
                            type="button"
                            onClick={handleExportRevenueCSV}
                            className="p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 transition-colors cursor-pointer"
                            aria-label="Export revenue overview to CSV"
                            title="Export to CSV"
                        >
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">file_download</span>
                        </button>
                    )}
                </div>
            </div>

            <div className={`grid grid-cols-2 sm:grid-cols-3 ${canViewCostMargins ? 'lg:grid-cols-5' : 'lg:grid-cols-3'} gap-2.5 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 rounded-2xl border border-slate-100 dark:border-slate-800/60`}>
                <div>
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Collected Cash</p>
                    <p className="text-base font-black text-indigo-600 dark:text-indigo-400 mt-0.5">
                        {formatPriceCompact(revenueAnalytics.totalYearCollected)}
                    </p>
                </div>
                <div>
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Gross Invoiced</p>
                    <p className="text-base font-black text-amber-500 mt-0.5">
                        {formatPriceCompact(revenueAnalytics.totalYearInvoiced)}
                    </p>
                </div>
                {canViewCostMargins && (
                    <>
                        <div>
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Office OPEX</p>
                            <p className="text-base font-black text-rose-500 mt-0.5">
                                {formatPriceCompact(revenueAnalytics.totalYearOpex)}
                            </p>
                        </div>
                        <div>
                            <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">True Net Profit</p>
                            <p className={`text-base font-black mt-0.5 ${revenueAnalytics.totalYearNetProfit >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                {formatPriceCompact(revenueAnalytics.totalYearNetProfit)}
                            </p>
                        </div>
                    </>
                )}
                <div>
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Efficiency &amp; Peak</p>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        <span className="text-xs font-black text-emerald-500">{revenueAnalytics.collectionEfficiency}%</span>
                        <span className="bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 px-1.5 py-0.5 rounded font-black text-[10px]">
                            {revenueAnalytics.peakMonth.name} ({formatPriceCompact(revenueAnalytics.peakMonth.revenue)})
                        </span>
                    </div>
                </div>
            </div>

            <div className="relative h-[280px] w-full mt-1">
                <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                        data={revenueAnalytics.monthlyData}
                        margin={{ top: 15, right: 10, left: -10, bottom: 0 }}
                        onClick={handleChartPointClick}
                    >
                        <defs>
                            <linearGradient id="colorCollected" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                                <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0} />
                            </linearGradient>
                            <linearGradient id="colorProfit" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                                <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                            </linearGradient>
                        </defs>

                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" className="dark:stroke-slate-800" />
                        <XAxis
                            dataKey="name"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 700 }}
                            dy={10}
                        />
                        <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 600 }}
                            tickFormatter={(value) => formatPriceCompact(value)}
                            dx={-5}
                        />
                        <Tooltip content={<CustomTooltip />} />

                        {(effectiveChartMode === 'collected' || effectiveChartMode === 'comparison') && (
                            <Area
                                type="monotone"
                                dataKey="revenue"
                                stroke="#6366f1"
                                strokeWidth={3}
                                fillOpacity={1}
                                fill="url(#colorCollected)"
                                activeDot={{ r: 7, strokeWidth: 2, stroke: '#ffffff', fill: '#6366f1' }}
                            />
                        )}

                        {effectiveChartMode === 'comparison' && (
                            <Line
                                type="monotone"
                                dataKey="bookingValue"
                                stroke="#f59e0b"
                                strokeWidth={2.5}
                                strokeDasharray="4 4"
                                dot={{ r: 3, fill: '#f59e0b' }}
                                activeDot={{ r: 6, strokeWidth: 2, stroke: '#ffffff', fill: '#f59e0b' }}
                            />
                        )}

                        {effectiveChartMode === 'profit' && canViewCostMargins && (
                            <>
                                <Line
                                    type="monotone"
                                    dataKey="grossProfit"
                                    stroke="#3b82f6"
                                    strokeWidth={2}
                                    strokeDasharray="4 4"
                                    dot={{ r: 3, fill: '#3b82f6' }}
                                    activeDot={{ r: 6, strokeWidth: 2, stroke: '#ffffff', fill: '#3b82f6' }}
                                />
                                <Area
                                    type="monotone"
                                    dataKey="netProfit"
                                    stroke="#10b981"
                                    strokeWidth={3}
                                    fillOpacity={1}
                                    fill="url(#colorProfit)"
                                    activeDot={{ r: 7, strokeWidth: 2, stroke: '#ffffff', fill: '#10b981' }}
                                />
                            </>
                        )}
                    </ComposedChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};
