import React, { useState } from 'react';
import {
    Check,
    CheckCircle2,
    Clock,
    Copy,
    Edit3,
    FileText,
    Info,
    MessageCircle,
    Printer,
    Share2,
    Sparkles,
    Tag,
    Users,
} from 'lucide-react';
import { COMPANY_WHATSAPP } from '../../src/lib/constants';
import { copyToClipboard } from '../../utils/clipboard';
import { toast } from 'sonner';
import {
    buildTripWhatsappSummary,
    formatCouponBenefit,
    type PassengerItem,
} from './tripFormConfig';

interface TripConfirmationViewProps {
    token: string;
    fullNameGreeting: string;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    destination: string;
    startDate: string;
    endDate: string;
    tripDuration: { nights: number; days: number } | null;
    paxAdult: number;
    paxChild: number;
    paxInfant: number;
    roomsCount: number;
    roomTypePreference: string;
    pickupDropLocation: string;
    hotelPreference: string;
    vehiclePreference: string;
    mealPlanPreference: string;
    foodPreference: string;
    sightseeingPace: string;
    transportationMode: string;
    flightTrainDetails: string;
    travelBudget: string;
    tripOccasion: string;
    specialRequirements: string;
    additionalNotes: string;
    passengers: PassengerItem[];
    appliedCoupon: any | null;
    serverStatus: string;
    submittedAt: string | null;
    lastEditedAt: string | null;
    editCount: number;
    lastEditSummary: string | null;
    justUpdated: boolean;
    onEnterEditMode: (targetStep?: number) => void;
}

export const TripConfirmationView: React.FC<TripConfirmationViewProps> = ({
    token,
    fullNameGreeting,
    customerName,
    customerPhone,
    customerEmail,
    destination,
    startDate,
    endDate,
    tripDuration,
    paxAdult,
    paxChild,
    paxInfant,
    roomsCount,
    roomTypePreference,
    pickupDropLocation,
    hotelPreference,
    vehiclePreference,
    mealPlanPreference,
    foodPreference,
    sightseeingPace,
    transportationMode,
    flightTrainDetails,
    travelBudget,
    tripOccasion,
    specialRequirements,
    additionalNotes,
    passengers,
    appliedCoupon,
    serverStatus,
    submittedAt,
    lastEditedAt,
    editCount,
    lastEditSummary,
    justUpdated,
    onEnterEditMode,
}) => {
    const [copiedLink, setCopiedLink] = useState(false);
    const activePassengers = passengers.filter(p => p.name.trim() !== '');
    const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}/trip-details/${token}` : '';

    const handleCopySameLink = async () => {
        if (!shareUrl) return;
        const ok = await copyToClipboard(shareUrl);
        if (ok) {
            setCopiedLink(true);
            toast.success('Trip form link copied! Anyone with this link can view or edit.');
            setTimeout(() => setCopiedLink(false), 2500);
        } else {
            toast.info('Copy this page link from your browser address bar.');
        }
    };

    const familyShareHref = `https://wa.me/?text=${encodeURIComponent(
        buildTripWhatsappSummary({
            customerName: fullNameGreeting,
            destination,
            startDate,
            endDate,
            paxAdult,
            paxChild,
            paxInfant,
            roomsCount,
            roomTypePreference,
            hotelPreference,
            vehiclePreference,
            mealPlanPreference,
            foodPreference,
            tripOccasion,
            shareUrl,
        })
    )}`;

    const conciergeHref = `https://wa.me/${COMPANY_WHATSAPP}?text=${encodeURIComponent(
        `Hello Shrawello Travel Hub, I ${justUpdated ? 'updated' : 'submitted'} my trip details for "${destination || 'my upcoming tour'}". My name is ${customerName}. Looking forward to my customized itinerary!`
    )}`;

    const formatDisplayDate = (iso: string) => {
        if (!iso) return '';
        const parts = iso.split('-').map(Number);
        if (parts.length !== 3 || parts.some(Number.isNaN)) return iso;
        return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
        });
    };

    return (
        <div className="trip-form-shell bg-gradient-to-b from-emerald-50/40 via-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900 py-6 sm:py-10 px-3 sm:px-6 font-sans">
            <main
                id="print-section"
                className="max-w-3xl mx-auto bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-8 text-center animate-in fade-in zoom-in-95 duration-300"
            >
                <div className="w-16 h-16 sm:w-20 sm:h-20 bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4 shadow-inner">
                    <CheckCircle2 size={40} className="stroke-[2.5]" aria-hidden="true" />
                </div>

                <div className="flex items-center justify-center gap-2 flex-wrap mb-2">
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-xs font-black uppercase tracking-wider">
                        {justUpdated ? 'Changes Saved!' : 'Submission Confirmed'}
                    </span>
                    {editCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-bold">
                            Updated {editCount} {editCount === 1 ? 'time' : 'times'}
                        </span>
                    )}
                </div>

                <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mb-2">
                    {justUpdated ? 'Your Updated Trip Details Are Saved!' : 'Trip Details Received Successfully!'}
                </h1>

                <p className="text-slate-600 dark:text-slate-300 text-sm sm:text-base leading-relaxed max-w-xl mx-auto mb-5">
                    Thank you, <strong className="text-slate-900 dark:text-white">{fullNameGreeting}</strong>! Our travel planning experts at <strong>Shrawello Travel Hub</strong> have your latest requirements. Spotted a mistake or want to change dates/guests? You can edit anytime using this exact same link.
                </p>

                {/* Primary Edit CTA + Reviewed Info Banner */}
                <div className="trip-print-hide mb-6 space-y-3">
                    {serverStatus === 'Reviewed' && (
                        <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 text-left flex items-start gap-2.5 text-xs text-blue-900 dark:text-blue-200">
                            <Info size={16} className="text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                                <strong>Our team already started reviewing your plan.</strong> If you update anything now, your planner will be notified immediately!
                            </span>
                        </div>
                    )}

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                        <button
                            type="button"
                            onClick={() => onEnterEditMode(1)}
                            className="trip-tap-target inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-sm shadow-md transition-all cursor-pointer"
                        >
                            <Edit3 size={17} aria-hidden="true" />
                            <span>Edit / Update Trip Details</span>
                        </button>

                        <a
                            href={conciergeHref}
                            target="_blank"
                            rel="noreferrer"
                            className="trip-tap-target inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md transition-all"
                        >
                            <MessageCircle size={17} aria-hidden="true" />
                            <span>Chat on WhatsApp</span>
                        </a>
                    </div>
                </div>

                {/* Timestamps & Last Edit Info */}
                {(submittedAt || lastEditedAt) && (
                    <div className="mb-5 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                        {submittedAt && (
                            <span>
                                First submitted: {new Date(submittedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </span>
                        )}
                        {lastEditedAt && (
                            <span className="font-semibold text-blue-700 dark:text-blue-300">
                                Last updated: {new Date(lastEditedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </span>
                        )}
                    </div>
                )}

                {lastEditSummary && (
                    <div className="mb-6 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-left text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-black uppercase tracking-wider text-[10px] text-slate-400 block mb-0.5">
                            Latest Update Summary
                        </span>
                        <span className="font-semibold">{lastEditSummary}</span>
                    </div>
                )}

                {/* Complete Editable Trip Snapshot */}
                <div className="trip-card-container bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4 sm:p-6 text-left border border-slate-200/80 dark:border-slate-700/70 mb-6 space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-700 pb-3">
                        <h2 className="text-xs font-black text-slate-500 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                            <FileText size={14} className="text-amber-500" aria-hidden="true" />
                            <span>Your Complete Trip Snapshot</span>
                        </h2>
                        <span className="text-[11px] font-bold text-slate-400 trip-print-hide">
                            Tap any &ldquo;Edit&rdquo; to fix quickly
                        </span>
                    </div>

                    <div className="trip-snapshot-grid text-xs sm:text-sm">
                        {/* Section 1: Guest & Vibe */}
                        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                                <span className="text-slate-400 block text-[10px] font-black uppercase">1. Primary Contact</span>
                                <strong className="text-slate-900 dark:text-white block">{fullNameGreeting}</strong>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {customerPhone}{customerEmail ? ` · ${customerEmail}` : ''}
                                </p>
                                {tripOccasion && (
                                    <span className="inline-block text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
                                        {tripOccasion}
                                    </span>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => onEnterEditMode(1)}
                                aria-label="Edit primary contact and trip vibe"
                                className="trip-print-hide trip-tap-target px-2.5 py-1 rounded-lg text-xs font-bold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 shrink-0 cursor-pointer"
                            >
                                Edit
                            </button>
                        </div>

                        {/* Section 2: Dates, Destination & Rooms */}
                        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                                <span className="text-slate-400 block text-[10px] font-black uppercase">2. Destination & Dates</span>
                                <strong className="text-slate-900 dark:text-white block">{destination || 'Customized Tour'}</strong>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {startDate ? formatDisplayDate(startDate) : 'Flexible'}
                                    {endDate ? ` to ${formatDisplayDate(endDate)}` : ''}
                                    {tripDuration ? ` (${tripDuration.nights}N/${tripDuration.days}D)` : ''}
                                </p>
                                <p className="text-xs text-slate-600 dark:text-slate-300 font-semibold">
                                    {paxAdult} Adult{paxAdult > 1 ? 's' : ''}
                                    {paxChild > 0 ? `, ${paxChild} Child` : ''}
                                    {paxInfant > 0 ? `, ${paxInfant} Infant` : ''}
                                    {' · '}
                                    {roomsCount} Room{roomsCount > 1 ? 's' : ''} ({roomTypePreference})
                                </p>
                                {pickupDropLocation && (
                                    <p className="text-[11px] text-slate-500">Pickup/Drop: {pickupDropLocation}</p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => onEnterEditMode(2)}
                                aria-label="Edit destination, dates, and rooms"
                                className="trip-print-hide trip-tap-target px-2.5 py-1 rounded-lg text-xs font-bold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 shrink-0 cursor-pointer"
                            >
                                Edit
                            </button>
                        </div>

                        {/* Section 3: Comfort & Travel Style */}
                        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                                <span className="text-slate-400 block text-[10px] font-black uppercase">3. Stay, Vehicle & Dining</span>
                                <strong className="text-slate-900 dark:text-white block">
                                    {hotelPreference} · {vehiclePreference}
                                </strong>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {foodPreference} · {mealPlanPreference}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                    Pace: {sightseeingPace} · Budget: {travelBudget}
                                </p>
                                {(transportationMode || flightTrainDetails) && (
                                    <p className="text-[11px] text-slate-500">
                                        {flightTrainDetails || transportationMode}
                                    </p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => onEnterEditMode(3)}
                                aria-label="Edit hotel, vehicle, and dining preferences"
                                className="trip-print-hide trip-tap-target px-2.5 py-1 rounded-lg text-xs font-bold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 shrink-0 cursor-pointer"
                            >
                                Edit
                            </button>
                        </div>

                        {/* Section 4: Co-Travelers */}
                        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                                <span className="text-slate-400 block text-[10px] font-black uppercase">4. Co-Traveler Roster</span>
                                <strong className="text-slate-900 dark:text-white flex items-center gap-1.5">
                                    <Users size={14} className="text-amber-500" aria-hidden="true" />
                                    {activePassengers.length} Traveler{activePassengers.length === 1 ? '' : 's'} Listed
                                </strong>
                                {activePassengers.length > 0 ? (
                                    <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5 pt-1">
                                        {activePassengers.slice(0, 4).map((p, idx) => (
                                            <li key={idx} className="truncate">
                                                {idx + 1}. {p.name}
                                                {p.dob_or_age ? ` (${p.dob_or_age})` : ''}
                                                {p.aadhar_later ? ' · ID later' : ''}
                                            </li>
                                        ))}
                                        {activePassengers.length > 4 && (
                                            <li className="text-[11px] text-slate-400 font-semibold">
                                                +{activePassengers.length - 4} more traveler(s)
                                            </li>
                                        )}
                                    </ul>
                                ) : (
                                    <p className="text-xs text-slate-400">No traveler names added yet</p>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => onEnterEditMode(4)}
                                aria-label="Edit co-traveler roster"
                                className="trip-print-hide trip-tap-target px-2.5 py-1 rounded-lg text-xs font-bold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 shrink-0 cursor-pointer"
                            >
                                Edit
                            </button>
                        </div>
                    </div>

                    {/* Section 5: Special Requests & Perks */}
                    <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1.5">
                            <span className="text-slate-400 block text-[10px] font-black uppercase">5. Special Requests, Notes & Perks</span>
                            {specialRequirements ? (
                                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-pre-line">
                                    {specialRequirements}
                                </p>
                            ) : (
                                <p className="text-xs text-slate-400">No special requests noted</p>
                            )}
                            {additionalNotes && (
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Notes: {additionalNotes}
                                </p>
                            )}
                            {appliedCoupon && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold border border-emerald-200/70 dark:border-emerald-800/50">
                                    <Tag size={12} aria-hidden="true" />
                                    {appliedCoupon.code} ({formatCouponBenefit(appliedCoupon)})
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => onEnterEditMode(5)}
                            aria-label="Edit special requests and perks"
                            className="trip-print-hide trip-tap-target px-2.5 py-1 rounded-lg text-xs font-bold text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 shrink-0 cursor-pointer"
                        >
                            Edit
                        </button>
                    </div>
                </div>

                {/* What Happens Next Timeline */}
                <div className="mb-6 p-4 rounded-2xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/40 text-left">
                    <h2 className="text-xs font-black uppercase tracking-wider text-amber-900 dark:text-amber-300 flex items-center gap-1.5 mb-3">
                        <Sparkles size={14} className="text-amber-600" aria-hidden="true" />
                        <span>What Happens Next?</span>
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="flex items-start gap-2.5">
                            <span className="size-6 rounded-full bg-emerald-600 text-white font-black text-xs flex items-center justify-center shrink-0">1</span>
                            <div>
                                <strong className="text-slate-900 dark:text-white block">Details Locked Safely</strong>
                                <span className="text-slate-600 dark:text-slate-400">Edit anytime via this same link.</span>
                            </div>
                        </div>
                        <div className="flex items-start gap-2.5">
                            <span className="size-6 rounded-full bg-amber-500 text-slate-950 font-black text-xs flex items-center justify-center shrink-0">2</span>
                            <div>
                                <strong className="text-slate-900 dark:text-white block">Custom Itinerary (2–4 hrs)</strong>
                                <span className="text-slate-600 dark:text-slate-400">Our destination expert curates hotels & routes.</span>
                            </div>
                        </div>
                        <div className="flex items-start gap-2.5">
                            <span className="size-6 rounded-full bg-slate-800 dark:bg-slate-700 text-white font-black text-xs flex items-center justify-center shrink-0">3</span>
                            <div>
                                <strong className="text-slate-900 dark:text-white block">Review & Confirm</strong>
                                <span className="text-slate-600 dark:text-slate-400">Approve your day-by-day plan & lock dates!</span>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Secondary Sharing & Print Row */}
                <div className="trip-print-hide flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                    <a
                        href={familyShareHref}
                        target="_blank"
                        rel="noreferrer"
                        className="trip-tap-target inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm transition-colors"
                    >
                        <Share2 size={15} aria-hidden="true" />
                        <span>Share Plan with Family (WhatsApp)</span>
                    </a>

                    <button
                        type="button"
                        onClick={handleCopySameLink}
                        className="trip-tap-target inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                    >
                        {copiedLink ? <Check size={15} className="text-emerald-600" aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                        <span>{copiedLink ? 'Editable Link Copied!' : 'Copy Same Link'}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => window.print()}
                        className="trip-tap-target inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                    >
                        <Printer size={15} aria-hidden="true" />
                        <span>Print / Save PDF</span>
                    </button>
                </div>
            </main>
        </div>
    );
};
