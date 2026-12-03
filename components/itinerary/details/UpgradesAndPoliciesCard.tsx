import React, { useId, useMemo } from 'react';
import {
    CreditCard,
    Plus,
    ShieldAlert,
    Sparkles,
    Trash2,
} from 'lucide-react';
import {
    CancellationPolicyTier,
    CancellationTone,
    ItineraryAddonItem,
    MasterLocation,
    PaymentScheduleStep,
} from '../../../types';
import { useItinerary } from '../ItineraryContext';
import {
    CANCELLATION_POLICY_PRESETS,
    classifyRegionalCircuit,
    DEFAULT_CANCELLATION_TIERS,
    DEFAULT_PAYMENT_SCHEDULE,
    formatAddonRateDisplay,
    getSuggestedUpgradesForCircuit,
    PAYMENT_SCHEDULE_PRESETS,
} from '../../../utils/itineraryPdfShared';

const UNIT_OPTIONS: Array<{ value: string; label: string }> = [
    { value: 'Person', label: '/ Person' },
    { value: 'Family', label: '/ Family' },
    { value: 'Group', label: '/ Group' },
    { value: 'Day', label: '/ Day' },
    { value: 'Boat', label: '/ Boat' },
    { value: 'Couple', label: '/ Couple' },
    { value: 'Session', label: '/ Session' },
    { value: '', label: 'Flat Rate' },
    { value: '__ON_REQUEST__', label: 'On Request' },
];

const TONE_OPTIONS: Array<{
    value: CancellationTone;
    label: string;
    barCls: string;
    cardCls: string;
    dotCls: string;
}> = [
    {
        value: 'emerald',
        label: 'Safe (Green)',
        barCls: 'bg-emerald-600',
        cardCls: 'border-emerald-200/80 bg-emerald-50/30',
        dotCls: 'bg-emerald-600',
    },
    {
        value: 'ocean',
        label: 'Moderate (Blue)',
        barCls: 'bg-sky-700',
        cardCls: 'border-sky-200/80 bg-sky-50/30',
        dotCls: 'bg-sky-700',
    },
    {
        value: 'amber',
        label: 'Caution (Orange)',
        barCls: 'bg-amber-600',
        cardCls: 'border-amber-200/80 bg-amber-50/30',
        dotCls: 'bg-amber-600',
    },
    {
        value: 'rose',
        label: 'Strict (Crimson)',
        barCls: 'bg-rose-700',
        cardCls: 'border-rose-200/80 bg-rose-50/30',
        dotCls: 'bg-rose-700',
    },
];

interface Props {
    masterLocations: MasterLocation[];
}

export const UpgradesAndPoliciesCard: React.FC<Props> = ({ masterLocations }) => {
    const { tripDetails, updateTripDetails, currency } = useItinerary();
    const baseId = useId();

    const showOptionalUpgrades = tripDetails.includeOptionalUpgrades !== false;
    const addons: ItineraryAddonItem[] = Array.isArray(tripDetails.addons) ? tripDetails.addons : [];
    const paymentSchedule: PaymentScheduleStep[] =
        Array.isArray(tripDetails.paymentSchedule) && tripDetails.paymentSchedule.length > 0
            ? tripDetails.paymentSchedule
            : DEFAULT_PAYMENT_SCHEDULE;
    const cancellationTiers: CancellationPolicyTier[] =
        Array.isArray(tripDetails.cancellationTiers) && tripDetails.cancellationTiers.length > 0
            ? tripDetails.cancellationTiers
            : DEFAULT_CANCELLATION_TIERS;

    const currencyPrefix = currency === 'INR' ? 'Rs.' : currency;

    const destinationNames = useMemo(() => {
        if (tripDetails.destinations && tripDetails.destinations.length > 0) {
            return tripDetails.destinations
                .map(d => masterLocations?.find(l => String(l.id) === String(d.locationId))?.name || d.locationId)
                .filter(Boolean);
        }
        if (tripDetails.destination) {
            const match = masterLocations?.find(l => String(l.id) === String(tripDetails.destination));
            return [match?.name || tripDetails.destination].filter(Boolean);
        }
        return [];
    }, [tripDetails.destinations, tripDetails.destination, masterLocations]);

    const handleLoadSuggestedUpgrades = () => {
        const searchText = `${tripDetails.title || ''} ${destinationNames.join(' ')} ${tripDetails.destination || ''}`.toLowerCase();
        const classification = classifyRegionalCircuit(searchText, destinationNames, tripDetails.title || '');
        const suggested = getSuggestedUpgradesForCircuit(classification, searchText).map((item, idx) => ({
            ...item,
            id: `upg-${Date.now()}-${idx}`,
        }));
        updateTripDetails({
            includeOptionalUpgrades: true,
            addons: suggested,
        });
    };

    const handleAddAddon = () => {
        updateTripDetails({
            includeOptionalUpgrades: true,
            addons: [
                ...addons,
                {
                    id: `upg-${Date.now()}-${addons.length}`,
                    label: '',
                    price: 0,
                    unit: 'Person',
                },
            ],
        });
    };

    const handleUpdateAddon = (index: number, patch: Partial<ItineraryAddonItem>) => {
        const next = addons.map((item, i) => (i === index ? { ...item, ...patch } : item));
        updateTripDetails({ addons: next });
    };

    const handleRemoveAddon = (index: number) => {
        updateTripDetails({ addons: addons.filter((_, i) => i !== index) });
    };

    const handleAddPaymentStep = () => {
        if (paymentSchedule.length >= 4) return;
        const nextNum = paymentSchedule.length + 1;
        updateTripDetails({
            paymentSchedule: [
                ...paymentSchedule,
                {
                    id: `pay-${Date.now()}-${nextNum}`,
                    title: `${nextNum}. Milestone Payment`,
                    description: 'Due prior to service confirmation.',
                },
            ],
        });
    };

    const handleUpdatePaymentStep = (index: number, patch: Partial<PaymentScheduleStep>) => {
        const next = paymentSchedule.map((step, i) => (i === index ? { ...step, ...patch } : step));
        updateTripDetails({ paymentSchedule: next });
    };

    const handleRemovePaymentStep = (index: number) => {
        if (paymentSchedule.length <= 1) return;
        updateTripDetails({ paymentSchedule: paymentSchedule.filter((_, i) => i !== index) });
    };

    const handleAddCancellationTier = () => {
        if (cancellationTiers.length >= 4) return;
        const defaultTones: CancellationTone[] = ['emerald', 'ocean', 'amber', 'rose'];
        const nextIdx = cancellationTiers.length;
        updateTripDetails({
            cancellationTiers: [
                ...cancellationTiers,
                {
                    id: `can-${Date.now()}-${nextIdx}`,
                    windowLabel: 'Custom Window',
                    feeLabel: '25% Cancellation',
                    subLabel: 'Of package value',
                    tone: defaultTones[Math.min(nextIdx, defaultTones.length - 1)],
                },
            ],
        });
    };

    const handleUpdateCancellationTier = (index: number, patch: Partial<CancellationPolicyTier>) => {
        const next = cancellationTiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier));
        updateTripDetails({ cancellationTiers: next });
    };

    const handleRemoveCancellationTier = (index: number) => {
        if (cancellationTiers.length <= 1) return;
        updateTripDetails({ cancellationTiers: cancellationTiers.filter((_, i) => i !== index) });
    };

    return (
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3.5">
                <div className="flex items-center gap-2.5">
                    <div className="size-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200/60">
                        <CreditCard size={17} />
                    </div>
                    <div>
                        <h3 className="text-sm font-black text-stone-900">
                            Optional Upgrades, Payment Schedule &amp; Cancellation Boxes
                        </h3>
                        <p className="text-[11px] text-stone-400">
                            Customize the commercial add-on table, payment split cards, and cancellation tiers shown in your PDF quotes.
                        </p>
                    </div>
                </div>
            </div>

            {/* ── 1. Signature Experience Add-ons / Optional Upgrades ───────── */}
            <fieldset className="space-y-3 border border-stone-200/90 rounded-2xl p-4 bg-stone-50/40">
                <legend className="px-2 text-xs font-black uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
                    <Sparkles size={13} className="text-amber-500" />
                    Signature Experience Add-ons (Optional Upgrades)
                </legend>

                <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                        htmlFor={`${baseId}-show-upgrades`}
                        className="inline-flex items-center gap-2 text-xs font-bold text-stone-700 cursor-pointer select-none"
                    >
                        <input
                            id={`${baseId}-show-upgrades`}
                            type="checkbox"
                            checked={showOptionalUpgrades}
                            onChange={e => updateTripDetails({ includeOptionalUpgrades: e.target.checked })}
                            className="size-4 rounded accent-amber-600 cursor-pointer"
                        />
                        Show Upgrades Table in PDF
                    </label>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={handleLoadSuggestedUpgrades}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-black transition-all"
                        >
                            <Sparkles size={12} />
                            Load Suggested Upgrades
                        </button>
                        <button
                            type="button"
                            onClick={handleAddAddon}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-900 hover:bg-black text-white text-[11px] font-black transition-all"
                        >
                            <Plus size={12} />
                            Add Upgrade
                        </button>
                    </div>
                </div>

                {showOptionalUpgrades && addons.length === 0 && (
                    <p className="text-[11px] text-amber-900 bg-amber-50/80 border border-amber-200/80 rounded-xl px-3 py-2 font-medium">
                        Auto-generating suggested regional add-ons for{' '}
                        <strong>{destinationNames.length > 0 ? destinationNames.join(' · ') : 'this route'}</strong> in the PDF.
                        Click <strong>Load Suggested Upgrades</strong> to edit them directly, or click <strong>Add Upgrade</strong>.
                    </p>
                )}

                {!showOptionalUpgrades && (
                    <p className="text-[11px] text-stone-500 bg-stone-100 border border-stone-200 rounded-xl px-3 py-2 font-medium">
                        Optional upgrades table is hidden in exported PDFs for this itinerary.
                    </p>
                )}

                {showOptionalUpgrades && addons.length > 0 && (
                    <div className="space-y-2.5">
                        {addons.map((addon, idx) => {
                            const isOnRequest = Boolean(addon.rateText && addon.rateText.toLowerCase().includes('request'));
                            const unitSelectValue = isOnRequest ? '__ON_REQUEST__' : (addon.unit ?? 'Person');
                            const labelId = `${baseId}-addon-lbl-${idx}`;
                            const priceId = `${baseId}-addon-prc-${idx}`;
                            const unitId = `${baseId}-addon-unit-${idx}`;

                            return (
                                <div
                                    key={addon.id || idx}
                                    className="bg-white border border-stone-200 rounded-xl p-3 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
                                >
                                    <div className="md:col-span-6 space-y-1">
                                        <label htmlFor={labelId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                            Experience / Upgrade Name *
                                        </label>
                                        <input
                                            id={labelId}
                                            type="text"
                                            value={addon.label}
                                            onChange={e => handleUpdateAddon(idx, { label: e.target.value })}
                                            placeholder="e.g. Kashi Vishwanath Sugam Darshan Pass"
                                            className="w-full bg-stone-50 border border-stone-200 rounded-lg px-3 py-2 text-xs font-bold text-stone-900 focus:bg-white focus:ring-2 focus:ring-amber-400 outline-none"
                                        />
                                    </div>

                                    <div className="md:col-span-2 space-y-1">
                                        <label htmlFor={priceId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                            Rate ({currencyPrefix})
                                        </label>
                                        <input
                                            id={priceId}
                                            type="text"
                                            inputMode="decimal"
                                            disabled={isOnRequest}
                                            value={isOnRequest ? '' : (addon.price > 0 ? String(addon.price) : '')}
                                            onChange={e => {
                                                const numeric = Number(e.target.value.replace(/[^0-9.]/g, ''));
                                                handleUpdateAddon(idx, {
                                                    price: Number.isFinite(numeric) ? numeric : 0,
                                                    rateText: undefined,
                                                });
                                            }}
                                            placeholder={isOnRequest ? 'On Request' : '850'}
                                            className="w-full bg-stone-50 border border-stone-200 rounded-lg px-3 py-2 text-xs font-bold text-stone-900 tabular-nums focus:bg-white focus:ring-2 focus:ring-amber-400 outline-none disabled:opacity-50"
                                        />
                                    </div>

                                    <div className="md:col-span-3 space-y-1">
                                        <label htmlFor={unitId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                            Pricing Unit
                                        </label>
                                        <select
                                            id={unitId}
                                            value={unitSelectValue}
                                            onChange={e => {
                                                const nextVal = e.target.value;
                                                if (nextVal === '__ON_REQUEST__') {
                                                    handleUpdateAddon(idx, { price: 0, unit: '', rateText: 'On Request' });
                                                } else {
                                                    handleUpdateAddon(idx, { unit: nextVal, rateText: undefined });
                                                }
                                            }}
                                            className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-2 text-xs font-bold text-stone-900 focus:bg-white focus:ring-2 focus:ring-amber-400 outline-none"
                                        >
                                            {UNIT_OPTIONS.map(opt => (
                                                <option key={opt.label} value={opt.value}>{opt.label}</option>
                                            ))}
                                        </select>
                                    </div>

                                    <div className="md:col-span-1 flex items-center justify-between md:justify-end gap-2">
                                        <span className="md:hidden text-[11px] font-bold text-amber-800">
                                            {formatAddonRateDisplay(addon, currencyPrefix)}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label={`Remove upgrade ${idx + 1}${addon.label ? `: ${addon.label}` : ''}`}
                                            onClick={() => handleRemoveAddon(idx)}
                                            className="p-2 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </fieldset>

            {/* ── 2. Payment Schedule Milestones ────────────────────────────── */}
            <fieldset className="space-y-3 border border-stone-200/90 rounded-2xl p-4 bg-stone-50/40">
                <legend className="px-2 text-xs font-black uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
                    <CreditCard size={13} className="text-indigo-500" />
                    Payment Schedule Boxes ({paymentSchedule.length})
                </legend>

                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 mr-1">
                            Presets:
                        </span>
                        {PAYMENT_SCHEDULE_PRESETS.map(preset => (
                            <button
                                key={preset.id}
                                type="button"
                                onClick={() => updateTripDetails({
                                    paymentSchedule: preset.steps.map(s => ({ ...s, id: `${s.id}-${Date.now()}` })),
                                })}
                                className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 border border-stone-200 hover:border-amber-300 text-[11px] font-bold text-stone-700 transition-all"
                            >
                                {preset.label}
                            </button>
                        ))}
                    </div>

                    {paymentSchedule.length < 4 && (
                        <button
                            type="button"
                            onClick={handleAddPaymentStep}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-900 hover:bg-black text-white text-[11px] font-black transition-all"
                        >
                            <Plus size={12} />
                            Add Payment Box
                        </button>
                    )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {paymentSchedule.map((step, idx) => {
                        const titleId = `${baseId}-pay-title-${idx}`;
                        const descId = `${baseId}-pay-desc-${idx}`;
                        return (
                            <div
                                key={step.id || idx}
                                className="bg-white border border-amber-200/70 rounded-xl p-3.5 space-y-2.5 shadow-2xs"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-black uppercase">
                                        Box {idx + 1}
                                    </span>
                                    {paymentSchedule.length > 1 && (
                                        <button
                                            type="button"
                                            aria-label={`Remove payment schedule box ${idx + 1}`}
                                            onClick={() => handleRemovePaymentStep(idx)}
                                            className="p-1 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    )}
                                </div>

                                <div className="space-y-1">
                                    <label htmlFor={titleId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                        Stage Heading *
                                    </label>
                                    <input
                                        id={titleId}
                                        type="text"
                                        value={step.title}
                                        onChange={e => handleUpdatePaymentStep(idx, { title: e.target.value })}
                                        placeholder="e.g. 1. Advance Booking Token (25%)"
                                        className="w-full bg-stone-50 border border-stone-200 rounded-lg px-3 py-1.5 text-xs font-bold text-stone-900 focus:bg-white focus:ring-2 focus:ring-amber-400 outline-none"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label htmlFor={descId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                        Milestone Details
                                    </label>
                                    <textarea
                                        id={descId}
                                        rows={2}
                                        value={step.description}
                                        onChange={e => handleUpdatePaymentStep(idx, { description: e.target.value })}
                                        placeholder="e.g. Confirms hotel allocations & dedicated private vehicle immediately."
                                        className="w-full bg-stone-50 border border-stone-200 rounded-lg px-3 py-1.5 text-xs font-medium text-stone-700 focus:bg-white focus:ring-2 focus:ring-amber-400 outline-none resize-y"
                                    />
                                </div>
                            </div>
                        );
                    })}
                </div>
            </fieldset>

            {/* ── 3. Cancellation Terms Cards ───────────────────────────────── */}
            <fieldset className="space-y-3 border border-stone-200/90 rounded-2xl p-4 bg-stone-50/40">
                <legend className="px-2 text-xs font-black uppercase tracking-wider text-stone-700 flex items-center gap-1.5">
                    <ShieldAlert size={13} className="text-rose-500" />
                    Cancellation Policy Boxes ({cancellationTiers.length})
                </legend>

                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-stone-400 mr-1">
                            Presets:
                        </span>
                        {CANCELLATION_POLICY_PRESETS.map(preset => (
                            <button
                                key={preset.id}
                                type="button"
                                onClick={() => updateTripDetails({
                                    cancellationTiers: preset.tiers.map(t => ({ ...t, id: `${t.id}-${Date.now()}` })),
                                })}
                                className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-stone-200 hover:border-rose-300 text-[11px] font-bold text-stone-700 transition-all"
                            >
                                {preset.label}
                            </button>
                        ))}
                    </div>

                    {cancellationTiers.length < 4 && (
                        <button
                            type="button"
                            onClick={handleAddCancellationTier}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-900 hover:bg-black text-white text-[11px] font-black transition-all"
                        >
                            <Plus size={12} />
                            Add Cancellation Box
                        </button>
                    )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                    {cancellationTiers.map((tier, idx) => {
                        const toneCfg = TONE_OPTIONS.find(t => t.value === tier.tone) || TONE_OPTIONS[0];
                        const winId = `${baseId}-can-win-${idx}`;
                        const feeId = `${baseId}-can-fee-${idx}`;
                        const subId = `${baseId}-can-sub-${idx}`;
                        const toneId = `${baseId}-can-tone-${idx}`;

                        return (
                            <div
                                key={tier.id || idx}
                                className={`rounded-xl border overflow-hidden flex flex-col ${toneCfg.cardCls} shadow-2xs`}
                            >
                                <div className={`h-1.5 w-full ${toneCfg.barCls}`} />
                                <div className="p-3 space-y-2 flex-1">
                                    <div className="flex items-center justify-between gap-1">
                                        <label htmlFor={toneId} className="sr-only">
                                            Color accent for cancellation tier {idx + 1}
                                        </label>
                                        <select
                                            id={toneId}
                                            value={tier.tone}
                                            onChange={e => handleUpdateCancellationTier(idx, { tone: e.target.value as CancellationTone })}
                                            className="bg-white border border-stone-200 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-stone-700 outline-none focus:ring-2 focus:ring-amber-400"
                                        >
                                            {TONE_OPTIONS.map(t => (
                                                <option key={t.value} value={t.value}>{t.label}</option>
                                            ))}
                                        </select>

                                        {cancellationTiers.length > 1 && (
                                            <button
                                                type="button"
                                                aria-label={`Remove cancellation box ${idx + 1}`}
                                                onClick={() => handleRemoveCancellationTier(idx)}
                                                className="p-1 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                            >
                                                <Trash2 size={12} />
                                            </button>
                                        )}
                                    </div>

                                    <div className="space-y-0.5">
                                        <label htmlFor={winId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                            Days Window
                                        </label>
                                        <input
                                            id={winId}
                                            type="text"
                                            value={tier.windowLabel}
                                            onChange={e => handleUpdateCancellationTier(idx, { windowLabel: e.target.value })}
                                            placeholder="30+ Days Before"
                                            className="w-full bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-stone-800 outline-none focus:ring-2 focus:ring-amber-400"
                                        />
                                    </div>

                                    <div className="space-y-0.5">
                                        <label htmlFor={feeId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                            Fee / Charge
                                        </label>
                                        <input
                                            id={feeId}
                                            type="text"
                                            value={tier.feeLabel}
                                            onChange={e => handleUpdateCancellationTier(idx, { feeLabel: e.target.value })}
                                            placeholder="10% Fee"
                                            className="w-full bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs font-black text-stone-900 outline-none focus:ring-2 focus:ring-amber-400"
                                        />
                                    </div>

                                    <div className="space-y-0.5">
                                        <label htmlFor={subId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                                            Sub-Note
                                        </label>
                                        <input
                                            id={subId}
                                            type="text"
                                            value={tier.subLabel}
                                            onChange={e => handleUpdateCancellationTier(idx, { subLabel: e.target.value })}
                                            placeholder="Standard fee"
                                            className="w-full bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-stone-600 outline-none focus:ring-2 focus:ring-amber-400"
                                        />
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </fieldset>
        </div>
    );
};
