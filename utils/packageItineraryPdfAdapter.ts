import type {
    MasterLocation,
    MasterMealPlan,
    MasterRoomType,
    Package,
    TaxConfig,
} from '../types';
import type {
    ItineraryPdfParams,
    ItineraryPdfTemplateId,
} from './itineraryPdfGenerator';
import { cleanItineraryTitle } from '../components/itinerary/public/itineraryHelpers';

export interface PackagePdfSettingsInput {
    company?: {
        companyName?: string;
        email?: string;
        phone?: string;
        website?: string;
    };
    finance?: {
        bankName?: string;
        bankAccountName?: string;
        bankAccountNumber?: string;
        bankIfsc?: string;
        upiId?: string;
        upiQrImage?: string;
    };
}

export interface DownloadPackagePdfOptions {
    pkg: Package;
    templateId?: ItineraryPdfTemplateId;
    finalPrice?: number;
    guestCount?: number;
    adults?: number;
    children?: number;
    pricePerPax?: number;
    startDate?: string;
    selectedTierLabel?: string;
    selectedOccupancyId?: string;
    selectedOccupancyLabel?: string;
    selectedAddonLabels?: string[];
    masterLocations?: MasterLocation[];
    masterMealPlans?: MasterMealPlan[];
    masterRoomTypes?: MasterRoomType[];
    settings?: PackagePdfSettingsInput;
}

const VALID_TEMPLATES = new Set<ItineraryPdfTemplateId>([
    'portfolio',
    'magazine',
    'express',
]);

const MEAL_PLAN_LABELS: Record<string, string> = {
    EP: 'Room Only',
    CP: 'Breakfast Included',
    MAP: 'Breakfast & Dinner',
    AP: 'All Meals',
    AI: 'All Inclusive',
};

const cleanOptionalText = (value?: string | null): string | undefined => {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    return trimmed.length > 0 ? trimmed : undefined;
};

const stripHtmlTags = (value: string): string =>
    value
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|li|div|h\d)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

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

const resolveTemplateId = (
    pkg: Package,
    explicit?: ItineraryPdfTemplateId
): ItineraryPdfTemplateId => {
    if (explicit && VALID_TEMPLATES.has(explicit)) return explicit;
    const saved = pkg.builderData?.pdfTemplateId as ItineraryPdfTemplateId | undefined;
    if (saved && VALID_TEMPLATES.has(saved)) return saved;
    return 'portfolio';
};

const createMealPlanResolver = (masterMealPlans?: MasterMealPlan[]) => {
    return (codeOrId?: string): string => {
        if (!codeOrId) return 'Breakfast Included';
        const plan = masterMealPlans?.find(
            (p) => p.id === codeOrId || p.code === codeOrId
        );
        if (plan) return plan.name;
        return MEAL_PLAN_LABELS[codeOrId] || codeOrId;
    };
};

const createRoomTypeResolver = (masterRoomTypes?: MasterRoomType[]) => {
    return (roomTypeId?: string): string => {
        if (!roomTypeId) return 'Deluxe / Standard Room';
        const room = masterRoomTypes?.find((r) => r.id === roomTypeId);
        return room ? room.name : roomTypeId;
    };
};

const resolveDestinationName = (
    pkg: Package,
    builderTripDetails: any,
    masterLocations?: MasterLocation[]
): string => {
    const primaryLocationId =
        builderTripDetails?.destinations?.[0]?.locationId ||
        builderTripDetails?.destination ||
        pkg.location ||
        '';
    if (!primaryLocationId) return 'Paradise';

    const matched = masterLocations?.find(
        (l) =>
            String(l.id) === String(primaryLocationId) ||
            (l.name &&
                l.name.toLowerCase() === String(primaryLocationId).toLowerCase())
    );
    return matched?.name || String(primaryLocationId);
};

const buildValidUntilText = (pkg: Package, validityDays: number): string | undefined => {
    if (pkg.validity_date) {
        const parsed = new Date(pkg.validity_date);
        if (!isNaN(parsed.getTime())) {
            return parsed.toLocaleDateString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
            });
        }
    }
    if (validityDays <= 0) return undefined;
    const expiry = new Date();
    expiry.setDate(expiry.getDate() + validityDays);
    return expiry.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
};

const buildItineraryList = (
    days: number,
    items: any[],
    pkgItinerary: Package['itinerary'],
    dayMeta: Record<number, { image?: string; notes?: string; theme?: string }>
) => {
    const dayNumbers = Array.from({ length: Math.max(1, days) }, (_, idx) => idx + 1);
    return dayNumbers.map((day) => {
        const dayItems = items
            .filter((i) => Number(i.day) === day)
            .sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
        const catalogDay = pkgItinerary?.find((d) => Number(d.day) === day);

        const itemLines = dayItems
            .map((item) => {
                const timePrefix = item.time ? `${item.time}: ` : '';
                const descSuffix = item.description ? ` - ${item.description}` : '';
                return `• ${timePrefix}${item.title}${descSuffix}`;
            })
            .join('\n');

        const fallbackDesc = catalogDay?.desc
            ? stripHtmlTags(catalogDay.desc)
            : 'Leisure day for personal exploration.';

        const title =
            dayMeta?.[day]?.theme ||
            dayItems.find((i) => i.type === 'activity')?.title ||
            catalogDay?.title ||
            (day === 1 ? 'Arrival & Welcome' : `Day ${day} Itinerary`);

        return {
            day,
            title,
            desc: itemLines || fallbackDesc,
            items: dayItems,
        };
    });
};

const buildCompanyInfo = (settings?: PackagePdfSettingsInput) => {
    if (!settings) return undefined;
    return {
        companyName: cleanOptionalText(settings.company?.companyName),
        email: cleanOptionalText(settings.company?.email),
        phone: cleanOptionalText(settings.company?.phone),
        website: cleanOptionalText(settings.company?.website),
        bankName: cleanOptionalText(settings.finance?.bankName),
        bankAccountName: cleanOptionalText(settings.finance?.bankAccountName),
        bankAccountNumber: cleanOptionalText(settings.finance?.bankAccountNumber),
        bankIfsc: cleanOptionalText(settings.finance?.bankIfsc),
        upiId: cleanOptionalText(settings.finance?.upiId),
        upiQrImage: cleanOptionalText(settings.finance?.upiQrImage),
    };
};

const resolveRoomSharing = (
    occupancyId?: string,
    occupancyLabel?: string,
    fallback?: string
): { roomSharing: string; capacity: number } => {
    const normalized = `${occupancyId || ''} ${occupancyLabel || ''}`.toLowerCase();
    if (normalized.includes('single')) return { roomSharing: 'Single', capacity: 1 };
    if (normalized.includes('triple')) return { roomSharing: 'Triple', capacity: 3 };
    if (normalized.includes('quad')) return { roomSharing: 'Quad', capacity: 4 };
    if (normalized.includes('double')) return { roomSharing: 'Double', capacity: 2 };
    const cleanFallback = cleanOptionalText(fallback) || 'Double';
    const fbLower = cleanFallback.toLowerCase();
    const capacity = fbLower.includes('single')
        ? 1
        : fbLower.includes('triple')
        ? 3
        : fbLower.includes('quad')
        ? 4
        : 2;
    return { roomSharing: cleanFallback, capacity };
};

const toStringList = (val: unknown, fallback?: string[]): string[] => {
    if (Array.isArray(val)) {
        return val.map((item) => String(item ?? '').trim()).filter(Boolean);
    }
    if (typeof val === 'string' && val.trim()) {
        return val
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);
    }
    return (fallback || []).map((item) => String(item ?? '').trim()).filter(Boolean);
};

/**
 * Converts a catalog or Itinerary-Builder Package (plus live customer selections)
 * into the full parameter payload expected by `generateLuxuryItineraryPDF`.
 */
export const buildPackageItineraryPdfParams = (
    opts: DownloadPackagePdfOptions
): ItineraryPdfParams => {
    const { pkg } = opts;
    const bd = pkg.builderData || {};
    const bdTrip = bd.tripDetails || {};
    const items: any[] = Array.isArray(bd.items) ? bd.items : [];
    const dayMeta: Record<number, { image?: string; notes?: string; theme?: string }> =
        bd.dayMeta || {};

    const days = Math.max(
        1,
        Number(bdTrip.days) || Number(pkg.days) || pkg.itinerary?.length || 1
    );
    const defaultAdults =
        Number(bdTrip.adults) || parseInt(pkg.groupSize || '2', 10) || 2;
    const defaultChildren = Number(bdTrip.children) || 0;
    const children = Math.max(0, opts.children ?? defaultChildren);
    const adults = Math.max(
        1,
        opts.adults ??
            (bdTrip.adults
                ? Number(bdTrip.adults)
                : opts.guestCount
                ? Math.max(1, opts.guestCount - children)
                : defaultAdults)
    );
    const guestCount = Math.max(1, opts.guestCount ?? adults + children);

    const finalPrice = Math.max(
        0,
        Math.round(opts.finalPrice ?? (Number(pkg.price) || 0))
    );
    const pricePerPax = Math.max(
        0,
        Math.round(
            opts.pricePerPax ?? (guestCount > 0 ? finalPrice / guestCount : finalPrice)
        )
    );

    const destinationName = resolveDestinationName(
        pkg,
        bdTrip,
        opts.masterLocations
    );

    const baseInclusions = toStringList(bdTrip.included ?? bdTrip.inclusions, pkg.included);

    const extraSelections: string[] = [];
    if (opts.selectedTierLabel || opts.selectedOccupancyLabel) {
        const tierParts = [opts.selectedTierLabel, opts.selectedOccupancyLabel]
            .filter(Boolean)
            .join(' · ');
        extraSelections.push(`Selected Package Preference: ${tierParts}`);
    }
    if (opts.selectedAddonLabels && opts.selectedAddonLabels.length > 0) {
        opts.selectedAddonLabels.forEach((label) => {
            extraSelections.push(`Selected Add-on: ${label}`);
        });
    }

    const mergedInclusions = [...baseInclusions, ...extraSelections];
    const exclusions = toStringList(bdTrip.notIncluded ?? bdTrip.exclusions, pkg.notIncluded);

    const { roomSharing, capacity } = resolveRoomSharing(
        opts.selectedOccupancyId,
        opts.selectedOccupancyLabel,
        bdTrip.roomSharing
    );
    const rawRooms = Number(bdTrip.roomsCount);
    const fallbackRooms = Math.max(1, Math.ceil(adults / capacity));
    const safeBdRooms = Number.isFinite(rawRooms) && rawRooms >= 1 && rawRooms <= Math.max(10, guestCount * 2)
        ? Math.round(rawRooms)
        : fallbackRooms;
    const roomsCount =
        opts.selectedOccupancyId || opts.selectedOccupancyLabel
            ? Math.max(1, Math.ceil(guestCount / capacity))
            : safeBdRooms;

    const rawGallery =
        Array.isArray(bdTrip.gallery) && bdTrip.gallery.length > 0
            ? bdTrip.gallery
            : pkg.gallery || [];
    const coverImage =
        bdTrip.coverImage ||
        bdTrip.heroImage ||
        pkg.image ||
        rawGallery[0] ||
        '';
    const gallery = rawGallery.filter((u: string) => u && u.trim() !== String(coverImage).trim());

    const tripDetails = {
        ...bdTrip,
        title: cleanItineraryTitle(bdTrip.title || pkg.title || 'Travel Itinerary'),
        days,
        nights: Math.max(0, Number(bdTrip.nights ?? days - 1)),
        adults,
        children,
        startDate: opts.startDate || bdTrip.startDate || '',
        destination: bdTrip.destination || pkg.location || destinationName,
        destinations:
            Array.isArray(bdTrip.destinations) && bdTrip.destinations.length > 0
                ? bdTrip.destinations
                : [{ locationId: pkg.location || destinationName, nights: Math.max(1, days - 1) }],
        overview: bdTrip.overview || pkg.overview || pkg.description || '',
        included: mergedInclusions,
        notIncluded: exclusions,
        inclusions: mergedInclusions.join('\n'),
        exclusions: exclusions.join('\n'),
        terms: bdTrip.terms || pkg.terms_and_conditions || '',
        clientName: pkg.client_name || bdTrip.clientName || '',
        roomSharing,
        roomsCount,
        addons: Array.isArray(bdTrip.addons) && bdTrip.addons.length > 0 ? bdTrip.addons : (pkg.addons || []),
        includeOptionalUpgrades: bdTrip.includeOptionalUpgrades ?? true,
        paymentSchedule: bdTrip.paymentSchedule,
        cancellationTiers: bdTrip.cancellationTiers,
        gallery,
        coverImage,
        heroImage: coverImage,
    };

    const accommodations = items
        .filter((i) => i.type === 'hotel')
        .sort((a, b) => Number(a.day) - Number(b.day));
    const transports = items
        .filter((i) => i.type === 'transport' || i.type === 'flight')
        .sort((a, b) => Number(a.day) - Number(b.day));

    const faqs =
        Array.isArray(bd.faqs) && bd.faqs.length > 0 ? bd.faqs : undefined;
    const taxConfig = bd.taxConfig as TaxConfig | undefined;
    const validUntilDate = buildValidUntilText(
        pkg,
        Number(bdTrip.validityDays ?? 7)
    );

    return {
        tripDetails,
        items,
        grandTotal: finalPrice,
        finalPrice,
        guestCount,
        pricePerPax,
        accommodations,
        transports,
        destinationName,
        masterLocations: opts.masterLocations,
        masterMealPlans: opts.masterMealPlans,
        masterRoomTypes: opts.masterRoomTypes,
        getMealPlanShortName: createMealPlanResolver(opts.masterMealPlans),
        getRoomTypeName: createRoomTypeResolver(opts.masterRoomTypes),
        itineraryList: buildItineraryList(
            days,
            items,
            pkg.itinerary || [],
            dayMeta
        ),
        dayMeta,
        taxConfig,
        taxAmount: typeof bd.taxAmount === 'number' ? bd.taxAmount : undefined,
        faqs,
        validUntilDate,
        currency: bd.currency || 'INR',
        fxRates: (bd as any).fxRates,
        templateId: resolveTemplateId(pkg, opts.templateId),
        companyInfo: buildCompanyInfo(opts.settings),
    };
};

/**
 * Lazy-loads the heavy jsPDF generator only on demand and downloads the branded
 * Luxury Itinerary PDF matching the Itinerary Builder output.
 */
export const downloadPackageItineraryPdf = async (
    opts: DownloadPackagePdfOptions
): Promise<ItineraryPdfTemplateId> => {
    const params = buildPackageItineraryPdfParams(opts);
    const { generateLuxuryItineraryPDF } = await import('./itineraryPdfGenerator');
    await generateLuxuryItineraryPDF(params);
    return params.templateId || 'portfolio';
};
