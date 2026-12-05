/**
 * Pure Data Transformation & Cost Reconciliation Helpers for DMC Proposal Imports
 * Converts a ParsedDmcPackage into Itinerary Builder TripDetails, DayMeta, and ItineraryItems
 * with quantity-safe INR reconciliation and Master Catalog matching.
 */

import {
  MasterActivity,
  MasterHotel,
  MasterLocation,
  MasterMealPlan,
  MasterRoomType,
  MasterTransport,
  RoomSharingType,
  TaxConfig,
} from '../../types';
import { CurrencyRateMap, convertToINR } from '../../utils/currencyUtils';
import { normalizeTimeTo24h } from '../../utils/timeUtils';
import {
  clampRoomsCount,
  classifyRegionalCircuit,
  getSuggestedUpgradesForCircuit,
  normalizeCancellationTiers,
  normalizePaymentSchedule,
  sanitizeDisplayTitle,
} from '../../utils/itineraryPdfShared';
import { createSafeId, DayMeta, FAQItem, ItineraryItem, ServiceType, TripDetails } from '../../components/itinerary/ItineraryContext';
import { ParsedDmcPackage, ParsedItineraryItem } from './pdfItineraryParser';
import {
  buildMasterItineraryFromParsed,
  formatHotelTimelineTitle,
  isNarrativeHotelFakeName,
  MasterItineraryRecord,
  normalizeCleanHotelLabel,
} from './masterItinerarySchema';
import {
  matchMasterActivity,
  matchMasterHotel,
  matchMasterLocation,
  matchMasterMealPlan,
  matchMasterRoomType,
  matchMasterTransport,
} from './masterMatcher';

export interface ImportApplyConfig {
  applyMode: 'replace' | 'append';
  distributeSupplierCost: boolean;
  defaultMarkupPercent: number;
  explicitFxToInr?: number;
  selectedOptionIndex?: number | null;
  selectedSlabIndex?: number | null;
}

export interface MasterCatalogRefs {
  masterLocations?: MasterLocation[];
  masterHotels?: MasterHotel[];
  masterActivities?: MasterActivity[];
  masterTransports?: MasterTransport[];
  masterRoomTypes?: MasterRoomType[];
  masterMealPlans?: MasterMealPlan[];
}

const VALID_SERVICE_TYPES = new Set<ServiceType>([
  'hotel', 'activity', 'transport', 'flight', 'guide', 'note', 'visa',
]);

export function sanitizeServiceType(rawType?: string): ServiceType {
  const lower = String(rawType || '').toLowerCase() as ServiceType;
  return VALID_SERVICE_TYPES.has(lower) ? lower : 'activity';
}

export function computeRoomsCount(adults: number, sharing: RoomSharingType): number {
  const cap = sharing === 'Triple' ? 3 : sharing === 'Quad' ? 4 : sharing === 'Single' ? 1 : 2;
  return Math.max(1, Math.ceil(Math.max(1, adults) / cap));
}

export interface RawBillableEntry {
  index: number;
  type: ServiceType;
  quantity: number;
  explicitNetInr: number;
  weight?: number;
}

export function computeTotalFromPerPerson(
  perPersonCost: number,
  adults: number,
  children = 0,
  childRate = 0
): number {
  const safeAdults = Math.max(1, Number(adults) || 1);
  const safeChildren = Math.max(0, Number(children) || 0);
  const pp = Math.max(0, Number(perPersonCost) || 0);
  const cr = Math.max(0, Number(childRate) || 0);
  return Math.round(pp * safeAdults + (safeChildren > 0 && cr > 0 ? cr * safeChildren : 0));
}

export function computePerPersonFromTotal(
  totalCost: number,
  adults: number,
  children = 0,
  childRate = 0
): number {
  const safeAdults = Math.max(1, Number(adults) || 1);
  const safeChildren = Math.max(0, Number(children) || 0);
  const total = Math.max(0, Number(totalCost) || 0);
  const cr = Math.max(0, Number(childRate) || 0);
  const remainingForAdults = Math.max(0, total - (safeChildren > 0 && cr > 0 ? cr * safeChildren : 0));
  return Math.round(remainingForAdults / safeAdults);
}

/**
 * Derives a TaxConfig update from parsed supplier tax status & notes when unambiguous.
 */
export function deriveTaxConfigPatch(
  taxStatus?: 'inclusive' | 'exclusive' | 'unknown',
  taxNotes?: string
): Partial<TaxConfig> | undefined {
  const notes = String(taxNotes || '').trim();
  const isMarginOnly = /gst\s+on\s+(?:margin|markup)/i.test(notes);

  if (taxStatus === 'inclusive' && !isMarginOnly && !/\bextra\b|\bexcluded\b|\bexcluding\b/i.test(notes)) {
    return {
      cgstPercent: 0,
      sgstPercent: 0,
      igstPercent: 0,
      tcsPercent: 0,
      gstOnTotal: false,
      taxMode: 'none',
    };
  }

  if (taxStatus === 'exclusive' || /(?:\d+(?:\.\d+)?)\s*%\s*(?:GST|CGST|SGST|IGST|TCS)/i.test(notes)) {
    const gstMatch = notes.match(/(\d+(?:\.\d+)?)\s*%\s*(?:GST|CGST|SGST|IGST)/i);
    const tcsMatch = notes.match(/(\d+(?:\.\d+)?)\s*%\s*TCS/i);
    const hasIgst = /\bIGST\b/i.test(notes);

    const gstPct = gstMatch ? Math.max(0, Math.min(28, parseFloat(gstMatch[1]))) : 5;
    const tcsPct = tcsMatch ? Math.max(0, Math.min(20, parseFloat(tcsMatch[1]))) : 0;

    return {
      ...(hasIgst
        ? { cgstPercent: 0, sgstPercent: 0, igstPercent: gstPct }
        : { cgstPercent: Number((gstPct / 2).toFixed(2)), sgstPercent: Number((gstPct / 2).toFixed(2)), igstPercent: 0 }),
      tcsPercent: tcsPct,
      gstOnTotal: !isMarginOnly,
      taxMode: isMarginOnly ? 'markup' : 'total',
    };
  }

  return undefined;
}

/**
 * Distributes supplier package net cost across unpriced billable itinerary items
 * respecting night-weighted hotel slots, vehicle sub-totals, and quantity-safe INR reconciliation.
 */
export function distributePackageNetCosts(
  entries: RawBillableEntry[],
  options: {
    totalNetToDistribute: number;
    hotelBudgetInr?: number;
    vehicleBudgetInr?: number;
    distributeSupplierCost: boolean;
  }
): number[] {
  const result = entries.map(e => Math.max(0, Math.round(e.explicitNetInr)));
  const { totalNetToDistribute, hotelBudgetInr = 0, vehicleBudgetInr = 0, distributeSupplierCost } = options;

  if (!distributeSupplierCost || totalNetToDistribute <= 0) {
    return result;
  }

  let explicitSum = 0;
  entries.forEach((e, i) => {
    if (result[i] > 0) explicitSum += result[i] * e.quantity;
  });

  const remainingTotal = Math.max(0, Math.round(totalNetToDistribute - explicitSum));
  if (remainingTotal === 0) return result;

  const unpriced = entries.filter((e, i) => result[i] === 0 && e.type !== 'note' && e.type !== 'other');
  if (unpriced.length === 0) return result;

  const unpricedHotels = unpriced.filter(e => e.type === 'hotel');
  const unpricedTransport = unpriced.filter(e => e.type === 'transport');
  const unpricedRest = unpriced.filter(e => e.type !== 'hotel' && e.type !== 'transport');

  let poolForRest = remainingTotal;

  // 1. Allocate explicit hotel subtotal weighted by nights per stay slot
  if (hotelBudgetInr > 0 && unpricedHotels.length > 0) {
    const usedHotelBudget = Math.min(poolForRest, Math.round(hotelBudgetInr));
    const totalHotelWeight = unpricedHotels.reduce((sum, e) => sum + Math.max(1, e.weight || 1), 0);
    unpricedHotels.forEach(e => {
      const slotBudget = usedHotelBudget * (Math.max(1, e.weight || 1) / (totalHotelWeight || 1));
      result[e.index] = Math.round(slotBudget / Math.max(1, e.quantity));
    });
    poolForRest = Math.max(0, poolForRest - unpricedHotels.reduce((s, e) => s + result[e.index] * e.quantity, 0));
  }

  // 2. Allocate explicit vehicle subtotal if available
  if (vehicleBudgetInr > 0 && unpricedTransport.length > 0) {
    const usedVehicleBudget = Math.min(poolForRest, Math.round(vehicleBudgetInr));
    const totalVehWeight = unpricedTransport.reduce((sum, e) => sum + Math.max(1, e.weight || 1), 0);
    unpricedTransport.forEach(e => {
      const slotBudget = usedVehicleBudget * (Math.max(1, e.weight || 1) / (totalVehWeight || 1));
      result[e.index] = Math.round(slotBudget / Math.max(1, e.quantity));
    });
    poolForRest = Math.max(0, poolForRest - unpricedTransport.reduce((s, e) => s + result[e.index] * e.quantity, 0));
  }

  // 3. Distribute remaining budget by normalized category + stay-duration weights
  const stillUnpriced = entries.filter((e, i) => result[i] === 0 && e.type !== 'note' && e.type !== 'other');
  if (stillUnpriced.length > 0 && poolForRest > 0) {
    const baseWeights: Record<string, number> = {
      hotel: 0.55,
      transport: 0.28,
      flight: 0.26,
      activity: 0.14,
      guide: 0.10,
      visa: 0.06,
    };

    const presentCategories = new Set(stillUnpriced.map(e => e.type));
    let totalCatWeight = 0;
    presentCategories.forEach(cat => {
      totalCatWeight += baseWeights[cat] || 0.1;
    });

    const weightSumByCat = new Map<string, number>();
    stillUnpriced.forEach(e => {
      const w = Math.max(1, e.weight || 1);
      weightSumByCat.set(e.type, (weightSumByCat.get(e.type) || 0) + w);
    });

    stillUnpriced.forEach(e => {
      const catShare = (baseWeights[e.type] || 0.1) / (totalCatWeight || 1);
      const catWeightSum = weightSumByCat.get(e.type) || 1;
      const lineBudget = (poolForRest * catShare) * (Math.max(1, e.weight || 1) / catWeightSum);
      result[e.index] = Math.round(lineBudget / Math.max(1, e.quantity));
    });
  } else if (unpricedRest.length === 0 && stillUnpriced.length === 0 && poolForRest > 0) {
    const target = unpricedHotels[0] || unpricedTransport[0];
    if (target) {
      result[target.index] += Math.trunc(poolForRest / Math.max(1, target.quantity));
    }
  }

  // 4. Quantity-safe rounding reconciliation (exact sum without multiplying diff * qty)
  const assignedSum = entries.reduce((sum, e, i) => sum + result[i] * e.quantity, 0);
  const diff = Math.round(totalNetToDistribute) - assignedSum;

  if (diff !== 0) {
    const unitQtyTarget = entries.find(e => e.quantity === 1 && result[e.index] + diff >= 0 && e.type !== 'note' && e.type !== 'other');
    if (unitQtyTarget) {
      result[unitQtyTarget.index] += diff;
    } else {
      const anyBillable = entries.find(e => e.type !== 'note' && e.type !== 'other' && result[e.index] + Math.trunc(diff / e.quantity) >= 0);
      if (anyBillable) {
        result[anyBillable.index] += Math.trunc(diff / anyBillable.quantity);
      }
    }
  }

  return result;
}

export interface BuiltItineraryImportPayload {
  tripDetailsPatch: Partial<TripDetails>;
  itemsToApply: Omit<ItineraryItem, 'sellPrice'>[];
  dayMetaUpdates: Record<number, DayMeta>;
  nextFaqs?: FAQItem[];
  masterItinerary?: MasterItineraryRecord;
  taxConfigPatch?: Partial<TaxConfig>;
  matchedCatalogCount: number;
  unmatchedCities: string[];
}

/**
 * Resolves parsed DMC data into ready-to-apply ItineraryContext state updates.
 */
export function buildItineraryPayloadFromParsedDmc(
  parsedData: ParsedDmcPackage,
  currentState: {
    currentItems: ItineraryItem[];
    tripDetails: TripDetails;
    fxRates: CurrencyRateMap;
    faqs: FAQItem[];
  },
  catalogs: MasterCatalogRefs,
  config: ImportApplyConfig
): BuiltItineraryImportPayload {
  const { currentItems, tripDetails, fxRates, faqs } = currentState;
  const masterLocations = catalogs.masterLocations || [];
  const masterHotels = catalogs.masterHotels || [];
  const masterActivities = catalogs.masterActivities || [];
  const masterTransports = catalogs.masterTransports || [];
  const masterRoomTypes = catalogs.masterRoomTypes || [];
  const masterMealPlans = catalogs.masterMealPlans || [];

  const isAppend = config.applyMode === 'append' && (currentItems.length > 0 || (tripDetails.destinations?.length || 0) > 0);
  const baseDayOffset = isAppend ? (tripDetails.days || 0) : 0;
  const baseNightsOffset = isAppend ? (tripDetails.nights || 0) : 0;

  const unmatchedCitiesSet = new Set<string>();
  const resolveCity = (rawName: string) => {
    const res = matchMasterLocation(rawName, masterLocations);
    if (!res.isMatched && res.cleanQuery) {
      unmatchedCitiesSet.add(res.cleanQuery);
    }
    return res;
  };

  // Resolve selected option tier or slab overrides if present
  const selectedOption = (typeof config.selectedOptionIndex === 'number' && parsedData.options?.[config.selectedOptionIndex])
    ? parsedData.options[config.selectedOptionIndex]
    : undefined;
  const selectedSlab = (typeof config.selectedSlabIndex === 'number' && parsedData.paxSlabs?.[config.selectedSlabIndex])
    ? parsedData.paxSlabs[config.selectedSlabIndex]
    : undefined;

  const paxAdults = Number(selectedSlab?.paxCount) || Number(parsedData.paxDetails?.adults) || tripDetails.adults || 2;
  const paxChildren = parsedData.paxDetails?.children !== undefined ? Number(parsedData.paxDetails.children) : (tripDetails.children ?? 0);
  const targetRoomSharing = (parsedData.roomSharing || tripDetails.roomSharing || 'Double') as RoomSharingType;
  const computedRooms = clampRoomsCount(
    parsedData.roomsCount || computeRoomsCount(paxAdults, targetRoomSharing),
    paxAdults,
    paxAdults + paxChildren,
    targetRoomSharing
  );

  const targetMealPlanCode = parsedData.mealPlanCode || tripDetails.mealPlanCode || 'MAP';
  const matchedMealPlan = matchMasterMealPlan(targetMealPlanCode, masterMealPlans);
  const fallbackRoomType = matchMasterRoomType('Deluxe', masterRoomTypes)?.id || '';

  const fallbackNightsPerLeg = Math.max(
    1,
    Math.floor((parsedData.nights || 1) / Math.max(1, parsedData.destinationsList?.length || 1))
  );

  const constructedLegs = (parsedData.destinationsList && parsedData.destinationsList.length > 0)
    ? parsedData.destinationsList.map((d, idx) => {
        const loc = resolveCity(d.name);
        return {
          locationId: loc.locationId || loc.cleanQuery || 'Custom Tour',
          nights: d.nights !== undefined && d.nights !== null ? Math.max(0, Number(d.nights)) : fallbackNightsPerLeg,
          order: idx,
        };
      })
    : [{
        locationId: (() => {
          const loc = resolveCity(parsedData.destination || 'Custom Tour');
          return loc.locationId || loc.cleanQuery || 'Custom Tour';
        })(),
        nights: parsedData.nights !== undefined ? Math.max(0, Number(parsedData.nights)) : Math.max(0, (parsedData.days || 1) - 1),
        order: 0,
      }];

  const combinedLegs = isAppend
    ? [
        ...(tripDetails.destinations || []),
        ...constructedLegs.map((leg, i) => ({ ...leg, order: (tripDetails.destinations?.length || 0) + i })),
      ]
    : constructedLegs;

  const routeNames = (parsedData.destinationsList || []).map(d => d.name).filter(Boolean);
  const { title: sanitizedPkgTitle } = sanitizeDisplayTitle(
    parsedData.title,
    routeNames.join(' - ') || parsedData.destination,
    parsedData.days,
    parsedData.nights
  );
  const fullContextText = [
    sanitizedPkgTitle,
    parsedData.destination,
    ...routeNames,
    ...(parsedData.included || []),
    ...(parsedData.daysPlan || []).map(d => `${d.title} ${(d.items || []).map(i => i.title).join(' ')}`),
  ].join(' ');
  const regionalCircuit = classifyRegionalCircuit(
    fullContextText,
    [parsedData.destination, ...routeNames].filter(Boolean),
    sanitizedPkgTitle
  );

  const nextHighlights = Array.isArray(parsedData.highlights) && parsedData.highlights.length > 0
    ? parsedData.highlights.filter(Boolean).slice(0, 3)
    : undefined;
  const nextAddons = Array.isArray(parsedData.addons) && parsedData.addons.length > 0
    ? parsedData.addons
    : (!isAppend ? getSuggestedUpgradesForCircuit(regionalCircuit, fullContextText) : undefined);
  const nextPaymentSchedule = Array.isArray(parsedData.paymentSchedule) && parsedData.paymentSchedule.length > 0
    ? normalizePaymentSchedule(parsedData.paymentSchedule)
    : undefined;
  const nextCancellationTiers = Array.isArray(parsedData.cancellationTiers) && parsedData.cancellationTiers.length > 0
    ? normalizeCancellationTiers(parsedData.cancellationTiers)
    : undefined;

  // Replace the generic Dolomites rowboat default cover on non-alpine imports unless user picked an explicit cover
  const DEFAULT_ALPINE_BOAT_ID = 'photo-1476514525535-07fb3b4ae5f1';
  const coverPatch: Partial<TripDetails> = {};
  if (parsedData.coverImage !== undefined) {
    coverPatch.coverImage = parsedData.coverImage;
  } else if (!isAppend && String(tripDetails.coverImage || '').includes(DEFAULT_ALPINE_BOAT_ID)) {
    const isAlpineWaterCircuit = /\b(kashmir|srinagar|dal lake|nainital|almaty|switzerland|zurich|interlaken|dolomites|italy|europe|kerala|alleppey)\b/i.test(fullContextText);
    if (!isAlpineWaterCircuit) {
      coverPatch.coverImage = '';
    }
  }

  const tripDetailsPatch: Partial<TripDetails> = isAppend
    ? {
        title: tripDetails.title || sanitizedPkgTitle,
        destination: tripDetails.destination || constructedLegs[0]?.locationId || parsedData.destination,
        destinations: combinedLegs,
        days: baseDayOffset + parsedData.days,
        nights: baseNightsOffset + parsedData.nights,
        included: Array.from(new Set([...(tripDetails.included || []), ...(parsedData.included || [])])),
        notIncluded: Array.from(new Set([...(tripDetails.notIncluded || []), ...(parsedData.notIncluded || [])])),
        ...(nextHighlights ? { highlights: Array.from(new Set([...(tripDetails.highlights || []), ...nextHighlights])).slice(0, 3) } : {}),
        ...(nextAddons ? { addons: [...(tripDetails.addons || []), ...nextAddons] } : {}),
        termsAndConditions: tripDetails.termsAndConditions || parsedData.termsAndConditions || '',
      }
    : {
        title: sanitizedPkgTitle,
        destination: constructedLegs[0]?.locationId || parsedData.destination,
        destinations: constructedLegs,
        startDate: parsedData.startDate || tripDetails.startDate || new Date().toISOString().split('T')[0],
        days: parsedData.days,
        nights: parsedData.nights,
        adults: paxAdults,
        children: paxChildren,
        roomSharing: targetRoomSharing,
        roomsCount: computedRooms,
        mealPlanCode: targetRoomSharing ? targetMealPlanCode : tripDetails.mealPlanCode,
        mealPlanId: matchedMealPlan?.id || targetMealPlanCode,
        extraBedNotes: targetRoomSharing === 'Triple'
          ? 'Triple sharing basis with extra bed / rollaway mattress setup'
          : targetRoomSharing === 'Quad'
            ? 'Quad sharing basis with 4-guest family setup'
            : tripDetails.extraBedNotes,
        included: parsedData.included || [],
        notIncluded: parsedData.notIncluded || [],
        ...(nextHighlights ? { highlights: nextHighlights } : {}),
        ...(nextAddons ? { addons: nextAddons } : {}),
        ...(nextPaymentSchedule ? { paymentSchedule: nextPaymentSchedule } : {}),
        ...(nextCancellationTiers ? { cancellationTiers: nextCancellationTiers } : {}),
        ...coverPatch,
        termsAndConditions: parsedData.termsAndConditions || tripDetails.termsAndConditions || '',
      };

  let nextFaqs: FAQItem[] | undefined;
  if (Array.isArray(parsedData.faqs) && parsedData.faqs.length > 0) {
    const normalizedFaqs = parsedData.faqs
      .filter(f => f?.q && f?.a)
      .map(f => ({ id: createSafeId('faq'), q: String(f.q), a: String(f.a) }));
    if (normalizedFaqs.length > 0) {
      nextFaqs = isAppend ? [...faqs, ...normalizedFaqs] : normalizedFaqs;
    }
  }

  // Currency conversion setup
  const dmcCurr = String(selectedOption?.currency || parsedData.pricing?.currency || 'INR').trim().toUpperCase();
  const toInr = (amt: number) => (!amt || amt <= 0 ? 0 : convertToINR(amt, dmcCurr, fxRates, config.explicitFxToInr));

  const effTotalPkgCost = selectedSlab?.totalCost || selectedOption?.totalPackageCost || parsedData.pricing?.totalPackageCost || 0;
  const effPerPersonCost = selectedSlab?.costPerPerson || selectedOption?.costPerPerson || parsedData.pricing?.costPerPerson || 0;
  const effChildCost = selectedOption?.childWithBedCost || selectedOption?.childNoBedCost || parsedData.pricing?.childWithBedCost || parsedData.pricing?.childNoBedCost || 0;

  let totalNetToDistribute = 0;
  if (effTotalPkgCost > 0) {
    totalNetToDistribute = toInr(effTotalPkgCost);
  } else if (effPerPersonCost > 0) {
    totalNetToDistribute = toInr(effPerPersonCost * paxAdults + (paxChildren > 0 && effChildCost > 0 ? effChildCost * paxChildren : 0));
  }

  const hotelBudgetInr = toInr(parsedData.pricing?.hotelCostTotal || 0);
  const vehicleBudgetInr = toInr(parsedData.pricing?.vehicleCost || 0);

  // Flatten items first for cost allocation & master matching
  interface FlatEntry {
    dayNum: number;
    actIdx: number;
    overnightCity?: string;
    act: ParsedItineraryItem;
    sType: ServiceType;
    qty: number;
    explicitNetInr: number;
    weight: number;
  }

  // Count how many hotel entries belong to each city so check-in-once multi-night hotels get proportional night weight
  const hotelCountPerCity = new Map<string, number>();
  parsedData.daysPlan.forEach(d => {
    const cityKey = (d.overnightCity || parsedData.destination || '').trim().toLowerCase();
    (d.items || []).forEach(it => {
      if (sanitizeServiceType(it.type) === 'hotel') {
        hotelCountPerCity.set(cityKey, (hotelCountPerCity.get(cityKey) || 0) + 1);
      }
    });
  });

  const flatEntries: FlatEntry[] = [];
  const dayMetaUpdates: Record<number, DayMeta> = {};

  const masterItinerary: MasterItineraryRecord = buildMasterItineraryFromParsed(parsedData);

  parsedData.daysPlan.forEach((day, dIdx) => {
    const targetDayNum = baseDayOffset + day.day;
    const masterDay = masterItinerary.daysPlan[dIdx];
    const locRes = day.overnightCity ? resolveCity(day.overnightCity) : null;
    const startLocRes = masterDay?.startCity ? resolveCity(masterDay.startCity) : null;
    const endLocRes = masterDay?.endCity ? resolveCity(masterDay.endCity) : null;

    dayMetaUpdates[targetDayNum] = {
      theme: day.title,
      notes: day.notes,
      location: locRes?.matchedName || masterDay?.overnightCity || day.overnightCity || undefined,
      ...(masterDay?.dayRole ? { dayRole: masterDay.dayRole } : {}),
      ...(masterDay?.startCity ? { startCity: startLocRes?.matchedName || masterDay.startCity } : {}),
      ...(masterDay?.endCity ? { endCity: endLocRes?.matchedName || masterDay.endCity } : {}),
      ...(masterDay?.overnightCity ? { overnightCity: locRes?.matchedName || masterDay.overnightCity } : {}),
      ...(masterDay?.hotelStay?.hotelName ? { hotelName: masterDay.hotelStay.hotelName } : {}),
    };

    (day.items || []).forEach((act, actIdx) => {
      const sType = sanitizeServiceType(act.type);
      const qty = sType === 'hotel' ? computedRooms : 1;
      const explicitNetInr = toInr(Number(act.cost) || 0);

      let weight = 1;
      if (sType === 'hotel') {
        const cityKey = (day.overnightCity || parsedData.destination || '').trim().toLowerCase();
        const citySlots = hotelCountPerCity.get(cityKey) || 1;
        const listedHotelNights = parsedData.hotelsList?.find(h =>
          (h.city && h.city.trim().toLowerCase() === cityKey) ||
          (act.hotelDetails?.hotelName && h.hotelName.toLowerCase() === act.hotelDetails.hotelName.toLowerCase())
        )?.nights;
        const legNights = parsedData.destinationsList?.find(d => d.name.trim().toLowerCase() === cityKey)?.nights;
        const totalCityNights = listedHotelNights || legNights || 1;
        if (citySlots === 1 && totalCityNights > 1) {
          weight = totalCityNights;
        }
      }

      flatEntries.push({
        dayNum: targetDayNum,
        actIdx,
        overnightCity: day.overnightCity,
        act,
        sType,
        qty,
        explicitNetInr,
        weight,
      });
    });
  });

  const allocatedNets = distributePackageNetCosts(
    flatEntries.map((fe, idx) => ({
      index: idx,
      type: fe.sType,
      quantity: fe.qty,
      explicitNetInr: fe.explicitNetInr,
      weight: fe.weight,
    })),
    {
      totalNetToDistribute,
      hotelBudgetInr,
      vehicleBudgetInr,
      distributeSupplierCost: config.distributeSupplierCost,
    }
  );

  const safeMarkupPct = Math.max(0, Number(config.defaultMarkupPercent) || 0);
  let matchedCatalogCount = 0;

  const builtNewItems: Omit<ItineraryItem, 'sellPrice'>[] = flatEntries.map((fe, idx) => {
    const { act, sType, qty, dayNum, actIdx, overnightCity } = fe;
    const itemNet = allocatedNets[idx] ?? 0;

    let masterId: string | undefined;
    let masterImage: string | undefined;
    let resolvedTitle = act.title;
    let optionHotelName: string | undefined;
    let optionHotelMeal: string | undefined;
    let optionHotelRoom: string | undefined;
    let optionHotelStar: string | undefined;

    if (sType === 'hotel') {
      const optionHotel = selectedOption?.hotels?.find(h =>
        overnightCity && h.city && h.city.toLowerCase() === overnightCity.toLowerCase()
      );
      const listedHotel = parsedData.hotelsList?.find(h =>
        overnightCity && h.city && h.city.toLowerCase() === overnightCity.toLowerCase()
      ) || (!overnightCity ? parsedData.hotelsList?.[0] : undefined);
      const resolvedHotelSource = optionHotel || (listedHotel ? {
        hotelName: listedHotel.hotelName,
        roomType: listedHotel.roomCategory,
        mealPlan: parsedData.mealPlanCode,
        starRating: listedHotel.starRating,
      } : undefined);

      if (resolvedHotelSource) {
        const cleanResolved = normalizeCleanHotelLabel(resolvedHotelSource.hotelName, overnightCity);
        optionHotelName = cleanResolved.hotelName;
        optionHotelMeal = resolvedHotelSource.mealPlan;
        optionHotelRoom = resolvedHotelSource.roomType;
        optionHotelStar = resolvedHotelSource.starRating;
        if (cleanResolved.isConfirmedName) {
          resolvedTitle = formatHotelTimelineTitle(
            cleanResolved.hotelName,
            overnightCity,
            /\bcheck[\s-]*in\b/i.test(act.title) ? 'checkin' : 'stay'
          );
        } else if (/^stay\s+at\s+stay\s+at/i.test(act.title) || isNarrativeHotelFakeName(act.title)) {
          resolvedTitle = formatHotelTimelineTitle(cleanResolved.hotelName, overnightCity, 'checkin');
        }
      }

      if (act.masterId === null) {
        masterId = undefined;
      } else if (typeof act.masterId === 'string' && act.masterId.trim()) {
        const explicitHotel = masterHotels.find(h => String(h.id) === String(act.masterId));
        if (explicitHotel) {
          masterId = explicitHotel.id;
          masterImage = explicitHotel.image;
          matchedCatalogCount++;
        }
      } else {
        const hotelQuery = resolvedHotelSource?.hotelName || act.hotelDetails?.hotelName || act.title;
        const mh = matchMasterHotel(hotelQuery, overnightCity, masterHotels, masterLocations);
        if (mh) {
          masterId = mh.id;
          masterImage = mh.image;
          matchedCatalogCount++;
        }
      }
    } else if (sType === 'activity') {
      if (act.masterId === null) {
        masterId = undefined;
      } else if (typeof act.masterId === 'string' && act.masterId.trim()) {
        const explicitAct = masterActivities.find(a => String(a.id) === String(act.masterId));
        if (explicitAct) {
          masterId = explicitAct.id;
          masterImage = explicitAct.image;
          matchedCatalogCount++;
        }
      } else {
        const ma = matchMasterActivity(act.title, overnightCity, masterActivities, masterLocations);
        if (ma) {
          masterId = ma.id;
          masterImage = ma.image;
          matchedCatalogCount++;
        }
      }
    } else if (sType === 'transport') {
      if (act.masterId === null) {
        masterId = undefined;
      } else if (typeof act.masterId === 'string' && act.masterId.trim()) {
        const explicitVeh = masterTransports.find(t => String(t.id) === String(act.masterId));
        if (explicitVeh) {
          masterId = explicitVeh.id;
          masterImage = explicitVeh.image;
          matchedCatalogCount++;
        }
      } else {
        const vQuery = selectedSlab?.vehicle || act.transportDetails?.vehicleType || act.title;
        const mt = matchMasterTransport(vQuery, masterTransports);
        if (mt) {
          masterId = mt.id;
          masterImage = mt.image;
          matchedCatalogCount++;
        }
      }
    }

    const rawEffectiveHotel = optionHotelName || act.hotelDetails?.hotelName;
    const effectiveHotelName = rawEffectiveHotel
      ? normalizeCleanHotelLabel(rawEffectiveHotel, overnightCity).hotelName
      : undefined;
    const effectiveRoomType = act.hotelDetails?.roomType || optionHotelRoom;
    const effectiveMealPlan = act.hotelDetails?.mealPlan || optionHotelMeal;
    const effectiveStar = act.hotelDetails?.starRating || optionHotelStar;
    const semanticFallbackTime = sType === 'flight' ? '09:00' : sType === 'transport' ? '10:30' : sType === 'hotel' ? '13:00' : sType === 'note' ? '10:00' : '15:00';

    const hotelRoomTypeId = sType === 'hotel'
      ? (matchMasterRoomType(effectiveRoomType, masterRoomTypes)?.id || fallbackRoomType)
      : undefined;
    const hotelMealId = sType === 'hotel'
      ? (matchMasterMealPlan(effectiveMealPlan, masterMealPlans)?.id || matchedMealPlan?.id || targetMealPlanCode)
      : undefined;

    return {
      id: createSafeId('dmc'),
      type: sType,
      day: dayNum,
      title: resolvedTitle,
      description: act.description || '',
      netCost: itemNet,
      baseMarkupPercent: safeMarkupPct,
      extraMarkupFlat: 0,
      quantity: qty,
      time: normalizeTimeTo24h(act.time, semanticFallbackTime),
      duration: act.duration || (sType === 'hotel' ? 'Overnight' : '2 Hours'),
      ...(masterId ? { masterId } : {}),
      ...(masterImage ? { image: masterImage } : {}),
      ...(sType === 'hotel'
        ? {
            roomSharing: targetRoomSharing,
            roomTypeId: hotelRoomTypeId,
            mealPlanId: hotelMealId,
            ...((act.hotelDetails || effectiveHotelName || effectiveRoomType || effectiveMealPlan || effectiveStar)
              ? {
                  hotelDetails: {
                    ...(act.hotelDetails || {}),
                    ...(effectiveHotelName ? { hotelName: effectiveHotelName } : {}),
                    ...(effectiveRoomType ? { roomType: effectiveRoomType } : {}),
                    ...(effectiveMealPlan ? { mealPlan: effectiveMealPlan } : {}),
                    ...(effectiveStar ? { starRating: effectiveStar } : {}),
                  },
                }
              : {}),
          }
        : {}),
      ...(sType === 'transport' && (act.transportDetails || selectedSlab?.vehicle)
        ? {
            transportDetails: {
              vehicleType: selectedSlab?.vehicle || act.transportDetails?.vehicleType,
              serviceMode: act.transportDetails?.serviceMode || 'Private',
            },
          }
        : {}),
      ...(sType === 'flight'
        ? {
            fromLocation: act.fromLocation || '',
            toLocation: act.toLocation || '',
            airline: act.airline || '',
            flightNumber: act.flightNumber || '',
          }
        : {}),
    };
  });

  const itemsToApply = isAppend ? [...currentItems, ...builtNewItems] : builtNewItems;
  const taxConfigPatch = deriveTaxConfigPatch(parsedData.pricing?.taxStatus, parsedData.pricing?.taxNotes);

  return {
    tripDetailsPatch,
    itemsToApply,
    dayMetaUpdates,
    nextFaqs,
    masterItinerary,
    ...(taxConfigPatch ? { taxConfigPatch } : {}),
    matchedCatalogCount,
    unmatchedCities: Array.from(unmatchedCitiesSet),
  };
}
