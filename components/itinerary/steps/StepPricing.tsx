import React, { useId, useState } from 'react';
import {
    CURRENCY_SYMBOLS, ItineraryItem, resolveTaxMode, ServiceType, useItinerary
} from '../ItineraryContext';
import { CurrencyCode, TaxMode } from '../../../types';
import {
    AlertTriangle, ArrowLeft, Calculator, DollarSign, FileCheck,
    IndianRupee, Percent, Receipt, Settings, Tag, TrendingUp, Users
} from 'lucide-react';
import { toast } from 'sonner';

interface Props {
    onBack?: () => void;
    onDone?: () => void;
}

const CURRENCIES: CurrencyCode[] = ['INR', 'USD', 'AED', 'EUR', 'GBP'];

export const StepPricing: React.FC<Props> = ({ onBack, onDone }) => {
    const {
        items, updateItem, currency, setCurrency, fxRates, setCustomFxRate,
        taxConfig, updateTaxConfig,
        subtotal, totalNetCost, itemMarkupTotal, packageMarkupAmount, discountAmount, preTaxTotal, taxAmount, grandTotal,
        formatCurrency, convertCurrency, tripDetails, updateTripDetails,
        packageMarkupPercent, packageMarkupFlat, setPackageMarkup, applyCategoryMarkup,
    } = useItinerary();

    const [showTaxPanel, setShowTaxPanel] = useState(false);
    const [bulkCatPercent, setBulkCatPercent] = useState<Record<string, string>>({});

    const pkgPctId = useId();
    const pkgFlatId = useId();
    const discountAmtId = useId();
    const discountNoteId = useId();
    const customFxId = useId();

    const activeTaxMode = resolveTaxMode(taxConfig);
    const totalTaxRate =
        (taxConfig.cgstPercent || 0) +
        (taxConfig.sgstPercent || 0) +
        (taxConfig.igstPercent || 0) +
        (taxConfig.tcsPercent || 0);

    const categoryGroups: Record<string, ItineraryItem[]> = items
        .filter(i => i.type !== 'note' && i.type !== 'other')
        .reduce((g, item) => {
            const cat = item.type;
            if (!g[cat]) g[cat] = [];
            g[cat].push(item);
            return g;
        }, {} as Record<string, ItineraryItem[]>);

    const totalGrossRevenue = Math.max(0, subtotal + packageMarkupAmount - discountAmount);
    const absoluteProfit = totalGrossRevenue - totalNetCost;
    const profitMarginPercent = totalGrossRevenue > 0 ? (absoluteProfit / totalGrossRevenue) * 100 : 0;
    const isLowMargin = totalGrossRevenue > 0 && profitMarginPercent < 10;
    const totalPax = Math.max(1, (tripDetails.adults || 2) + (tripDetails.children || 0));

    return (
        <div className="min-h-full flex flex-col">
            {/* Panel Header */}
            <div className="shrink-0 bg-white border-b border-stone-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
                <div>
                    <p className="text-xs font-black text-amber-600 uppercase tracking-widest mb-0.5">
                        Step 4 of 5 · Quote &amp; Margin
                    </p>
                    <h2 className="text-xl font-black text-stone-900 flex items-center gap-2">
                        <Calculator size={20} className="text-emerald-500" />
                        Pricing, Taxes &amp; Margin Control
                    </h2>
                    <p className="text-xs text-stone-400 mt-0.5">
                        Internal supplier costs stay in INR base; switch display currency to preview &amp; export client quotes.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 bg-stone-100 rounded-xl p-1">
                        {CURRENCIES.map(c => (
                            <button
                                key={c}
                                type="button"
                                onClick={() => setCurrency(c)}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                    currency === c
                                        ? 'bg-white text-emerald-600 shadow-sm'
                                        : 'text-stone-500 hover:text-stone-700'
                                }`}
                            >
                                {CURRENCY_SYMBOLS[c]} {c}
                            </button>
                        ))}
                    </div>

                    {currency !== 'INR' && (
                        <div className="flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 rounded-xl px-2.5 py-1.5">
                            <label htmlFor={customFxId} className="text-[10px] font-black uppercase text-emerald-800 whitespace-nowrap">
                                1 {currency} = ₹
                            </label>
                            <input
                                id={customFxId}
                                type="number"
                                min={0.1}
                                step={0.1}
                                value={fxRates[currency] || 1}
                                onChange={e => setCustomFxRate(currency, parseFloat(e.target.value) || fxRates[currency] || 1)}
                                className="w-14 text-right bg-white border border-emerald-300 rounded px-1.5 py-0.5 text-xs font-black text-emerald-900 outline-none"
                            />
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={() => setShowTaxPanel(v => !v)}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-all ${
                            showTaxPanel ? 'bg-amber-500 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                        }`}
                    >
                        <Settings size={14} /> Tax Settings
                    </button>
                </div>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-6">
                <div className="max-w-5xl mx-auto space-y-6">
                    {/* Tax Settings Panel */}
                    {showTaxPanel && (
                        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="font-black text-amber-900 flex items-center gap-2 text-sm">
                                    <Receipt size={16} /> Tax Configuration (GST &amp; TCS)
                                </h3>
                                <span className="text-[11px] font-bold text-amber-800 bg-white/80 px-2.5 py-1 rounded-lg border border-amber-200">
                                    Active Mode: {activeTaxMode === 'total' ? 'GST on Full Package' : activeTaxMode === 'markup' ? 'GST on Margin/Markup Only' : 'Tax Exempt'}
                                </span>
                            </div>

                            {/* 3-mode Tax Mode Radio Pills */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                {[
                                    {
                                        id: 'total' as TaxMode,
                                        title: 'GST on Total Package',
                                        sub: 'Applies % on net + markup after discount',
                                    },
                                    {
                                        id: 'markup' as TaxMode,
                                        title: 'GST on Service Markup Only',
                                        sub: 'Applies % strictly on agency margin (Tour Operator Margin)',
                                    },
                                    {
                                        id: 'none' as TaxMode,
                                        title: 'No Tax / Tax Exempt',
                                        sub: 'Zero tax added to client quote total',
                                    },
                                ].map(mode => (
                                    <button
                                        key={mode.id}
                                        type="button"
                                        onClick={() => updateTaxConfig({ taxMode: mode.id, gstOnTotal: mode.id === 'total' })}
                                        className={`text-left p-3 rounded-xl border transition-all ${
                                            activeTaxMode === mode.id
                                                ? 'bg-white border-amber-500 ring-2 ring-amber-400/30 shadow-xs'
                                                : 'bg-amber-100/40 border-amber-200/70 hover:bg-white'
                                        }`}
                                    >
                                        <p className="text-xs font-black text-amber-950">{mode.title}</p>
                                        <p className="text-[10px] text-amber-800/80 mt-0.5">{mode.sub}</p>
                                    </button>
                                ))}
                            </div>

                            {activeTaxMode !== 'none' && (
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-1">
                                    {[
                                        { key: 'cgstPercent', label: 'CGST %' },
                                        { key: 'sgstPercent', label: 'SGST %' },
                                        { key: 'igstPercent', label: 'IGST %' },
                                        { key: 'tcsPercent', label: 'TCS %' },
                                    ].map(({ key, label }) => {
                                        const inputId = `tax-${key}`;
                                        return (
                                            <div key={key}>
                                                <label htmlFor={inputId} className="text-[10px] font-black text-amber-800 uppercase tracking-wider block">
                                                    {label}
                                                </label>
                                                <input
                                                    id={inputId}
                                                    type="number"
                                                    min={0}
                                                    step={0.1}
                                                    value={(taxConfig as any)[key] ?? 0}
                                                    onChange={e => updateTaxConfig({ [key]: parseFloat(e.target.value) || 0 })}
                                                    className="w-full mt-1 bg-white border border-amber-300 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-amber-400"
                                                />
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Margin & Profit Dashboard */}
                    {items.length > 0 && (
                        <div
                            className={`rounded-2xl border p-5 flex flex-col md:flex-row items-center justify-between gap-6 overflow-hidden relative shadow-sm ${
                                isLowMargin ? 'bg-red-50 border-red-200' : 'bg-gradient-to-r from-stone-900 to-stone-800 border-stone-800'
                            }`}
                        >
                            <div className="flex items-center gap-4 relative z-10 w-full md:w-auto">
                                <div className={`p-3 rounded-xl ${isLowMargin ? 'bg-red-100 text-red-600' : 'bg-stone-800 text-stone-300'}`}>
                                    <TrendingUp size={24} />
                                </div>
                                <div>
                                    <h3 className={`text-sm font-black ${isLowMargin ? 'text-red-900' : 'text-white'}`}>
                                        Profit Margin Dashboard
                                    </h3>
                                    <p className={`text-xs mt-0.5 ${isLowMargin ? 'text-red-700 font-bold' : 'text-stone-400'}`}>
                                        {isLowMargin ? 'Warning: Margin is below 10% threshold' : `Pre-tax profit across ${totalPax} guests`}
                                    </p>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 md:grid-cols-4 w-full md:w-auto gap-px bg-stone-200/20 rounded-xl overflow-hidden relative z-10">
                                <div className={`p-4 ${isLowMargin ? 'bg-red-50' : 'bg-stone-900/50'}`}>
                                    <div className={`text-[10px] font-black uppercase tracking-wider mb-1 ${isLowMargin ? 'text-red-800' : 'text-stone-400'}`}>
                                        Total Net Cost
                                    </div>
                                    <div className={`font-bold tabular-nums ${isLowMargin ? 'text-red-900' : 'text-stone-200'}`}>
                                        {formatCurrency(totalNetCost)}
                                    </div>
                                </div>
                                <div className={`p-4 ${isLowMargin ? 'bg-red-50' : 'bg-stone-900/50'}`}>
                                    <div className={`text-[10px] font-black uppercase tracking-wider mb-1 ${isLowMargin ? 'text-red-800' : 'text-stone-400'}`}>
                                        Pre-Tax Revenue
                                    </div>
                                    <div className={`font-bold tabular-nums ${isLowMargin ? 'text-red-900' : 'text-stone-200'}`}>
                                        {formatCurrency(totalGrossRevenue)}
                                    </div>
                                </div>
                                <div className={`p-4 ${isLowMargin ? 'bg-red-50' : 'bg-stone-900/50'}`}>
                                    <div className={`text-[10px] font-black uppercase tracking-wider mb-1 ${isLowMargin ? 'text-red-800' : 'text-stone-400'}`}>
                                        Est. Profit
                                    </div>
                                    <div className={`font-bold tabular-nums ${isLowMargin ? 'text-red-600' : 'text-emerald-400'}`}>
                                        {absoluteProfit >= 0 ? '+ ' : ''}{formatCurrency(absoluteProfit)}
                                    </div>
                                </div>
                                <div className={`p-4 ${isLowMargin ? 'bg-red-50' : 'bg-stone-900/40'}`}>
                                    <div className={`text-[10px] font-black uppercase tracking-wider mb-1 ${isLowMargin ? 'text-red-800' : 'text-stone-400'}`}>
                                        Margin %
                                    </div>
                                    <div className={`font-black flex items-center gap-1 tabular-nums ${isLowMargin ? 'text-red-600' : 'text-emerald-400'}`}>
                                        {isLowMargin && <AlertTriangle size={14} />}
                                        {profitMarginPercent.toFixed(1)}%
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Per-Category Tables + Bulk Category Markup */}
                    {Object.entries(categoryGroups).map(([catType, catItems]) => {
                        const catLabel = catType.charAt(0).toUpperCase() + catType.slice(1);
                        const bulkVal = bulkCatPercent[catType] ?? '';

                        return (
                            <div key={catType} className="bg-white rounded-2xl border border-stone-200 overflow-hidden shadow-sm">
                                <div className="bg-stone-50 px-5 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="font-black text-stone-700 uppercase text-xs tracking-widest">
                                        {catLabel}s ({catItems.length})
                                    </h3>

                                    <div className="flex items-center gap-1.5">
                                        <span className="text-[10px] font-bold text-stone-500">Apply Bulk Markup:</span>
                                        <input
                                            type="number"
                                            min={0}
                                            step={0.5}
                                            placeholder="%"
                                            aria-label={`Bulk markup percentage for ${catLabel}s`}
                                            value={bulkVal}
                                            onChange={e => setBulkCatPercent(prev => ({ ...prev, [catType]: e.target.value }))}
                                            className="w-16 text-center bg-white border border-stone-300 rounded-lg px-2 py-1 text-xs font-bold outline-none focus:ring-2 focus:ring-amber-400"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const pct = parseFloat(bulkVal);
                                                if (Number.isNaN(pct) || pct < 0) return;
                                                applyCategoryMarkup(catType as ServiceType, pct);
                                                toast.success(`Applied ${pct}% markup to all ${catLabel} items`);
                                            }}
                                            className="px-2.5 py-1 bg-stone-900 hover:bg-black text-white rounded-lg text-[10px] font-black transition-colors"
                                        >
                                            Apply
                                        </button>
                                    </div>
                                </div>

                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm">
                                        <thead className="bg-stone-100/50">
                                            <tr>
                                                <th className="text-left px-5 py-3 font-black text-stone-400 uppercase text-[10px] tracking-wider">Item</th>
                                                <th className="text-center px-4 py-3 font-black text-stone-400 uppercase text-[10px] tracking-wider">Qty</th>
                                                <th className="text-right px-4 py-3 font-black text-stone-400 uppercase text-[10px] tracking-wider">Unit Net (₹)</th>
                                                <th className="text-center px-4 py-3 font-black text-stone-400 uppercase text-[10px] tracking-wider">
                                                    <span className="flex items-center justify-center gap-1"><Percent size={10} /> Markup %</span>
                                                </th>
                                                <th className="text-right px-4 py-3 font-black text-stone-400 uppercase text-[10px] tracking-wider">
                                                    <span className="flex items-center justify-end gap-1"><IndianRupee size={10} /> Extra (₹)</span>
                                                </th>
                                                <th className="text-right px-5 py-3 font-black text-emerald-600 uppercase text-[10px] tracking-wider">
                                                    Sell ({currency})
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-stone-100">
                                            {catItems.map(item => (
                                                <tr key={item.id} className="hover:bg-stone-50 transition-colors">
                                                    <td className="px-5 py-3">
                                                        <div className="font-bold text-stone-800">{item.title}</div>
                                                        <div className="text-[10px] text-stone-400 font-medium">Day {item.day}</div>
                                                    </td>
                                                    <td className="px-4 py-3 text-center">
                                                        <input
                                                            type="number"
                                                            min={1}
                                                            aria-label={`Quantity for ${item.title}`}
                                                            value={item.quantity}
                                                            onChange={e => updateItem(item.id, { quantity: parseInt(e.target.value, 10) || 1 })}
                                                            className="w-14 text-center bg-stone-100 border border-stone-200 rounded-lg px-2 py-1 text-sm font-bold outline-none focus:ring-2 focus:ring-amber-400"
                                                        />
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            aria-label={`Net cost in INR for ${item.title}`}
                                                            value={item.netCost}
                                                            onChange={e => updateItem(item.id, { netCost: parseFloat(e.target.value) || 0 })}
                                                            className="w-28 text-right bg-stone-100 border border-stone-200 rounded-lg px-3 py-1 text-sm font-bold outline-none focus:ring-2 focus:ring-amber-400"
                                                        />
                                                    </td>
                                                    <td className="px-4 py-3 text-center">
                                                        <div className="flex items-center justify-center gap-1">
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                step={0.5}
                                                                aria-label={`Markup percentage for ${item.title}`}
                                                                value={item.baseMarkupPercent}
                                                                onChange={e => updateItem(item.id, { baseMarkupPercent: parseFloat(e.target.value) || 0 })}
                                                                className="w-16 text-center bg-blue-50 border border-blue-200 rounded-lg px-2 py-1 text-sm font-bold text-blue-700 outline-none focus:ring-2 focus:ring-blue-400"
                                                            />
                                                            <span className="text-blue-500 font-black">%</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <div className="flex items-center justify-end gap-1">
                                                            <span className="text-stone-400">₹</span>
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                aria-label={`Flat markup in INR for ${item.title}`}
                                                                value={item.extraMarkupFlat}
                                                                onChange={e => updateItem(item.id, { extraMarkupFlat: parseFloat(e.target.value) || 0 })}
                                                                className="w-20 text-right bg-violet-50 border border-violet-200 rounded-lg px-2 py-1 text-sm font-bold text-violet-700 outline-none focus:ring-2 focus:ring-violet-400"
                                                            />
                                                        </div>
                                                    </td>
                                                    <td className="px-5 py-3 text-right">
                                                        <span className="font-black text-emerald-600 text-base tabular-nums">
                                                            {formatCurrency(item.sellPrice)}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        );
                    })}

                    {items.length === 0 && (
                        <div className="text-center py-16 bg-white rounded-2xl border-2 border-dashed border-stone-300">
                            <DollarSign size={48} className="mx-auto text-stone-300 mb-4" />
                            <h3 className="text-base font-bold text-stone-500">No items to price yet</h3>
                            <p className="text-xs text-stone-400 mt-1">Go back to Day Planner and add Hotels, Activities, or Transports</p>
                        </div>
                    )}

                    {/* Package-Level Markup + Discount / Round-off */}
                    {items.length > 0 && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                            <div className="bg-gradient-to-br from-indigo-50 to-violet-50 rounded-2xl border border-indigo-200 overflow-hidden p-5 space-y-4">
                                <div>
                                    <h3 className="font-black text-indigo-900 flex items-center gap-2 text-sm">
                                        <Percent size={16} /> Package-Level Agency Markup
                                    </h3>
                                    <p className="text-[11px] text-indigo-600 mt-0.5">Added on top of itemized line totals (INR Base)</p>
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label htmlFor={pkgPctId} className="text-[10px] font-black text-indigo-700 uppercase tracking-wider mb-1.5 block">
                                            Markup %
                                        </label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                id={pkgPctId}
                                                type="number"
                                                min={0}
                                                step={0.5}
                                                value={packageMarkupPercent}
                                                onChange={e => setPackageMarkup(parseFloat(e.target.value) || 0, packageMarkupFlat)}
                                                className="w-full bg-white border border-indigo-300 rounded-xl px-3 py-2 text-sm font-bold text-indigo-700 outline-none focus:ring-2 focus:ring-indigo-400"
                                            />
                                            <span className="text-indigo-500 font-black">%</span>
                                        </div>
                                    </div>
                                    <div>
                                        <label htmlFor={pkgFlatId} className="text-[10px] font-black text-violet-700 uppercase tracking-wider mb-1.5 block">
                                            Flat Fee (₹ INR)
                                        </label>
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-violet-500 font-bold">₹</span>
                                            <input
                                                id={pkgFlatId}
                                                type="number"
                                                min={0}
                                                value={packageMarkupFlat}
                                                onChange={e => setPackageMarkup(packageMarkupPercent, parseFloat(e.target.value) || 0)}
                                                className="w-full bg-white border border-violet-300 rounded-xl px-3 py-2 text-sm font-bold text-violet-700 outline-none focus:ring-2 focus:ring-violet-400"
                                            />
                                        </div>
                                    </div>
                                </div>
                                <div className="pt-2 border-t border-indigo-200/70 flex items-center justify-between text-xs font-bold">
                                    <span className="text-indigo-700">Markup Contribution</span>
                                    <span className="text-indigo-900 font-black tabular-nums">+ {formatCurrency(packageMarkupAmount)}</span>
                                </div>
                            </div>

                            {/* Discount / Round-off & Quote Showcase Mode */}
                            <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden p-5 space-y-4">
                                <div>
                                    <h3 className="font-black text-stone-900 flex items-center gap-2 text-sm">
                                        <Tag size={16} className="text-amber-500" /> Discount / Round-Off &amp; Proposal View
                                    </h3>
                                    <p className="text-[11px] text-stone-400 mt-0.5">Deducted before tax calculation (INR Base)</p>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label htmlFor={discountAmtId} className="text-[10px] font-black text-stone-500 uppercase tracking-wider mb-1.5 block">
                                            Flat Discount (₹ INR)
                                        </label>
                                        <input
                                            id={discountAmtId}
                                            type="number"
                                            min={0}
                                            value={tripDetails.discountAmount || 0}
                                            onChange={e => updateTripDetails({ discountAmount: Math.max(0, parseFloat(e.target.value) || 0) })}
                                            className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-sm font-bold text-rose-600 outline-none focus:ring-2 focus:ring-amber-400"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor={discountNoteId} className="text-[10px] font-black text-stone-500 uppercase tracking-wider mb-1.5 block">
                                            Discount Label
                                        </label>
                                        <input
                                            id={discountNoteId}
                                            type="text"
                                            value={tripDetails.discountNote || ''}
                                            onChange={e => updateTripDetails({ discountNote: e.target.value })}
                                            placeholder="e.g. Early Bird Offer"
                                            className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-xs font-semibold text-stone-800 outline-none focus:ring-2 focus:ring-amber-400"
                                        />
                                    </div>
                                </div>

                                <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2 text-xs">
                                    <span className="font-bold text-stone-600 flex items-center gap-1.5">
                                        <Users size={13} className="text-amber-500" /> Per-Person Equivalent ({totalPax} Pax):
                                    </span>
                                    <span className="font-black text-stone-900 tabular-nums">
                                        {formatCurrency(Math.round(convertCurrency(grandTotal) === grandTotal ? grandTotal / totalPax : grandTotal / totalPax))} / person
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Grand Total + Nav */}
                    {items.length > 0 && (
                        <div className="bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200 rounded-2xl p-6">
                            <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
                                <div className="space-y-2 w-full md:w-auto min-w-[280px]">
                                    <div className="flex justify-between gap-12 text-sm">
                                        <span className="text-stone-600">Item Subtotal</span>
                                        <span className="font-bold text-stone-800 tabular-nums">{formatCurrency(subtotal)}</span>
                                    </div>
                                    {packageMarkupAmount > 0 && (
                                        <div className="flex justify-between gap-12 text-sm">
                                            <span className="text-indigo-600">Package Markup</span>
                                            <span className="font-bold text-indigo-600 tabular-nums">+ {formatCurrency(packageMarkupAmount)}</span>
                                        </div>
                                    )}
                                    {discountAmount > 0 && (
                                        <div className="flex justify-between gap-12 text-sm">
                                            <span className="text-rose-600">
                                                Discount {tripDetails.discountNote ? `(${tripDetails.discountNote})` : ''}
                                            </span>
                                            <span className="font-bold text-rose-600 tabular-nums">- {formatCurrency(discountAmount)}</span>
                                        </div>
                                    )}
                                    {activeTaxMode !== 'none' && taxAmount > 0 && (
                                        <div className="flex justify-between gap-12 text-sm">
                                            <span className="text-stone-600">
                                                Tax ({totalTaxRate.toFixed(1)}% · {activeTaxMode === 'markup' ? 'On Markup' : 'On Package'})
                                            </span>
                                            <span className="font-bold text-amber-700 tabular-nums">{formatCurrency(taxAmount)}</span>
                                        </div>
                                    )}
                                    {activeTaxMode === 'markup' && itemMarkupTotal + packageMarkupAmount > 0 && (
                                        <p className="text-[10px] text-stone-500">
                                            Taxable Margin Base: {formatCurrency(Math.max(0, itemMarkupTotal + packageMarkupAmount - discountAmount))}
                                        </p>
                                    )}
                                    <div className="h-px bg-emerald-200 my-2" />
                                    <div className="flex justify-between gap-12">
                                        <span className="font-black text-emerald-800 text-lg">
                                            Grand Total ({currency})
                                        </span>
                                        <span className="font-black text-2xl text-emerald-700 tabular-nums">
                                            {formatCurrency(grandTotal)}
                                        </span>
                                    </div>
                                    {currency !== 'INR' && (
                                        <p className="text-[11px] font-semibold text-stone-500 text-right">
                                            INR Equivalent: ₹{Math.round(preTaxTotal + taxAmount).toLocaleString('en-IN')}
                                        </p>
                                    )}
                                </div>

                                <div className="flex gap-3 w-full md:w-auto">
                                    {onBack && (
                                        <button
                                            type="button"
                                            onClick={onBack}
                                            className="flex items-center justify-center gap-2 px-5 py-3 rounded-xl border-2 border-stone-300 text-stone-600 font-bold hover:border-stone-400 transition-all text-sm"
                                        >
                                            <ArrowLeft size={16} /> Back
                                        </button>
                                    )}
                                    {onDone && (
                                        <button
                                            type="button"
                                            onClick={onDone}
                                            className="flex-1 md:flex-none flex items-center justify-center gap-2 px-8 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black shadow-lg shadow-emerald-500/30 transition-all active:scale-95 text-sm"
                                        >
                                            <FileCheck size={16} /> Finalize &amp; Review
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
