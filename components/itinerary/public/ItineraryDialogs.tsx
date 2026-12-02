import React, { useEffect, useRef, useState } from 'react';
import {
    X,
    CheckCircle2,
    Lock,
    MessageSquare,
    AlertCircle,
    ChevronLeft,
    ChevronRight,
    Loader2,
    ShieldCheck,
    Phone,
} from 'lucide-react';
import { api } from '../../../src/lib/api';
import {
    PublicCouponItem,
    buildWhatsAppExpertUrl,
    formatItineraryAmount,
} from './itineraryHelpers';
import { toast } from 'sonner';

/**
 * Attaches light-dismiss pointer handling when native `closedby="any"` is not yet supported
 * (e.g., Safari), requiring both pointerdown and pointerup outside the dialog box.
 */
function useLightDismissFallback(
    dialogRef: React.RefObject<HTMLDialogElement | null>,
    onClose: () => void,
    isOpen: boolean
) {
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog || !isOpen) return;

        const handleClose = () => {
            dialog.returnValue = '';
            onClose();
        };
        dialog.addEventListener('close', handleClose);

        if ('closedBy' in HTMLDialogElement.prototype) {
            return () => dialog.removeEventListener('close', handleClose);
        }

        let pressedOutside = false;
        const isOutside = (e: PointerEvent) => {
            const rect = dialog.getBoundingClientRect();
            return (
                e.clientX < rect.left ||
                e.clientX > rect.right ||
                e.clientY < rect.top ||
                e.clientY > rect.bottom
            );
        };
        const onPointerDown = (e: PointerEvent) => {
            pressedOutside = isOutside(e);
        };
        const onPointerUp = (e: PointerEvent) => {
            if (pressedOutside && isOutside(e)) {
                dialog.close();
            }
            pressedOutside = false;
        };

        dialog.addEventListener('pointerdown', onPointerDown);
        dialog.addEventListener('pointerup', onPointerUp);
        return () => {
            dialog.removeEventListener('close', handleClose);
            dialog.removeEventListener('pointerdown', onPointerDown);
            dialog.removeEventListener('pointerup', onPointerUp);
        };
    }, [dialogRef, onClose, isOpen]);
}

/**
 * Syncs open/close state with native top-layer `<dialog>.showModal()`.
 */
function useNativeModalSync(
    dialogRef: React.RefObject<HTMLDialogElement | null>,
    isOpen: boolean
) {
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (isOpen && !dialog.open) {
            dialog.showModal();
            const target = dialog.querySelector('[data-dialog-autofocus], [autofocus]') as HTMLElement | null;
            target?.focus();
        } else if (!isOpen && dialog.open) {
            dialog.close();
        }
    }, [dialogRef, isOpen]);
}

export interface BookingApprovalResult {
    leadId: string;
    formattedLeadNumber?: string;
    finalAmount?: number;
    discountAmount?: number;
    appliedCouponCode?: string | null;
    customerName: string;
    customerPhone: string;
    paymentInfo?: {
        bankName?: string;
        bankAccountName?: string;
        bankAccountNumber?: string;
        bankIfsc?: string;
        upiId?: string;
        upiQrImage?: string;
    } | null;
}

interface BookingConfirmDialogProps {
    isOpen: boolean;
    onClose: () => void;
    itineraryId: string;
    packageTitle: string;
    durationLabel: string;
    defaultName?: string;
    defaultDate?: string;
    defaultAdults?: number;
    defaultChildren?: number;
    basePrice: number;
    appliedCoupon: PublicCouponItem | null;
    discountAmount: number;
    finalAmount: number;
    currency?: string;
    fxRates?: Record<string, number>;
    onSuccess: (result: BookingApprovalResult) => void;
}

export const BookingConfirmDialog: React.FC<BookingConfirmDialogProps> = ({
    isOpen,
    onClose,
    itineraryId,
    packageTitle,
    durationLabel,
    defaultName = '',
    defaultDate = '',
    defaultAdults = 2,
    defaultChildren = 0,
    basePrice,
    appliedCoupon,
    discountAmount,
    finalAmount,
    currency = 'INR',
    fxRates,
    onSuccess,
}) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const formRef = useRef<HTMLFormElement>(null);

    const [name, setName] = useState(defaultName);
    const [phone, setPhone] = useState('');
    const [isWhatsappSame, setIsWhatsappSame] = useState(true);
    const [whatsapp, setWhatsapp] = useState('');
    const [email, setEmail] = useState('');
    const [travelDate, setTravelDate] = useState(defaultDate);
    const [notes, setNotes] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [liveAnnouncement, setLiveAnnouncement] = useState('');
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

    useNativeModalSync(dialogRef, isOpen);
    useLightDismissFallback(dialogRef, onClose, isOpen);

    useEffect(() => {
        if (isOpen) {
            setName(defaultName || '');
            setTravelDate(defaultDate || '');
            setFieldErrors({});
            setLiveAnnouncement('');
        }
    }, [isOpen, defaultName, defaultDate]);

    const todayStr = new Date().toISOString().split('T')[0];

    const validateSingleField = (field: string, value: string): string => {
        if (field === 'name') {
            if (!value.trim() || value.trim().length < 2) {
                return 'Please enter your full name (at least 2 letters).';
            }
        }
        if (field === 'phone') {
            const digits = value.replace(/\D/g, '');
            if (digits.length < 10) {
                return 'Please enter a valid 10-digit mobile number.';
            }
        }
        if (field === 'whatsapp' && !isWhatsappSame) {
            const digits = value.replace(/\D/g, '');
            if (digits.length < 10) {
                return 'Please enter a valid 10-digit WhatsApp number.';
            }
        }
        if (field === 'email' && value.trim()) {
            const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
            if (!validEmail) {
                return 'Enter an email address in the format you@example.com.';
            }
        }
        return '';
    };

    const handleFieldBlur = (field: string, value: string) => {
        const msg = validateSingleField(field, value);
        setFieldErrors((prev) => ({ ...prev, [field]: msg }));
        if (msg) {
            setLiveAnnouncement(msg);
        }
    };

    const clearFieldError = (field: string) => {
        if (fieldErrors[field]) {
            setFieldErrors((prev) => ({ ...prev, [field]: '' }));
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;

        const nextErrors: Record<string, string> = {
            name: validateSingleField('name', name),
            phone: validateSingleField('phone', phone),
            whatsapp: validateSingleField('whatsapp', whatsapp),
            email: validateSingleField('email', email),
        };

        setFieldErrors(nextErrors);
        const firstBadKey = Object.keys(nextErrors).find((k) => Boolean(nextErrors[k]));
        if (firstBadKey) {
            const el = formRef.current?.querySelector(`[name="${firstBadKey}"]`) as HTMLElement | null;
            el?.focus();
            setLiveAnnouncement(nextErrors[firstBadKey]);
            return;
        }

        setIsSubmitting(true);
        try {
            const res = await api.submitItineraryResponse(itineraryId, {
                action: 'approve',
                customerName: name.trim(),
                customerPhone: phone.trim(),
                customerEmail: email.trim() || undefined,
                isWhatsappSame,
                whatsapp: isWhatsappSame ? phone.trim() : whatsapp.trim(),
                preferredDate: travelDate || undefined,
                adults: defaultAdults,
                children: defaultChildren,
                couponCode: appliedCoupon?.code || undefined,
                notes: notes.trim() || undefined,
            });
            toast.success('Quote locked! Your trip specialist has been notified.');
            onSuccess({
                leadId: res.leadId,
                formattedLeadNumber: res.formattedLeadNumber,
                finalAmount: res.finalAmount ?? finalAmount,
                discountAmount: res.discountAmount ?? discountAmount,
                appliedCouponCode: res.appliedCouponCode ?? appliedCoupon?.code ?? null,
                customerName: name.trim(),
                customerPhone: phone.trim(),
                paymentInfo: res.paymentInfo || null,
            });
        } catch (err: any) {
            toast.error(err?.message || 'Could not confirm quote right now. Please try WhatsApp.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="confirm-booking-title"
            {...({ closedby: 'any' } as any)}
            className="itinerary-dialog no-print"
        >
            <div className="bg-white rounded-3xl shadow-2xl border border-[#EDE8DF] overflow-hidden max-h-[90dvh] flex flex-col">
                <div className="px-6 py-5 bg-[#FBF7F0] border-b border-[#EDE8DF] flex items-start justify-between gap-4 shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="size-10 rounded-xl bg-emerald-100 text-[#2D6A4F] flex items-center justify-center shrink-0">
                            <Lock size={19} />
                        </div>
                        <div className="min-w-0">
                            <h1 id="confirm-booking-title" className="font-display text-lg sm:text-xl font-bold text-stone-900 leading-tight">
                                Confirm &amp; Lock This Quote
                            </h1>
                            <p className="text-xs text-stone-500 mt-0.5 truncate">
                                {packageTitle} • {durationLabel}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close confirmation dialog"
                        className="p-2 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 transition-colors shrink-0"
                    >
                        <X size={18} />
                    </button>
                </div>

                <form ref={formRef} onSubmit={handleSubmit} noValidate className="p-6 space-y-4 overflow-y-auto custom-scrollbar">
                    <div className="sr-only" aria-live="polite">{liveAnnouncement}</div>

                    {/* Locked Price Summary */}
                    <div className="rounded-2xl bg-[#FBF7F0] border border-[#EDE8DF] p-4 space-y-1.5">
                        <div className="flex items-center justify-between text-xs text-stone-600">
                            <span>Package Quote ({defaultAdults + defaultChildren} Guests)</span>
                            <span className="font-semibold tabular-nums">{formatItineraryAmount(basePrice, currency, fxRates)}</span>
                        </div>
                        {discountAmount > 0 && appliedCoupon && (
                            <div className="flex items-center justify-between text-xs text-[#2D6A4F] font-semibold">
                                <span>Coupon ({appliedCoupon.code})</span>
                                <span className="tabular-nums">- {formatItineraryAmount(discountAmount, currency, fxRates)}</span>
                            </div>
                        )}
                        <div className="flex items-center justify-between pt-1.5 border-t border-[#EDE8DF]">
                            <span className="text-xs font-bold text-stone-800">Locked Total Price</span>
                            <span className="font-display text-xl font-black text-stone-900 tabular-nums">
                                {formatItineraryAmount(finalAmount, currency, fxRates)}
                            </span>
                        </div>
                    </div>

                    <div className="itinerary-field space-y-1">
                        <label htmlFor="confirm-name" className="block text-xs font-bold text-stone-700">
                            Full Name <span className="text-rose-600" aria-hidden="true">*</span>
                        </label>
                        <input
                            id="confirm-name"
                            name="name"
                            type="text"
                            data-dialog-autofocus
                            required
                            autoComplete="name"
                            enterKeyHint="next"
                            value={name}
                            onChange={(e) => { setName(e.target.value); clearFieldError('name'); }}
                            onBlur={(e) => handleFieldBlur('name', e.target.value)}
                            aria-invalid={fieldErrors.name ? 'true' : 'false'}
                            aria-describedby={fieldErrors.name ? 'confirm-name-err' : undefined}
                            placeholder="Enter your full name"
                            className={`w-full min-h-[48px] text-base rounded-xl border px-3.5 py-2.5 text-stone-900 bg-white outline-none focus:ring-2 focus:ring-[#C9732A] transition-colors ${
                                fieldErrors.name ? 'user-invalid-fallback border-red-500 bg-red-50' : 'border-stone-300'
                            }`}
                        />
                        {fieldErrors.name && (
                            <p id="confirm-name-err" className="flex items-center gap-1.5 text-xs font-medium text-red-600 pt-0.5">
                                <AlertCircle size={13} className="shrink-0" /> {fieldErrors.name}
                            </p>
                        )}
                    </div>

                    <div className="itinerary-field space-y-1">
                        <label htmlFor="confirm-phone" className="block text-xs font-bold text-stone-700">
                            Mobile Number <span className="text-rose-600" aria-hidden="true">*</span>
                        </label>
                        <input
                            id="confirm-phone"
                            name="phone"
                            type="tel"
                            inputMode="tel"
                            required
                            autoComplete="tel"
                            enterKeyHint="next"
                            value={phone}
                            onChange={(e) => { setPhone(e.target.value); clearFieldError('phone'); }}
                            onBlur={(e) => handleFieldBlur('phone', e.target.value)}
                            aria-invalid={fieldErrors.phone ? 'true' : 'false'}
                            aria-describedby={fieldErrors.phone ? 'confirm-phone-hint confirm-phone-err' : 'confirm-phone-hint'}
                            placeholder="+91 98765 43210"
                            className={`w-full min-h-[48px] text-base rounded-xl border px-3.5 py-2.5 text-stone-900 bg-white outline-none focus:ring-2 focus:ring-[#C9732A] transition-colors ${
                                fieldErrors.phone ? 'user-invalid-fallback border-red-500 bg-red-50' : 'border-stone-300'
                            }`}
                        />
                        <span id="confirm-phone-hint" className="block text-[11px] text-stone-500">
                            Our advisor sends your confirmation &amp; hotel vouchers here.
                        </span>
                        {fieldErrors.phone && (
                            <p id="confirm-phone-err" className="flex items-center gap-1.5 text-xs font-medium text-red-600 pt-0.5">
                                <AlertCircle size={13} className="shrink-0" /> {fieldErrors.phone}
                            </p>
                        )}
                    </div>

                    <div className="flex items-center gap-2.5 py-1">
                        <input
                            id="confirm-wa-same"
                            name="isWhatsappSame"
                            type="checkbox"
                            checked={isWhatsappSame}
                            onChange={(e) => setIsWhatsappSame(e.target.checked)}
                            className="size-4 rounded border-stone-300 text-[#C9732A] focus:ring-[#C9732A] cursor-pointer"
                        />
                        <label htmlFor="confirm-wa-same" className="text-xs font-semibold text-stone-700 cursor-pointer select-none">
                            WhatsApp number is the same as mobile number
                        </label>
                    </div>

                    {!isWhatsappSame && (
                        <div className="itinerary-field space-y-1">
                            <label htmlFor="confirm-whatsapp" className="block text-xs font-bold text-stone-700">
                                WhatsApp Number <span className="text-rose-600" aria-hidden="true">*</span>
                            </label>
                            <input
                                id="confirm-whatsapp"
                                name="whatsapp"
                                type="tel"
                                inputMode="tel"
                                required={!isWhatsappSame}
                                autoComplete="tel"
                                value={whatsapp}
                                onChange={(e) => { setWhatsapp(e.target.value); clearFieldError('whatsapp'); }}
                                onBlur={(e) => handleFieldBlur('whatsapp', e.target.value)}
                                aria-invalid={fieldErrors.whatsapp ? 'true' : 'false'}
                                aria-describedby={fieldErrors.whatsapp ? 'confirm-wa-err' : undefined}
                                placeholder="+91 98765 43210"
                                className={`w-full min-h-[48px] text-base rounded-xl border px-3.5 py-2.5 text-stone-900 bg-white outline-none focus:ring-2 focus:ring-[#C9732A] transition-colors ${
                                    fieldErrors.whatsapp ? 'user-invalid-fallback border-red-500 bg-red-50' : 'border-stone-300'
                                }`}
                            />
                            {fieldErrors.whatsapp && (
                                <p id="confirm-wa-err" className="flex items-center gap-1.5 text-xs font-medium text-red-600 pt-0.5">
                                    <AlertCircle size={13} className="shrink-0" /> {fieldErrors.whatsapp}
                                </p>
                            )}
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="itinerary-field space-y-1">
                            <label htmlFor="confirm-email" className="block text-xs font-bold text-stone-700">
                                Email (for copy)
                            </label>
                            <input
                                id="confirm-email"
                                name="email"
                                type="email"
                                inputMode="email"
                                autoComplete="email"
                                autoCorrect="off"
                                autoCapitalize="none"
                                spellCheck={false}
                                value={email}
                                onChange={(e) => { setEmail(e.target.value); clearFieldError('email'); }}
                                onBlur={(e) => handleFieldBlur('email', e.target.value)}
                                aria-invalid={fieldErrors.email ? 'true' : 'false'}
                                aria-describedby={fieldErrors.email ? 'confirm-email-err' : undefined}
                                placeholder="you@example.com"
                                className={`w-full min-h-[48px] text-base rounded-xl border px-3.5 py-2.5 text-stone-900 bg-white outline-none focus:ring-2 focus:ring-[#C9732A] transition-colors ${
                                    fieldErrors.email ? 'user-invalid-fallback border-red-500 bg-red-50' : 'border-stone-300'
                                }`}
                            />
                            {fieldErrors.email && (
                                <p id="confirm-email-err" className="flex items-center gap-1.5 text-xs font-medium text-red-600 pt-0.5">
                                    <AlertCircle size={13} className="shrink-0" /> {fieldErrors.email}
                                </p>
                            )}
                        </div>

                        <div className="itinerary-field space-y-1">
                            <label htmlFor="confirm-date" className="block text-xs font-bold text-stone-700">
                                Travel Start Date
                            </label>
                            <input
                                id="confirm-date"
                                name="preferredDate"
                                type="date"
                                min={todayStr}
                                value={travelDate}
                                onChange={(e) => setTravelDate(e.target.value)}
                                className="w-full min-h-[48px] text-base rounded-xl border border-stone-300 px-3.5 py-2.5 text-stone-900 bg-white outline-none focus:ring-2 focus:ring-[#C9732A] transition-colors"
                            />
                        </div>
                    </div>

                    <div className="itinerary-field space-y-1">
                        <label htmlFor="confirm-notes" className="block text-xs font-bold text-stone-700">
                            Special Requests (optional)
                        </label>
                        <textarea
                            id="confirm-notes"
                            name="notes"
                            rows={2}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="e.g. Early check-in, vegetarian meals, celebration setup..."
                            className="w-full text-base rounded-xl border border-stone-300 px-3.5 py-2.5 text-stone-900 bg-white outline-none focus:ring-2 focus:ring-[#C9732A] resize-y"
                        />
                    </div>

                    <div className="flex items-start gap-2 text-[11px] text-stone-600 bg-emerald-50/70 border border-emerald-200/70 rounded-xl px-3.5 py-2.5">
                        <ShieldCheck size={15} className="text-[#2D6A4F] shrink-0 mt-0.5" />
                        <span>
                            No immediate payment required here. Locking this quote reserves your itinerary price while our advisor confirms room availability.
                        </span>
                    </div>

                    <div className="flex gap-3 pt-1">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 min-h-[48px] rounded-xl border border-stone-200 text-sm font-bold text-stone-600 hover:bg-stone-50 transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isSubmitting}
                            className="flex-1 min-h-[48px] rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] disabled:opacity-60 text-white text-sm font-bold shadow-lg shadow-[#C9732A]/20 transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
                        >
                            {isSubmitting ? (
                                <><Loader2 size={17} className="animate-spin" /> Confirming Quote...</>
                            ) : (
                                <><CheckCircle2 size={17} /> Lock Quote &amp; Confirm</>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </dialog>
    );
};

const QUICK_CHANGE_OPTIONS = [
    'Upgrade / Change Hotels',
    'Adjust Travel Dates',
    'Add / Remove Days',
    'Change Room Sharing',
    'Modify Sightseeing Pace',
    'Optimize Budget',
];

interface RequestChangesDialogProps {
    isOpen: boolean;
    onClose: () => void;
    itineraryId: string;
    packageTitle: string;
    defaultName?: string;
    onSuccess: (feedbackSummary: string) => void;
}

export const RequestChangesDialog: React.FC<RequestChangesDialogProps> = ({
    isOpen,
    onClose,
    itineraryId,
    packageTitle,
    defaultName = '',
    onSuccess,
}) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [customerName, setCustomerName] = useState(defaultName);
    const [customerPhone, setCustomerPhone] = useState('');
    const [feedbackText, setFeedbackText] = useState('');
    const [errorMsg, setErrorMsg] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    useNativeModalSync(dialogRef, isOpen);
    useLightDismissFallback(dialogRef, onClose, isOpen);

    useEffect(() => {
        if (isOpen) {
            setCustomerName(defaultName || '');
            setErrorMsg('');
        }
    }, [isOpen, defaultName]);

    const toggleTag = (tag: string) => {
        setErrorMsg('');
        setSelectedTags((prev) =>
            prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
        );
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting) return;
        if (selectedTags.length === 0 && !feedbackText.trim()) {
            setErrorMsg('Pick at least one item or tell us what you would like adjusted.');
            return;
        }

        setIsSubmitting(true);
        try {
            await api.submitItineraryResponse(itineraryId, {
                action: 'request_changes',
                customerName: customerName.trim() || undefined,
                customerPhone: customerPhone.trim() || undefined,
                changeCategories: selectedTags,
                feedbackText: feedbackText.trim(),
            });
            const summary = [...selectedTags, feedbackText.trim()].filter(Boolean).join(' • ');
            toast.success('Customization request sent! Our team will revise your quote.');
            onSuccess(summary);
        } catch (err: any) {
            toast.error(err?.message || 'Could not send changes. Try chatting on WhatsApp.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const whatsappHref = buildWhatsAppExpertUrl({
        title: packageTitle,
        priceFormatted: 'Custom Quote',
        durationLabel: 'Revision Request',
        customMessage: `Hi SHRAWELLO Team! I'd like a few customizations for *${packageTitle}*:${selectedTags.length ? `\n• Topics: ${selectedTags.join(', ')}` : ''}${feedbackText.trim() ? `\n• Notes: ${feedbackText.trim()}` : ''}`,
    });

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="request-changes-title"
            {...({ closedby: 'any' } as any)}
            className="itinerary-dialog no-print"
        >
            <div className="bg-white rounded-3xl shadow-2xl border border-[#EDE8DF] overflow-hidden max-h-[90dvh] flex flex-col">
                <div className="px-6 py-5 bg-[#FBF7F0] border-b border-[#EDE8DF] flex items-start justify-between gap-4 shrink-0">
                    <div className="flex items-center gap-3">
                        <div className="size-10 rounded-xl bg-amber-100 text-[#C9732A] flex items-center justify-center shrink-0">
                            <MessageSquare size={19} />
                        </div>
                        <div>
                            <h1 id="request-changes-title" className="font-display text-lg sm:text-xl font-bold text-stone-900">
                                Customize This Itinerary
                            </h1>
                            <p className="text-xs text-stone-500 mt-0.5">
                                Pick what you&apos;d like tweaked — we&apos;ll update your quote fast.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close customization dialog"
                        className="p-2 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} noValidate className="p-6 space-y-4 overflow-y-auto custom-scrollbar">
                    <div>
                        <p className="text-xs font-bold text-stone-700 mb-2">Quick Change Topics</p>
                        <div className="flex flex-wrap gap-2">
                            {QUICK_CHANGE_OPTIONS.map((tag) => {
                                const active = selectedTags.includes(tag);
                                return (
                                    <button
                                        key={tag}
                                        type="button"
                                        onClick={() => toggleTag(tag)}
                                        aria-pressed={active}
                                        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                                            active
                                                ? 'bg-[#C9732A] text-white border-[#C9732A]'
                                                : 'bg-stone-50 text-stone-700 border-stone-200 hover:border-[#C9732A]/60'
                                        }`}
                                    >
                                        {tag}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="space-y-1">
                        <label htmlFor="changes-notes" className="block text-xs font-bold text-stone-700">
                            Tell us what you&apos;d like adjusted
                        </label>
                        <textarea
                            id="changes-notes"
                            name="feedbackText"
                            data-dialog-autofocus
                            rows={3}
                            value={feedbackText}
                            onChange={(e) => { setFeedbackText(e.target.value); setErrorMsg(''); }}
                            placeholder="e.g. Switch Day 2 hotel to a lake-view property and add 1 extra night in Munnar..."
                            className="w-full text-base rounded-2xl border border-stone-300 bg-white p-3.5 text-stone-900 placeholder:text-stone-400 outline-none focus:ring-2 focus:ring-[#C9732A] resize-y"
                        />
                        {errorMsg && (
                            <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-red-600 pt-0.5">
                                <AlertCircle size={13} className="shrink-0" /> {errorMsg}
                            </p>
                        )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                            <label htmlFor="changes-name" className="block text-xs font-bold text-stone-700">
                                Your Name
                            </label>
                            <input
                                id="changes-name"
                                name="customerName"
                                type="text"
                                autoComplete="name"
                                value={customerName}
                                onChange={(e) => setCustomerName(e.target.value)}
                                placeholder="Optional"
                                className="w-full min-h-[48px] text-base rounded-xl border border-stone-300 px-3.5 py-2 text-stone-900 outline-none focus:ring-2 focus:ring-[#C9732A]"
                            />
                        </div>
                        <div className="space-y-1">
                            <label htmlFor="changes-phone" className="block text-xs font-bold text-stone-700">
                                Callback Phone / WhatsApp
                            </label>
                            <input
                                id="changes-phone"
                                name="customerPhone"
                                type="tel"
                                inputMode="tel"
                                autoComplete="tel"
                                value={customerPhone}
                                onChange={(e) => setCustomerPhone(e.target.value)}
                                placeholder="+91 98765 43210"
                                className="w-full min-h-[48px] text-base rounded-xl border border-stone-300 px-3.5 py-2 text-stone-900 outline-none focus:ring-2 focus:ring-[#C9732A]"
                            />
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                        <button
                            type="submit"
                            disabled={isSubmitting}
                            className="flex-1 min-h-[48px] rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-sm font-bold transition-all active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
                        >
                            {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <MessageSquare size={16} />}
                            {isSubmitting ? 'Sending...' : 'Send Revision Request'}
                        </button>
                        <a
                            href={whatsappHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[48px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1EB958] text-white text-sm font-bold transition-colors flex items-center justify-center gap-2"
                        >
                            <Phone size={15} /> Send via WhatsApp
                        </a>
                    </div>
                </form>
            </div>
        </dialog>
    );
};

interface PhotoLightboxDialogProps {
    images: string[];
    activeIndex: number | null;
    title: string;
    onClose: () => void;
    onSelectIndex: (idx: number) => void;
}

export const PhotoLightboxDialog: React.FC<PhotoLightboxDialogProps> = ({
    images,
    activeIndex,
    title,
    onClose,
    onSelectIndex,
}) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const isOpen = activeIndex !== null && images.length > 0;
    const safeIdx = activeIndex !== null ? ((activeIndex % images.length) + images.length) % images.length : 0;

    useNativeModalSync(dialogRef, isOpen);
    useLightDismissFallback(dialogRef, onClose, isOpen);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'ArrowLeft') {
                onSelectIndex((safeIdx - 1 + images.length) % images.length);
            } else if (e.key === 'ArrowRight') {
                onSelectIndex((safeIdx + 1) % images.length);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, safeIdx, images.length, onSelectIndex]);

    if (images.length === 0) return null;

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="lightbox-title"
            {...({ closedby: 'any' } as any)}
            className="itinerary-lightbox no-print"
        >
            <div className="bg-stone-950/95 border border-white/10 rounded-3xl overflow-hidden shadow-2xl p-4 sm:p-6 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-4 text-white">
                    <div className="min-w-0">
                        <h1 id="lightbox-title" className="text-sm sm:text-base font-bold truncate">{title}</h1>
                        <p className="text-xs text-stone-400 tabular-nums">
                            Photo {safeIdx + 1} of {images.length}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close photo gallery"
                        className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                <div className="relative aspect-[16/10] max-h-[65dvh] w-full bg-black/60 rounded-2xl overflow-hidden flex items-center justify-center">
                    <img
                        src={images[safeIdx]}
                        alt={`${title} — photo ${safeIdx + 1}`}
                        className="w-full h-full object-contain"
                    />
                    {images.length > 1 && (
                        <>
                            <button
                                type="button"
                                onClick={() => onSelectIndex((safeIdx - 1 + images.length) % images.length)}
                                aria-label="Previous photo"
                                className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors cursor-pointer"
                            >
                                <ChevronLeft size={20} />
                            </button>
                            <button
                                type="button"
                                onClick={() => onSelectIndex((safeIdx + 1) % images.length)}
                                aria-label="Next photo"
                                className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors cursor-pointer"
                            >
                                <ChevronRight size={20} />
                            </button>
                        </>
                    )}
                </div>

                {images.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                        {images.map((src, idx) => (
                            <button
                                key={`${src}-${idx}`}
                                type="button"
                                onClick={() => onSelectIndex(idx)}
                                aria-label={`View photo ${idx + 1}`}
                                className={`shrink-0 w-20 aspect-[16/10] rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                                    idx === safeIdx ? 'border-[#C9732A] opacity-100' : 'border-transparent opacity-55 hover:opacity-90'
                                }`}
                            >
                                <img
                                    src={src}
                                    alt=""
                                    loading="lazy"
                                    {...({ fetchpriority: 'low' } as any)}
                                    className="w-full h-full object-cover"
                                />
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </dialog>
    );
};
