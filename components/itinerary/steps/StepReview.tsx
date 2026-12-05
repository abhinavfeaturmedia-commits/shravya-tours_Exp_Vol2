import React, { useMemo, useRef, useState } from 'react';
import { createSafeId, useItinerary } from '../ItineraryContext';
import { useData } from '../../../context/DataContext';
import { useAuth } from '../../../context/AuthContext';
import { useSettings } from '../../../context/SettingsContext';
import { useNavigate } from 'react-router-dom';
import { Package } from '../../../types';
import { Save, ArrowLeft, MapPin, Calendar, Users, Printer, Share2, Check, DollarSign, ArrowRight, Loader2, Hotel, Car, FileText, Receipt, Tag, Clock, Download, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { copyToClipboard } from '../../../utils/clipboard';
import { formatTripDuration } from '../../../utils/packageUtils';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

import { generateLuxuryItineraryPDF, ItineraryPdfTemplateId } from '../../../utils/itineraryPdfGenerator';
import { PdfTemplateSelectorModal } from '../modals/PdfTemplateSelectorModal';
import { ValidationPanel } from '../ValidationPanel';
import {
    buildMasterItineraryFromBuilderState,
    formatHotelTimelineTitle,
    MasterItineraryRecord,
    normalizeCleanHotelLabel,
} from '../../../src/lib/masterItinerarySchema';
import {
    applyIssueDecisionToMaster,
    runAiConsistencyAudit,
    validateMasterItinerary,
    ValidationReport,
} from '../../../src/lib/itineraryValidator';
interface Props {
    onBack?: () => void;
    onSaved?: (savedPackageId?: string) => void;
}

export const StepReview: React.FC<Props> = ({ onBack, onSaved }) => {
    const {
        tripDetails, updateTripDetails, items, addItem, updateItem, removeItem,
        updateDayMeta, updateExtraBuilderData, grandTotal, taxAmount,
        packageMarkupPercent, packageMarkupFlat, packageMarkupAmount,
        setPackageMarkup, formatCurrency, fxRates, markSaved, discountAmount, discountNote,
        editPackageId, setEditPackageId, currency, taxConfig, dayMeta, subtotal, faqs, extraBuilderData
    } = useItinerary();

    const { packages, addPackage, updatePackage, masterLocations, masterMealPlans, masterRoomTypes } = useData();
    const { currentUser } = useAuth();
    const { settings } = useSettings();
    const navigate = useNavigate();
    const [isSaving, setIsSaving] = useState(false);
    const [showPdfTemplateModal, setShowPdfTemplateModal] = useState(false);
    const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
    const [isRunningAiAudit, setIsRunningAiAudit] = useState(false);
    const [showCriticalExportPrompt, setShowCriticalExportPrompt] = useState(false);
    const validationSectionRef = useRef<HTMLDivElement | null>(null);
    const [preferredTemplateId, setPreferredTemplateId] = useState<ItineraryPdfTemplateId>(() => {
        try {
            const saved = localStorage.getItem('shrawello_pdf_template_pref');
            if (saved === 'portfolio' || saved === 'magazine' || saved === 'express') return saved;
        } catch { /* ignore storage errors */ }
        return 'portfolio';
    });

    const getMealPlanLabel = (codeOrId?: string) => {
        if (!codeOrId) return 'CP (Continental Plan)';
        const plan = masterMealPlans?.find(p => p.id === codeOrId || p.code === codeOrId);
        if (plan) return `${plan.code} (${plan.name})`;
        if (codeOrId === 'EP') return 'EP (European Plan - Room Only)';
        if (codeOrId === 'CP') return 'CP (Continental Plan - Breakfast)';
        if (codeOrId === 'MAP') return 'MAP (Modified American Plan - Breakfast & Dinner)';
        if (codeOrId === 'AP') return 'AP (American Plan - All Meals)';
        if (codeOrId === 'AI') return 'AI (All Inclusive)';
        return codeOrId;
    };

    const getMealPlanShortName = (codeOrId?: string) => {
        if (!codeOrId) return 'Breakfast Included';
        const plan = masterMealPlans?.find(p => p.id === codeOrId || p.code === codeOrId);
        if (plan) return plan.name;
        if (codeOrId === 'EP') return 'Room Only';
        if (codeOrId === 'CP') return 'Breakfast Included';
        if (codeOrId === 'MAP') return 'Breakfast & Dinner';
        if (codeOrId === 'AP') return 'All Meals';
        if (codeOrId === 'AI') return 'All Inclusive';
        return codeOrId;
    };

    const getRoomTypeName = (roomTypeId?: string) => {
        if (!roomTypeId) return 'Deluxe / Standard Room';
        const rt = masterRoomTypes?.find(r => r.id === roomTypeId);
        return rt ? rt.name : roomTypeId;
    };

    const guestCount = (Number(tripDetails.adults) || 0) + (Number(tripDetails.children) || 0);
    const finalPrice = Number(grandTotal) || 0;

    // Per-pax breakdown (Guarded against NaN)
    const pricePerAdult = (Number(tripDetails.adults) || 0) > 0 ? Math.round(finalPrice / (Number(tripDetails.adults) || 1)) : 0;
    const pricePerPax = guestCount > 0 ? Math.round(finalPrice / guestCount) : finalPrice;

    // Valid until calculation (Fix #15)
    const validityDays = tripDetails.validityDays ?? 7;
    const validUntilDate = validityDays > 0 && tripDetails.startDate
        ? (() => {
            const d = new Date();
            d.setDate(d.getDate() + validityDays);
            return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        })()
        : null;

    const accommodations = items.filter(i => i.type === 'hotel').sort((a, b) => a.day - b.day);
    const transports = items.filter(i => i.type === 'transport' || i.type === 'flight').sort((a, b) => a.day - b.day);

    // Resolve primary destination ID & human-readable name (prefer first destination leg)
    const primaryLocationId = tripDetails.destinations?.[0]?.locationId || tripDetails.destination || '';
    const destinationName = masterLocations?.find(
        l => String(l.id) === String(primaryLocationId) || (l.name && l.name.toLowerCase() === String(primaryLocationId).toLowerCase())
    )?.name || primaryLocationId || 'Paradise';

    const liveMaster: MasterItineraryRecord = useMemo(
        () => buildMasterItineraryFromBuilderState({
            tripDetails,
            items,
            dayMeta,
            faqs,
            masterLocations,
            grandTotal,
            pricePerPax,
            guestCount,
            currency,
            existingMaster: extraBuilderData?.masterItinerary || null,
        }),
        [tripDetails, items, dayMeta, faqs, masterLocations, grandTotal, pricePerPax, guestCount, currency, extraBuilderData?.masterItinerary]
    );

    const liveValidationReport: ValidationReport = useMemo(
        () => validateMasterItinerary(liveMaster, extraBuilderData?.validationReport || null),
        [liveMaster, extraBuilderData?.validationReport]
    );

    const handleBuilderValidationDecision = (
        issueId: string,
        decision: 'accepted' | 'rejected' | 'manual_edit',
        manualValue?: string
    ) => {
        const targetIssue = liveValidationReport.issues.find(i => i.id === issueId);
        const { master: nextMaster, report: nextReport } = applyIssueDecisionToMaster(
            liveMaster,
            liveValidationReport,
            issueId,
            decision,
            manualValue
        );

        if (decision === 'accepted' && targetIssue?.suggestedFix) {
            const { actionType, payload } = targetIssue.suggestedFix;
            if (actionType === 'update_root_field') {
                if (payload.field === 'syncFromDestinations') {
                    updateTripDetails({ nights: Number(payload.nights), days: Number(payload.days) });
                } else {
                    updateTripDetails({ [payload.field]: payload.value } as any);
                }
            } else if (actionType === 'update_day_meta') {
                updateDayMeta(Number(payload.dayNumber), payload.patch || {});
            } else if (actionType === 'replace_hotel_leg') {
                const clean = normalizeCleanHotelLabel(payload.hotelName, payload.city);
                liveMaster.daysPlan.forEach(d => {
                    const targetCityLow = String(payload.city || '').toLowerCase();
                    if (d.overnightCity && d.overnightCity.toLowerCase() === targetCityLow) {
                        updateDayMeta(d.dayNumber, { hotelName: clean.hotelName });
                        items
                            .filter(it => it.day === d.dayNumber && it.type === 'hotel')
                            .forEach(it => {
                                updateItem(it.id, {
                                    title: formatHotelTimelineTitle(clean.hotelName, payload.city, 'checkin'),
                                    hotelDetails: { ...(it.hotelDetails || {}), hotelName: clean.hotelName },
                                });
                            });
                    }
                });
            } else if (actionType === 'remove_item') {
                const match = items.find(
                    it => it.day === payload.dayNumber && (it.id === payload.itemId || it.title === payload.itemTitle)
                );
                if (match) removeItem(match.id);
            } else if (actionType === 'update_item') {
                const match = items.find(
                    it => it.day === payload.dayNumber && (it.id === payload.itemId || it.title === payload.itemTitle)
                );
                if (match) updateItem(match.id, payload.patch || {});
            } else if (actionType === 'scrub_cliche') {
                const match = items.find(
                    it => it.day === payload.dayNumber && (it.id === payload.itemId || it.title === payload.itemTitle)
                );
                if (match) updateItem(match.id, { description: payload.newDescription });
            } else if (actionType === 'add_transfer_item') {
                addItem({
                    id: createSafeId('fix-tr'),
                    type: 'transport',
                    day: Number(payload.dayNumber),
                    title: `Private Highway Transfer: ${payload.fromCity} to ${payload.toCity}`,
                    description: `Chauffeur-driven transfer from ${payload.fromCity} to ${payload.toCity}.`,
                    netCost: 0,
                    baseMarkupPercent: 0,
                    extraMarkupFlat: 0,
                    quantity: 1,
                    time: '09:30',
                    duration: '3-4 Hours',
                });
            } else if (actionType === 'remove_from_exclusions') {
                updateTripDetails({ notIncluded: (tripDetails.notIncluded || []).filter(x => x !== payload.text) });
            } else if (actionType === 'remove_from_inclusions') {
                updateTripDetails({ included: (tripDetails.included || []).filter(x => x !== payload.text) });
            }
        } else if (decision === 'manual_edit' && manualValue?.trim() && targetIssue?.category === 'hotel_allocation') {
            const targetCity = String(targetIssue.suggestedFix?.payload?.city || '').trim();
            const clean = normalizeCleanHotelLabel(manualValue, targetCity);
            liveMaster.daysPlan.forEach(d => {
                if (d.overnightCity && (!targetCity || d.overnightCity.toLowerCase() === targetCity.toLowerCase())) {
                    updateDayMeta(d.dayNumber, { hotelName: clean.hotelName });
                    items
                        .filter(it => it.day === d.dayNumber && it.type === 'hotel')
                        .forEach(it => {
                            updateItem(it.id, {
                                title: formatHotelTimelineTitle(clean.hotelName, targetCity || d.overnightCity, 'checkin'),
                                hotelDetails: { ...(it.hotelDetails || {}), hotelName: clean.hotelName },
                            });
                        });
                }
            });
        }

        updateExtraBuilderData({
            masterItinerary: nextMaster,
            validationReport: nextReport,
        });
    };

    const handleRunBuilderAiAudit = async () => {
        setIsRunningAiAudit(true);
        try {
            const extra = await runAiConsistencyAudit(liveMaster);
            if (extra.length > 0) {
                const seen = new Set(liveValidationReport.issues.map(i => i.id));
                updateExtraBuilderData({
                    validationReport: {
                        ...liveValidationReport,
                        issues: [...liveValidationReport.issues, ...extra.filter(i => !seen.has(i.id))],
                    },
                });
                toast.success(`Free AI Audit found ${extra.length} additional operational note(s).`);
            } else {
                toast.success('Free AI Audit found no hidden operational risks!');
            }
        } finally {
            setIsRunningAiAudit(false);
        }
    };

    const handleRequestPdfDownload = () => {
        if (liveValidationReport.summary.pendingCriticalCount > 0) {
            setShowCriticalExportPrompt(true);
            toast.warning(`${liveValidationReport.summary.pendingCriticalCount} critical consistency issue(s) need attention before PDF export.`);
            return;
        }
        setShowPdfTemplateModal(true);
    };

    const parseTimeToMinutes = (timeStr?: string): number => {
        if (!timeStr) return 9999;
        const match = timeStr.match(/(\d+):(\d+)\s*(AM|PM)?/i);
        if (!match) return 9999;
        let hours = parseInt(match[1], 10);
        const minutes = parseInt(match[2], 10);
        const meridiem = (match[3] || '').toUpperCase();
        if (meridiem === 'PM' && hours < 12) hours += 12;
        if (meridiem === 'AM' && hours === 12) hours = 0;
        return hours * 60 + minutes;
    };

    const generatePackageItinerary = () => {
        const days = Array.from({ length: tripDetails.days }, (_, i) => i + 1);
        return days.map(day => {
            const dayItems = items
                .filter(i => i.day === day)
                .sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
            const desc = dayItems.length === 0
                ? 'Leisure day for personal exploration.'
                : dayItems
                    .map(item => `• ${item.time ? item.time + ': ' : ''}${item.title}${item.description ? ' - ' + item.description : ''}`)
                    .join('\n');
            // Fix 2.3b: use editable dayMeta.theme if set, else use first activity title as label
            const dayTheme = (dayMeta[day] as any)?.theme
                || dayItems.find(i => i.type === 'activity')?.title
                || (day === 1 ? 'Arrival & Welcome' : `Day ${day} Itinerary`);
            return { day, title: dayTheme, desc, items: dayItems };
        });
    };


    const handleSave = async () => {
        if (isSaving) return;
        if (!tripDetails.title) { toast.error('Trip title is missing!'); return; }
        if (!tripDetails.startDate) { toast.error('Start Date is missing!'); return; }
        if (items.length === 0) { toast.error('Your itinerary has no items!'); return; }
        setIsSaving(true);

        try {
            const dayImages = Object.values(dayMeta || {}).map((m: any) => m.image).filter(Boolean);
            const coverUrl = (tripDetails.coverImage || '').trim();
            // Keep cover/thumbnail image separate from package details gallery photos
            const cleanTripGallery = (tripDetails.gallery || [])
                .map((url) => (typeof url === 'string' ? url.trim() : ''))
                .filter((url, i, s) => url && url !== coverUrl && s.indexOf(url) === i);
            const gallery = [...cleanTripGallery, ...dayImages]
                .map((url) => (typeof url === 'string' ? url.trim() : ''))
                .filter((url, i, s) => url && url !== coverUrl && s.indexOf(url) === i);

            const existingPkg = editPackageId
                ? packages.find(p => String(p.id) === String(editPackageId))
                : undefined;

            const syncedTripDetails = {
                ...tripDetails,
                gallery: cleanTripGallery,
                destination: primaryLocationId || tripDetails.destination,
            };

            const resolvedDescription =
                syncedTripDetails.description?.trim() ||
                (existingPkg?.description && !existingPkg.description.startsWith('Custom itinerary for ')
                    ? existingPkg.description
                    : `Custom itinerary for ${syncedTripDetails.clientName || guestCount + ' Guests'}.`);

            const resolvedOverview =
                syncedTripDetails.overview?.trim() ||
                (existingPkg?.overview && !existingPkg.overview.startsWith('A ')
                    ? existingPkg.overview
                    : `A ${formatTripDuration({ nights: syncedTripDetails.nights, days: syncedTripDetails.days })} journey to ${destinationName}.`);

            const resolvedHighlights =
                syncedTripDetails.highlights && syncedTripDetails.highlights.length > 0
                    ? syncedTripDetails.highlights
                    : items.slice(0, 4).map(i => ({ icon: 'star', label: i.title }));

            const packageData: Partial<Package> = {
                title: syncedTripDetails.title,
                days: syncedTripDetails.days,
                groupSize: String(guestCount),
                // Keep Master Location ID when available so Quick Edit dropdown stays matched
                location: primaryLocationId || destinationName,
                description: resolvedDescription,
                price: finalPrice,
                image: syncedTripDetails.coverImage,
                theme: syncedTripDetails.theme || existingPkg?.theme || 'Custom',
                tag: syncedTripDetails.tag ?? existingPkg?.tag,
                overview: resolvedOverview,
                highlights: resolvedHighlights,
                itinerary: generatePackageItinerary(),
                gallery,
                // Keep private client quotes Inactive (hidden from public /packages, shareable via /itinerary/:id)
                status: syncedTripDetails.isPublicCatalog ? 'Active' : 'Inactive',
                included: syncedTripDetails.included || [],
                notIncluded: syncedTripDetails.notIncluded || [],
                addons: (syncedTripDetails.addons || [])
                    .filter((a) => a?.label?.trim())
                    .map((a) => ({
                        id: a.id,
                        label: a.label.trim(),
                        price: Math.max(0, Number(a.price) || 0),
                        ...(a.unit ? { unit: a.unit } : {}),
                        ...(a.rateText ? { rateText: a.rateText } : {}),
                    })),
                // V2 columns — persisted directly to DB
                itinerary_status: syncedTripDetails.itineraryStatus || 'Draft',
                client_name: syncedTripDetails.clientName || null,
                client_id: syncedTripDetails.clientId || null,
                validity_date: validityDays > 0
                    ? (() => { const d = new Date(); d.setDate(d.getDate() + validityDays); return d.toISOString().split('T')[0]; })()
                    : null,
                terms_and_conditions: syncedTripDetails.termsAndConditions || null,
                builderData: {
                    ...(extraBuilderData || {}),
                    masterItinerary: liveMaster,
                    validationReport: liveValidationReport,
                    tripDetails: syncedTripDetails,
                    items,
                    dayMeta,
                    currency,
                    fxRates,
                    taxConfig,
                    taxAmount,
                    packageMarkupPercent,
                    packageMarkupFlat,
                    discountAmount,
                    discountNote,
                    faqs,
                    pdfTemplateId: preferredTemplateId,
                },
            } as any;

            let savedId = editPackageId || undefined;
            if (editPackageId) {
                await updatePackage(editPackageId, packageData);
            } else {
                const created = await addPackage(packageData as Package);
                if (created?.id) {
                    savedId = created.id;
                    setEditPackageId(created.id);
                }
            }

            markSaved();
            toast.success(editPackageId ? 'Itinerary updated!' : 'Itinerary saved!');
            onSaved?.(savedId);
        } catch (err: any) {
            toast.error(`Save failed: ${err?.message || 'Unknown error. Please try again.'}`);
        } finally {
            setIsSaving(false);
        }
    };

    const handleConvertToBooking = () => {
        if (!editPackageId) {
            toast.error('Save the package first, then convert to booking.');
            return;
        }
        sessionStorage.setItem('booking_quick_create', JSON.stringify({
            title: tripDetails.title,
            amount: finalPrice,
            guests: `${guestCount} Guests`,
            adults: tripDetails.adults || 0,
            children: tripDetails.children || 0,
            date: tripDetails.startDate,
            packageId: editPackageId,
            type: 'Tour',
            clientName: tripDetails.clientName || '',
            clientId: tripDetails.clientId || '',
        }));
        navigate('/admin/bookings');
        toast.success('Opening bookings — package details pre-filled.');
    };

    // Fix #11 — Generate Invoice from itinerary
    const handleGenerateInvoice = () => {
        if (!editPackageId) {
            toast.error('Save the itinerary first, then generate an invoice.');
            return;
        }
        sessionStorage.setItem('invoice_quick_create', JSON.stringify({
            title: tripDetails.title,
            clientName: tripDetails.clientName || '',
            clientId: tripDetails.clientId || '',
            amount: finalPrice,
            currency,
            description: `Travel Itinerary: ${tripDetails.title} — ${formatTripDuration({ nights: tripDetails.nights, days: tripDetails.days })} to ${destinationName}`,
            packageId: editPackageId,
            adults: tripDetails.adults,
            children: tripDetails.children,
            startDate: tripDetails.startDate,
        }));
        navigate('/admin/invoices/new');
        toast.success('Opening Invoice Editor — details pre-filled from itinerary.');
    };

    const handleDownloadPDF = async (templateId: ItineraryPdfTemplateId = preferredTemplateId) => {
        if (isGeneratingPdf) return;
        setPreferredTemplateId(templateId);
        try {
            localStorage.setItem('shrawello_pdf_template_pref', templateId);
        } catch { /* ignore storage errors */ }

        setIsGeneratingPdf(true);
        const labelMap: Record<ItineraryPdfTemplateId, string> = {
            portfolio: 'Executive Portfolio',
            magazine: 'Wanderlust Magazine',
            express: 'Express Mobile Brief',
        };
        const toastId = toast.loading(`Generating ${labelMap[templateId]} PDF... Please wait.`);
        try {
            await generateLuxuryItineraryPDF({
                tripDetails,
                items,
                grandTotal,
                finalPrice,
                guestCount,
                pricePerPax,
                accommodations,
                transports,
                destinationName,
                masterLocations,
                masterMealPlans,
                masterRoomTypes,
                getMealPlanShortName,
                getRoomTypeName,
                itineraryList: generatePackageItinerary(),
                dayMeta,
                masterItinerary: liveMaster,
                taxConfig,
                taxAmount,
                faqs,
                validUntilDate: validUntilDate || undefined,
                currency,
                fxRates,
                templateId,
                specialist: currentUser ? {
                    name: currentUser.name,
                    role: currentUser.designationName || currentUser.role,
                    phone: currentUser.phone,
                    email: currentUser.email,
                } : undefined,
                companyInfo: {
                    companyName: settings?.company?.companyName,
                    email: settings?.company?.email,
                    phone: settings?.company?.phone,
                    website: settings?.company?.website,
                    bankName: settings?.finance?.bankName,
                    bankAccountName: settings?.finance?.bankAccountName,
                    bankAccountNumber: settings?.finance?.bankAccountNumber,
                    bankIfsc: settings?.finance?.bankIfsc,
                    upiId: settings?.finance?.upiId,
                    upiQrImage: settings?.finance?.upiQrImage,
                },
            });
            toast.dismiss(toastId);
            toast.success(`${labelMap[templateId]} PDF Downloaded!`);
            setShowPdfTemplateModal(false);
        } catch (err: any) {
            console.error('PDF Error:', err);
            toast.dismiss();
            toast.error('PDF generation failed: ' + (err?.message || 'Unknown error'));
        } finally {
            setIsGeneratingPdf(false);
        }
    };

    const handleShareWhatsApp = () => {
        const shareLink = editPackageId ? `\n🔗 View Full Proposal: ${window.location.origin}/itinerary/${editPackageId}` : '';
        const text = `Here is your itinerary for *${tripDetails.title}*\n📅 Start Date: ${tripDetails.startDate}\n💰 Total Quote: ${formatCurrency(finalPrice)}${shareLink}\n\nPlease check the attached PDF for full details.`;
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    };

    const itineraryList = generatePackageItinerary();

    return (
        <div className="min-h-full flex flex-col lg:flex-row pb-20 lg:pb-0">

            {/* ── LEFT: Document Preview ───────────────────────────────── */}
            <div className="flex-1 overflow-y-auto p-6 md:p-12 print:p-0">
                <div className="mb-6 flex items-center gap-3">
                    {onBack && (
                        <button onClick={onBack} className="flex items-center gap-2 text-xs font-bold text-stone-500 hover:text-stone-800 transition-colors">
                            <ArrowLeft size={14} /> Back to Pricing
                        </button>
                    )}
                    <div className="ml-auto">
                        <p className="text-xs font-black text-amber-600 uppercase tracking-widest">Step 5 of 5</p>
                    </div>
                </div>

                {/* Pre-PDF Consistency Validator Card */}
                <div ref={validationSectionRef} className="max-w-3xl mx-auto mb-6 print:hidden space-y-3">
                    {showCriticalExportPrompt && liveValidationReport.summary.pendingCriticalCount > 0 && (
                        <div role="alert" className="p-4 rounded-2xl border-2 border-rose-300 bg-rose-50 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                            <div className="flex items-start gap-2.5 min-w-0">
                                <ShieldAlert size={18} className="text-rose-700 shrink-0 mt-0.5" aria-hidden="true" />
                                <div>
                                    <p className="text-xs font-black text-rose-900">
                                        {liveValidationReport.summary.pendingCriticalCount} Critical Consistency Issue(s) Pending
                                    </p>
                                    <p className="text-[11px] text-rose-800 mt-0.5">
                                        Resolve them below before sending to the customer, or confirm override to export anyway.
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => validationSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                    className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-800 text-xs font-bold cursor-pointer"
                                >
                                    Review Issues
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setShowCriticalExportPrompt(false);
                                        setShowPdfTemplateModal(true);
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold cursor-pointer"
                                >
                                    Export PDF Anyway
                                </button>
                            </div>
                        </div>
                    )}

                    <details open={liveValidationReport.summary.pendingCriticalCount > 0} className="rounded-2xl bg-white border border-stone-200 shadow-sm overflow-hidden">
                        <summary className="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer bg-stone-50/80 hover:bg-stone-100/70 select-none">
                            <span className="flex items-center gap-2 text-xs font-black text-stone-900">
                                {liveValidationReport.summary.isReadyForExport ? (
                                    <CheckCircle2 size={16} className="text-emerald-600" aria-hidden="true" />
                                ) : (
                                    <ShieldAlert size={16} className="text-rose-600" aria-hidden="true" />
                                )}
                                Proposal Consistency &amp; Readiness Check (Score: {liveValidationReport.score}/100)
                            </span>
                            <span className="text-[11px] font-bold text-stone-600">
                                {liveValidationReport.summary.pendingCriticalCount > 0
                                    ? `${liveValidationReport.summary.pendingCriticalCount} Critical · ${liveValidationReport.summary.pendingWarningCount} Warnings`
                                    : liveValidationReport.summary.pendingWarningCount > 0
                                      ? `Ready · ${liveValidationReport.summary.pendingWarningCount} Warnings`
                                      : 'Verified Ready for Export'}
                            </span>
                        </summary>
                        <div className="p-3 border-t border-stone-200">
                            <ValidationPanel
                                compact
                                report={liveValidationReport}
                                auditTrail={liveMaster.auditTrail}
                                onDecision={handleBuilderValidationDecision}
                                onRunAiAudit={handleRunBuilderAiAudit}
                                isRunningAiAudit={isRunningAiAudit}
                            />
                        </div>
                    </details>
                </div>

                {/* Document */}
                <div className="max-w-3xl mx-auto bg-white min-h-[800px] shadow-2xl rounded-sm p-8 md:p-12 relative print:shadow-none print:p-0">

                    {/* Header */}
                    <div className="border-b-2 border-stone-900 pb-6 mb-8 flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
                        <div>
                            <h1 className="text-2xl md:text-3xl font-black text-stone-900 uppercase tracking-tight mb-2">
                                {tripDetails.title || 'Untitled Itinerary'}
                            </h1>
                            {tripDetails.clientName && (
                                <p className="text-xs font-bold text-indigo-600 mb-1.5">👤 Prepared for: {tripDetails.clientName}</p>
                            )}
                            <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-stone-500">
                                <span className="flex items-center gap-1"><MapPin size={12} /> {destinationName}</span>
                                <span className="flex items-center gap-1"><Calendar size={12} /> {tripDetails.startDate}</span>
                                <span className="flex items-center gap-1"><Users size={12} /> {guestCount} Guests</span>
                                <span>🗓️ {formatTripDuration({ nights: tripDetails.nights, days: tripDetails.days })}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mt-2 pt-2 border-t border-stone-100">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                                    👥 {tripDetails.roomSharing || 'Double'} Sharing Room
                                    {tripDetails.roomSharing === 'Triple' && (
                                        <span className="text-[9px] bg-amber-200 text-amber-950 px-1 rounded font-extrabold">+ Extra Bed Included</span>
                                    )}
                                </span>
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-bold">
                                    🍽️ Meal Plan: {getMealPlanLabel(tripDetails.mealPlanCode || tripDetails.mealPlanId)}
                                </span>
                                {(() => {
                                    const effectiveRooms = tripDetails.roomsCount && tripDetails.roomsCount > 0
                                        ? tripDetails.roomsCount
                                        : Math.max(1, Math.ceil((tripDetails.adults || 2) / (tripDetails.roomSharing === 'Triple' ? 3 : tripDetails.roomSharing === 'Quad' ? 4 : tripDetails.roomSharing === 'Single' ? 1 : 2)));
                                    return (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-900 text-[11px] font-bold">
                                            🛏️ {effectiveRooms} {effectiveRooms === 1 ? 'Room' : 'Rooms'}
                                        </span>
                                    );
                                })()}
                            </div>
                            {validUntilDate && (
                                <p className="text-[10px] font-bold text-amber-600 mt-1.5 flex items-center gap-1">
                                    <Clock size={10} /> Quote valid until: {validUntilDate}
                                </p>
                            )}
                        </div>
                        <div className="text-left md:text-right">
                            <div className="text-[10px] font-black uppercase tracking-widest text-amber-600 mb-0.5">Starting Per Person</div>
                            <div className="text-xl md:text-2xl font-black text-amber-600">
                                {formatCurrency(pricePerPax > 0 ? pricePerPax : Math.round(finalPrice / (guestCount > 0 ? guestCount : 1)))}
                                <span className="text-xs font-bold text-stone-500 ml-1">/ person</span>
                            </div>
                            <div className="text-[10px] font-bold text-stone-500 mt-1 bg-stone-100 px-2.5 py-1 rounded-lg inline-block">
                                Total Investment: <span className="font-bold text-stone-800">{formatCurrency(finalPrice)}</span> ({guestCount} Guests)
                            </div>
                        </div>
                    </div>

                    {/* Inclusions / Exclusions */}
                    {((tripDetails.included || []).length > 0 || (tripDetails.notIncluded || []).length > 0) && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8 text-sm">
                            {(tripDetails.included || []).length > 0 && (
                                <div>
                                    <h4 className="font-black text-emerald-700 uppercase text-[10px] tracking-widest mb-2">✓ Included</h4>
                                    <ul className="space-y-1">
                                        {(tripDetails.included || []).map((item, i) => (
                                            <li key={i} className="flex items-start gap-2 text-xs text-stone-600">
                                                <Check size={12} className="text-emerald-500 mt-0.5 shrink-0" />
                                                {item}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                            {(tripDetails.notIncluded || []).length > 0 && (
                                <div>
                                    <h4 className="font-black text-rose-600 uppercase text-[10px] tracking-widest mb-2">✗ Not Included</h4>
                                    <ul className="space-y-1">
                                        {(tripDetails.notIncluded || []).map((item, i) => (
                                            <li key={i} className="flex items-start gap-2 text-xs text-stone-600">
                                                <span className="text-rose-400 mt-0.5 shrink-0">✗</span>
                                                {item}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Itinerary Timeline */}
                    <div className="space-y-8 relative">
                        <div className="absolute left-[15px] top-2 bottom-2 w-0.5 bg-stone-100" />

                        {itineraryList.map(day => (
                            <div key={day.day} className="relative pl-10">
                                <div className="absolute left-0 top-0 size-8 bg-stone-900 text-white rounded-full flex items-center justify-center font-black text-sm z-10">
                                    {day.day}
                                </div>
                                <h3 className="text-base font-black text-stone-900 mb-2">{day.title}</h3>
                                {dayMeta[day.day]?.image && (
                                    <div className="mb-4 rounded-xl overflow-hidden shadow-sm border border-stone-200">
                                        <img src={dayMeta[day.day].image} alt={`Day ${day.day} Cover`} className="w-full h-48 object-cover hover:scale-105 transition-transform duration-500" />
                                    </div>
                                )}
                                {day.items && day.items.length > 0 ? (
                                    <div className="space-y-2.5 bg-stone-50/80 p-4 rounded-xl border border-stone-100">
                                        {day.items.map((item, idx) => (
                                            <div key={item.id || idx} className="flex items-start gap-3 bg-white p-3 rounded-lg border border-stone-100 shadow-xs">
                                                <div className="flex flex-col items-center gap-1 shrink-0 pt-0.5">
                                                    <span className="text-[10px] font-black text-stone-700 bg-stone-100 px-2 py-0.5 rounded font-mono">
                                                        {item.time || 'Schedule'}
                                                    </span>
                                                    <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded uppercase ${
                                                        item.type === 'hotel' ? 'bg-amber-50 text-amber-700' :
                                                        item.type === 'transport' || item.type === 'flight' ? 'bg-indigo-50 text-indigo-700' :
                                                        item.type === 'activity' ? 'bg-emerald-50 text-emerald-700' :
                                                        'bg-slate-100 text-slate-700'
                                                    }`}>
                                                        {item.type || 'activity'}
                                                    </span>
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <h4 className="text-xs font-bold text-stone-900 leading-snug">{item.title}</h4>
                                                    {item.description && (
                                                        <p className="text-[11px] text-stone-500 mt-1 leading-relaxed">{item.description}</p>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="text-stone-500 text-xs leading-relaxed whitespace-pre-line bg-stone-50 p-4 rounded-xl border border-stone-100">
                                        {day.desc}
                                    </div>
                                )}
                                {/* Day Notes */}
                                {dayMeta[day.day]?.notes && (
                                    <div className="mt-2.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg px-3.5 py-2.5 leading-relaxed flex items-start gap-2 shadow-xs">
                                        <span className="shrink-0 text-amber-600 font-bold">💡 Tip:</span>
                                        <span>{dayMeta[day.day].notes}</span>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>

                    {/* Accommodations & Transportation Summary */}
                    {(accommodations.length > 0 || transports.length > 0) && (
                        <div className="mt-12 pt-8 border-t border-stone-200">
                            <h3 className="text-sm font-black text-stone-900 uppercase tracking-widest mb-6">Accommodation & Transport Summary</h3>
                            
                            {accommodations.length > 0 && (
                                <div className="mb-6">
                                    <h4 className="text-xs font-bold text-stone-500 mb-3 flex items-center gap-2"><Hotel size={14}/> Hotels / Villas</h4>
                                    <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-xs">
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-stone-50 text-stone-600 border-b border-stone-200 font-bold">
                                                <tr>
                                                    <th className="px-4 py-3 w-16">Day</th>
                                                    <th className="px-4 py-3">Property</th>
                                                    <th className="px-4 py-3">Room Category</th>
                                                    <th className="px-4 py-3">Sharing & Occupancy</th>
                                                    <th className="px-4 py-3">Meal Plan</th>
                                                    <th className="px-4 py-3">Notes</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-stone-100">
                                                {accommodations.map(acc => {
                                                    const sharing = acc.roomSharing || tripDetails.roomSharing || 'Double';
                                                    const mealCode = acc.mealPlanCode || tripDetails.mealPlanCode || 'CP';
                                                    const isTriple = sharing === 'Triple';
                                                    return (
                                                        <tr key={acc.id} className="hover:bg-stone-50/50 transition-colors">
                                                            <td className="px-4 py-3 font-bold text-stone-900">Day {acc.day}</td>
                                                            <td className="px-4 py-3 font-bold text-stone-900">
                                                                {acc.title}
                                                                {acc.quantity && acc.quantity > 1 && (
                                                                    <span className="ml-2 text-[10px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                                                                        {acc.quantity} Rooms
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="px-4 py-3 text-stone-700 font-medium">
                                                                {getRoomTypeName(acc.roomTypeId)}
                                                            </td>
                                                            <td className="px-4 py-3">
                                                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                                                    isTriple
                                                                        ? 'bg-amber-50 text-amber-900 border-amber-300'
                                                                        : sharing === 'Single'
                                                                            ? 'bg-slate-50 text-slate-800 border-slate-200'
                                                                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                                                }`}>
                                                                    👥 {sharing} Sharing
                                                                    {isTriple && (
                                                                        <span className="text-[9px] bg-amber-200 text-amber-950 px-1 rounded font-extrabold">+ Extra Bed</span>
                                                                    )}
                                                                </span>
                                                            </td>
                                                            <td className="px-4 py-3">
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                                                                    🍽️ {mealCode} ({getMealPlanShortName(acc.mealPlanId || mealCode)})
                                                                </span>
                                                            </td>
                                                            <td className="px-4 py-3 text-stone-500 text-[11px]">{acc.description || '-'}</td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                        {(tripDetails.roomSharing === 'Triple' || accommodations.some(a => a.roomSharing === 'Triple')) && (
                                            <div className="bg-amber-50/80 border-t border-amber-200/60 px-4 py-2.5 text-[11px] text-amber-900 flex items-center gap-2">
                                                <span className="font-bold text-amber-800">💡 Triple Sharing Notice:</span>
                                                <span>Room configuration includes 1 Double Bed + 1 Rollaway or Foldable Extra Bed with mattress as per standard hotel policy.</span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {transports.length > 0 && (
                                <div>
                                    <h4 className="text-xs font-bold text-stone-500 mb-3 flex items-center gap-2"><Car size={14}/> Transportation</h4>
                                    <div className="overflow-hidden rounded-xl border border-stone-200 bg-white">
                                        <table className="w-full text-left text-xs">
                                            <thead className="bg-stone-50 text-stone-500 border-b border-stone-200">
                                                <tr>
                                                    <th className="px-4 py-3 font-bold w-20">Day</th>
                                                    <th className="px-4 py-3 font-bold">Vehicle / Service</th>
                                                    <th className="px-4 py-3 font-bold">Details</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-stone-100">
                                                {transports.map(trans => (
                                                    <tr key={trans.id}>
                                                        <td className="px-4 py-3 font-bold text-stone-900">Day {trans.day}</td>
                                                        <td className="px-4 py-3 font-bold text-stone-900">{trans.title}</td>
                                                        <td className="px-4 py-3 text-stone-500">{trans.description || '-'}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Frequently Asked Questions */}
                    {faqs && faqs.length > 0 && (
                        <div className="mt-10 pt-8 border-t border-stone-200">
                            <h3 className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-4">
                                Frequently Asked Questions
                            </h3>
                            <div className="space-y-3">
                                {faqs.map((faq, idx) => (
                                    <div key={faq.id || idx} className="bg-stone-50 border border-stone-100 rounded-xl p-4">
                                        <p className="text-xs font-black text-stone-900 mb-1">Q: {faq.question}</p>
                                        <p className="text-xs text-stone-600 leading-relaxed whitespace-pre-line">{faq.answer}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Terms & Conditions — Fix #14 */}
                    {tripDetails.termsAndConditions && (
                        <div className="mt-10 pt-8 border-t border-stone-200">
                            <h3 className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-3 flex items-center gap-1.5">
                                <FileText size={11} /> Terms & Conditions
                            </h3>
                            <p className="text-[11px] text-stone-500 leading-relaxed whitespace-pre-line">
                                {tripDetails.termsAndConditions}
                            </p>
                        </div>
                    )}

                    {/* Footer */}
                    <div className="mt-16 pt-8 border-t border-stone-200 flex justify-between items-center text-stone-400 text-[10px] uppercase tracking-widest font-bold">
                        <span>Prepared by {settings?.company?.companyName || 'SHRAWELLO Travel Hub'}</span>
                        <span>{validUntilDate ? `Valid until ${validUntilDate}` : 'Custom Proposal'}</span>
                    </div>
                </div>
            </div>

            {/* ── RIGHT: Action Panel ──────────────────────────────────── */}
            <div className="w-full lg:w-80 bg-white border-t lg:border-t-0 lg:border-l border-stone-200 flex flex-col shadow-2xl z-20 print:hidden shrink-0">
                <div className="p-5 border-b border-stone-100">
                    <h3 className="font-black text-base text-stone-900 flex items-center gap-2">
                        <DollarSign size={18} className="text-emerald-500" /> Costing & Margins
                    </h3>
                </div>

                <div className="flex-1 p-5 space-y-6 overflow-y-auto">
                    {/* Status badge */}
                    {tripDetails.itineraryStatus && (
                        <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">Status</span>
                            <span className={`text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full ${
                                tripDetails.itineraryStatus === 'Confirmed' ? 'bg-emerald-100 text-emerald-700' :
                                tripDetails.itineraryStatus === 'Sent' ? 'bg-blue-100 text-blue-700' :
                                tripDetails.itineraryStatus === 'Cancelled' ? 'bg-rose-100 text-rose-700' :
                                'bg-stone-100 text-stone-500'
                            }`}>
                                {tripDetails.itineraryStatus}
                            </span>
                        </div>
                    )}

                    {/* Item Subtotal */}
                    <div className="bg-stone-50 p-4 rounded-xl border border-stone-200">
                        <div className="text-[10px] font-black uppercase text-stone-400 mb-0.5 tracking-wider">Item Subtotal</div>
                        <div className="text-lg font-black text-stone-900">{formatCurrency(subtotal)}</div>
                    </div>

                    {/* Markup controls */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <label className="text-sm font-black text-stone-700">Package Markup</label>
                            {packageMarkupAmount > 0 && (
                                <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-1 rounded">
                                    + {formatCurrency(packageMarkupAmount)}
                                </span>
                            )}
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="text-[10px] font-black text-indigo-500 uppercase mb-1 block tracking-wider">Markup %</label>
                                <div className="relative">
                                    <input
                                        type="number" min="0" step="0.5"
                                        value={packageMarkupPercent}
                                        onChange={e => setPackageMarkup(parseFloat(e.target.value) || 0, packageMarkupFlat)}
                                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2.5 font-black text-sm focus:ring-2 focus:ring-indigo-400 outline-none"
                                    />
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 font-bold text-indigo-400 pointer-events-none text-xs">%</div>
                                </div>
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-violet-500 uppercase mb-1 block tracking-wider">Extra ₹</label>
                                <div className="relative">
                                    <input
                                        type="number" min="0"
                                        value={packageMarkupFlat}
                                        onChange={e => setPackageMarkup(packageMarkupPercent, parseFloat(e.target.value) || 0)}
                                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2.5 font-black text-sm focus:ring-2 focus:ring-violet-400 outline-none"
                                    />
                                    <div className="absolute right-3 top-1/2 -translate-y-1/2 font-bold text-violet-400 pointer-events-none text-xs">₹</div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="h-px bg-stone-100" />

                    {/* Discount / Round-off */}
                    {discountAmount > 0 && (
                        <div className="bg-rose-50 p-3 rounded-xl border border-rose-200 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-rose-700 truncate">
                                {discountNote?.trim() || 'Discount Applied'}
                            </span>
                            <span className="text-xs font-black text-rose-700 tabular-nums shrink-0">
                                - {formatCurrency(discountAmount)}
                            </span>
                        </div>
                    )}

                    {/* Grand Total */}
                    <div>
                        <label className="text-[10px] font-black uppercase text-stone-500 tracking-widest">Grand Total (incl. markup + tax)</label>
                        <div className="text-2xl md:text-3xl font-black text-stone-900 mt-1">{formatCurrency(finalPrice)}</div>
                    </div>

                    {/* Visibility switch: Private Client Quote vs Public Catalog */}
                    <div className="p-3 bg-stone-50 border border-stone-200 rounded-xl flex items-center justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-xs font-black text-stone-800">
                                {tripDetails.isPublicCatalog ? 'Public Website Package' : 'Private Client Quote'}
                            </p>
                            <p className="text-[11px] text-stone-500">
                                {tripDetails.isPublicCatalog
                                    ? 'Listed in public /packages catalog'
                                    : 'Hidden from catalog; shareable via /itinerary link'}
                            </p>
                        </div>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={Boolean(tripDetails.isPublicCatalog)}
                            onClick={() => updateTripDetails({ isPublicCatalog: !tripDetails.isPublicCatalog })}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                                tripDetails.isPublicCatalog ? 'bg-emerald-600' : 'bg-stone-300'
                            }`}
                            aria-label="Toggle public website catalog visibility"
                        >
                            <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                    tripDetails.isPublicCatalog ? 'translate-x-6' : 'translate-x-1'
                                }`}
                            />
                        </button>
                    </div>
                </div>

                {/* CTAs */}
                <div className="p-5 border-t border-stone-100 space-y-3 bg-stone-50/50">
                    <button
                        onClick={handleSave}
                        disabled={isSaving}
                        className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-black rounded-xl shadow-lg shadow-emerald-600/20 transition-all flex items-center justify-center gap-2 active:scale-95 text-sm"
                    >
                        {isSaving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                        {isSaving
                            ? 'Saving…'
                            : editPackageId
                                ? (tripDetails.isPublicCatalog ? 'Update Public Package' : 'Update Private Quote')
                                : (tripDetails.isPublicCatalog ? 'Save & Publish Package' : 'Save Private Quote')}
                    </button>
                    <button
                        onClick={handleConvertToBooking}
                        className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all flex items-center justify-center gap-2 text-xs"
                        title={!editPackageId ? 'Save package first' : 'Create a booking from this itinerary'}
                    >
                        <ArrowRight size={14} /> Convert to Booking
                    </button>
                    {/* Generate Invoice — Fix #11 */}
                    <button
                        onClick={handleGenerateInvoice}
                        className={`w-full py-2.5 font-bold rounded-xl transition-all flex items-center justify-center gap-2 text-xs shadow-lg ${
                            editPackageId
                                ? 'bg-violet-600 hover:bg-violet-700 text-white shadow-violet-600/20'
                                : 'bg-stone-100 text-stone-400 cursor-not-allowed border border-stone-200 shadow-none'
                        }`}
                        title={!editPackageId ? 'Save itinerary first' : 'Create invoice from this itinerary'}
                    >
                        <Receipt size={14} /> Generate Invoice
                    </button>
                    <div className="grid grid-cols-2 gap-3">
                        {onBack && (
                            <button onClick={onBack} className="w-full py-2.5 bg-white border border-stone-200 text-stone-500 font-bold rounded-xl hover:bg-stone-50 transition-all flex items-center justify-center gap-2 text-xs">
                                <ArrowLeft size={14} /> Edit
                            </button>
                        )}
                        {/* Download PDF — Opens Consistency Gate or 3-Template Style Picker */}
                        <button type="button" onClick={handleRequestPdfDownload} className="w-full py-2.5 bg-white border border-stone-200 text-stone-700 font-bold rounded-xl hover:bg-stone-50 transition-all flex items-center justify-center gap-2 text-xs">
                            <Download size={14} /> Download PDF
                        </button>
                    </div>
                    <div className="flex gap-2">
                        <button
                            onClick={() => {
                                const shareLink = editPackageId ? `\n\n🔗 View Interactive Proposal: ${window.location.origin}/itinerary/${editPackageId}` : '';
                                const text = `🏝️ *Trip to ${destinationName}*\n📅 ${formatTripDuration({ nights: tripDetails.nights, days: tripDetails.days })} | ${guestCount} Guests\n💰 ${formatCurrency(finalPrice)}\n\n*Itinerary:*\n${items.map(item => `Day ${item.day}: ${item.title}`).join('\n')}${shareLink}\n\nBook now with SHRAWELLO Travel Hub! 🚀`;
                                copyToClipboard(text).then(success => {
                                    if (success) {
                                        toast.success('Itinerary copied to clipboard!');
                                    } else {
                                        toast.error('Failed to copy itinerary');
                                    }
                                });
                            }}
                            className="w-full py-2.5 bg-stone-900 text-white font-bold rounded-xl hover:opacity-90 transition-all flex items-center justify-center gap-2 text-xs"
                        >
                            <span className="material-symbols-outlined text-sm">content_copy</span> Copy Text
                        </button>
                        <button
                            onClick={handleShareWhatsApp}
                            className="w-full py-2.5 bg-[#25D366] text-white font-bold rounded-xl hover:bg-[#128C7E] transition-all flex items-center justify-center gap-2 text-xs shadow-lg shadow-green-500/20"
                        >
                            <Share2 size={14} /> WhatsApp
                        </button>
                    </div>
                    <button
                        onClick={() => {
                            if (!editPackageId) {
                                toast.error('Please Save the Package first to generate a Web Link');
                                return;
                            }
                            const url = `${window.location.origin}/itinerary/${editPackageId}`;
                            copyToClipboard(url).then(success => {
                                if (success) {
                                    toast.success('Web Link copied to clipboard!');
                                } else {
                                    toast.error('Failed to copy Web Link');
                                }
                            });
                        }}
                        className={`w-full py-2.5 font-bold rounded-xl transition-all flex items-center justify-center gap-2 text-xs shadow-lg ${
                            editPackageId ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-600/20' : 'bg-stone-100 text-stone-400 cursor-not-allowed shadow-none border border-stone-200'
                        }`}
                        title={!editPackageId ? 'Save package first' : 'Copy Interactive Web Link'}
                    >
                        <span className="material-symbols-outlined text-sm">link</span> Copy Web Link
                    </button>
                </div>
            </div>

            {/* Mobile Fixed Quick Actions Bar */}
            <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-stone-200 p-3 px-4 flex items-center justify-between gap-3 z-50 print:hidden shadow-xl">
                <div>
                    <div className="text-[10px] font-bold text-stone-500 uppercase tracking-wider">Total Investment</div>
                    <div className="text-base font-black text-stone-900">{formatCurrency(finalPrice)}</div>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={handleRequestPdfDownload}
                        className="px-3.5 py-2 bg-stone-900 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm active:scale-95"
                    >
                        <Download size={14} /> PDF
                    </button>
                    <button
                        onClick={handleShareWhatsApp}
                        className="px-3.5 py-2 bg-[#25D366] text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm active:scale-95"
                    >
                        <Share2 size={14} /> Share
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={isSaving}
                        className="px-4 py-2 bg-emerald-600 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-sm active:scale-95 disabled:opacity-60"
                    >
                        {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save
                    </button>
                </div>
            </div>

            <PdfTemplateSelectorModal
                isOpen={showPdfTemplateModal}
                initialTemplateId={preferredTemplateId}
                isGenerating={isGeneratingPdf}
                onClose={() => setShowPdfTemplateModal(false)}
                onConfirmDownload={(chosenTemplateId) => handleDownloadPDF(chosenTemplateId)}
            />
        </div>
    );
};