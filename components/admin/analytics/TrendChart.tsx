import React, { useId, useMemo, useState } from 'react';
import { BarChart3, Layers, Table, TrendingUp } from 'lucide-react';
import { formatPrice, formatPriceCompact } from '../../../utils/packageUtils';

export interface TrendDataPoint {
    month: string;
    monthKey?: string;
    revenue: number;
    profit: number;
}

interface TrendChartProps {
    data: TrendDataPoint[];
    showMargins?: boolean;
    selectedMonthKey?: string | null;
    onSelectMonth?: (pt: TrendDataPoint) => void;
}

function formatCompactAxisValue(value: number): string {
    return formatPriceCompact(Math.round(value));
}

function formatSignedPrice(value: number): string {
    if (value < 0) return `-${formatPrice(Math.abs(value))}`;
    return formatPrice(value);
}

/**
 * Interactive SVG + accessible table trend chart supporting negative profit periods and drilldown selection.
 */
export const TrendChart: React.FC<TrendChartProps> = ({
    data,
    showMargins = true,
    selectedMonthKey = null,
    onSelectMonth,
}) => {
    const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
    const [chartMode, setChartMode] = useState<'dual' | 'unified'>('dual');
    const [showProfitLine, setShowProfitLine] = useState(true);
    const [viewType, setViewType] = useState<'chart' | 'table'>('chart');
    const [showAllMonths, setShowAllMonths] = useState(true);
    const gradientId = useId();
    const glowId = useId();

    const activeCount = useMemo(
        () => data.filter(d => d.revenue > 0 || (showMargins && d.profit !== 0)).length,
        [data, showMargins]
    );

    const displayPts = useMemo(() => {
        if (showAllMonths || activeCount === 0) return data;
        const firstActive = data.findIndex(d => d.revenue > 0 || (showMargins && d.profit !== 0));
        let lastActive = data.length - 1;
        while (
            lastActive > 0 &&
            data[lastActive].revenue === 0 &&
            (!showMargins || data[lastActive].profit === 0)
        ) {
            lastActive--;
        }
        const from = Math.max(0, firstActive - 1);
        const to = Math.min(data.length - 1, lastActive + 1);
        return data.slice(from, to + 1);
    }, [data, showAllMonths, activeCount, showMargins]);

    const W = 920;
    const H = 310;
    const effectiveMode = showMargins ? chartMode : 'unified';
    const PAD = { top: 34, right: effectiveMode === 'dual' ? 74 : 32, bottom: 44, left: 74 };
    const innerW = W - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;

    const maxRev = Math.max(...displayPts.map(d => d.revenue), 1);
    const minProf = showMargins ? Math.min(0, ...displayPts.map(d => d.profit)) : 0;
    const maxProf = showMargins ? Math.max(1, ...displayPts.map(d => d.profit)) : 1;
    const profSpan = Math.max(maxProf - minProf, 1);

    const maxValUnified = Math.max(
        ...displayPts.map(d => Math.max(d.revenue, showMargins ? d.profit : 0)),
        1
    );
    const minValUnified = showMargins ? Math.min(0, ...displayPts.map(d => d.profit)) : 0;
    const unifiedSpan = Math.max(maxValUnified - minValUnified, 1);

    const yTicks = 5;
    const n = displayPts.length;
    const colWidth = n > 0 ? innerW / n : innerW;
    const barWidth = Math.min(Math.max(colWidth * 0.38, 14), 36);

    const xCenterOf = (i: number) => PAD.left + (i + 0.5) * colWidth;
    const yOfRev = (v: number) => {
        if (effectiveMode === 'dual') {
            return PAD.top + innerH - (v / maxRev) * innerH;
        }
        return PAD.top + innerH - ((v - minValUnified) / unifiedSpan) * innerH;
    };
    const yOfProf = (v: number) => {
        if (effectiveMode === 'dual') {
            return PAD.top + innerH - ((v - minProf) / profSpan) * innerH;
        }
        return PAD.top + innerH - ((v - minValUnified) / unifiedSpan) * innerH;
    };

    const zeroRevY = yOfRev(0);
    const zeroProfY = yOfProf(0);
    const showZeroReference = (effectiveMode === 'dual' ? minProf < 0 : minValUnified < 0);

    const buildSmoothPath = (pts: { x: number; y: number }[]) => {
        if (pts.length === 0) return '';
        if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
        let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
        for (let i = 0; i < pts.length - 1; i++) {
            const p0 = pts[Math.max(i - 1, 0)];
            const p1 = pts[i];
            const p2 = pts[i + 1];
            const p3 = pts[Math.min(i + 2, pts.length - 1)];
            const cp1x = p1.x + (p2.x - p0.x) / 6;
            const cp1y = p1.y + (p2.y - p0.y) / 6;
            const cp2x = p2.x - (p3.x - p1.x) / 6;
            const cp2y = p2.y - (p3.y - p1.y) / 6;
            d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
        }
        return d;
    };

    const profPts = displayPts.map((d, i) => ({ x: xCenterOf(i), y: yOfProf(d.profit) }));
    const profPath = buildSmoothPath(profPts);
    const profAreaPath =
        profPts.length > 0
            ? `${profPath} L ${profPts[profPts.length - 1].x.toFixed(1)} ${zeroProfY.toFixed(1)} L ${profPts[0].x.toFixed(1)} ${zeroProfY.toFixed(1)} Z`
            : '';

    const totalRevenue = data.reduce((s, d) => s + d.revenue, 0);
    const totalProfit = data.reduce((s, d) => s + d.profit, 0);
    const overallMargin = totalRevenue > 0 ? Math.round((totalProfit / totalRevenue) * 100) : 0;
    const peakRevMonth = data.reduce(
        (best, d) => (d.revenue > best.revenue ? d : best),
        data[0] || { month: '-', revenue: 0, profit: 0 }
    );
    const peakProfMonth = data.reduce(
        (best, d) => (d.profit > best.profit ? d : best),
        data[0] || { month: '-', revenue: 0, profit: 0 }
    );

    const hoveredPt = hoveredIdx !== null ? displayPts[hoveredIdx] : null;
    const hoveredMargin =
        hoveredPt && hoveredPt.revenue > 0 ? Math.round((hoveredPt.profit / hoveredPt.revenue) * 100) : 0;

    if (activeCount === 0) {
        return (
            <div className="h-[280px] flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50/50 dark:bg-slate-800/30">
                <TrendingUp className="w-8 h-8 mb-2 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-medium">No revenue or profit transactions recorded across this period</p>
                <p className="text-xs text-slate-400 mt-1">
                    Verified payments and trip margins will render automatically once recorded
                </p>
            </div>
        );
    }

    return (
        <figure className="space-y-4">
            <figcaption className="visually-hidden">
                Monthly cash revenue{showMargins ? ' and net profit' : ''} trend chart across {displayPts.length} months.
                Total revenue {formatPrice(totalRevenue)}
                {showMargins ? `, total net profit ${formatSignedPrice(totalProfit)} (${overallMargin}% margin)` : ''}.
            </figcaption>

            {/* Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                    <div className="flex items-center gap-2">
                        <span
                            className="w-3 h-3 rounded-sm bg-gradient-to-t from-indigo-600 to-indigo-400 inline-block shadow-sm"
                            aria-hidden="true"
                        />
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                            Cash Revenue {effectiveMode === 'dual' && showMargins && '(Left Axis)'}
                        </span>
                    </div>

                    {showMargins && (
                        <button
                            type="button"
                            onClick={() => setShowProfitLine(v => !v)}
                            aria-pressed={showProfitLine}
                            className={`flex items-center gap-2 transition-opacity cursor-pointer ${
                                showProfitLine ? 'opacity-100' : 'opacity-45'
                            }`}
                            title="Toggle Net Profit overlay"
                        >
                            <span
                                className="w-4 h-0.5 bg-emerald-500 inline-block relative"
                                aria-hidden="true"
                            >
                                <span className="w-2 h-2 rounded-full bg-emerald-500 border-2 border-white dark:border-slate-900 absolute -top-[3px] left-1" />
                            </span>
                            <span className="font-semibold text-slate-700 dark:text-slate-300">
                                Net Profit {effectiveMode === 'dual' && '(Right Axis)'}
                            </span>
                        </button>
                    )}

                    {onSelectMonth && (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            Click any month bar to inspect breakdown
                        </span>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={() => setViewType('chart')}
                            aria-pressed={viewType === 'chart'}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                                viewType === 'chart'
                                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                            }`}
                        >
                            <BarChart3 className="w-3 h-3" />
                            Chart
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewType('table')}
                            aria-pressed={viewType === 'table'}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                                viewType === 'table'
                                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                            }`}
                        >
                            <Table className="w-3 h-3" />
                            Data Table
                        </button>
                    </div>

                    {showMargins && viewType === 'chart' && (
                        <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
                            <button
                                type="button"
                                onClick={() => setChartMode('dual')}
                                aria-pressed={chartMode === 'dual'}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                                    chartMode === 'dual'
                                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                                }`}
                                title="Independent left/right axes so margin shape stays legible"
                            >
                                Dual Axis
                            </button>
                            <button
                                type="button"
                                onClick={() => setChartMode('unified')}
                                aria-pressed={chartMode === 'unified'}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                                    chartMode === 'unified'
                                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-sm'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'
                                }`}
                                title="Share the same rupee scale for Revenue and Profit"
                            >
                                Unified Scale
                            </button>
                        </div>
                    )}

                    {data.length > activeCount && (
                        <button
                            type="button"
                            onClick={() => setShowAllMonths(v => !v)}
                            aria-pressed={!showAllMonths}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                        >
                            <Layers className="w-3 h-3" />
                            {showAllMonths ? 'Active Months Only' : 'All 12 Months'}
                        </button>
                    )}
                </div>
            </div>

            {viewType === 'table' ? (
                <div
                    role="region"
                    tabIndex={0}
                    aria-label="Monthly revenue and profit trend table"
                    className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                >
                    <table className="w-full text-sm text-left">
                        <caption className="visually-hidden">
                            Monthly Cash Revenue{showMargins ? ' and Net Profit' : ''} summary
                        </caption>
                        <thead className="bg-slate-50 dark:bg-slate-800/80 text-xs uppercase text-slate-500 dark:text-slate-400">
                            <tr>
                                <th scope="col" className="py-2.5 px-4 font-bold">
                                    Month
                                </th>
                                <th scope="col" className="py-2.5 px-4 font-bold text-right">
                                    Cash Revenue
                                </th>
                                {showMargins && (
                                    <>
                                        <th scope="col" className="py-2.5 px-4 font-bold text-right">
                                            Net Profit
                                        </th>
                                        <th scope="col" className="py-2.5 px-4 font-bold text-right">
                                            Margin
                                        </th>
                                    </>
                                )}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {displayPts.map(pt => {
                                const margin = pt.revenue > 0 ? Math.round((pt.profit / pt.revenue) * 100) : 0;
                                return (
                                    <tr
                                        key={pt.monthKey || pt.month}
                                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                                    >
                                        <th scope="row" className="py-2.5 px-4 font-semibold text-slate-800 dark:text-slate-200">
                                            {onSelectMonth ? (
                                                <button
                                                    type="button"
                                                    onClick={() => onSelectMonth(pt)}
                                                    className="text-left hover:text-indigo-600 dark:hover:text-indigo-400 underline-offset-2 hover:underline"
                                                >
                                                    {pt.month}
                                                </button>
                                            ) : (
                                                pt.month
                                            )}
                                        </th>
                                        <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-800 dark:text-slate-200">
                                            {formatPrice(pt.revenue)}
                                        </td>
                                        {showMargins && (
                                            <>
                                                <td
                                                    className={`py-2.5 px-4 text-right font-mono font-bold ${
                                                        pt.profit < 0
                                                            ? 'text-rose-600 dark:text-rose-400'
                                                            : 'text-emerald-600 dark:text-emerald-400'
                                                    }`}
                                                >
                                                    {formatSignedPrice(pt.profit)}
                                                </td>
                                                <td className="py-2.5 px-4 text-right font-semibold text-slate-600 dark:text-slate-300">
                                                    {pt.revenue > 0 ? `${margin}%` : '—'}
                                                </td>
                                            </>
                                        )}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            ) : (
                <div
                    role="region"
                    tabIndex={0}
                    aria-label="Interactive monthly revenue and profit chart"
                    className="relative bg-gradient-to-b from-slate-50/60 to-white dark:from-slate-800/40 dark:to-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 p-3 sm:p-4 overflow-x-auto"
                >
                    <svg
                        viewBox={`0 0 ${W} ${H}`}
                        className="w-full h-auto block select-none"
                        style={{ minWidth: '580px' }}
                        role="img"
                        aria-label={`Monthly Revenue${showMargins ? ' and Profit' : ''} Trend Chart`}
                    >
                        <defs>
                            <linearGradient id={`bar-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#6366f1" stopOpacity="0.95" />
                                <stop offset="100%" stopColor="#4338ca" stopOpacity="0.78" />
                            </linearGradient>
                            <linearGradient id={`bar-sel-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#4f46e5" stopOpacity="1" />
                                <stop offset="100%" stopColor="#312e81" stopOpacity="0.95" />
                            </linearGradient>
                            <linearGradient id={`bar-dim-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#a5b4fc" stopOpacity="0.45" />
                                <stop offset="100%" stopColor="#6366f1" stopOpacity="0.3" />
                            </linearGradient>
                            <linearGradient id={`area-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
                                <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
                            </linearGradient>
                            <filter id={glowId} x="-20%" y="-20%" width="140%" height="140%">
                                <feGaussianBlur stdDeviation="2.5" result="blur" />
                                <feComposite in="SourceGraphic" in2="blur" operator="over" />
                            </filter>
                        </defs>

                        {/* Horizontal Gridlines & Left/Right Axis Ticks */}
                        {Array.from({ length: yTicks + 1 }).map((_, t) => {
                            const frac = t / yTicks;
                            const y = PAD.top + innerH - frac * innerH;
                            const valLeft =
                                effectiveMode === 'dual'
                                    ? frac * maxRev
                                    : minValUnified + frac * unifiedSpan;
                            const valRight = minProf + frac * profSpan;

                            return (
                                <g key={t}>
                                    <line
                                        x1={PAD.left}
                                        y1={y}
                                        x2={W - PAD.right}
                                        y2={y}
                                        stroke={t === 0 ? '#cbd5e1' : '#e2e8f0'}
                                        strokeDasharray={t === 0 ? undefined : '4 4'}
                                        strokeWidth={t === 0 ? '1.5' : '1'}
                                    />
                                    <text
                                        x={PAD.left - 10}
                                        y={y + 4}
                                        textAnchor="end"
                                        fontSize="10.5"
                                        fontWeight="500"
                                        fill="#64748b"
                                    >
                                        {formatCompactAxisValue(valLeft)}
                                    </text>
                                    {effectiveMode === 'dual' && showProfitLine && (
                                        <text
                                            x={W - PAD.right + 10}
                                            y={y + 4}
                                            textAnchor="start"
                                            fontSize="10.5"
                                            fontWeight="600"
                                            fill={valRight < 0 ? '#f43f5e' : '#059669'}
                                        >
                                            {formatCompactAxisValue(valRight)}
                                        </text>
                                    )}
                                </g>
                            );
                        })}

                        {/* Zero Reference Line when negative profits exist */}
                        {showZeroReference && (
                            <g>
                                <line
                                    x1={PAD.left}
                                    y1={effectiveMode === 'dual' ? zeroProfY : zeroRevY}
                                    x2={W - PAD.right}
                                    y2={effectiveMode === 'dual' ? zeroProfY : zeroRevY}
                                    stroke="#f43f5e"
                                    strokeWidth="1.25"
                                    strokeDasharray="6 3"
                                    opacity="0.7"
                                />
                                <text
                                    x={PAD.left + 6}
                                    y={(effectiveMode === 'dual' ? zeroProfY : zeroRevY) - 4}
                                    fontSize="9.5"
                                    fontWeight="700"
                                    fill="#e11d48"
                                >
                                    ₹0 Break-Even Line
                                </text>
                            </g>
                        )}

                        {/* Profit Area Fill */}
                        {showMargins && showProfitLine && profPts.length > 1 && minProf >= 0 && (
                            <path d={profAreaPath} fill={`url(#area-${gradientId})`} />
                        )}

                        {/* Revenue Bars */}
                        {displayPts.map((pt, i) => {
                            const cx = xCenterOf(i);
                            const yTop = yOfRev(pt.revenue);
                            const barH = Math.max(zeroRevY - yTop, pt.revenue > 0 ? 4 : 0);
                            const barY = zeroRevY - barH;
                            const isHovered = hoveredIdx === i;
                            const isSelected = Boolean(selectedMonthKey && pt.monthKey === selectedMonthKey);
                            const isDimmed = hoveredIdx !== null && hoveredIdx !== i;

                            return (
                                <g key={`rev-${pt.monthKey || pt.month}-${i}`}>
                                    {isHovered && (
                                        <rect
                                            x={cx - colWidth / 2}
                                            y={PAD.top}
                                            width={colWidth}
                                            height={innerH}
                                            fill="#f1f5f9"
                                            opacity="0.55"
                                            rx="6"
                                        />
                                    )}
                                    {pt.revenue > 0 && (
                                        <rect
                                            x={cx - barWidth / 2}
                                            y={barY}
                                            width={barWidth}
                                            height={barH}
                                            rx="6"
                                            ry="6"
                                            fill={
                                                isSelected
                                                    ? `url(#bar-sel-${gradientId})`
                                                    : isDimmed
                                                    ? `url(#bar-dim-${gradientId})`
                                                    : `url(#bar-${gradientId})`
                                            }
                                            stroke={isSelected ? '#312e81' : isHovered ? '#4f46e5' : 'none'}
                                            strokeWidth={isSelected || isHovered ? '2' : '0'}
                                            style={{ transition: 'all 0.2s ease' }}
                                        />
                                    )}
                                    {pt.revenue === 0 && (
                                        <line
                                            x1={cx - barWidth / 3}
                                            y1={zeroRevY}
                                            x2={cx + barWidth / 3}
                                            y2={zeroRevY}
                                            stroke="#cbd5e1"
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                        />
                                    )}
                                    {showMargins && pt.profit < 0 && effectiveMode === 'unified' && (
                                        <rect
                                            x={cx - barWidth / 4}
                                            y={zeroRevY}
                                            width={barWidth / 2}
                                            height={Math.max(yOfProf(pt.profit) - zeroRevY, 4)}
                                            rx="3"
                                            fill="#f43f5e"
                                            opacity="0.8"
                                        />
                                    )}
                                    {pt.revenue > 0 && (isHovered || displayPts.length <= 12) && barH > 22 && (
                                        <text
                                            x={cx}
                                            y={barY - 6}
                                            textAnchor="middle"
                                            fontSize="9.5"
                                            fontWeight="700"
                                            fill={isHovered ? '#312e81' : '#6366f1'}
                                        >
                                            {formatCompactAxisValue(pt.revenue)}
                                        </text>
                                    )}
                                    <text
                                        x={cx}
                                        y={H - PAD.bottom + 20}
                                        textAnchor="middle"
                                        fontSize="11"
                                        fontWeight={isSelected || isHovered ? '800' : '600'}
                                        fill={
                                            isSelected || isHovered
                                                ? '#4f46e5'
                                                : pt.revenue > 0
                                                ? '#334155'
                                                : '#94a3b8'
                                        }
                                    >
                                        {pt.month}
                                    </text>
                                </g>
                            );
                        })}

                        {/* Profit Line */}
                        {showMargins && showProfitLine && profPts.length > 0 && (
                            <g>
                                {profPts.length > 1 && (
                                    <path
                                        d={profPath}
                                        fill="none"
                                        stroke="#10b981"
                                        strokeWidth="3"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        filter={`url(#${glowId})`}
                                    />
                                )}
                                {displayPts.map((pt, i) => {
                                    const p = profPts[i];
                                    const isHovered = hoveredIdx === i;
                                    const isLoss = pt.profit < 0;
                                    if (!isHovered && pt.revenue === 0 && pt.profit === 0) return null;
                                    return (
                                        <g key={`prof-${pt.monthKey || pt.month}-${i}`}>
                                            <circle
                                                cx={p.x}
                                                cy={p.y}
                                                r={isHovered ? 6 : 4}
                                                fill={isLoss ? '#f43f5e' : '#10b981'}
                                                stroke="#ffffff"
                                                strokeWidth="2"
                                                style={{ transition: 'r 0.15s ease' }}
                                            />
                                        </g>
                                    );
                                })}
                            </g>
                        )}

                        {/* Interactive Overlay Columns (hover + keyboard click drilldown) */}
                        {displayPts.map((pt, i) => (
                            <rect
                                key={`hit-${pt.monthKey || pt.month}-${i}`}
                                x={xCenterOf(i) - colWidth / 2}
                                y={PAD.top}
                                width={colWidth}
                                height={innerH + PAD.bottom}
                                fill="transparent"
                                className={onSelectMonth ? 'cursor-pointer' : 'cursor-crosshair'}
                                role={onSelectMonth ? 'button' : undefined}
                                tabIndex={onSelectMonth ? 0 : undefined}
                                aria-label={
                                    onSelectMonth
                                        ? `${pt.month}: Revenue ${formatPrice(pt.revenue)}${
                                              showMargins ? `, Net Profit ${formatSignedPrice(pt.profit)}` : ''
                                          }. Press Enter to inspect month`
                                        : undefined
                                }
                                onMouseEnter={() => setHoveredIdx(i)}
                                onMouseLeave={() => setHoveredIdx(null)}
                                onFocus={() => setHoveredIdx(i)}
                                onBlur={() => setHoveredIdx(null)}
                                onClick={() => onSelectMonth?.(pt)}
                                onKeyDown={e => {
                                    if (onSelectMonth && (e.key === 'Enter' || e.key === ' ')) {
                                        e.preventDefault();
                                        onSelectMonth(pt);
                                    }
                                }}
                            />
                        ))}
                    </svg>

                    {/* Floating Hover Tooltip */}
                    {hoveredIdx !== null && hoveredPt && (
                        <div
                            className="pointer-events-none absolute top-3 z-20 bg-slate-900/95 backdrop-blur-md text-white rounded-xl px-4 py-3 shadow-xl border border-slate-700/80 text-xs min-w-[205px]"
                            style={{
                                left: hoveredIdx < displayPts.length / 2 ? undefined : '16px',
                                right: hoveredIdx < displayPts.length / 2 ? '16px' : undefined,
                            }}
                        >
                            <div className="flex items-center justify-between border-b border-slate-700 pb-1.5 mb-2">
                                <span className="font-bold text-sm text-white">{hoveredPt.month}</span>
                                {showMargins && (
                                    <span
                                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                            hoveredPt.profit < 0
                                                ? 'bg-rose-500/20 text-rose-300'
                                                : hoveredMargin >= 20
                                                ? 'bg-emerald-500/20 text-emerald-300'
                                                : 'bg-amber-500/20 text-amber-300'
                                        }`}
                                    >
                                        {hoveredPt.revenue > 0 ? `${hoveredMargin}% Margin` : 'No Rev'}
                                    </span>
                                )}
                            </div>
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-4">
                                    <span className="flex items-center gap-1.5 text-slate-300">
                                        <span className="w-2 h-2 rounded-sm bg-indigo-400" />
                                        Revenue
                                    </span>
                                    <span className="font-mono font-bold text-white">
                                        {formatPrice(hoveredPt.revenue)}
                                    </span>
                                </div>
                                {showMargins && (
                                    <div className="flex items-center justify-between gap-4">
                                        <span className="flex items-center gap-1.5 text-slate-300">
                                            <span
                                                className={`w-2 h-2 rounded-full ${
                                                    hoveredPt.profit < 0 ? 'bg-rose-400' : 'bg-emerald-400'
                                                }`}
                                            />
                                            Net Profit
                                        </span>
                                        <span
                                            className={`font-mono font-bold ${
                                                hoveredPt.profit < 0 ? 'text-rose-400' : 'text-emerald-400'
                                            }`}
                                        >
                                            {formatSignedPrice(hoveredPt.profit)}
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Quick Insights Summary Ribbon */}
            <div className={`grid grid-cols-2 ${showMargins ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-3`}>
                <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/50 rounded-xl px-3.5 py-2.5">
                    <p className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">
                        12M Total Revenue
                    </p>
                    <p className="text-sm font-black text-indigo-950 dark:text-indigo-100 mt-0.5">
                        {formatPrice(totalRevenue)}
                    </p>
                </div>

                {showMargins && (
                    <div
                        className={`rounded-xl px-3.5 py-2.5 border ${
                            totalProfit < 0
                                ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-100 dark:border-rose-900/50'
                                : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-100 dark:border-emerald-900/50'
                        }`}
                    >
                        <p
                            className={`text-[10px] font-bold uppercase tracking-wider ${
                                totalProfit < 0
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                        >
                            12M Net Profit
                        </p>
                        <p
                            className={`text-sm font-black mt-0.5 ${
                                totalProfit < 0
                                    ? 'text-rose-900 dark:text-rose-100'
                                    : 'text-emerald-950 dark:text-emerald-100'
                            }`}
                        >
                            {formatSignedPrice(totalProfit)}{' '}
                            <span className="text-xs font-semibold opacity-75">({overallMargin}%)</span>
                        </p>
                    </div>
                )}

                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 rounded-xl px-3.5 py-2.5">
                    <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        Peak Revenue Month
                    </p>
                    <p className="text-sm font-black text-slate-800 dark:text-white mt-0.5">
                        {peakRevMonth.month}{' '}
                        <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                            ({formatCompactAxisValue(peakRevMonth.revenue)})
                        </span>
                    </p>
                </div>

                {showMargins && (
                    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 rounded-xl px-3.5 py-2.5">
                        <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                            Highest Profit Month
                        </p>
                        <p className="text-sm font-black text-slate-800 dark:text-white mt-0.5">
                            {peakProfMonth.month}{' '}
                            <span
                                className={`text-xs font-semibold ${
                                    peakProfMonth.profit < 0
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                            >
                                ({formatCompactAxisValue(peakProfMonth.profit)})
                            </span>
                        </p>
                    </div>
                )}
            </div>
        </figure>
    );
};
