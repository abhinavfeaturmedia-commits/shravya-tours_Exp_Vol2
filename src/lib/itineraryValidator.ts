/**
 * Cross-Document Consistency Validation & Interactive AI Correction Engine
 *
 * Inspects a normalized MasterItineraryRecord across dates/nights, route continuity,
 * hotels, transit distances, meal/activity chronology, arrival/departure symmetry,
 * meal-plan alignment, inclusions/exclusions contradictions, pricing math, duplicate/
 * leaked supplier noise, and copywriting quality.
 */

import { DEFAULT_FREE_MODEL } from '../../backend/config/openrouterFreeModels.js';
import { lookupInterCityRoute } from '../../utils/transitDistanceEngine';
import { normalizeTimeTo24h } from '../../utils/timeUtils';
import {
  createProvenance,
  DayPlanNode,
  hasClicheSlop,
  isNarrativeHotelFakeName,
  isPlaceholderHotelName,
  isSupplierNoiseLine,
  ItineraryAuditEntry,
  MasterItineraryRecord,
  normalizeCleanHotelLabel,
  scrubClicheSlop,
} from './masterItinerarySchema';
import { api } from './api';
import { robustParseJson } from './gemini';

export type ValidationSeverity = 'critical' | 'warning' | 'improvement';

export type ValidationCategory =
  | 'duration_dates'
  | 'route_continuity'
  | 'hotel_allocation'
  | 'transit_realism'
  | 'timing_chronology'
  | 'arrival_departure'
  | 'meals_plan'
  | 'inclusions_exclusions'
  | 'pricing_math'
  | 'duplicate_noise'
  | 'content_quality';

export interface SuggestedCorrection {
  label: string;
  actionType:
    | 'update_root_field'
    | 'update_day_meta'
    | 'replace_hotel_leg'
    | 'remove_item'
    | 'update_item'
    | 'add_transfer_item'
    | 'remove_from_exclusions'
    | 'remove_from_inclusions'
    | 'scrub_cliche'
    | 'manual_value';
  payload: Record<string, any>;
}

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  category: ValidationCategory;
  title: string;
  explanation: string;
  sourceContext: {
    locationLabel: string;
    pageNumber?: number;
    rawSnippet?: string;
    supplierValue?: any;
    calculatedValue?: any;
  };
  suggestedFix?: SuggestedCorrection;
  manualEditableField?: {
    label: string;
    placeholder: string;
    currentValue: string;
    inputType?: 'text' | 'number' | 'time';
  };
  status: 'pending' | 'accepted' | 'rejected' | 'edited';
  resolutionNote?: string;
}

export interface ValidationReport {
  validatedAt: string;
  score: number;
  summary: {
    criticalCount: number;
    warningCount: number;
    improvementCount: number;
    pendingCriticalCount: number;
    pendingWarningCount: number;
    pendingImprovementCount: number;
    isReadyForExport: boolean;
  };
  issues: ValidationIssue[];
}

function normCityToken(name?: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\b(?:airport|railway\s*station|station|junction|city|local)\b/gi, '')
    .replace(/[^a-z0-9]/g, '');
}

function parseTimeMinsSafe(time?: string): number {
  const clean = normalizeTimeTo24h(time || '', '');
  const m = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return -1;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

function extractCoreLandmark(title: string): string {
  const low = String(title || '').toLowerCase();
  const known = low.match(
    /\b(kashi\s*vishwanath|ram\s*(?:janmabhoomi|mandir)|triveni\s*sangam|bade\s*hanuman|hanuman\s*garhi|dashashwamedh|saryu\s*(?:aarti|ghat)|kanak\s*bhawan|dashrath\s*mahal|annapurna\s*(?:devi|temple)|sankat\s*mochan|akshayavat|anand\s*bhavan|sarnath|taj\s*mahal|red\s*fort)\b/
  );
  if (known) return known[1].replace(/\s+/g, '');
  return low
    .replace(/^(?:visit|explore|afternoon|morning|evening|darshan|seek\s+blessings\s+at|tour\s+of)\b[\s:\-]*/gi, '')
    .replace(/[^\w]/g, '');
}

/**
 * Runs deterministic cross-document checks across all 11 consistency dimensions.
 */
export function validateMasterItinerary(
  master: MasterItineraryRecord,
  previousReport?: ValidationReport | null
): ValidationReport {
  const prevIssueMap = new Map<string, ValidationIssue>(
    (previousReport?.issues || []).map(i => [i.id, i])
  );

  const issues: ValidationIssue[] = [];
  const pushIssue = (rawIssue: Omit<ValidationIssue, 'status' | 'resolutionNote'>) => {
    const prev = prevIssueMap.get(rawIssue.id);
    // Preserve explicit reject or manual edit across re-runs
    const preservedStatus =
      prev && (prev.status === 'rejected' || prev.status === 'accepted' || prev.status === 'edited')
        ? prev.status
        : 'pending';
    issues.push({
      ...rawIssue,
      status: preservedStatus,
      ...(prev?.resolutionNote ? { resolutionNote: prev.resolutionNote } : {}),
    });
  };

  // ── 1. Dates & Duration Consistency ──
  if (master.days > 1 && master.nights !== master.days - 1) {
    pushIssue({
      id: 'duration-days-nights-mismatch',
      severity: 'critical',
      category: 'duration_dates',
      title: `Package says ${master.nights} Nights / ${master.days} Days`,
      explanation: `Normally a ${master.days}-day tour should have ${master.days - 1} overnight stay(s). Right now nights = ${master.nights} and days = ${master.days}, which creates conflicting cover text and hotel night counts.`,
      sourceContext: {
        locationLabel: 'Cover & Trip Duration',
        supplierValue: `${master.supplierOriginals?.nights ?? master.nights}N / ${master.supplierOriginals?.days ?? master.days}D`,
        calculatedValue: `${master.days - 1} Nights / ${master.days} Days`,
      },
      suggestedFix: {
        label: `Update Nights to ${Math.max(0, master.days - 1)}`,
        actionType: 'update_root_field',
        payload: { field: 'nights', value: Math.max(0, master.days - 1) },
      },
    });
  }

  if (master.destinations.length > 0 && master.nights > 0) {
    const destNightsSum = master.destinations.reduce((sum, d) => sum + (Number(d.nights) || 0), 0);
    if (destNightsSum !== master.nights) {
      pushIssue({
        id: 'duration-destination-nights-sum',
        severity: 'critical',
        category: 'duration_dates',
        title: `City nights add up to ${destNightsSum}, but trip is ${master.nights} nights`,
        explanation: `The destination list (${master.destinations.map(d => `${d.city}: ${d.nights}N`).join(', ')}) totals ${destNightsSum} nights instead of ${master.nights} nights.`,
        sourceContext: {
          locationLabel: 'Route Legs / Destinations',
          supplierValue: `${destNightsSum} Nights across cities`,
          calculatedValue: `${master.nights} Total Nights`,
        },
        suggestedFix: {
          label: `Sync Package Nights to ${destNightsSum}N / ${destNightsSum + 1}D`,
          actionType: 'update_root_field',
          payload: { field: 'syncFromDestinations', nights: destNightsSum, days: destNightsSum + 1 },
        },
      });
    }
  }

  if (master.daysPlan.length !== master.days) {
    pushIssue({
      id: 'duration-dayplan-count-mismatch',
      severity: 'warning',
      category: 'duration_dates',
      title: `Found ${master.daysPlan.length} day schedules for a ${master.days}-day trip`,
      explanation: `Day schedule entries should match total package days so no day card is blank on the final PDF.`,
      sourceContext: {
        locationLabel: 'Day-by-Day Plan',
        supplierValue: `${master.daysPlan.length} Day cards`,
        calculatedValue: `${master.days} Expected`,
      },
    });
  }

  // ── 2. Route Continuity & Day Role Checks ──
  master.daysPlan.forEach((day: DayPlanNode, idx: number) => {
    if (idx > 0) {
      const prevDay = master.daysPlan[idx - 1];
      const prevCityNorm = normCityToken(prevDay.overnightCity || prevDay.endCity);
      const currStartNorm = normCityToken(day.startCity);
      if (prevCityNorm && currStartNorm && prevCityNorm !== currStartNorm) {
        pushIssue({
          id: `route-continuity-day-${day.dayNumber}`,
          severity: 'critical',
          category: 'route_continuity',
          title: `Day ${day.dayNumber} starts in "${day.startCity}" after sleeping in "${prevDay.overnightCity || prevDay.endCity}"`,
          explanation: `A traveler cannot wake up in ${prevDay.overnightCity || prevDay.endCity} on Day ${prevDay.dayNumber} and suddenly start Day ${day.dayNumber} in ${day.startCity} without an overnight transfer recorded.`,
          sourceContext: {
            locationLabel: `Day ${day.dayNumber} Route Header`,
            pageNumber: day.provenance?.pageNumber,
            rawSnippet: day.provenance?.rawSnippet,
            supplierValue: day.startCity,
            calculatedValue: prevDay.overnightCity || prevDay.endCity,
          },
          suggestedFix: {
            label: `Set Day ${day.dayNumber} Start City to ${prevDay.overnightCity || prevDay.endCity}`,
            actionType: 'update_day_meta',
            payload: {
              dayNumber: day.dayNumber,
              patch: { startCity: prevDay.overnightCity || prevDay.endCity },
            },
          },
        });
      }
    }

    if (day.dayNumber < master.days && (day.dayRole === 'departure' || /\btour\s*concludes\b/i.test(day.title))) {
      pushIssue({
        id: `route-false-departure-day-${day.dayNumber}`,
        severity: 'critical',
        category: 'route_continuity',
        title: `Day ${day.dayNumber} is marked as Departure Day before the trip ends`,
        explanation: `Day ${day.dayNumber} leaves ${day.startCity || 'a city'} for ${day.endCity || 'another city'} mid-tour, so it is an inter-city transfer day — not the final Departure Day.`,
        sourceContext: {
          locationLabel: `Day ${day.dayNumber}`,
          supplierValue: day.title,
          calculatedValue: day.startCity !== day.endCity ? 'transfer' : 'sightseeing',
        },
        suggestedFix: {
          label: `Change Day ${day.dayNumber} Role to Transfer`,
          actionType: 'update_day_meta',
          payload: {
            dayNumber: day.dayNumber,
            patch: { dayRole: 'transfer' },
          },
        },
      });
    }

    // ── 4. Route Distance & Driving Realism ──
    const startNorm = normCityToken(day.startCity);
    const endNorm = normCityToken(day.endCity);
    if (startNorm && endNorm && startNorm !== endNorm) {
      const routeInfo = lookupInterCityRoute(day.startCity, day.endCity);
      const sightItems = day.items.filter(
        it => it.type === 'activity' && !/\b(breakfast|lunch|dinner|rest|refresh)\b/i.test(it.title)
      );
      if (routeInfo && (routeInfo.drivingTimeHrs > 7.5 || routeInfo.distanceKm > 420) && sightItems.length >= 3) {
        pushIssue({
          id: `transit-realism-day-${day.dayNumber}`,
          severity: 'warning',
          category: 'transit_realism',
          title: `Day ${day.dayNumber} has a ~${routeInfo.distanceKm} km (${routeInfo.drivingTimeHrs}h) drive plus ${sightItems.length} sightseeing stops`,
          explanation: `Driving from ${day.startCity} to ${day.endCity} already takes ~${routeInfo.drivingTimeHrs} hours. Scheduling ${sightItems.length} major stops on the same day may feel rushed or unrealistic.`,
          sourceContext: {
            locationLabel: `Day ${day.dayNumber} Schedule`,
            calculatedValue: `${routeInfo.distanceKm} km / ${routeInfo.drivingTimeHrs} hrs`,
          },
        });
      }

      const hasTransportItem = day.items.some(
        it => it.type === 'transport' || it.type === 'flight' || /\b(drive|transfer|proceed\s+to|drop|pickup)\b/i.test(it.title)
      );
      if (!hasTransportItem) {
        pushIssue({
          id: `transit-missing-transfer-day-${day.dayNumber}`,
          severity: 'warning',
          category: 'transit_realism',
          title: `Day ${day.dayNumber} changes city (${day.startCity} -> ${day.endCity}) without a transfer item`,
          explanation: `Adding an explicit Private Highway Transfer entry makes the customer timeline and chauffeur dispatch clear.`,
          sourceContext: {
            locationLabel: `Day ${day.dayNumber}`,
            calculatedValue: `${day.startCity} -> ${day.endCity}`,
          },
          suggestedFix: {
            label: `Add Transfer: ${day.startCity} -> ${day.endCity}`,
            actionType: 'add_transfer_item',
            payload: {
              dayNumber: day.dayNumber,
              fromCity: day.startCity,
              toCity: day.endCity,
            },
          },
        });
      }
    }
  });

  // ── 3. Hotel Allocation & Sequence ──
  master.hotelsByStayLeg.forEach((leg, idx) => {
    if (isNarrativeHotelFakeName(leg.hotelName)) {
      pushIssue({
        id: `hotel-narrative-fake-${idx + 1}`,
        severity: 'critical',
        category: 'hotel_allocation',
        title: `Accommodation #${idx + 1} (${leg.city}) shows a sentence instead of a hotel name`,
        explanation: `"${leg.hotelName}" is an activity sentence from the supplier's daily text — not an actual hotel property name.`,
        sourceContext: {
          locationLabel: `Accommodations / Stays (${leg.city})`,
          supplierValue: leg.hotelName,
        },
        suggestedFix: {
          label: `Clean to "Selected 3/4-Star Hotel in ${leg.city}"`,
          actionType: 'replace_hotel_leg',
          payload: {
            legId: leg.id,
            city: leg.city,
            hotelName: `Selected 3/4-Star Hotel in ${leg.city}`,
          },
        },
        manualEditableField: {
          label: `Enter actual hotel name for ${leg.city}`,
          placeholder: `e.g. Hotel Costa Riviera`,
          currentValue: leg.hotelName,
          inputType: 'text',
        },
      });
    } else if (!leg.isConfirmedName || isPlaceholderHotelName(leg.hotelName)) {
      pushIssue({
        id: `hotel-unconfirmed-${idx + 1}`,
        severity: 'warning',
        category: 'hotel_allocation',
        title: `Hotel name not confirmed for ${leg.city} (${leg.nights}N)`,
        explanation: `Supplier quote did not specify a confirmed hotel property name for ${leg.city}. Add the property name once allotted or keep the category tier label.`,
        sourceContext: {
          locationLabel: `Stays (${leg.city})`,
          supplierValue: leg.hotelName,
        },
        manualEditableField: {
          label: `Confirm hotel name for ${leg.city}`,
          placeholder: `e.g. Hotel Radisson ${leg.city}`,
          currentValue: leg.hotelName,
          inputType: 'text',
        },
        suggestedFix: {
          label: `Keep standard tier label for ${leg.city}`,
          actionType: 'replace_hotel_leg',
          payload: {
            legId: leg.id,
            city: leg.city,
            hotelName: `Selected 3/4-Star Hotel in ${leg.city}`,
          },
        },
      });
    }
  });

  master.daysPlan.forEach(day => {
    const hotelItems = day.items.filter(it => it.type === 'hotel');
    if (day.dayRole !== 'departure' && day.overnightCity && hotelItems.length === 0) {
      pushIssue({
        id: `hotel-missing-day-${day.dayNumber}`,
        severity: 'critical',
        category: 'hotel_allocation',
        title: `Day ${day.dayNumber} has an overnight stay in ${day.overnightCity} but no hotel check-in item`,
        explanation: `Every non-departure night should explicitly link an overnight stay item so vouchers and pricing match.`,
        sourceContext: { locationLabel: `Day ${day.dayNumber}`, calculatedValue: day.overnightCity },
      });
    }
    if (hotelItems.length > 1) {
      const dup = hotelItems[1];
      pushIssue({
        id: `hotel-duplicate-day-${day.dayNumber}`,
        severity: 'critical',
        category: 'duplicate_noise',
        title: `Day ${day.dayNumber} lists ${hotelItems.length} separate hotel stay entries`,
        explanation: `Showing both "${hotelItems[0].title}" and "${dup.title}" on the same day creates duplicate check-in blocks and double room counts.`,
        sourceContext: { locationLabel: `Day ${day.dayNumber}`, supplierValue: dup.title },
        suggestedFix: {
          label: `Remove redundant hotel entry "${dup.title}"`,
          actionType: 'remove_item',
          payload: { dayNumber: day.dayNumber, itemId: dup.id, itemTitle: dup.title },
        },
      });
    }
  });

  // ── 5. Activity Timings & Chronological Sanity ──
  master.daysPlan.forEach(day => {
    let prevMins = -1;
    let prevTitle = '';
    day.items.forEach(it => {
      const mins = parseTimeMinsSafe(it.time);
      if (mins >= 0) {
        if (prevMins >= 0 && mins + 10 < prevMins) {
          pushIssue({
            id: `timing-order-day-${day.dayNumber}-${it.id}`,
            severity: 'warning',
            category: 'timing_chronology',
            title: `Day ${day.dayNumber}: "${it.title}" (${it.time}) is listed after "${prevTitle}"`,
            explanation: `Clock times move backwards in the schedule, making the day appear out of order.`,
            sourceContext: { locationLabel: `Day ${day.dayNumber}`, supplierValue: it.time },
          });
        }
        prevMins = mins;
        prevTitle = it.title;

        // Meal window checks (prevents 17:00 Lunch!)
        if (/\blunch\b/i.test(it.title) && (mins < 11 * 60 + 30 || mins > 15 * 60)) {
          pushIssue({
            id: `timing-lunch-day-${day.dayNumber}`,
            severity: 'warning',
            category: 'timing_chronology',
            title: `Day ${day.dayNumber} Lunch is scheduled at ${it.time}`,
            explanation: `Lunch at ${it.time} falls outside normal midday dining hours (12:00 - 14:30) and usually means the sorter misplaced a meal block.`,
            sourceContext: {
              locationLabel: `Day ${day.dayNumber} (${it.title})`,
              supplierValue: it.time,
              calculatedValue: '13:15',
            },
            suggestedFix: {
              label: `Move Lunch to 13:15`,
              actionType: 'update_item',
              payload: { dayNumber: day.dayNumber, itemId: it.id, itemTitle: it.title, patch: { time: '13:15' } },
            },
          });
        }
        if (/\bbreakfast\b/i.test(it.title) && mins > 11 * 60) {
          pushIssue({
            id: `timing-breakfast-day-${day.dayNumber}`,
            severity: 'warning',
            category: 'timing_chronology',
            title: `Day ${day.dayNumber} Breakfast is scheduled late at ${it.time}`,
            explanation: `Hotel breakfast is typically served between 07:30 and 10:00 before sightseeing departs.`,
            sourceContext: { locationLabel: `Day ${day.dayNumber}`, supplierValue: it.time, calculatedValue: '08:30' },
            suggestedFix: {
              label: `Set Breakfast time to 08:30`,
              actionType: 'update_item',
              payload: { dayNumber: day.dayNumber, itemId: it.id, itemTitle: it.title, patch: { time: '08:30' } },
            },
          });
        }
      }
    });
  });

  // ── 6. Arrival & Departure Symmetry ──
  const firstDay = master.daysPlan[0];
  if (firstDay) {
    const hasArrival = firstDay.items.some(
      it => it.type === 'transport' || it.type === 'flight' || it.type === 'hotel' || /\b(arrival|pickup|airport|station|check[\s-]*in)\b/i.test(it.title)
    );
    if (!hasArrival) {
      pushIssue({
        id: 'arrival-missing-day-1',
        severity: 'warning',
        category: 'arrival_departure',
        title: 'Day 1 is missing arrival pickup or check-in details',
        explanation: 'Adding airport/station meetup instructions prevents guest confusion upon landing.',
        sourceContext: { locationLabel: 'Day 1 Arrival' },
      });
    }
  }
  if (master.days > 1) {
    const lastDay = master.daysPlan[master.daysPlan.length - 1];
    if (lastDay) {
      const hasDrop = lastDay.items.some(
        it => it.type === 'transport' || it.type === 'flight' || /\b(drop|departure|airport|station|check[\s-]*out)\b/i.test(it.title)
      );
      if (!hasDrop) {
        pushIssue({
          id: 'departure-missing-last-day',
          severity: 'warning',
          category: 'arrival_departure',
          title: `Final Day (Day ${lastDay.dayNumber}) is missing check-out / departure drop details`,
          explanation: 'Include hotel check-out and airport/railway station drop timing on the last day.',
          sourceContext: { locationLabel: `Day ${lastDay.dayNumber} Departure` },
        });
      }
    }
  }

  // ── 7. Meal Plan Consistency ──
  const mealCode = String(master.mealPlanCode || '').toUpperCase();
  const incJoined = master.included.join(' ').toLowerCase();
  const excJoined = master.notIncluded.join(' ').toLowerCase();
  if (mealCode === 'MAP' && /\b(?:dinners?|half\s*board)\b/.test(excJoined) && !/\bother\s+than\s+specified\b|\blunch\b/.test(excJoined)) {
    pushIssue({
      id: 'mealplan-map-dinner-contradiction',
      severity: 'critical',
      category: 'meals_plan',
      title: 'Meal Plan is MAP (Breakfast + Dinner), but Exclusions exclude Dinner',
      explanation: 'Cover summary and hotels promise Breakfast & Dinner (MAP), yet Exclusions state dinners are not included.',
      sourceContext: { locationLabel: 'Meal Plan vs Exclusions', supplierValue: mealCode },
    });
  } else if (mealCode === 'EP' && /\b(?:daily\s+buffet\s+breakfast|breakfast\s*&\s*dinner)\b/.test(incJoined)) {
    pushIssue({
      id: 'mealplan-ep-breakfast-contradiction',
      severity: 'critical',
      category: 'meals_plan',
      title: 'Meal Plan is EP (Room Only), but Inclusions include daily meals',
      explanation: 'Guests will see conflicting meal entitlements between Page 1 (EP Room Only) and Inclusions.',
      sourceContext: { locationLabel: 'Meal Plan vs Inclusions', supplierValue: mealCode },
    });
  }

  // ── 8. Inclusions vs Exclusions Contradictions ──
  const topicMatchers: Array<{ key: string; label: string; re: RegExp; excludeContext?: RegExp }> = [
    { key: 'breakfast', label: 'Daily Breakfast', re: /\bbreakfast\b/i, excludeContext: /\blunches?\s+(?:&|and)\s+dinners?\b/i },
    { key: 'tolls', label: 'Tolls & Parking', re: /\b(?:tolls?|parking|driver\s+allowance)\b/i },
    { key: 'gst', label: 'GST / Taxes', re: /\b(?:gst|all\s+applicable.*taxes|hotel\s+taxes)\b/i },
    { key: 'airfare', label: 'Airfare / Flights', re: /\b(?:airfare|flight\s+tickets?)\b/i, excludeContext: /\bairport\s+(?:transfer|pickup|drop)\b/i },
    { key: 'vip_darshan', label: 'VIP / Sugam Darshan Passes', re: /\b(?:vip|sugam\s+darshan)\b/i },
  ];
  topicMatchers.forEach(tm => {
    const incHit = master.included.find(x => tm.re.test(x) && (!tm.excludeContext || !tm.excludeContext.test(x)));
    const excHit = master.notIncluded.find(x => tm.re.test(x) && (!tm.excludeContext || !tm.excludeContext.test(x)));
    if (incHit && excHit) {
      pushIssue({
        id: `inc-exc-conflict-${tm.key}`,
        severity: 'critical',
        category: 'inclusions_exclusions',
        title: `"${tm.label}" appears in BOTH Inclusions and Exclusions`,
        explanation: `Inclusions states "${incHit}" while Exclusions says "${excHit}". Customer proposals must never contradict themselves.`,
        sourceContext: {
          locationLabel: 'Inclusions vs Exclusions',
          supplierValue: `Inc: ${incHit} | Exc: ${excHit}`,
        },
        suggestedFix: {
          label: `Remove "${excHit}" from Exclusions`,
          actionType: 'remove_from_exclusions',
          payload: { text: excHit },
        },
      });
    }
  });

  // ── 9. Pricing, Taxes & Payment Math ──
  const paxCount = Math.max(1, (master.paxDetails?.adults || 0) + (master.paxDetails?.children || 0));
  const totalCost = Number(master.pricing?.totalPackageCost) || 0;
  const ppCost = Number(master.pricing?.costPerPerson) || 0;
  if (totalCost <= 0 && ppCost <= 0) {
    pushIssue({
      id: 'pricing-missing-totals',
      severity: 'critical',
      category: 'pricing_math',
      title: 'No package rate or per-person price confirmed',
      explanation: 'Verify supplier pricing in the Commercials tab or Step 4 before sending the proposal.',
      sourceContext: { locationLabel: 'Commercials & Pricing' },
      manualEditableField: {
        label: 'Enter Total Package Cost',
        placeholder: 'e.g. 95000',
        currentValue: '0',
        inputType: 'number',
      },
    });
  } else if (totalCost > 0 && ppCost > 0 && paxCount > 0) {
    const expectedGroup = Math.round(ppCost * paxCount);
    const diffRatio = Math.abs(expectedGroup - totalCost) / Math.max(1, totalCost);
    if (diffRatio > 0.08) {
      pushIssue({
        id: 'pricing-pp-group-mismatch',
        severity: 'warning',
        category: 'pricing_math',
        title: `Per-person rate (${ppCost.toLocaleString()} x ${paxCount} = ${expectedGroup.toLocaleString()}) differs from Total (${totalCost.toLocaleString()})`,
        explanation: `Check whether child sharing, single supplement, or tax rounding explains the difference between per-person and total package pricing.`,
        sourceContext: {
          locationLabel: 'Pricing Calculation',
          supplierValue: `${ppCost} pp / ${totalCost} total`,
          calculatedValue: `${expectedGroup} (${paxCount} pax)`,
        },
      });
    }
  }

  if (Array.isArray(master.pricing?.paymentSchedule) && master.pricing.paymentSchedule.length > 0) {
    const pcts = master.pricing.paymentSchedule
      .map(s => {
        const m = `${s.title} ${s.description}`.match(/(\d{1,3})\s*%/);
        return m ? parseInt(m[1], 10) : null;
      })
      .filter((n): n is number => n !== null);
    if (pcts.length >= 2) {
      const pctSum = pcts.reduce((a, b) => a + b, 0);
      if (pctSum !== 100) {
        pushIssue({
          id: 'pricing-payment-schedule-sum',
          severity: 'warning',
          category: 'pricing_math',
          title: `Payment schedule percentages add up to ${pctSum}% instead of 100%`,
          explanation: `Milestone payments should total 100% so the guest knows when the entire balance is due.`,
          sourceContext: { locationLabel: 'Payment Terms', calculatedValue: `${pctSum}%` },
        });
      }
    }
  }

  // ── 10. Supplier Junk Leaks & Same-Day Duplicates ──
  master.daysPlan.forEach(day => {
    const seenLandmarks = new Map<string, string>();
    day.items.forEach(it => {
      if (isSupplierNoiseLine(it.title, master.packageTitle)) {
        pushIssue({
          id: `noise-supplier-leak-day-${day.dayNumber}-${it.id}`,
          severity: 'critical',
          category: 'duplicate_noise',
          title: `Day ${day.dayNumber} contains supplier footer/branding text: "${it.title}"`,
          explanation: `Agency banners, slogans ("Your Journey, Our Responsibility"), or closing greetings belong only in internal supplier info — never inside customer itinerary days.`,
          sourceContext: { locationLabel: `Day ${day.dayNumber}`, supplierValue: it.title },
          suggestedFix: {
            label: `Remove "${it.title}" from timeline`,
            actionType: 'remove_item',
            payload: { dayNumber: day.dayNumber, itemId: it.id, itemTitle: it.title },
          },
        });
      }

      if (it.type === 'activity' && !/\b(breakfast|lunch|dinner|transfer|return\s+to\s+hotel)\b/i.test(it.title)) {
        const lm = extractCoreLandmark(it.title);
        if (lm.length >= 8) {
          if (seenLandmarks.has(lm)) {
            pushIssue({
              id: `duplicate-landmark-day-${day.dayNumber}-${lm}`,
              severity: 'warning',
              category: 'duplicate_noise',
              title: `Day ${day.dayNumber} lists the same landmark twice ("${it.title}")`,
              explanation: `Already covered by "${seenLandmarks.get(lm)}" on the same day. Remove duplicate entry to keep the PDF crisp.`,
              sourceContext: { locationLabel: `Day ${day.dayNumber}`, supplierValue: it.title },
              suggestedFix: {
                label: `Remove duplicate "${it.title}"`,
                actionType: 'remove_item',
                payload: { dayNumber: day.dayNumber, itemId: it.id, itemTitle: it.title },
              },
            });
          } else {
            seenLandmarks.set(lm, it.title);
          }
        }
      }

      // ── 11. Content Quality & Cliché Scrubber ──
      if (hasClicheSlop(it.description)) {
        const cleanDesc = scrubClicheSlop(it.description, it.title, day.endCity || day.overnightCity);
        pushIssue({
          id: `quality-cliche-day-${day.dayNumber}-${it.id}`,
          severity: 'improvement',
          category: 'content_quality',
          title: `Day ${day.dayNumber} "${it.title}" uses repetitive generic AI template phrasing`,
          explanation: `Phrases like "Immerse yourself in the captivating charm and scenic allure..." sound robotic when repeated across attractions. Replace with specific, grounded travel information.`,
          sourceContext: {
            locationLabel: `Day ${day.dayNumber}`,
            supplierValue: it.description?.slice(0, 140),
            calculatedValue: cleanDesc,
          },
          suggestedFix: {
            label: 'Replace with grounded travel description',
            actionType: 'scrub_cliche',
            payload: { dayNumber: day.dayNumber, itemId: it.id, itemTitle: it.title, newDescription: cleanDesc },
          },
        });
      }
    });
  });

  if (!master.faqs || master.faqs.length === 0) {
    pushIssue({
      id: 'quality-missing-faqs',
      severity: 'improvement',
      category: 'content_quality',
      title: 'No destination FAQs / readiness notes added yet',
      explanation: 'Adding practical traveler FAQs (permits, locker rules, check-in window, tolls) reduces pre-trip WhatsApp questions.',
      sourceContext: { locationLabel: 'Advisories & FAQs' },
    });
  }

  // Score calculation based on UNRESOLVED (pending) issues
  const pendingCriticalCount = issues.filter(i => i.severity === 'critical' && i.status === 'pending').length;
  const pendingWarningCount = issues.filter(i => i.severity === 'warning' && i.status === 'pending').length;
  const pendingImprovementCount = issues.filter(i => i.severity === 'improvement' && i.status === 'pending').length;

  const criticalCount = issues.filter(i => i.severity === 'critical').length;
  const warningCount = issues.filter(i => i.severity === 'warning').length;
  const improvementCount = issues.filter(i => i.severity === 'improvement').length;

  const rawScore = 100 - pendingCriticalCount * 16 - pendingWarningCount * 6 - pendingImprovementCount * 2;
  const score = Math.max(0, Math.min(100, rawScore));

  // Sort Critical -> Warning -> Improvement, Pending first
  const sevWeight: Record<ValidationSeverity, number> = { critical: 0, warning: 1, improvement: 2 };
  issues.sort((a, b) => {
    const aPend = a.status === 'pending' ? 0 : 1;
    const bPend = b.status === 'pending' ? 0 : 1;
    if (aPend !== bPend) return aPend - bPend;
    return sevWeight[a.severity] - sevWeight[b.severity];
  });

  return {
    validatedAt: new Date().toISOString(),
    score,
    summary: {
      criticalCount,
      warningCount,
      improvementCount,
      pendingCriticalCount,
      pendingWarningCount,
      pendingImprovementCount,
      isReadyForExport: pendingCriticalCount === 0,
    },
    issues,
  };
}

/**
 * Applies a user decision ('accepted' | 'rejected' | 'manual_edit') onto MasterItineraryRecord
 * without ever mutating supplierOriginals, recording an immutable auditTrail entry.
 */
export function applyIssueDecisionToMaster(
  master: MasterItineraryRecord,
  report: ValidationReport,
  issueId: string,
  decision: 'accepted' | 'rejected' | 'manual_edit',
  manualValue?: string
): { master: MasterItineraryRecord; report: ValidationReport } {
  const issue = report.issues.find(i => i.id === issueId);
  if (!issue) return { master, report };

  const cloned: MasterItineraryRecord = JSON.parse(JSON.stringify(master));
  let auditOriginal: any = issue.sourceContext?.supplierValue ?? null;
  let auditSuggested: any = issue.suggestedFix?.label ?? issue.sourceContext?.calculatedValue ?? null;
  let auditFinal: any = auditOriginal;

  if (decision === 'accepted' && issue.suggestedFix) {
    const { actionType, payload } = issue.suggestedFix;
    if (actionType === 'update_root_field') {
      if (payload.field === 'syncFromDestinations') {
        cloned.nights = Number(payload.nights);
        cloned.days = Number(payload.days);
        auditFinal = `${cloned.nights}N / ${cloned.days}D`;
      } else {
        (cloned as any)[payload.field] = payload.value;
        auditFinal = payload.value;
      }
    } else if (actionType === 'update_day_meta') {
      const targetDay = cloned.daysPlan.find(d => d.dayNumber === payload.dayNumber);
      if (targetDay) {
        Object.assign(targetDay, payload.patch || {});
        auditFinal = JSON.stringify(payload.patch);
      }
    } else if (actionType === 'replace_hotel_leg') {
      const clean = normalizeCleanHotelLabel(payload.hotelName, payload.city);
      const leg = cloned.hotelsByStayLeg.find(l => l.id === payload.legId || l.city.toLowerCase() === String(payload.city).toLowerCase());
      if (leg) {
        leg.hotelName = clean.hotelName;
        leg.isConfirmedName = clean.isConfirmedName;
        leg.provenance = createProvenance('user_approved', 0.95, { supplierOriginalValue: auditOriginal });
      }
      cloned.daysPlan.forEach(d => {
        if (normCityToken(d.overnightCity) === normCityToken(payload.city) && d.hotelStay) {
          d.hotelStay.hotelName = clean.hotelName;
          d.hotelStay.isConfirmedName = clean.isConfirmedName;
        }
      });
      auditFinal = clean.hotelName;
    } else if (actionType === 'remove_item') {
      const targetDay = cloned.daysPlan.find(d => d.dayNumber === payload.dayNumber);
      if (targetDay) {
        targetDay.items = targetDay.items.filter(
          it => !(it.id === payload.itemId || (payload.itemTitle && it.title === payload.itemTitle))
        );
        auditFinal = `Removed "${payload.itemTitle || payload.itemId}"`;
      }
    } else if (actionType === 'update_item') {
      const targetDay = cloned.daysPlan.find(d => d.dayNumber === payload.dayNumber);
      const targetItem = targetDay?.items.find(
        it => it.id === payload.itemId || (payload.itemTitle && it.title === payload.itemTitle)
      );
      if (targetItem) {
        Object.assign(targetItem, payload.patch || {});
        targetItem.provenance = createProvenance('user_approved', 0.95, { supplierOriginalValue: auditOriginal });
        auditFinal = JSON.stringify(payload.patch);
      }
    } else if (actionType === 'add_transfer_item') {
      const targetDay = cloned.daysPlan.find(d => d.dayNumber === payload.dayNumber);
      if (targetDay) {
        targetDay.items.unshift({
          id: `fix-tr-${payload.dayNumber}-${Date.now()}`,
          type: 'transport',
          title: `Private Highway Transfer: ${payload.fromCity} to ${payload.toCity}`,
          description: `Chauffeur-driven transfer from ${payload.fromCity} to ${payload.toCity}.`,
          time: '09:30',
          duration: '3-4 Hours',
          category: 'transfer',
          provenance: createProvenance('user_approved', 0.95),
        });
        auditFinal = `${payload.fromCity} -> ${payload.toCity}`;
      }
    } else if (actionType === 'remove_from_exclusions') {
      cloned.notIncluded = cloned.notIncluded.filter(x => x !== payload.text);
      auditFinal = `Removed "${payload.text}" from Exclusions`;
    } else if (actionType === 'remove_from_inclusions') {
      cloned.included = cloned.included.filter(x => x !== payload.text);
      auditFinal = `Removed "${payload.text}" from Inclusions`;
    } else if (actionType === 'scrub_cliche') {
      const targetDay = cloned.daysPlan.find(d => d.dayNumber === payload.dayNumber);
      const targetItem = targetDay?.items.find(
        it => it.id === payload.itemId || (payload.itemTitle && it.title === payload.itemTitle)
      );
      if (targetItem) {
        targetItem.description = payload.newDescription;
        targetItem.provenance = createProvenance('user_approved', 0.92, { supplierOriginalValue: auditOriginal });
        auditFinal = payload.newDescription;
      }
    }
  } else if (decision === 'manual_edit' && manualValue !== undefined) {
    const trimmed = manualValue.trim();
    if (issue.category === 'hotel_allocation' && issue.suggestedFix?.payload?.city) {
      const city = issue.suggestedFix.payload.city;
      const clean = normalizeCleanHotelLabel(trimmed, city);
      cloned.hotelsByStayLeg.forEach(leg => {
        if (leg.id === issue.suggestedFix?.payload?.legId || normCityToken(leg.city) === normCityToken(city)) {
          leg.hotelName = clean.hotelName;
          leg.isConfirmedName = true;
          leg.provenance = createProvenance('user_edited', 1, { supplierOriginalValue: auditOriginal });
        }
      });
      cloned.daysPlan.forEach(d => {
        if (normCityToken(d.overnightCity) === normCityToken(city) && d.hotelStay) {
          d.hotelStay.hotelName = clean.hotelName;
          d.hotelStay.isConfirmedName = true;
        }
      });
      auditFinal = clean.hotelName;
    } else if (issue.id === 'pricing-missing-totals') {
      const num = parseFloat(trimmed.replace(/[^0-9.]/g, '')) || 0;
      cloned.pricing.totalPackageCost = num;
      auditFinal = num;
    } else {
      auditFinal = trimmed;
    }
  }

  const auditEntry: ItineraryAuditEntry = {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    issueId,
    fieldPath: issue.sourceContext?.locationLabel || issue.category,
    ...(issue.suggestedFix?.payload?.dayNumber ? { dayNumber: issue.suggestedFix.payload.dayNumber } : {}),
    originalSupplierValue: auditOriginal,
    aiSuggestedValue: auditSuggested,
    finalValue: auditFinal,
    action: decision,
    reason: issue.title,
    timestamp: new Date().toISOString(),
  };
  cloned.auditTrail = [...(cloned.auditTrail || []), auditEntry];

  const updatedPrev: ValidationReport = {
    ...report,
    issues: report.issues.map(i =>
      i.id === issueId
        ? {
            ...i,
            status: decision === 'manual_edit' ? 'edited' : decision,
            resolutionNote: decision === 'rejected' ? 'Retained supplier original per operator decision.' : `Resolved (${decision})`,
          }
        : i
    ),
  };

  const revalidated = validateMasterItinerary(cloned, updatedPrev);
  cloned.lastValidatedAt = revalidated.validatedAt;
  return { master: cloned, report: revalidated };
}

/**
 * Optional Free OpenRouter AI Deep Audit pass — spots contextual travel-ops caveats
 * without modifying confirmed supplier data.
 */
export async function runAiConsistencyAudit(
  master: MasterItineraryRecord,
  modelId?: string
): Promise<ValidationIssue[]> {
  const compactSummary = {
    title: master.packageTitle,
    days: master.days,
    nights: master.nights,
    destinations: master.destinations.map(d => `${d.city} (${d.nights}N)`),
    mealPlan: master.mealPlanCode,
    hotels: master.hotelsByStayLeg.map(h => `${h.city}: ${h.hotelName} (${h.nights}N)`),
    daysOverview: master.daysPlan.map(d => ({
      day: d.dayNumber,
      role: d.dayRole,
      from: d.startCity,
      to: d.endCity,
      overnight: d.overnightCity,
      items: d.items.slice(0, 8).map(i => `${i.time || '--'} [${i.type}] ${i.title}`),
    })),
  };

  const prompt = `You are a senior Travel Operations Auditor checking this normalized itinerary for practical mistakes, missing logistical notes, or operational contradictions that a rule check might miss (e.g., monument closure days, unreachable darshan slots, missing local permits, unrealistic order of visits).
Never complain about issues already obvious (missing hotel names or total price). Return ONLY up to 3 specific, high-value actionable insights.

ITINERARY DATA:
${JSON.stringify(compactSummary)}

Return ONLY valid raw JSON array:
[
  {
    "severity": "warning" | "improvement",
    "category": "transit_realism" | "timing_chronology" | "content_quality",
    "locationLabel": "Day 2",
    "title": "Short issue headline",
    "explanation": "Clear 1-2 sentence explanation with operational context."
  }
]`;

  try {
    const res = await api.aiComplete({
      prompt,
      model: modelId && modelId !== 'auto' ? modelId : DEFAULT_FREE_MODEL,
      taskType: 'itinerary_audit',
      jsonMode: true,
      maxTokens: 1200,
      timeoutMs: 22000,
    });
    const parsed = robustParseJson(res.text);
    const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.issues) ? parsed.issues : [];
    return arr
      .filter((x: any) => x?.title && x?.explanation)
      .slice(0, 3)
      .map((x: any, idx: number) => ({
        id: `ai-audit-${idx}-${String(x.title).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18)}`,
        severity: x.severity === 'warning' ? 'warning' : 'improvement',
        category: x.category || 'content_quality',
        title: String(x.title).trim(),
        explanation: String(x.explanation).trim(),
        sourceContext: {
          locationLabel: String(x.locationLabel || 'AI Operations Review'),
        },
        status: 'pending' as const,
      }));
  } catch {
    return [];
  }
}
