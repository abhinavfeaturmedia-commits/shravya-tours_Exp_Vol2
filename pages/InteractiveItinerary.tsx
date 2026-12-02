import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useData } from '../context/DataContext';
import { api } from '../src/lib/api';
import { SEO } from '../components/ui/SEO';
import {
    MapPin,
    Calendar,
    Users,
    Clock,
    Check,
    X,
    ShieldCheck,
    Ticket,
    Download,
    MessageSquare,
    CheckCircle2,
    AlertTriangle,
    ArrowRight,
    Phone,
    Hotel,
    Car,
    Plane,
    Compass,
    Sparkles,
    ChevronDown,
    Share2,
    Star,
    Camera,
    Tag,
    BedDouble,
    Utensils,
    FileText,
    Lock,
    Copy,
} from 'lucide-react';
import { toast } from 'sonner';
import { useSettings } from '../context/SettingsContext';
import { formatTripDuration } from '../utils/packageUtils';
import { downloadPackageItineraryPdf } from '../utils/packageItineraryPdfAdapter';
import { PaymentLogos } from '../components/ui/PaymentLogos';
import { COMPANY_PHONE, COMPANY_PHONE_DISPLAY } from '../src/lib/constants';
import {
    PublicCouponItem,
    buildRouteStops,
    buildWhatsAppExpertUrl,
    cleanItineraryTitle,
    computeCouponDiscount,
    formatItineraryAmount,
    getItemCategoryConfig,
    getMealPlanDisplay,
    getValidityBadgeInfo,
    mergePublicCoupons,
} from '../components/itinerary/public/itineraryHelpers';
import {
    BookingApprovalResult,
    BookingConfirmDialog,
    PhotoLightboxDialog,
    RequestChangesDialog,
} from '../components/itinerary/public/ItineraryDialogs';

const PRINT_STYLES = `
@media print {
    html, body { font-size: 11.5px; background: #ffffff !important; }
    .no-print { display: none !important; }
    .print-full { grid-column: 1 / -1 !important; }
    .page-break-before { page-break-before: always; }
    header, footer, nav { display: none !important; }
    .sticky { position: static !important; }
    a[href]:after { content: none !important; }
    .hero-cover { height: 220px !important; min-height: unset !important; padding-top: 16px !important; }
    @page { margin: 14mm; }
}
`;

const statusBadgeMap: Record<string, { label: string; classes: string }> = {
    Draft: { label: 'Draft Quote', classes: 'bg-stone-100/90 text-stone-700 border-stone-200' },
    Sent: { label: 'Proposal Sent', classes: 'bg-sky-100/95 text-sky-800 border-sky-200' },
    Viewed: { label: 'Recently Viewed', classes: 'bg-amber-100/95 text-amber-800 border-amber-200' },
    Approved: { label: 'Booking Confirmed', classes: 'bg-emerald-100/95 text-emerald-800 border-emerald-200' },
    'Changes Requested': { label: 'Revision Requested', classes: 'bg-rose-100/95 text-rose-800 border-rose-200' },
};

const renderItemTypeIcon = (type?: string) => {
    const key = String(type || '').toLowerCase();
    if (key === 'hotel') return <Hotel size={15} />;
    if (key === 'flight') return <Plane size={15} />;
    if (key === 'transport') return <Car size={15} />;
    if (key === 'visa' || key === 'note') return <FileText size={15} />;
    return <Compass size={15} />;
};

export const InteractiveItinerary: React.FC = () => {
    const { id: rawId } = useParams<{ id: string }>();
    const id = rawId ? rawId.split('?')[0] : '';
    const {
        packages,
        masterLocations,
        coupons,
        masterMealPlans,
        masterRoomTypes,
        cmsTestimonials,
    } = useData();
    const { settings } = useSettings();
    const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

    const rawPkg = packages.find((p) => p.id === id);
    const [fullPkg, setFullPkg] = useState<typeof rawPkg>(undefined);
    const [isLoadingPkg, setIsLoadingPkg] = useState(true);

    // Public interactive state
    const [localStatus, setLocalStatus] = useState<string | undefined>(undefined);
    const [apiCoupons, setApiCoupons] = useState<PublicCouponItem[]>([]);
    const [appliedCoupon, setAppliedCoupon] = useState<PublicCouponItem | null>(null);
    const [couponInput, setCouponInput] = useState('');
    const [couponError, setCouponError] = useState('');

    // Dialog & accordion controls
    const [isConfirmOpen, setIsConfirmOpen] = useState(false);
    const [isChangesOpen, setIsChangesOpen] = useState(false);
    const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
    const [approvalResult, setApprovalResult] = useState<BookingApprovalResult | null>(null);
    const [feedbackSentNote, setFeedbackSentNote] = useState<string>('');
    const [openDays, setOpenDays] = useState<Record<number, boolean>>({ 1: true });
    const [activeJumpId, setActiveJumpId] = useState<string>('itinerary-overview');

    const pageRootRef = useRef<HTMLDivElement>(null);
    const viewTrackedIdRef = useRef<string>('');

    // Fetch full package record (includes builderData & works for Draft/Active links alike)
    useEffect(() => {
        if (!id) {
            setIsLoadingPkg(false);
            return;
        }
        let cancelled = false;
        setIsLoadingPkg(true);

        api.getPackageById(id)
            .then((full) => {
                if (!cancelled && full) {
                    setFullPkg(full);
                }
            })
            .catch(() => {})
            .finally(() => {
                if (!cancelled) setIsLoadingPkg(false);
            });

        api.getPublicItineraryCoupons(id)
            .then((res) => {
                if (!cancelled && Array.isArray(res?.coupons)) {
                    setApiCoupons(res.coupons);
                }
            })
            .catch(() => {});

        return () => {
            cancelled = true;
        };
    }, [id]);

    const effectivePkg = useMemo(() => {
        if (fullPkg) {
            return { ...(rawPkg || fullPkg), ...fullPkg, builderData: fullPkg.builderData || rawPkg?.builderData };
        }
        return rawPkg;
    }, [fullPkg, rawPkg]);

    // Inject print rules once
    useEffect(() => {
        const style = document.createElement('style');
        style.textContent = PRINT_STYLES;
        document.head.appendChild(style);
        return () => {
            document.head.removeChild(style);
        };
    }, []);

    // Update document title when package data arrives
    useEffect(() => {
        if (!effectivePkg?.title) return;
        const cleanTitle = cleanItineraryTitle(effectivePkg.title);
        document.title = `${cleanTitle} | SHRAWELLO Trip Proposal`;
    }, [effectivePkg?.title]);

    // Scroll to top & track first view once per itinerary ID (never jumps scroll on state updates)
    useEffect(() => {
        if (!effectivePkg?.id) return;
        window.scrollTo(0, 0);

        if (viewTrackedIdRef.current !== effectivePkg.id) {
            viewTrackedIdRef.current = effectivePkg.id;
            api.trackItineraryView(effectivePkg.id)
                .then((res) => {
                    if (res?.proposalStatus) {
                        setLocalStatus((prev) => prev || res.proposalStatus);
                    }
                })
                .catch(() => {});
        }
    }, [effectivePkg?.id]);

    // Derive builder data & pricing safely
    const { tripDetails, items = [], dayMeta, currency, fxRates, faqs = [] } = (effectivePkg?.builderData as any) || {};
    const hasBuilderData = Boolean(tripDetails && Array.isArray(items) && items.length > 0);

    const totalDays = Math.max(
        1,
        Number(tripDetails?.days || effectivePkg?.days || effectivePkg?.itinerary?.length || 1)
    );
    const totalNights = Math.max(0, Number(tripDetails?.nights ?? totalDays - 1));
    const guestCount = Math.max(
        1,
        tripDetails
            ? (Number(tripDetails.adults) || 0) + (Number(tripDetails.children) || 0)
            : parseInt(effectivePkg?.groupSize || '2', 10) || 2
    );

    const basePrice = Math.max(0, Math.round(Number(effectivePkg?.price) || 0));
    const discountComputation = useMemo(
        () => computeCouponDiscount(appliedCoupon, basePrice),
        [appliedCoupon, basePrice]
    );
    const finalPrice = discountComputation.finalAmount;
    const discountAmount = discountComputation.discountAmount;
    const perPersonFinal = Math.max(0, Math.round(finalPrice / guestCount));
    const perPersonBase = Math.max(0, Math.round(basePrice / guestCount));
    const emiEstimate = Math.max(499, Math.round(perPersonFinal / 6));

    const displayedCoupons = useMemo(
        () => mergePublicCoupons(apiCoupons, coupons),
        [apiCoupons, coupons]
    );

    // Photos across package gallery and day banners (front card cover photo stays on cards only)
    const allPhotos = useMemo(() => {
        const coverSet = new Set(
            [effectivePkg?.image, tripDetails?.coverImage]
                .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
                .map((u) => u.trim())
        );
        const list: string[] = [];
        const addUrl = (u?: string) => {
            if (u && typeof u === 'string') {
                const trimmed = u.trim();
                if (trimmed && !coverSet.has(trimmed) && !list.includes(trimmed)) {
                    list.push(trimmed);
                }
            }
        };
        if (Array.isArray(effectivePkg?.gallery)) {
            effectivePkg.gallery.forEach(addUrl);
        }
        if (Array.isArray(tripDetails?.gallery)) {
            tripDetails.gallery.forEach(addUrl);
        }
        if (dayMeta && typeof dayMeta === 'object') {
            Object.values(dayMeta).forEach((m: any) => addUrl(m?.image));
        }
        return list;
    }, [effectivePkg?.image, effectivePkg?.gallery, tripDetails?.coverImage, tripDetails?.gallery, dayMeta]);

    const heroBannerUrl = allPhotos[0] || 'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?q=80&w=2070&auto=format&fit=crop';

    const routeStops = useMemo(
        () => buildRouteStops(tripDetails, effectivePkg?.location || '', masterLocations),
        [tripDetails, effectivePkg?.location, masterLocations]
    );

    const hotelsList = useMemo(
        () =>
            (items || [])
                .filter((i: any) => i.type === 'hotel' && !/breakfast|lunch|dinner|meal|check-out/i.test(i.title || ''))
                .sort((a: any, b: any) => (a.day || 0) - (b.day || 0)),
        [items]
    );

    const transfersList = useMemo(
        () =>
            (items || [])
                .filter((i: any) => i.type === 'transport' || i.type === 'flight')
                .sort((a: any, b: any) => (a.day || 0) - (b.day || 0)),
        [items]
    );

    const allDaysExpanded = useMemo(() => {
        for (let d = 1; d <= totalDays; d += 1) {
            if (!openDays[d]) return false;
        }
        return true;
    }, [openDays, totalDays]);

    const toggleAllDays = useCallback(() => {
        const nextVal = !allDaysExpanded;
        const nextMap: Record<number, boolean> = {};
        for (let d = 1; d <= totalDays; d += 1) {
            nextMap[d] = nextVal;
        }
        setOpenDays(nextMap);
    }, [allDaysExpanded, totalDays]);

    // Generate and download the exact Luxury PDF produced by Itinerary Builder
    const handleDownloadPdf = useCallback(async () => {
        if (!effectivePkg || isGeneratingPdf) return;
        setIsGeneratingPdf(true);
        const toastId = toast.loading('Generating your branded PDF itinerary...');
        try {
            await downloadPackageItineraryPdf({
                pkg: effectivePkg,
                finalPrice,
                guestCount,
                pricePerPax: perPersonFinal,
                masterLocations,
                masterMealPlans,
                masterRoomTypes,
                settings,
            });
            toast.dismiss(toastId);
            toast.success('Itinerary PDF downloaded!');
        } catch (err: any) {
            console.error('Itinerary link PDF generation failed:', err);
            toast.dismiss(toastId);
            toast.error('Could not generate PDF: ' + (err?.message || 'Please try again.'));
        } finally {
            setIsGeneratingPdf(false);
        }
    }, [
        effectivePkg,
        isGeneratingPdf,
        finalPrice,
        guestCount,
        perPersonFinal,
        masterLocations,
        masterMealPlans,
        masterRoomTypes,
        settings,
    ]);

    const handleShareLink = useCallback(async () => {
        const url = window.location.href;
        const title = effectivePkg ? cleanItineraryTitle(effectivePkg.title) : 'Trip Proposal';
        if (navigator.share) {
            try {
                await navigator.share({ title, url });
                return;
            } catch {
                // Fall back to clipboard copy if share sheet dismissed
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            toast.success('Itinerary link copied to clipboard.');
        } catch {
            toast.error('Unable to copy link.');
        }
    }, [effectivePkg]);

    const handleSelectCoupon = useCallback(
        (coupon: PublicCouponItem) => {
            if (appliedCoupon?.code.toUpperCase() === coupon.code.toUpperCase()) {
                setAppliedCoupon(null);
                setCouponError('');
                toast.info(`Removed promo code ${coupon.code}`);
                return;
            }
            const res = computeCouponDiscount(coupon, basePrice);
            if (res.discountAmount <= 0) {
                const minMsg = coupon.minBookingAmount
                    ? `Minimum quote of ${formatItineraryAmount(coupon.minBookingAmount, currency, fxRates)} required for ${coupon.code}.`
                    : `Coupon ${coupon.code} does not apply to this quote.`;
                setCouponError(minMsg);
                toast.error(minMsg);
                return;
            }
            setAppliedCoupon(coupon);
            setCouponInput(coupon.code);
            setCouponError('');
            toast.success(`${coupon.code} applied! You save ${formatItineraryAmount(res.discountAmount, currency, fxRates)}.`);
        },
        [appliedCoupon, basePrice, currency, fxRates]
    );

    const handleApplyManualCoupon = useCallback(
        async (e: React.FormEvent) => {
            e.preventDefault();
            const code = couponInput.trim().toUpperCase();
            if (!code) {
                setCouponError('Enter a promo code to apply.');
                return;
            }
            setCouponError('');

            // Check locally loaded coupons first for instant feedback
            const localMatch = displayedCoupons.find((c) => c.code.toUpperCase() === code);
            if (localMatch) {
                handleSelectCoupon(localMatch);
                return;
            }

            try {
                const res = await api.getPublicItineraryCoupons(id, { code, basePrice });
                if (res?.validation?.appliedCouponCode && res.validation.discountAmount > 0) {
                    const matchedFromApi = res.coupons?.find(
                        (c) => c.code.toUpperCase() === res.validation!.appliedCouponCode!.toUpperCase()
                    );
                    const synthetic: PublicCouponItem = matchedFromApi || {
                        id: `applied-${code}`,
                        code: res.validation.appliedCouponCode,
                        type: 'ToursOnly',
                        discountType: 'Price',
                        discountValue: res.validation.discountAmount,
                    };
                    setAppliedCoupon(synthetic);
                    toast.success(`${synthetic.code} applied! Saved ${formatItineraryAmount(res.validation.discountAmount, currency, fxRates)}.`);
                } else {
                    setCouponError(res?.validation?.invalidReason || 'Invalid or expired promo code.');
                }
            } catch {
                setCouponError('Invalid or expired promo code.');
            }
        },
        [couponInput, displayedCoupons, handleSelectCoupon, id, basePrice, currency, fxRates]
    );

    const scrollToElement = useCallback((elementId: string, openDayNum?: number) => {
        setActiveJumpId(elementId);
        if (openDayNum) {
            setOpenDays((prev) => ({ ...prev, [openDayNum]: true }));
        }
        requestAnimationFrame(() => {
            const el = document.getElementById(elementId);
            if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
    }, []);

    // Loading Skeleton
    if (isLoadingPkg && !effectivePkg) {
        return (
            <div className="min-h-screen bg-[#FBF7F0] pt-28 pb-16 px-4 sm:px-6">
                <div className="max-w-6xl mx-auto space-y-6 animate-pulse">
                    <div className="h-72 sm:h-96 rounded-3xl bg-stone-200/80" />
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                        <div className="lg:col-span-8 space-y-4">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                {[1, 2, 3, 4].map((n) => (
                                    <div key={n} className="h-24 rounded-2xl bg-white border border-[#EDE8DF]" />
                                ))}
                            </div>
                            <div className="h-44 rounded-3xl bg-white border border-[#EDE8DF]" />
                            <div className="h-64 rounded-3xl bg-white border border-[#EDE8DF]" />
                        </div>
                        <div className="lg:col-span-4">
                            <div className="h-96 rounded-3xl bg-white border border-[#EDE8DF]" />
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // Not Found State
    if (!effectivePkg) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-[#FBF7F0] px-4 pt-24 pb-16">
                <div className="max-w-md w-full bg-white rounded-3xl border border-[#EDE8DF] shadow-xl p-8 text-center">
                    <div className="size-16 rounded-2xl bg-amber-50 text-[#C9732A] flex items-center justify-center mx-auto mb-4">
                        <AlertTriangle size={32} />
                    </div>
                    <h1 className="font-display text-2xl font-bold text-stone-900 mb-2">
                        Itinerary Link Unavailable
                    </h1>
                    <p className="text-stone-600 text-sm leading-relaxed mb-6">
                        This travel proposal may have expired or been updated by your advisor. Reach out on WhatsApp and we will send your fresh link right away.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-3">
                        <a
                            href={`https://wa.me/${COMPANY_PHONE.length === 10 ? `91${COMPANY_PHONE}` : COMPANY_PHONE}?text=${encodeURIComponent('Hi SHRAWELLO Team, my itinerary link is showing unavailable. Please share the updated quote link.')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 min-h-[44px] rounded-xl bg-[#25D366] text-white font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#1EB958] transition-colors"
                        >
                            <Phone size={15} /> Chat on WhatsApp
                        </a>
                        <Link
                            to="/packages"
                            className="flex-1 min-h-[44px] rounded-xl border border-stone-200 text-stone-700 font-bold text-sm flex items-center justify-center hover:bg-stone-50 transition-colors"
                        >
                            Browse Packages
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    const pkg = effectivePkg;
    const displayTitle = cleanItineraryTitle(pkg.title);
    const clientName = pkg.client_name || tripDetails?.clientName || '';
    const durationLabel = formatTripDuration({ nights: totalNights, days: totalDays });
    const validityInfo = getValidityBadgeInfo(pkg.validity_date, tripDetails?.validityDays);
    const mealSummary = getMealPlanDisplay(tripDetails?.mealPlanCode, masterMealPlans, tripDetails?.mealPlanId);
    const activeStatus = localStatus || pkg.proposalStatus || pkg.itinerary_status;
    const isApproved = Boolean(approvalResult) || activeStatus === 'Approved';
    const isChangesRequested = !isApproved && (Boolean(feedbackSentNote) || activeStatus === 'Changes Requested');

    const whatsappHref = buildWhatsAppExpertUrl({
        title: displayTitle,
        priceFormatted: formatItineraryAmount(finalPrice, currency, fxRates),
        durationLabel,
        referenceId: approvalResult?.formattedLeadNumber,
    });

    const activeTestimonials = (cmsTestimonials || []).filter((t) => t.isActive !== false).slice(0, 3);
    const hasOverviewText = Boolean(pkg.description || pkg.overview);
    const hasTermsText = Boolean(pkg.terms_and_conditions);

    const navSections = [
        ...(hasOverviewText ? [{ id: 'itinerary-overview', label: 'Overview' }] : []),
        { id: 'itinerary-days', label: `Itinerary (${totalDays}D)` },
        ...(hotelsList.length > 0 || transfersList.length > 0 ? [{ id: 'itinerary-stays', label: 'Stays & Cab' }] : []),
        { id: 'itinerary-inclusions', label: 'Included' },
        ...(faqs.length > 0 || activeTestimonials.length > 0 ? [{ id: 'itinerary-trust', label: 'FAQs & Reviews' }] : []),
        { id: 'itinerary-terms', label: 'Terms' },
    ];

    return (
        <div
            ref={pageRootRef}
            className="min-h-screen bg-[#FBF7F0] text-stone-900 selection:bg-amber-200/70 pb-24 lg:pb-10"
        >
            <SEO
                title={`${displayTitle} | Personal Trip Proposal`}
                description={pkg.overview || pkg.description || `Review your personalized ${durationLabel} travel itinerary from SHRAWELLO Travel Hub.`}
            />

            {/* Accessible Top-Layer Dialogs */}
            <BookingConfirmDialog
                isOpen={isConfirmOpen}
                onClose={() => setIsConfirmOpen(false)}
                itineraryId={pkg.id}
                packageTitle={displayTitle}
                durationLabel={durationLabel}
                defaultName={clientName}
                defaultDate={tripDetails?.startDate || ''}
                defaultAdults={Number(tripDetails?.adults) || guestCount}
                defaultChildren={Number(tripDetails?.children) || 0}
                basePrice={basePrice}
                appliedCoupon={appliedCoupon}
                discountAmount={discountAmount}
                finalAmount={finalPrice}
                currency={currency}
                fxRates={fxRates}
                onSuccess={(res) => {
                    setApprovalResult(res);
                    setLocalStatus('Approved');
                    setIsConfirmOpen(false);
                }}
            />

            <RequestChangesDialog
                isOpen={isChangesOpen}
                onClose={() => setIsChangesOpen(false)}
                itineraryId={pkg.id}
                packageTitle={displayTitle}
                defaultName={clientName}
                onSuccess={(summary) => {
                    setFeedbackSentNote(summary);
                    setLocalStatus('Changes Requested');
                    setIsChangesOpen(false);
                }}
            />

            <PhotoLightboxDialog
                images={allPhotos}
                activeIndex={lightboxIdx}
                title={displayTitle}
                onClose={() => setLightboxIdx(null)}
                onSelectIndex={(idx) => setLightboxIdx(idx)}
            />

            {/* ── HERO COVER (Generous top padding clears floating PillNav cleanly) ── */}
            <section className="relative isolate hero-cover overflow-hidden bg-stone-900 pt-24 sm:pt-28 pb-10 sm:pb-14">
                <img
                    src={heroBannerUrl}
                    alt={`${displayTitle} destination banner`}
                    {...({ fetchpriority: 'high' } as any)}
                    className="absolute inset-0 w-full h-full object-cover -z-20 scale-[1.01]"
                />
                <div
                    aria-hidden="true"
                    className="absolute inset-0 -z-10 bg-gradient-to-t from-stone-950 via-stone-950/65 to-stone-950/40"
                />

                <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col gap-5">
                    {/* Top Badges & Utility Row */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            {clientName ? (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 backdrop-blur-md border border-amber-300/40 text-amber-200 text-xs font-semibold">
                                    <Sparkles size={13} /> Curated for {clientName}
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-white text-xs font-semibold">
                                    <Sparkles size={13} /> Handcrafted Trip Proposal
                                </span>
                            )}

                            {activeStatus && statusBadgeMap[activeStatus] && (
                                <span className={`inline-flex items-center px-2.5 py-1 rounded-full border text-xs font-bold no-print ${statusBadgeMap[activeStatus].classes}`}>
                                    {statusBadgeMap[activeStatus].label}
                                </span>
                            )}

                            {validityInfo && (
                                <span
                                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border backdrop-blur-md ${
                                        validityInfo.isUrgent
                                            ? 'bg-rose-500/25 border-rose-300/40 text-rose-100'
                                            : 'bg-emerald-500/20 border-emerald-300/35 text-emerald-100'
                                    }`}
                                >
                                    <Clock size={12} /> {validityInfo.label}
                                </span>
                            )}
                        </div>

                        {/* Non-overlapping Hero Action Utilities */}
                        <div className="flex items-center gap-2 no-print">
                            {allPhotos.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setLightboxIdx(0)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 text-white text-xs font-semibold transition-colors cursor-pointer"
                                >
                                    <Camera size={14} /> {allPhotos.length} Photo{allPhotos.length === 1 ? '' : 's'}
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={handleShareLink}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 text-white text-xs font-semibold transition-colors cursor-pointer"
                                title="Share itinerary link"
                            >
                                <Share2 size={14} /> <span className="hidden sm:inline">Share</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleDownloadPdf}
                                disabled={isGeneratingPdf}
                                aria-busy={isGeneratingPdf}
                                className="itinerary-action-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/95 hover:bg-white disabled:opacity-75 disabled:cursor-wait text-stone-900 text-xs font-bold shadow-sm cursor-pointer"
                            >
                                {isGeneratingPdf ? (
                                    <>
                                        <progress aria-label="Generating PDF" className="itinerary-pdf-spinner text-stone-900" />
                                        Preparing PDF...
                                    </>
                                ) : (
                                    <>
                                        <Download size={14} /> Download PDF
                                    </>
                                )}
                            </button>
                        </div>
                    </div>

                    {/* Title & Core Metadata */}
                    <div className="max-w-3xl space-y-3 pt-2">
                        <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold text-white tracking-tight leading-[1.12] [text-wrap:balance]">
                            {displayTitle}
                        </h1>

                        {/* Route Stops Path */}
                        {routeStops.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm text-white/90 font-medium">
                                <MapPin size={15} className="text-[#E8935B] shrink-0" />
                                {routeStops.map((stop, idx) => (
                                    <React.Fragment key={`${stop.name}-${idx}`}>
                                        <span className="px-2.5 py-0.5 rounded-lg bg-white/10 border border-white/15 backdrop-blur-sm">
                                            {stop.name}
                                            {stop.nights && stop.nights > 0 ? ` (${stop.nights}N)` : ''}
                                        </span>
                                        {idx < routeStops.length - 1 && (
                                            <ArrowRight size={13} className="text-white/50 shrink-0" />
                                        )}
                                    </React.Fragment>
                                ))}
                            </div>
                        )}

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm text-white/85 font-medium pt-1">
                            <span className="inline-flex items-center gap-1.5">
                                <Clock size={14} className="text-[#E8935B]" /> {durationLabel}
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                                <Users size={14} className="text-[#E8935B]" /> {guestCount} Guest{guestCount > 1 ? 's' : ''}
                            </span>
                            {tripDetails?.startDate && (
                                <span className="inline-flex items-center gap-1.5">
                                    <Calendar size={14} className="text-[#E8935B]" />
                                    {new Date(tripDetails.startDate).toLocaleDateString('en-IN', {
                                        day: 'numeric',
                                        month: 'short',
                                        year: 'numeric',
                                    })}
                                </span>
                            )}
                            {tripDetails?.roomSharing && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/20 text-xs">
                                    <BedDouble size={13} className="text-amber-300" />
                                    {tripDetails.roomSharing} Sharing
                                    {tripDetails.roomSharing === 'Triple' ? ' (+Extra Bed)' : ''}
                                </span>
                            )}
                            {tripDetails?.mealPlanCode && (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-300/30 text-emerald-100 text-xs">
                                    <Utensils size={12} /> {mealSummary.code} Meals
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </section>

            {/* ── COMPACT STICKY QUICK-JUMP NAVIGATION BAR ── */}
            <nav
                aria-label="Itinerary sections"
                className="sticky top-[70px] sm:top-[84px] z-30 bg-[#FBF7F0]/95 backdrop-blur-md border-b border-[#EDE8DF] shadow-2xs no-print"
            >
                <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-3">
                    <div className="itinerary-nav-scroller flex-1 items-center gap-1.5">
                        {navSections.map((sec) => {
                            const isActive = activeJumpId === sec.id;
                            return (
                                <button
                                    key={sec.id}
                                    type="button"
                                    onClick={() => scrollToElement(sec.id)}
                                    aria-current={isActive ? 'location' : undefined}
                                    className={`relative px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                                        isActive
                                            ? 'bg-stone-900 text-white'
                                            : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/60'
                                    }`}
                                >
                                    {sec.label}
                                </button>
                            );
                        })}

                        {totalDays > 1 && (
                            <div className="flex items-center gap-1 pl-2 ml-1 border-l border-[#DFD8CA]">
                                {Array.from({ length: totalDays }).map((_, idx) => {
                                    const dayNum = idx + 1;
                                    const dayTargetId = `itinerary-day-${dayNum}`;
                                    const isDayActive = activeJumpId === dayTargetId;
                                    return (
                                        <button
                                            key={dayNum}
                                            type="button"
                                            onClick={() => scrollToElement(dayTargetId, dayNum)}
                                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold tabular-nums transition-colors cursor-pointer ${
                                                isDayActive
                                                    ? 'bg-[#C9732A] text-white'
                                                    : 'bg-white border border-[#EDE8DF] text-stone-700 hover:border-[#C9732A]/60'
                                            }`}
                                        >
                                            D{dayNum}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </nav>

            {/* ── MAIN TWO-COLUMN CONTENT GRID ── */}
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* ── LEFT COLUMN (8 Cols): Itinerary & Details ── */}
                <div className="lg:col-span-8 space-y-10 min-w-0 print-full">

                    {/* Approved / Feedback Status Banner right at top when action already taken */}
                    {isApproved && (
                        <div className="rounded-3xl bg-emerald-50 border border-emerald-200 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-start gap-3.5">
                                <div className="size-11 rounded-2xl bg-emerald-100 text-[#2D6A4F] flex items-center justify-center shrink-0">
                                    <CheckCircle2 size={24} />
                                </div>
                                <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h2 className="font-display text-lg font-bold text-emerald-950">
                                            Proposal Confirmed &amp; Quote Locked
                                        </h2>
                                        {approvalResult?.formattedLeadNumber && (
                                            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-200/70 text-emerald-900 tabular-nums">
                                                Ref {approvalResult.formattedLeadNumber}
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs sm:text-sm text-emerald-900/80 mt-1 max-w-[65ch]">
                                        Our senior trip advisor will call you within 2 business hours to verify hotel room allocation and share booking vouchers.
                                    </p>
                                </div>
                            </div>
                            <a
                                href={whatsappHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="shrink-0 min-h-[42px] px-4 rounded-xl bg-[#25D366] hover:bg-[#1EB958] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                            >
                                <Phone size={14} /> Message Advisor
                            </a>
                        </div>
                    )}

                    {isChangesRequested && (
                        <div className="rounded-3xl bg-amber-50 border border-amber-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-start gap-3">
                                <div className="size-10 rounded-xl bg-amber-100 text-[#C9732A] flex items-center justify-center shrink-0">
                                    <MessageSquare size={20} />
                                </div>
                                <div>
                                    <h2 className="font-display text-base font-bold text-amber-950">
                                        Customization Request Received
                                    </h2>
                                    <p className="text-xs text-amber-900/80 mt-0.5">
                                        {feedbackSentNote || pkg.proposalFeedback || 'Our trip designer is preparing an updated quote for you.'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsConfirmOpen(true)}
                                className="shrink-0 px-4 py-2 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold transition-colors cursor-pointer"
                            >
                                Lock Current Quote Instead
                            </button>
                        </div>
                    )}

                    {/* 4-Tile At-a-Glance Value Strip */}
                    <section aria-label="Trip highlights at a glance" className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-white rounded-2xl border border-[#EDE8DF] p-4 shadow-2xs">
                            <div className="size-8 rounded-xl bg-amber-50 text-[#C9732A] flex items-center justify-center mb-2.5">
                                <Clock size={16} />
                            </div>
                            <p className="text-[11px] font-semibold text-stone-500">Trip Duration</p>
                            <p className="text-sm font-bold text-stone-900 mt-0.5 tabular-nums">{durationLabel}</p>
                        </div>

                        <div className="bg-white rounded-2xl border border-[#EDE8DF] p-4 shadow-2xs">
                            <div className="size-8 rounded-xl bg-[#FBECE2] text-[#C9732A] flex items-center justify-center mb-2.5">
                                <BedDouble size={16} />
                            </div>
                            <p className="text-[11px] font-semibold text-stone-500">Accommodation</p>
                            <p className="text-sm font-bold text-stone-900 mt-0.5 tabular-nums">
                                {hotelsList.length > 0 ? `${hotelsList.length} Stay${hotelsList.length > 1 ? 's' : ''}` : `${totalNights} Night${totalNights !== 1 ? 's' : ''}`}
                                {tripDetails?.roomSharing ? ` • ${tripDetails.roomSharing}` : ''}
                            </p>
                        </div>

                        <div className="bg-white rounded-2xl border border-[#EDE8DF] p-4 shadow-2xs">
                            <div className="size-8 rounded-xl bg-emerald-50 text-[#2D6A4F] flex items-center justify-center mb-2.5">
                                <Utensils size={16} />
                            </div>
                            <p className="text-[11px] font-semibold text-stone-500">Meal Plan</p>
                            <p className="text-sm font-bold text-stone-900 mt-0.5 truncate" title={mealSummary.full}>
                                {mealSummary.code} • {mealSummary.name}
                            </p>
                        </div>

                        <div className="bg-white rounded-2xl border border-[#EDE8DF] p-4 shadow-2xs">
                            <div className="size-8 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center mb-2.5">
                                <Car size={16} />
                            </div>
                            <p className="text-[11px] font-semibold text-stone-500">Transfers</p>
                            <p className="text-sm font-bold text-stone-900 mt-0.5 tabular-nums">
                                {transfersList.length > 0
                                    ? `${transfersList.length} Included`
                                    : 'Private Cab & Tours'}
                            </p>
                        </div>
                    </section>

                    {/* Photo Showcase Strip (when >1 photos exist) */}
                    {allPhotos.length > 1 && (
                        <section aria-label="Destination photo gallery" className="no-print">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                {allPhotos.slice(0, 4).map((photoUrl, idx) => {
                                    const isLastOverlay = idx === 3 && allPhotos.length > 4;
                                    return (
                                        <button
                                            key={`${photoUrl}-${idx}`}
                                            type="button"
                                            onClick={() => setLightboxIdx(idx)}
                                            className="group relative aspect-[16/10] rounded-2xl overflow-hidden border border-[#EDE8DF] bg-stone-100 cursor-pointer focus-visible:outline-2"
                                        >
                                            <img
                                                src={photoUrl}
                                                alt={`${displayTitle} preview ${idx + 1}`}
                                                loading="lazy"
                                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                            />
                                            {isLastOverlay && (
                                                <div className="absolute inset-0 bg-stone-950/60 flex items-center justify-center text-white text-xs font-bold gap-1.5">
                                                    <Camera size={14} /> +{allPhotos.length - 3} Photos
                                                </div>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        </section>
                    )}

                    {/* Trip Overview */}
                    {hasOverviewText && (
                        <section
                            id="itinerary-overview"
                            className="itinerary-section bg-white rounded-3xl border border-[#EDE8DF] p-6 sm:p-7 shadow-2xs"
                        >
                            <h2 className="font-display text-xl font-bold text-stone-900 mb-3">
                                Trip Overview
                            </h2>
                            <p className="text-stone-600 text-sm sm:text-[15px] leading-relaxed max-w-[65ch] whitespace-pre-line">
                                {pkg.description || pkg.overview}
                            </p>
                        </section>
                    )}

                    {/* Day-by-Day Itinerary Section (Searchable native <details> accordion) */}
                    <section
                        id="itinerary-days"
                        aria-labelledby="itinerary-days-heading"
                        className="itinerary-section space-y-5"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h2 id="itinerary-days-heading" className="font-display text-2xl font-bold text-stone-900">
                                    Your Day-by-Day Plan
                                </h2>
                                <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
                                    Tap any day to expand details, hotel stays, and insider tips.
                                </p>
                            </div>
                            {totalDays > 1 && (
                                <button
                                    type="button"
                                    aria-expanded={allDaysExpanded}
                                    onClick={toggleAllDays}
                                    className="px-3.5 py-2 rounded-xl bg-white border border-[#EDE8DF] hover:border-[#C9732A] text-xs font-bold text-stone-700 transition-colors cursor-pointer no-print"
                                >
                                    {allDaysExpanded ? 'Collapse All Days' : `Expand All (${totalDays} Days)`}
                                </button>
                            )}
                        </div>

                        {hasBuilderData ? (
                            <div className="space-y-4">
                                {Array.from({ length: totalDays }).map((_, dIdx) => {
                                    const day = dIdx + 1;
                                    const dayItems = items
                                        .filter((i: any) => i.day === day)
                                        .sort((a: any, b: any) => (a.time || '').localeCompare(b.time || ''));
                                    const meta = dayMeta?.[day];
                                    const dayHotel = dayItems.find(
                                        (i: any) => i.type === 'hotel' && !/check-out/i.test(i.title || '')
                                    );
                                    const dayTitle =
                                        meta?.theme ||
                                        meta?.title ||
                                        dayItems.find((i: any) => i.type === 'activity')?.title ||
                                        (day === 1 ? 'Arrival & Welcome' : `Day ${day} Exploration`);
                                    const isOpen = Boolean(openDays[day]);

                                    return (
                                        <details
                                            key={day}
                                            id={`itinerary-day-${day}`}
                                            open={isOpen}
                                            onToggle={(e) => {
                                                const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
                                                setOpenDays((prev) =>
                                                    prev[day] === nextOpen ? prev : { ...prev, [day]: nextOpen }
                                                );
                                            }}
                                            className={`itinerary-details itinerary-section group bg-white rounded-3xl border border-[#EDE8DF] shadow-2xs overflow-hidden ${
                                                dIdx > 0 ? 'page-break-before' : ''
                                            }`}
                                        >
                                            {/* NOTE: No heading tags inside <summary> per accessibility guidance */}
                                            <summary className="p-4 sm:p-5 flex items-center gap-3.5 hover:bg-[#FBF7F0]/60 transition-colors select-none">
                                                <div className="size-11 rounded-2xl bg-stone-900 group-open:bg-[#C9732A] text-white flex flex-col items-center justify-center shrink-0 transition-colors shadow-xs">
                                                    <span className="text-[9px] font-bold uppercase tracking-wider text-white/75 leading-none">
                                                        Day
                                                    </span>
                                                    <span className="text-base font-black leading-tight tabular-nums">
                                                        {day}
                                                    </span>
                                                </div>

                                                <div className="flex-1 min-w-0">
                                                    <span className="block font-display text-base sm:text-lg font-bold text-stone-900 truncate">
                                                        {dayTitle}
                                                    </span>
                                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500 mt-0.5">
                                                        <span>
                                                            {dayItems.length === 0
                                                                ? 'Leisure Day'
                                                                : `${dayItems.length} scheduled item${dayItems.length > 1 ? 's' : ''}`}
                                                        </span>
                                                        {dayHotel && (
                                                            <span className="inline-flex items-center gap-1 text-[#9A4E12] font-semibold">
                                                                <Hotel size={12} /> {dayHotel.title}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                <span
                                                    aria-hidden="true"
                                                    className="size-8 rounded-full bg-stone-100 group-open:bg-[#FBECE2] text-stone-500 group-open:text-[#C9732A] flex items-center justify-center shrink-0 transition-transform duration-200 group-open:rotate-180"
                                                >
                                                    <ChevronDown size={16} />
                                                </span>
                                            </summary>

                                            <div className="px-4 sm:px-6 pb-5 pt-2 border-t border-[#F2ECE2] space-y-4">
                                                {meta?.image && (
                                                    <div className="aspect-[21/9] w-full rounded-2xl overflow-hidden bg-stone-100">
                                                        <img
                                                            src={meta.image}
                                                            alt={`Day ${day} highlight`}
                                                            loading="lazy"
                                                            className="w-full h-full object-cover"
                                                        />
                                                    </div>
                                                )}

                                                {dayItems.length > 0 ? (
                                                    <div className="space-y-3 pl-3 sm:pl-4 border-l-2 border-[#EDE8DF]">
                                                        {dayItems.map((item: any) => {
                                                            const cfg = getItemCategoryConfig(item.type);
                                                            const isHotel = item.type === 'hotel';
                                                            const sharing = item.roomSharing || tripDetails?.roomSharing || 'Double';
                                                            const isTriple = sharing === 'Triple';
                                                            const itemMeal = getMealPlanDisplay(
                                                                item.mealPlanCode || tripDetails?.mealPlanCode,
                                                                masterMealPlans,
                                                                item.mealPlanId
                                                            );
                                                            const roomTypeName =
                                                                masterRoomTypes?.find((r: any) => r.id === item.roomTypeId)?.name ||
                                                                'Deluxe Room';

                                                            return (
                                                                <div
                                                                    key={item.id}
                                                                    className={`relative rounded-2xl border p-4 overflow-hidden ${cfg.cardBg}`}
                                                                >
                                                                    <div className={`absolute left-0 top-0 bottom-0 w-1 ${cfg.accentBar}`} />
                                                                    <div className="flex items-start gap-3 pl-1.5">
                                                                        <div className={`size-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${cfg.iconBg}`}>
                                                                            {renderItemTypeIcon(item.type)}
                                                                        </div>
                                                                        <div className="flex-1 min-w-0">
                                                                            <div className="flex flex-wrap items-center gap-2 mb-1">
                                                                                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${cfg.badge}`}>
                                                                                    {cfg.label}
                                                                                </span>
                                                                                {item.time && (
                                                                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-500 tabular-nums">
                                                                                        <Clock size={12} /> {item.time}
                                                                                    </span>
                                                                                )}
                                                                                {item.duration && (
                                                                                    <span className="text-xs text-stone-400 font-medium">
                                                                                        • {item.duration}
                                                                                    </span>
                                                                                )}
                                                                            </div>

                                                                            <h3 className="font-bold text-stone-900 text-sm sm:text-[15px] leading-snug">
                                                                                {item.title}
                                                                            </h3>

                                                                            {item.description && (
                                                                                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed mt-1 max-w-[65ch]">
                                                                                    {item.description}
                                                                                </p>
                                                                            )}

                                                                            {isHotel && (
                                                                                <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-2.5 border-t border-[#F3DFD3]">
                                                                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-700 bg-white border border-stone-200 px-2.5 py-0.5 rounded-lg">
                                                                                        <BedDouble size={12} className="text-[#C9732A]" /> {roomTypeName}
                                                                                    </span>
                                                                                    <span
                                                                                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-lg border ${
                                                                                            isTriple
                                                                                                ? 'bg-amber-100/80 text-amber-950 border-amber-300'
                                                                                                : 'bg-white text-stone-700 border-stone-200'
                                                                                        }`}
                                                                                    >
                                                                                        <Users size={12} /> {sharing} Sharing
                                                                                        {isTriple ? ' (+Extra Bed)' : ''}
                                                                                    </span>
                                                                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2D6A4F] bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-lg">
                                                                                        <Utensils size={11} /> {itemMeal.full}
                                                                                    </span>
                                                                                    {item.quantity && item.quantity > 1 && (
                                                                                        <span className="text-[11px] font-semibold text-sky-900 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-lg tabular-nums">
                                                                                            {item.quantity} Rooms
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                ) : (
                                                    <div className="py-4 px-5 rounded-2xl border border-dashed border-stone-200 bg-stone-50 text-stone-500 text-xs font-semibold text-center">
                                                        Free day at leisure to relax or explore on your own.
                                                    </div>
                                                )}

                                                {meta?.notes && (
                                                    <div className="rounded-2xl bg-amber-50/80 border border-amber-200/80 px-4 py-3 text-xs text-amber-950 flex items-start gap-2">
                                                        <Sparkles size={14} className="text-[#C9732A] shrink-0 mt-0.5" />
                                                        <p className="leading-relaxed">
                                                            <strong className="font-bold">Travel Tip:</strong> {meta.notes}
                                                        </p>
                                                    </div>
                                                )}
                                            </div>
                                        </details>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {(pkg.itinerary || []).map((day: any, idx: number) => {
                                    const dayNum = day.day || idx + 1;
                                    return (
                                        <details
                                            key={idx}
                                            id={`itinerary-day-${dayNum}`}
                                            open={Boolean(openDays[dayNum])}
                                            onToggle={(e) => {
                                                const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
                                                setOpenDays((prev) => ({ ...prev, [dayNum]: nextOpen }));
                                            }}
                                            className="itinerary-details itinerary-section bg-white rounded-3xl border border-[#EDE8DF] p-5 shadow-2xs"
                                        >
                                            <summary className="flex items-center justify-between gap-3 select-none">
                                                <span className="font-display font-bold text-stone-900 text-base">
                                                    Day {dayNum}: {day.title}
                                                </span>
                                                <ChevronDown size={16} className="text-stone-400 shrink-0" />
                                            </summary>
                                            <p className="text-stone-600 text-sm leading-relaxed whitespace-pre-wrap pt-3 mt-3 border-t border-stone-100 max-w-[65ch]">
                                                {day.desc}
                                            </p>
                                        </details>
                                    );
                                })}
                            </div>
                        )}
                    </section>

                    {/* Stays & Included Transfers Summary */}
                    {(hotelsList.length > 0 || transfersList.length > 0) && (
                        <section id="itinerary-stays" className="itinerary-section space-y-5">
                            <h2 className="font-display text-2xl font-bold text-stone-900">
                                Handpicked Stays &amp; Transfers
                            </h2>

                            {hotelsList.length > 0 && (
                                <div className="bg-white rounded-3xl border border-[#EDE8DF] overflow-hidden shadow-2xs">
                                    <div className="px-5 py-3.5 bg-[#FBF7F0] border-b border-[#EDE8DF] flex items-center gap-2 text-xs font-bold text-stone-700">
                                        <Hotel size={15} className="text-[#C9732A]" /> Hotel &amp; Resort Lineup
                                    </div>
                                    <div className="divide-y divide-[#F2ECE2]">
                                        {hotelsList.map((hotel: any) => {
                                            const sharing = hotel.roomSharing || tripDetails?.roomSharing || 'Double';
                                            const isTriple = sharing === 'Triple';
                                            const mealInfo = getMealPlanDisplay(
                                                hotel.mealPlanCode || tripDetails?.mealPlanCode,
                                                masterMealPlans,
                                                hotel.mealPlanId
                                            );
                                            const roomType =
                                                masterRoomTypes?.find((r: any) => r.id === hotel.roomTypeId)?.name ||
                                                'Deluxe Room';

                                            return (
                                                <div
                                                    key={hotel.id}
                                                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FBF7F0]/50 transition-colors"
                                                >
                                                    <div className="flex items-start gap-3 min-w-0">
                                                        <div className="size-10 rounded-xl bg-[#FBECE2] text-[#9A4E12] flex items-center justify-center font-bold text-xs shrink-0 tabular-nums">
                                                            Day {hotel.day}
                                                        </div>
                                                        <div className="min-w-0">
                                                            <h3 className="font-bold text-stone-900 text-sm sm:text-base truncate">
                                                                {hotel.title}
                                                            </h3>
                                                            <p className="text-xs text-stone-500 mt-0.5">
                                                                {roomType} • Check-in Day {hotel.day}
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-2 pl-[52px] sm:pl-0">
                                                        <span
                                                            className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border ${
                                                                isTriple
                                                                    ? 'bg-amber-50 text-amber-950 border-amber-300'
                                                                    : 'bg-stone-50 text-stone-700 border-stone-200'
                                                            }`}
                                                        >
                                                            {sharing} Sharing{isTriple ? ' (+Extra Bed)' : ''}
                                                        </span>
                                                        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-50 text-[#2D6A4F] border border-emerald-200">
                                                            {mealInfo.full}
                                                        </span>
                                                        {hotel.quantity && hotel.quantity > 1 && (
                                                            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-sky-50 text-sky-900 border border-sky-200 tabular-nums">
                                                                {hotel.quantity} Rooms
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                    {(tripDetails?.roomSharing === 'Triple' ||
                                        hotelsList.some((i: any) => i.roomSharing === 'Triple')) && (
                                        <div className="bg-amber-50/90 border-t border-amber-200 px-5 py-3 text-xs text-amber-950 leading-relaxed">
                                            <strong>Triple Sharing Note:</strong> Room is allocated for 3 guests with 1 Double/Twin Bed plus 1 Rollaway or Foldable Extra Bed with mattress as per hotel policy.
                                        </div>
                                    )}
                                </div>
                            )}

                            {transfersList.length > 0 && (
                                <div className="bg-white rounded-3xl border border-[#EDE8DF] overflow-hidden shadow-2xs">
                                    <div className="px-5 py-3.5 bg-[#FBF7F0] border-b border-[#EDE8DF] flex items-center gap-2 text-xs font-bold text-stone-700">
                                        <Car size={15} className="text-[#2D6A4F]" /> Included Transfers &amp; Transit
                                    </div>
                                    <div className="divide-y divide-[#F2ECE2]">
                                        {transfersList.map((t: any) => (
                                            <div key={t.id} className="p-4 sm:px-5 flex items-start gap-3">
                                                <span className="px-2.5 py-1 rounded-lg bg-stone-100 text-stone-700 text-[11px] font-bold shrink-0 tabular-nums">
                                                    Day {t.day}
                                                </span>
                                                <div className="min-w-0">
                                                    <h3 className="text-sm font-bold text-stone-900">{t.title}</h3>
                                                    {t.description && (
                                                        <p className="text-xs text-stone-500 mt-0.5 max-w-[65ch]">{t.description}</p>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </section>
                    )}

                    {/* Inclusions, Exclusions & Why Shrawello */}
                    <section id="itinerary-inclusions" className="itinerary-section space-y-6">
                        <h2 className="font-display text-2xl font-bold text-stone-900">
                            What&apos;s Included in Your Quote
                        </h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                            <div className="bg-emerald-50/60 border border-emerald-200/70 rounded-3xl p-5 sm:p-6">
                                <h3 className="text-[#2D6A4F] font-display font-bold flex items-center gap-2 mb-3.5 text-base">
                                    <ShieldCheck size={18} /> Included in Package
                                </h3>
                                <ul className="space-y-2.5 text-emerald-950/85 text-xs sm:text-sm font-medium">
                                    {(pkg.included || []).map((inc, i) => (
                                        <li key={i} className="flex items-start gap-2">
                                            <Check size={15} className="mt-0.5 shrink-0 text-[#2D6A4F]" />
                                            <span>{inc}</span>
                                        </li>
                                    ))}
                                    {(!pkg.included || pkg.included.length === 0) && (
                                        <li className="text-emerald-700/70 italic">All planned stays &amp; scheduled transfers included.</li>
                                    )}
                                </ul>
                            </div>

                            <div className="bg-rose-50/50 border border-rose-200/70 rounded-3xl p-5 sm:p-6">
                                <h3 className="text-rose-900 font-display font-bold flex items-center gap-2 mb-3.5 text-base">
                                    <X size={17} /> Not Included
                                </h3>
                                <ul className="space-y-2.5 text-rose-950/80 text-xs sm:text-sm font-medium">
                                    {(pkg.notIncluded || []).map((exc, i) => (
                                        <li key={i} className="flex items-start gap-2">
                                            <span className="mt-0.5 shrink-0 text-rose-500 font-bold">×</span>
                                            <span>{exc}</span>
                                        </li>
                                    ))}
                                    {(!pkg.notIncluded || pkg.notIncluded.length === 0) && (
                                        <li className="text-rose-700/70 italic">Personal expenses &amp; optional upgrades.</li>
                                    )}
                                </ul>
                            </div>
                        </div>

                        {/* Traveler Assurance Ribbon */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {[
                                { title: 'Zero Hidden Fees', desc: 'All taxes & driver bata clearly itemized' },
                                { title: 'Verified Properties', desc: 'Clean, quality-checked hotels & vehicles' },
                                { title: '24x7 Trip Concierge', desc: 'Live WhatsApp assistance throughout trip' },
                                { title: 'Price Lock Guarantee', desc: 'Lock rate today while rooms are confirmed' },
                            ].map((pill) => (
                                <div key={pill.title} className="bg-white rounded-2xl border border-[#EDE8DF] p-3.5 shadow-2xs">
                                    <p className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                                        <CheckCircle2 size={14} className="text-[#2D6A4F] shrink-0" /> {pill.title}
                                    </p>
                                    <p className="text-[11px] text-stone-500 mt-1 leading-snug">{pill.desc}</p>
                                </div>
                            ))}
                        </div>
                    </section>

                    {/* Trip FAQs & Verified Traveler Reviews */}
                    {(faqs.length > 0 || activeTestimonials.length > 0) && (
                        <section id="itinerary-trust" className="itinerary-section space-y-8">
                            {faqs.length > 0 && (
                                <div className="space-y-3">
                                    <h2 className="font-display text-2xl font-bold text-stone-900">
                                        Frequently Asked Questions
                                    </h2>
                                    <div className="space-y-2.5">
                                        {faqs.map((faq: { q: string; a: string }, idx: number) => (
                                            <details
                                                key={idx}
                                                className="itinerary-details group bg-white rounded-2xl border border-[#EDE8DF] p-4 shadow-2xs"
                                            >
                                                <summary className="flex items-center justify-between gap-3 text-sm font-bold text-stone-900">
                                                    <span>{faq.q}</span>
                                                    <ChevronDown size={16} className="text-stone-400 shrink-0 transition-transform group-open:rotate-180" />
                                                </summary>
                                                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed pt-3 mt-3 border-t border-stone-100 max-w-[65ch]">
                                                    {faq.a}
                                                </p>
                                            </details>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {activeTestimonials.length > 0 && (
                                <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-2xs space-y-5">
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#F2ECE2]">
                                        <div>
                                            <h2 className="font-display text-xl font-bold text-stone-900">
                                                Loved by 4,500+ Happy Travelers
                                            </h2>
                                            <p className="text-xs text-stone-500 mt-0.5">
                                                Verified reviews from families, couples &amp; corporate groups
                                            </p>
                                        </div>
                                        <div className="inline-flex items-center gap-2 bg-[#FBF7F0] border border-[#EDE8DF] px-3.5 py-2 rounded-xl shrink-0">
                                            <div className="flex text-amber-500">
                                                {[1, 2, 3, 4, 5].map((s) => (
                                                    <Star key={s} size={13} fill="currentColor" />
                                                ))}
                                            </div>
                                            <span className="text-xs font-black text-stone-900 tabular-nums">4.8 / 5</span>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                        {activeTestimonials.map((rev) => (
                                            <div
                                                key={rev.id}
                                                className="rounded-2xl bg-[#FBF7F0] border border-[#EDE8DF] p-4 flex flex-col justify-between gap-3"
                                            >
                                                <p className="text-xs text-stone-700 leading-relaxed italic">
                                                    &ldquo;{rev.text}&rdquo;
                                                </p>
                                                <div>
                                                    <p className="text-xs font-bold text-stone-900">{rev.customerName}</p>
                                                    <p className="text-[11px] text-stone-500">{rev.location}</p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </section>
                    )}

                    {/* Key Highlights + Collapsible Searchable Terms & Cancellation Policy */}
                    <section
                        id="itinerary-terms"
                        className="itinerary-section bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-2xs space-y-4"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 className="font-display text-lg font-bold text-stone-900 flex items-center gap-2">
                                <FileText size={18} className="text-[#C9732A]" /> Booking Policy &amp; Terms
                            </h2>
                            <span className="text-xs font-semibold text-[#2D6A4F] bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                                Transparent Guidelines
                            </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                            <div className="rounded-2xl bg-[#FBF7F0] border border-[#EDE8DF] p-3.5">
                                <p className="font-bold text-stone-900 mb-1">1. Quote Validity</p>
                                <p className="text-stone-600 leading-relaxed">
                                    {validityInfo?.label || 'Rates are valid for 7 days subject to room availability at confirmation.'}
                                </p>
                            </div>
                            <div className="rounded-2xl bg-[#FBF7F0] border border-[#EDE8DF] p-3.5">
                                <p className="font-bold text-stone-900 mb-1">2. Easy Lock-In</p>
                                <p className="text-stone-600 leading-relaxed">
                                    Confirm your slot today; our team verifies live hotel availability before collecting advance.
                                </p>
                            </div>
                            <div className="rounded-2xl bg-[#FBF7F0] border border-[#EDE8DF] p-3.5">
                                <p className="font-bold text-stone-900 mb-1">3. Flexible Support</p>
                                <p className="text-stone-600 leading-relaxed">
                                    Need date adjustments or room upgrades? Request edits anytime before final ticketing.
                                </p>
                            </div>
                        </div>

                        {hasTermsText && (
                            <details className="itinerary-details group rounded-2xl bg-stone-50 border border-stone-200/80 px-4 py-3">
                                <summary className="flex items-center justify-between gap-2 text-xs font-bold text-stone-700 select-none">
                                    <span>Read Full Terms, Conditions &amp; Cancellation Policy</span>
                                    <ChevronDown size={15} className="text-stone-500 shrink-0 transition-transform group-open:rotate-180" />
                                </summary>
                                <div className="pt-3 mt-3 border-t border-stone-200/80 text-xs text-stone-600 leading-relaxed whitespace-pre-line max-w-[75ch]">
                                    {pkg.terms_and_conditions}
                                </div>
                            </details>
                        )}
                    </section>

                    {/* Payment Trust Logos Strip (PublicLayout renders the single site footer below) */}
                    <div className="rounded-3xl bg-white border border-[#EDE8DF] p-5 shadow-2xs">
                        <PaymentLogos />
                    </div>
                </div>

                {/* ── RIGHT COLUMN (4 Cols): Sticky Conversion Card ── */}
                <aside aria-label="Booking summary and actions" className="lg:col-span-4 relative z-10 no-print">
                    <div className="sticky top-28 bg-white rounded-3xl shadow-xl shadow-stone-900/8 border border-[#EDE8DF] p-6 space-y-5 max-h-[calc(100dvh-8rem)] overflow-y-auto custom-scrollbar">

                        {/* Per-Person & Total Price Anchor */}
                        <div className="pb-4 border-b border-[#F2ECE2]">
                            <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-xs font-bold text-stone-500">
                                    {guestCount > 1 ? 'Per Person Quote' : 'Total Package Quote'}
                                </span>
                                <span className="text-[11px] font-bold text-[#2D6A4F] bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                    All Taxes Included
                                </span>
                            </div>

                            <div className="flex items-baseline gap-2">
                                <span className="font-display text-3xl sm:text-4xl font-black text-stone-900 tracking-tight tabular-nums">
                                    {formatItineraryAmount(guestCount > 1 ? perPersonFinal : finalPrice, currency, fxRates)}
                                </span>
                                {guestCount > 1 && (
                                    <span className="text-xs font-bold text-stone-500">/ person</span>
                                )}
                                {discountAmount > 0 && (
                                    <span className="text-sm text-stone-400 line-through font-semibold tabular-nums">
                                        {formatItineraryAmount(guestCount > 1 ? perPersonBase : basePrice, currency, fxRates)}
                                    </span>
                                )}
                            </div>

                            {guestCount > 1 && (
                                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-stone-600">
                                    <span>
                                        Total for {guestCount} Guests:{' '}
                                        <strong className="text-stone-900 tabular-nums">
                                            {formatItineraryAmount(finalPrice, currency, fxRates)}
                                        </strong>
                                    </span>
                                    {discountAmount > 0 && (
                                        <span className="text-stone-400 line-through tabular-nums">
                                            {formatItineraryAmount(basePrice, currency, fxRates)}
                                        </span>
                                    )}
                                </div>
                            )}

                            {discountAmount > 0 && appliedCoupon && (
                                <div className="mt-2.5 flex items-center justify-between rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-bold text-[#2D6A4F]">
                                    <span>Deal {appliedCoupon.code} applied</span>
                                    <span className="tabular-nums">
                                        Save {formatItineraryAmount(discountAmount, currency, fxRates)}
                                    </span>
                                </div>
                            )}

                            <p className="mt-2.5 text-[11px] font-semibold text-stone-600 bg-[#FBF7F0] border border-[#EDE8DF] rounded-xl px-3 py-2 flex items-center justify-between">
                                <span>Easy EMI option available</span>
                                <span className="font-bold text-stone-900 tabular-nums">
                                    from {formatItineraryAmount(emiEstimate, currency, fxRates)}/mo
                                </span>
                            </p>
                        </div>

                        {/* Interactive Promo Deals (1-tap apply + manual code) */}
                        {!isApproved && displayedCoupons.length > 0 && (
                            <div className="space-y-2.5 pb-4 border-b border-[#F2ECE2]">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold text-stone-700 flex items-center gap-1.5">
                                        <Tag size={13} className="text-[#C9732A]" /> Apply a Promo Deal
                                    </span>
                                    {appliedCoupon && (
                                        <button
                                            type="button"
                                            onClick={() => setAppliedCoupon(null)}
                                            className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                                        >
                                            Remove
                                        </button>
                                    )}
                                </div>

                                <div className="flex flex-wrap gap-1.5">
                                    {displayedCoupons.slice(0, 3).map((coupon) => {
                                        const isSelected = appliedCoupon?.code.toUpperCase() === coupon.code.toUpperCase();
                                        const discLabel =
                                            String(coupon.discountType).toLowerCase() === 'percentage'
                                                ? `${coupon.discountValue}% OFF`
                                                : `${formatItineraryAmount(coupon.discountValue, currency, fxRates)} OFF`;
                                        return (
                                            <button
                                                key={coupon.id}
                                                type="button"
                                                onClick={() => handleSelectCoupon(coupon)}
                                                aria-pressed={isSelected}
                                                className={`px-2.5 py-1.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-1.5 text-xs ${
                                                    isSelected
                                                        ? 'bg-[#2D6A4F] border-[#2D6A4F] text-white font-bold shadow-xs'
                                                        : 'bg-[#FBF7F0] border-[#EDE8DF] text-stone-800 hover:border-[#C9732A] font-semibold'
                                                }`}
                                            >
                                                <Ticket size={12} className={isSelected ? 'text-amber-300' : 'text-[#C9732A]'} />
                                                <span className="font-mono text-[11px]">{coupon.code}</span>
                                                <span className={`text-[10px] px-1.5 py-0.5 rounded ${isSelected ? 'bg-white/20 text-white' : 'bg-white text-[#2D6A4F] font-bold'}`}>
                                                    {discLabel}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>

                                <form onSubmit={handleApplyManualCoupon} className="flex gap-1.5">
                                    <label htmlFor="manual-coupon-code" className="sr-only">Promo code</label>
                                    <input
                                        id="manual-coupon-code"
                                        type="text"
                                        value={couponInput}
                                        onChange={(e) => {
                                            setCouponInput(e.target.value.toUpperCase());
                                            setCouponError('');
                                        }}
                                        placeholder="Have another code?"
                                        className="flex-1 min-w-0 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold uppercase text-stone-800 placeholder:normal-case placeholder:text-stone-400 outline-none focus:ring-2 focus:ring-[#C9732A]"
                                    />
                                    <button
                                        type="submit"
                                        className="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
                                    >
                                        Apply
                                    </button>
                                </form>
                                {couponError && (
                                    <p className="text-[11px] font-medium text-rose-600">{couponError}</p>
                                )}
                            </div>
                        )}

                        {/* Compact Trip Snapshot */}
                        <div className="space-y-1.5 text-xs">
                            {[
                                { label: 'Duration', value: durationLabel },
                                { label: 'Travelers', value: `${guestCount} Guest${guestCount > 1 ? 's' : ''}` },
                                {
                                    label: 'Destinations',
                                    value: routeStops.length > 0 ? routeStops.map((s) => s.name).join(' → ') : 'Custom Route',
                                },
                                ...(tripDetails?.roomSharing
                                    ? [{
                                        label: 'Room Sharing',
                                        value: tripDetails.roomSharing === 'Triple' ? 'Triple (+Extra Bed)' : `${tripDetails.roomSharing} Sharing`,
                                    }]
                                    : []),
                                ...(tripDetails?.mealPlanCode
                                    ? [{ label: 'Meals', value: mealSummary.full }]
                                    : []),
                                ...(tripDetails?.roomsCount
                                    ? [{ label: 'Rooms', value: `${tripDetails.roomsCount} Room${tripDetails.roomsCount > 1 ? 's' : ''}` }]
                                    : []),
                            ].map((row) => (
                                <div key={row.label} className="flex items-start justify-between gap-3 py-1 border-b border-stone-100 last:border-0">
                                    <span className="text-stone-500 shrink-0">{row.label}</span>
                                    <span className="font-bold text-stone-900 text-right truncate max-w-[190px]" title={row.value}>
                                        {row.value}
                                    </span>
                                </div>
                            ))}
                        </div>

                        {/* Primary & Secondary Conversion CTAs */}
                        {isApproved ? (
                            <div className="space-y-3">
                                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-center space-y-1.5">
                                    <CheckCircle2 size={28} className="text-[#2D6A4F] mx-auto" />
                                    <p className="font-display font-bold text-emerald-950 text-sm">
                                        Quote Locked Successfully
                                    </p>
                                    {approvalResult?.formattedLeadNumber && (
                                        <p className="text-xs font-bold text-[#2D6A4F] tabular-nums">
                                            Reference: {approvalResult.formattedLeadNumber}
                                        </p>
                                    )}
                                    <p className="text-xs text-emerald-800/80">
                                        Our team is confirming room availability and will reach out shortly.
                                    </p>
                                </div>

                                {/* Safe Public Advance Payment Details (only shown if configured in Settings) */}
                                {(approvalResult?.paymentInfo?.upiId || approvalResult?.paymentInfo?.bankAccountNumber) && (
                                    <div className="rounded-2xl bg-[#FBF7F0] border border-[#EDE8DF] p-3.5 text-xs space-y-1.5">
                                        <p className="font-bold text-stone-900">Optional Token Advance Details</p>
                                        {approvalResult.paymentInfo.upiId && (
                                            <div className="flex items-center justify-between gap-2 bg-white rounded-lg border border-stone-200 px-2.5 py-1.5">
                                                <span className="font-mono text-[11px] font-bold text-stone-800 truncate">
                                                    UPI: {approvalResult.paymentInfo.upiId}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        navigator.clipboard.writeText(approvalResult.paymentInfo!.upiId!);
                                                        toast.success('UPI ID copied');
                                                    }}
                                                    className="text-[#C9732A] font-bold text-[11px] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                                                >
                                                    <Copy size={11} /> Copy
                                                </button>
                                            </div>
                                        )}
                                        {approvalResult.paymentInfo.bankAccountNumber && (
                                            <p className="text-[11px] text-stone-600 leading-relaxed">
                                                {approvalResult.paymentInfo.bankAccountName || 'SHRAWELLO Travel Hub'} •{' '}
                                                {approvalResult.paymentInfo.bankName} • A/C {approvalResult.paymentInfo.bankAccountNumber} • IFSC{' '}
                                                {approvalResult.paymentInfo.bankIfsc}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                <button
                                    type="button"
                                    onClick={() => setIsConfirmOpen(true)}
                                    className="w-full min-h-[50px] bg-[#C9732A] hover:bg-[#A85E1E] text-white font-bold text-sm py-3.5 px-4 rounded-2xl shadow-lg shadow-[#C9732A]/25 transition-all active:scale-[0.98] flex flex-col items-center justify-center cursor-pointer"
                                >
                                    <span className="flex items-center gap-2">
                                        <Lock size={16} /> Confirm &amp; Book This Trip
                                    </span>
                                    <span className="text-[10px] font-medium text-white/85 mt-0.5">
                                        Lock current quote • Pay later with advisor
                                    </span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setIsChangesOpen(true)}
                                    className="w-full min-h-[44px] bg-[#FBF7F0] hover:bg-[#F3ECE0] text-stone-800 border border-[#DFD8CA] font-bold text-xs py-2.5 px-4 rounded-2xl transition-colors active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    <MessageSquare size={14} className="text-[#C9732A]" /> Request Changes / Customize
                                </button>
                            </div>
                        )}

                        {/* Direct Human Touch: WhatsApp & Call */}
                        <div className="grid grid-cols-2 gap-2 pt-1">
                            <a
                                href={whatsappHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[42px] rounded-xl bg-[#25D366] hover:bg-[#1EB958] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                            >
                                <MessageSquare size={14} /> WhatsApp
                            </a>
                            <a
                                href={`tel:${COMPANY_PHONE}`}
                                className="min-h-[42px] rounded-xl border border-[#EDE8DF] bg-white hover:bg-stone-50 text-stone-800 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                            >
                                <Phone size={13} className="text-[#C9732A]" /> {COMPANY_PHONE_DISPLAY}
                            </a>
                        </div>

                        <button
                            type="button"
                            onClick={handleDownloadPdf}
                            disabled={isGeneratingPdf}
                            aria-busy={isGeneratingPdf}
                            className="itinerary-action-btn w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900 disabled:opacity-70 disabled:cursor-wait pt-2 border-t border-stone-100 cursor-pointer"
                        >
                            {isGeneratingPdf ? (
                                <>
                                    <progress aria-label="Generating PDF" className="itinerary-pdf-spinner text-stone-700" />
                                    Creating PDF Itinerary...
                                </>
                            ) : (
                                <>
                                    <Download size={13} /> Download PDF Itinerary
                                </>
                            )}
                        </button>
                    </div>
                </aside>
            </div>

            {/* ── MOBILE STICKY BOTTOM CONVERSION BAR ── */}
            <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#EDE8DF] shadow-[0_-8px_24px_rgba(28,25,23,0.08)] px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-3 no-print">
                <div className="min-w-0">
                    <div className="flex items-baseline gap-1.5">
                        <span className="font-display text-lg font-black text-stone-900 tabular-nums">
                            {formatItineraryAmount(guestCount > 1 ? perPersonFinal : finalPrice, currency, fxRates)}
                        </span>
                        {guestCount > 1 && (
                            <span className="text-[11px] font-semibold text-stone-500">/ pax</span>
                        )}
                    </div>
                    <p className="text-[11px] text-stone-500 truncate tabular-nums">
                        {discountAmount > 0 && appliedCoupon
                            ? `${appliedCoupon.code} applied • Total ${formatItineraryAmount(finalPrice, currency, fxRates)}`
                            : `Total ${formatItineraryAmount(finalPrice, currency, fxRates)} • All taxes incl.`}
                    </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Chat on WhatsApp"
                        className="size-11 rounded-xl bg-[#25D366] text-white flex items-center justify-center shadow-xs active:scale-95 transition-transform"
                    >
                        <MessageSquare size={18} />
                    </a>
                    {isApproved ? (
                        <button
                            type="button"
                            onClick={() => setIsChangesOpen(true)}
                            className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5"
                        >
                            <CheckCircle2 size={15} /> Confirmed
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={() => setIsConfirmOpen(true)}
                            className="min-h-[44px] px-4 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold shadow-md shadow-[#C9732A]/20 active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                        >
                            <Lock size={14} /> Confirm &amp; Book
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};
