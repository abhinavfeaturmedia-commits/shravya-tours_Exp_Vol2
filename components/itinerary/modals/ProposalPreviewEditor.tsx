import React, { useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, AlertTriangle, Calendar, Car, CheckCircle2, ChevronDown, ChevronUp,
  Clock, DollarSign, Edit3, HelpCircle, Hotel, Info, Link2, ListChecks, MapPin,
  Plane, Plus, RefreshCw, ShieldCheck, Sparkles, Trash2, Users, Utensils, FileCode2,
  Image as ImageIcon, Maximize2, Minimize2
} from 'lucide-react';
import {
  ExtractionStyleMode, ParsedDayPlan, ParsedDmcPackage, ParsedItineraryItem, reconcileDaysPlan
} from '../../../src/lib/pdfItineraryParser';
import {
  buildMasterItineraryFromParsed,
  DayRole,
  MasterItineraryRecord,
  syncMasterToParsedPackage,
} from '../../../src/lib/masterItinerarySchema';
import {
  applyIssueDecisionToMaster,
  runAiConsistencyAudit,
  validateMasterItinerary,
  ValidationReport,
} from '../../../src/lib/itineraryValidator';
import { ValidationPanel } from '../ValidationPanel';
import { getInrRateForCurrency, normalizeCurrencyCode } from '../../../utils/currencyUtils';
import {
  matchMasterActivity, matchMasterHotel, matchMasterLocation, matchMasterTransport
} from '../../../src/lib/masterMatcher';
import {
  computePerPersonFromTotal,
  computeRoomsCount,
  computeTotalFromPerPerson,
} from '../../../src/lib/proposalApplyHelpers';
import {
  MasterActivity, MasterHotel, MasterLocation, MasterTransport, RoomSharingType, MealPlanCode
} from '../../../types';
import { CurrencyRateMap } from '../../../utils/currencyUtils';

interface ProposalPreviewEditorProps {
  parsedData: ParsedDmcPackage;
  onChangeParsedData: React.Dispatch<React.SetStateAction<ParsedDmcPackage | null>>;
  fxRates: CurrencyRateMap;
  fxRateToInr: number;
  onChangeFxRateToInr: (rate: number) => void;
  distributeSupplierCost: boolean;
  onChangeDistributeSupplierCost: (val: boolean) => void;
  defaultMarkupPercent: number;
  onChangeDefaultMarkupPercent: (pct: number) => void;
  selectedOptionIdx: number | null;
  onSelectOptionIdx: (idx: number | null) => void;
  selectedSlabIdx: number | null;
  onSelectSlabIdx: (idx: number | null) => void;
  masterLocations: MasterLocation[];
  masterHotels: MasterHotel[];
  masterActivities: MasterActivity[];
  masterTransports: MasterTransport[];
  onQuickAddLocation: (cityName: string) => Promise<void>;
  onQuickAddHotel?: (hotelName: string, cityName?: string, starRating?: string, cost?: number) => Promise<MasterHotel | null>;
  onQuickAddTransport?: (vehicleName: string, cost?: number) => Promise<MasterTransport | null>;
  extractionStyle?: ExtractionStyleMode;
  onRetryWithAi?: (styleOverride?: ExtractionStyleMode) => void;
  onResetInput: () => void;
}

const SERVICE_TYPES: Array<{ value: ParsedItineraryItem['type']; label: string }> = [
  { value: 'hotel', label: 'Hotel / Stay' },
  { value: 'transport', label: 'Transport / Cab' },
  { value: 'activity', label: 'Sightseeing / Activity' },
  { value: 'flight', label: 'Flight' },
  { value: 'guide', label: 'Guide' },
  { value: 'visa', label: 'Visa / Permit' },
  { value: 'note', label: 'Advisory Note' },
];

const CURRENCY_CHOICES = ['INR', 'USD', 'AED', 'EUR', 'GBP', 'THB', 'SGD', 'MYR', 'IDR', 'VND', 'LKR', 'AZN', 'GEL', 'KZT', 'AUD', 'CHF'];

export const ProposalPreviewEditor: React.FC<ProposalPreviewEditorProps> = ({
  parsedData,
  onChangeParsedData,
  fxRates,
  fxRateToInr,
  onChangeFxRateToInr,
  distributeSupplierCost,
  onChangeDistributeSupplierCost,
  defaultMarkupPercent,
  onChangeDefaultMarkupPercent,
  selectedOptionIdx,
  onSelectOptionIdx,
  selectedSlabIdx,
  onSelectSlabIdx,
  masterLocations,
  masterHotels,
  masterActivities,
  masterTransports,
  onQuickAddLocation,
  onQuickAddHotel,
  onQuickAddTransport,
  extractionStyle = 'polish',
  onRetryWithAi,
  onResetInput,
}) => {
  const uid = useId();
  const [activeTab, setActiveTab] = useState<'plan' | 'validation' | 'terms' | 'source'>('plan');
  const [expandedDays, setExpandedDays] = useState<Set<number>>(() => new Set([1]));
  const [editingItemKey, setEditingItemKey] = useState<string | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [newIncText, setNewIncText] = useState('');
  const [newExcText, setNewExcText] = useState('');
  const [newHighlightText, setNewHighlightText] = useState('');
  const [newAddonLabel, setNewAddonLabel] = useState('');
  const [newAddonPrice, setNewAddonPrice] = useState('');
  const [newAddonUnit, setNewAddonUnit] = useState('Person');
  const [newFaqQ, setNewFaqQ] = useState('');
  const [newFaqA, setNewFaqA] = useState('');
  const [previousReport, setPreviousReport] = useState<ValidationReport | null>(null);
  const [isRunningAiAudit, setIsRunningAiAudit] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const liveMaster: MasterItineraryRecord = useMemo(
    () => buildMasterItineraryFromParsed(parsedData),
    [parsedData]
  );

  const liveValidationReport: ValidationReport = useMemo(
    () => validateMasterItinerary(liveMaster, previousReport),
    [liveMaster, previousReport]
  );

  const handleValidationDecision = (
    issueId: string,
    decision: 'accepted' | 'rejected' | 'manual_edit',
    manualValue?: string
  ) => {
    const { master: nextMaster, report: nextReport } = applyIssueDecisionToMaster(
      liveMaster,
      liveValidationReport,
      issueId,
      decision,
      manualValue
    );
    setPreviousReport(nextReport);
    onChangeParsedData(prev => (prev ? syncMasterToParsedPackage(prev, nextMaster) : null));
  };

  const handleRunAiAudit = async () => {
    setIsRunningAiAudit(true);
    try {
      const extraIssues = await runAiConsistencyAudit(liveMaster);
      if (extraIssues.length > 0) {
        const mergedIds = new Set(liveValidationReport.issues.map(i => i.id));
        const merged = {
          ...liveValidationReport,
          issues: [
            ...liveValidationReport.issues,
            ...extraIssues.filter(i => !mergedIds.has(i.id)),
          ],
        };
        setPreviousReport(merged);
      }
    } finally {
      setIsRunningAiAudit(false);
    }
  };

  const tabOrder: Array<'plan' | 'validation' | 'terms' | 'source'> = ['plan', 'validation', 'terms', 'source'];
  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = tabOrder.indexOf(activeTab);
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabOrder.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabOrder.length) % tabOrder.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabOrder.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      setActiveTab(tabOrder[nextIdx]);
      tabRefs.current[nextIdx]?.focus();
    }
  };
  const [addingCity, setAddingCity] = useState<string | null>(null);
  const [savingMasterKey, setSavingMasterKey] = useState<string | null>(null);
  const [zoomedImageIdx, setZoomedImageIdx] = useState<number | null>(null);

  const activeCurrency = normalizeCurrencyCode(
    (selectedOptionIdx !== null && parsedData.options?.[selectedOptionIdx]?.currency) ||
    parsedData.pricing?.currency ||
    'INR'
  );
  const fxInfo = useMemo(() => getInrRateForCurrency(activeCurrency, fxRates), [activeCurrency, fxRates]);

  const totalItemsCount = useMemo(
    () => parsedData.daysPlan.reduce((sum, d) => sum + d.items.length, 0),
    [parsedData.daysPlan]
  );

  // Check unmatched cities across destinationsList + overnightCities
  const unmatchedCities = useMemo(() => {
    const names = new Set<string>();
    (parsedData.destinationsList || []).forEach(d => {
      if (d.name) names.add(d.name);
    });
    if (names.size === 0 && parsedData.destination && parsedData.destination !== 'Custom Tour') {
      names.add(parsedData.destination);
    }
    const missing: string[] = [];
    names.forEach(n => {
      const m = matchMasterLocation(n, masterLocations);
      if (!m.isMatched && m.cleanQuery) missing.push(m.cleanQuery);
    });
    return missing;
  }, [parsedData.destinationsList, parsedData.destination, masterLocations]);

  const allDaysExpanded = parsedData.daysPlan.length > 0 && parsedData.daysPlan.every(d => expandedDays.has(d.day));

  const toggleAllDays = () => {
    if (allDaysExpanded) {
      setExpandedDays(new Set());
    } else {
      setExpandedDays(new Set(parsedData.daysPlan.map(d => d.day)));
    }
  };

  const toggleDay = (dayNum: number) => {
    setExpandedDays(prev => {
      const next = new Set(prev);
      if (next.has(dayNum)) next.delete(dayNum);
      else next.add(dayNum);
      return next;
    });
  };

  const updateDayField = (dayNum: number, patch: Partial<ParsedDayPlan>) => {
    onChangeParsedData(prev => prev ? ({
      ...prev,
      daysPlan: prev.daysPlan.map(d => d.day === dayNum ? { ...d, ...patch } : d),
    }) : null);
  };

  const updateItemField = (dayNum: number, itemIdx: number, patch: Partial<ParsedItineraryItem>) => {
    onChangeParsedData(prev => prev ? ({
      ...prev,
      daysPlan: prev.daysPlan.map(d => {
        if (d.day !== dayNum) return d;
        const items = d.items.map((it, i) => (i === itemIdx ? { ...it, ...patch } : it));
        return { ...d, items };
      }),
    }) : null);
  };

  const deleteItem = (dayNum: number, itemIdx: number) => {
    setEditingItemKey(prevKey => (prevKey === `${dayNum}-${itemIdx}` ? null : prevKey));
    onChangeParsedData(prev => prev ? ({
      ...prev,
      daysPlan: prev.daysPlan.map(d => {
        if (d.day !== dayNum) return d;
        const items = [...d.items];
        items.splice(itemIdx, 1);
        return { ...d, items };
      }),
    }) : null);
  };

  const addItemToDay = (dayNum: number) => {
    onChangeParsedData(prev => prev ? ({
      ...prev,
      daysPlan: prev.daysPlan.map(d => {
        if (d.day !== dayNum) return d;
        return {
          ...d,
          items: [
            ...d.items,
            {
              type: 'activity',
              title: 'New Sightseeing / Service',
              description: '',
              time: '11:00',
              duration: '2 Hours',
              cost: 0,
            },
          ],
        };
      }),
    }) : null);
    setExpandedDays(prev => new Set(prev).add(dayNum));
  };

  const handleCurrencyChange = (nextCurr: string) => {
    const info = getInrRateForCurrency(nextCurr, fxRates);
    onChangeFxRateToInr(info.rateToInr);
    onChangeParsedData(prev => prev ? ({
      ...prev,
      pricing: { ...(prev.pricing || {}), currency: info.code },
    }) : null);
  };

  const syncDurationDays = (nextDays: number) => {
    const safeDays = Math.max(1, nextDays);
    onChangeParsedData(prev => {
      if (!prev) return null;
      const trimmed = prev.daysPlan.slice(0, safeDays);
      const reconciled = reconcileDaysPlan(trimmed, safeDays, prev.destination);
      return {
        ...prev,
        days: safeDays,
        nights: Math.max(0, safeDays - 1),
        daysPlan: reconciled.daysPlan,
      };
    });
  };

  const removeDayAt = (dayNumToDelete: number) => {
    onChangeParsedData(prev => {
      if (!prev || prev.daysPlan.length <= 1) return prev;
      const remaining = prev.daysPlan
        .filter(d => d.day !== dayNumToDelete)
        .map((d, idx) => ({ ...d, day: idx + 1 }));
      return {
        ...prev,
        days: remaining.length,
        nights: Math.max(0, remaining.length - 1),
        daysPlan: remaining,
      };
    });
    setEditingItemKey(null);
  };

  const moveItemToDay = (fromDay: number, itemIdx: number, toDay: number) => {
    if (fromDay === toDay) return;
    onChangeParsedData(prev => {
      if (!prev) return null;
      const sourceDay = prev.daysPlan.find(d => d.day === fromDay);
      const itemToMove = sourceDay?.items?.[itemIdx];
      if (!itemToMove) return prev;
      return {
        ...prev,
        daysPlan: prev.daysPlan.map(d => {
          if (d.day === fromDay) {
            const nextItems = [...d.items];
            nextItems.splice(itemIdx, 1);
            return { ...d, items: nextItems };
          }
          if (d.day === toDay) {
            return { ...d, items: [...d.items, itemToMove] };
          }
          return d;
        }),
      };
    });
    setExpandedDays(prev => new Set(prev).add(toDay));
    setEditingItemKey(null);
  };

  const selectedOpt = selectedOptionIdx !== null ? parsedData.options?.[selectedOptionIdx] : undefined;
  const selectedSlab = selectedSlabIdx !== null ? parsedData.paxSlabs?.[selectedSlabIdx] : undefined;

  const currentAdults = Math.max(1, selectedSlab?.paxCount ?? parsedData.paxDetails?.adults ?? 2);
  const currentChildren = Math.max(0, parsedData.paxDetails?.children ?? 0);
  const currentChildRate = selectedOpt?.childWithBedCost ?? selectedOpt?.childNoBedCost ?? parsedData.pricing?.childWithBedCost ?? parsedData.pricing?.childNoBedCost ?? 0;

  const displayPerPerson = selectedSlab?.costPerPerson ?? selectedOpt?.costPerPerson ?? parsedData.pricing?.costPerPerson ?? 0;
  const displayTotalPkg = selectedSlab?.totalCost ?? selectedOpt?.totalPackageCost ?? parsedData.pricing?.totalPackageCost ?? 0;
  const showChildRateField = currentChildren > 0 || currentChildRate > 0;

  return (
    <div className="space-y-4">
      {/* Honest Heuristic Fallback Alert */}
      {parsedData.source === 'heuristic' && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 flex-1 min-w-[220px]">
            <AlertTriangle size={18} className="text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-black text-amber-950">
                Offline Backup Parser Used (AI Could Not Complete)
              </p>
              <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                {parsedData.fallbackReason || 'AI extraction fell back to pattern matching.'} Please verify days, hotels, and net rates below before applying.
              </p>
            </div>
          </div>
          {onRetryWithAi && (
            <button
              type="button"
              onClick={() => onRetryWithAi()}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <RefreshCw size={12} /> Retry with AI
            </button>
          )}
        </div>
      )}

      {/* Extraction Warnings */}
      {parsedData.extractionWarnings && parsedData.extractionWarnings.length > 0 && parsedData.source === 'ai' && (
        <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1">
          {parsedData.extractionWarnings.map((warn, i) => (
            <p key={i} className="text-[11px] font-semibold text-amber-900 flex items-start gap-2">
              <AlertCircle size={14} className="text-amber-600 shrink-0 mt-0.5" />
              <span>{warn}</span>
            </p>
          ))}
        </div>
      )}

      {/* Package Summary & Editable Core Fields */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-b from-amber-50/90 to-amber-50/30 border border-amber-200/90 shadow-sm space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex-1 min-w-[260px]">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-md ${
                parsedData.source === 'ai'
                  ? 'bg-amber-200/80 text-amber-900'
                  : 'bg-stone-200 text-stone-800'
              }`}>
                {parsedData.source === 'ai' ? '✨ AI Extracted' : '⚙️ Offline Backup'}
              </span>
              {parsedData.aiFallbackUsed && (
                <span className="text-[10px] bg-sky-100 text-sky-900 px-2 py-0.5 rounded-md font-bold">
                  ⚡ Direct Gemini Fallback
                </span>
              )}
              {parsedData.modelUsed && (
                <span className="text-[10px] text-amber-800 font-bold">
                  via {parsedData.modelUsed}
                </span>
              )}
              <span className="text-[10px] bg-white/90 text-stone-700 border border-stone-200 px-2 py-0.5 rounded-md font-bold">
                {(parsedData.extractionStyle || extractionStyle) === 'polish' ? '✨ Polished Proposal' : '📄 Exact DMC Text'}
              </span>
              {parsedData.ocrPagesRendered && parsedData.ocrPagesRendered.length > 0 && (
                <span className="text-[10px] bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-md font-bold">
                  Vision OCR: {parsedData.ocrPagesRendered.length} page(s)
                </span>
              )}
            </div>

            <div className="mt-1.5">
              {isEditingTitle ? (
                <div>
                  <label htmlFor={`${uid}-title`} className="sr-only">Package Title</label>
                  <input
                    id={`${uid}-title`}
                    type="text"
                    value={parsedData.title}
                    onChange={(e) => onChangeParsedData(prev => prev ? { ...prev, title: e.target.value } : null)}
                    onBlur={() => setIsEditingTitle(false)}
                    onKeyDown={(e) => e.key === 'Enter' && setIsEditingTitle(false)}
                    autoFocus
                    className="text-base font-black text-stone-900 bg-white border border-amber-300 rounded-lg px-2.5 py-1 w-full"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsEditingTitle(true)}
                  className="flex items-center gap-2 group text-left cursor-pointer"
                >
                  <h2 className="text-base font-black text-stone-900 group-hover:text-amber-800 transition-colors">
                    {parsedData.title}
                  </h2>
                  <Edit3 size={14} className="text-stone-400 group-hover:text-amber-600 shrink-0" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onRetryWithAi && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const nextStyle = (parsedData.extractionStyle || extractionStyle) === 'polish' ? 'exact' : 'polish';
                    onRetryWithAi(nextStyle);
                  }}
                  className="flex items-center gap-1.5 text-xs font-bold text-indigo-800 hover:text-indigo-950 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-xl border border-indigo-200 transition-colors cursor-pointer"
                >
                  Switch to {(parsedData.extractionStyle || extractionStyle) === 'polish' ? 'Exact DMC' : 'Polished'}
                </button>
                <button
                  type="button"
                  onClick={() => onRetryWithAi()}
                  className="flex items-center gap-1.5 text-xs font-bold text-amber-800 hover:text-amber-950 bg-amber-100/80 hover:bg-amber-200/70 px-3 py-1.5 rounded-xl border border-amber-300 transition-colors cursor-pointer"
                >
                  <Sparkles size={13} /> Re-run AI
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onResetInput}
              className="flex items-center gap-1.5 text-xs font-bold text-stone-600 hover:text-stone-900 bg-white px-3 py-1.5 rounded-xl border border-stone-200 shadow-sm hover:bg-stone-50 transition-colors cursor-pointer"
            >
              <RefreshCw size={13} /> Change File / Text
            </button>
          </div>
        </div>

        {/* Editable Core Trip Grid — Spacious 3-Column Layout */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2.5 border-t border-amber-200/70">
          <div className="space-y-1">
            <label htmlFor={`${uid}-dest`} className="text-[10px] font-black uppercase text-stone-500 flex items-center gap-1">
              <MapPin size={10} className="text-rose-500" /> Destination
            </label>
            <input
              id={`${uid}-dest`}
              type="text"
              value={parsedData.destination}
              onChange={(e) => onChangeParsedData(prev => prev ? { ...prev, destination: e.target.value } : null)}
              className="w-full bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-stone-900"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={`${uid}-start`} className="text-[10px] font-black uppercase text-stone-500 flex items-center gap-1">
              <Calendar size={10} className="text-amber-600" /> Start Date
            </label>
            <input
              id={`${uid}-start`}
              type="date"
              value={parsedData.startDate || ''}
              onChange={(e) => onChangeParsedData(prev => prev ? { ...prev, startDate: e.target.value || undefined } : null)}
              className="w-full dmc-date-input bg-white border border-stone-200 rounded-lg text-xs font-bold text-stone-900"
            />
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-black uppercase text-stone-500 block">
              Duration (Days &amp; Nights)
            </span>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex items-center justify-between bg-white border border-stone-200 rounded-lg px-1.5 py-1">
                <label htmlFor={`${uid}-days`} className="text-[10px] font-bold text-stone-500 pl-1">Days</label>
                <div className="flex items-center">
                  <button
                    type="button"
                    aria-label="Decrease days"
                    onClick={() => syncDurationDays(parsedData.days - 1)}
                    className="size-6 rounded hover:bg-stone-100 text-stone-600 font-black text-xs cursor-pointer"
                  >−</button>
                  <input
                    id={`${uid}-days`}
                    type="number"
                    min={1}
                    value={parsedData.days}
                    onChange={(e) => syncDurationDays(parseInt(e.target.value, 10) || 1)}
                    className="dmc-compact-num w-10 bg-transparent border-0 text-xs font-black text-stone-900 focus:ring-0"
                  />
                  <button
                    type="button"
                    aria-label="Increase days"
                    onClick={() => syncDurationDays(parsedData.days + 1)}
                    className="size-6 rounded hover:bg-stone-100 text-stone-600 font-black text-xs cursor-pointer"
                  >+</button>
                </div>
              </div>

              <div className="flex items-center justify-between bg-white border border-stone-200 rounded-lg px-1.5 py-1">
                <label htmlFor={`${uid}-nights`} className="text-[10px] font-bold text-stone-500 pl-1">Nights</label>
                <div className="flex items-center">
                  <button
                    type="button"
                    aria-label="Decrease nights"
                    onClick={() => syncDurationDays(Math.max(0, parsedData.nights - 1) + 1)}
                    className="size-6 rounded hover:bg-stone-100 text-stone-600 font-black text-xs cursor-pointer"
                  >−</button>
                  <input
                    id={`${uid}-nights`}
                    type="number"
                    min={0}
                    value={parsedData.nights}
                    onChange={(e) => syncDurationDays(Math.max(0, parseInt(e.target.value, 10) || 0) + 1)}
                    className="dmc-compact-num w-10 bg-transparent border-0 text-xs font-black text-stone-900 focus:ring-0"
                  />
                  <button
                    type="button"
                    aria-label="Increase nights"
                    onClick={() => syncDurationDays(parsedData.nights + 2)}
                    className="size-6 rounded hover:bg-stone-100 text-stone-600 font-black text-xs cursor-pointer"
                  >+</button>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-black uppercase text-stone-500 flex items-center gap-1">
              <Users size={10} className="text-indigo-500" /> Travelers (Adults &amp; Child)
            </span>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex items-center justify-between bg-white border border-stone-200 rounded-lg px-1.5 py-1">
                <label htmlFor={`${uid}-adults`} className="text-[10px] font-bold text-stone-500 pl-1">Adults</label>
                <div className="flex items-center">
                  <button
                    type="button"
                    aria-label="Decrease adults"
                    onClick={() => onChangeParsedData(prev => {
                      if (!prev) return null;
                      const nextAdults = Math.max(1, (prev.paxDetails?.adults ?? 2) - 1);
                      const sharing = prev.roomSharing || 'Double';
                      const nextRooms = computeRoomsCount(nextAdults, sharing);
                      const nextTotal = (prev.pricing?.costPerPerson || 0) > 0
                        ? computeTotalFromPerPerson(prev.pricing!.costPerPerson!, nextAdults, prev.paxDetails?.children ?? 0, currentChildRate)
                        : prev.pricing?.totalPackageCost;
                      return {
                        ...prev,
                        roomsCount: nextRooms,
                        paxDetails: { ...(prev.paxDetails || {}), adults: nextAdults },
                        ...(nextTotal !== undefined ? { pricing: { ...(prev.pricing || {}), totalPackageCost: nextTotal } } : {}),
                      };
                    })}
                    className="size-6 rounded hover:bg-stone-100 text-stone-600 font-black text-xs cursor-pointer"
                  >−</button>
                  <input
                    id={`${uid}-adults`}
                    type="number"
                    min={1}
                    value={parsedData.paxDetails?.adults ?? 2}
                    onChange={(e) => {
                      const nextAdults = Math.max(1, parseInt(e.target.value, 10) || 1);
                      onChangeParsedData(prev => {
                        if (!prev) return null;
                        const sharing = prev.roomSharing || 'Double';
                        const nextTotal = (prev.pricing?.costPerPerson || 0) > 0
                          ? computeTotalFromPerPerson(prev.pricing!.costPerPerson!, nextAdults, prev.paxDetails?.children ?? 0, currentChildRate)
                          : prev.pricing?.totalPackageCost;
                        return {
                          ...prev,
                          roomsCount: computeRoomsCount(nextAdults, sharing),
                          paxDetails: { ...(prev.paxDetails || {}), adults: nextAdults },
                          ...(nextTotal !== undefined ? { pricing: { ...(prev.pricing || {}), totalPackageCost: nextTotal } } : {}),
                        };
                      });
                    }}
                    className="dmc-compact-num w-10 bg-transparent border-0 text-xs font-black text-stone-900 focus:ring-0"
                  />
                  <button
                    type="button"
                    aria-label="Increase adults"
                    onClick={() => onChangeParsedData(prev => {
                      if (!prev) return null;
                      const nextAdults = (prev.paxDetails?.adults ?? 2) + 1;
                      const sharing = prev.roomSharing || 'Double';
                      const nextTotal = (prev.pricing?.costPerPerson || 0) > 0
                        ? computeTotalFromPerPerson(prev.pricing!.costPerPerson!, nextAdults, prev.paxDetails?.children ?? 0, currentChildRate)
                        : prev.pricing?.totalPackageCost;
                      return {
                        ...prev,
                        roomsCount: computeRoomsCount(nextAdults, sharing),
                        paxDetails: { ...(prev.paxDetails || {}), adults: nextAdults },
                        ...(nextTotal !== undefined ? { pricing: { ...(prev.pricing || {}), totalPackageCost: nextTotal } } : {}),
                      };
                    })}
                    className="size-6 rounded hover:bg-stone-100 text-stone-600 font-black text-xs cursor-pointer"
                  >+</button>
                </div>
              </div>

              <div className="flex items-center justify-between bg-white border border-stone-200 rounded-lg px-1.5 py-1">
                <label htmlFor={`${uid}-children`} className="text-[10px] font-bold text-stone-500 pl-1">Child</label>
                <div className="flex items-center">
                  <button
                    type="button"
                    aria-label="Decrease children"
                    onClick={() => onChangeParsedData(prev => prev ? {
                      ...prev,
                      paxDetails: { ...(prev.paxDetails || {}), children: Math.max(0, (prev.paxDetails?.children ?? 0) - 1) },
                    } : null)}
                    className="size-6 rounded hover:bg-stone-100 text-stone-600 font-black text-xs cursor-pointer"
                  >−</button>
                  <input
                    id={`${uid}-children`}
                    type="number"
                    min={0}
                    value={parsedData.paxDetails?.children ?? 0}
                    onChange={(e) => onChangeParsedData(prev => prev ? {
                      ...prev,
                      paxDetails: { ...(prev.paxDetails || {}), children: Math.max(0, parseInt(e.target.value, 10) || 0) },
                    } : null)}
                    className="dmc-compact-num w-10 bg-transparent border-0 text-xs font-black text-stone-900 focus:ring-0"
                  />
                  <button
                    type="button"
                    aria-label="Increase children"
                    onClick={() => onChangeParsedData(prev => prev ? {
                      ...prev,
                      paxDetails: { ...(prev.paxDetails || {}), children: (prev.paxDetails?.children ?? 0) + 1 },
                    } : null)}
                    className="size-6 rounded hover:bg-stone-100 text-stone-600 font-black text-xs cursor-pointer"
                  >+</button>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-[10px] font-black uppercase text-stone-500 block">
              Room Sharing &amp; Rooms
            </span>
            <div className="grid grid-cols-5 gap-1.5">
              <select
                id={`${uid}-sharing`}
                aria-label="Room Sharing"
                value={parsedData.roomSharing || 'Double'}
                onChange={(e) => {
                  const nextSharing = e.target.value as RoomSharingType;
                  onChangeParsedData(prev => prev ? {
                    ...prev,
                    roomSharing: nextSharing,
                    roomsCount: computeRoomsCount(prev.paxDetails?.adults ?? 2, nextSharing),
                  } : null);
                }}
                className="col-span-3 w-full bg-white border border-stone-200 rounded-lg px-2 py-1.5 text-xs font-bold text-stone-900"
              >
                <option value="Single">Single</option>
                <option value="Double">Double / Twin</option>
                <option value="Triple">Triple</option>
                <option value="Quad">Quad</option>
              </select>
              <div className="col-span-2 flex items-center bg-white border border-stone-200 rounded-lg px-2 py-1">
                <label htmlFor={`${uid}-rooms`} className="text-[10px] font-bold text-stone-500 mr-1">Rm</label>
                <input
                  id={`${uid}-rooms`}
                  type="number"
                  min={1}
                  value={parsedData.roomsCount ?? computeRoomsCount(currentAdults, parsedData.roomSharing || 'Double')}
                  onChange={(e) => onChangeParsedData(prev => prev ? {
                    ...prev,
                    roomsCount: Math.max(1, parseInt(e.target.value, 10) || 1),
                  } : null)}
                  className="dmc-compact-num w-full bg-transparent border-0 text-xs font-black text-stone-900 focus:ring-0"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor={`${uid}-meal`} className="text-[10px] font-black uppercase text-stone-500 flex items-center gap-1">
              <Utensils size={10} className="text-emerald-600" /> Meal Plan
            </label>
            <select
              id={`${uid}-meal`}
              value={parsedData.mealPlanCode || 'MAP'}
              onChange={(e) => onChangeParsedData(prev => prev ? { ...prev, mealPlanCode: e.target.value as MealPlanCode } : null)}
              className="w-full bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-stone-900"
            >
              <option value="EP">EP (Room Only)</option>
              <option value="CP">CP (Breakfast)</option>
              <option value="MAP">MAP (Bfast + Dinner)</option>
              <option value="AP">AP (All Meals)</option>
              <option value="AI">AI (All Inclusive)</option>
            </select>
          </div>
        </div>

        {/* Route & Unmatched City Quick-Add */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {parsedData.destinationsList && parsedData.destinationsList.length > 0 && (
            <span className="font-bold text-stone-700 bg-white px-3 py-1 rounded-xl border border-stone-200">
              Route: {parsedData.destinationsList.map(d => `${d.name} (${d.nights}N)`).join(' → ')}
            </span>
          )}
          <span className="font-bold text-stone-700 bg-white px-3 py-1 rounded-xl border border-stone-200">
            {totalItemsCount} Services Detected
          </span>
          {unmatchedCities.map(city => (
            <button
              key={city}
              type="button"
              disabled={addingCity === city}
              onClick={async () => {
                setAddingCity(city);
                try { await onQuickAddLocation(city); } finally { setAddingCity(null); }
              }}
              className="inline-flex items-center gap-1 text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 px-2.5 py-1 rounded-xl cursor-pointer"
            >
              <Plus size={12} /> {addingCity === city ? 'Adding...' : `Add "${city}" to Master Cities`}
            </button>
          ))}
        </div>

        {/* Cover Image Mode (Prevents unrelated alpine-boat stock cover leaks) */}
        <fieldset className="p-2.5 bg-white/90 rounded-xl border border-amber-200/80 space-y-2">
          <legend className="text-[10px] font-black uppercase tracking-wider text-stone-600 px-1.5 flex items-center gap-1">
            <ImageIcon size={11} className="text-amber-600" aria-hidden="true" />
            PDF Cover Visual
          </legend>
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor={`${uid}-cover-editorial`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                !parsedData.coverImage
                  ? 'bg-amber-50 border-amber-400 text-amber-950'
                  : 'bg-stone-50 border-stone-200 text-stone-700'
              }`}
            >
              <input
                id={`${uid}-cover-editorial`}
                type="radio"
                name={`${uid}-cover-mode`}
                checked={!parsedData.coverImage}
                onChange={() => onChangeParsedData(prev => prev ? { ...prev, coverImage: '' } : null)}
                className="accent-amber-600"
              />
              Clean Editorial Vector Cover
            </label>

            <label
              htmlFor={`${uid}-cover-panorama`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                parsedData.coverImage === '/header_panorama.jpg'
                  ? 'bg-amber-50 border-amber-400 text-amber-950'
                  : 'bg-stone-50 border-stone-200 text-stone-700'
              }`}
            >
              <input
                id={`${uid}-cover-panorama`}
                type="radio"
                name={`${uid}-cover-mode`}
                checked={parsedData.coverImage === '/header_panorama.jpg'}
                onChange={() => onChangeParsedData(prev => prev ? { ...prev, coverImage: '/header_panorama.jpg' } : null)}
                className="accent-amber-600"
              />
              Heritage Horizon Photo
            </label>

            <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
              <label htmlFor={`${uid}-cover-url`} className="sr-only">Custom Cover Image URL</label>
              <input
                id={`${uid}-cover-url`}
                type="url"
                value={parsedData.coverImage || ''}
                placeholder={parsedData.suggestedCoverQuery ? `Or paste URL (theme: ${parsedData.suggestedCoverQuery})` : 'Or paste custom cover photo URL...'}
                onChange={(e) => onChangeParsedData(prev => prev ? { ...prev, coverImage: e.target.value } : null)}
                className="w-full bg-white border border-stone-200 rounded-lg px-2.5 py-1 text-[11px] text-stone-800 placeholder:text-stone-400"
              />
            </div>
          </div>
        </fieldset>

        {/* Hotel Option Tiers (when supplier quoted Standard / Deluxe / Luxury) */}
        {parsedData.options && parsedData.options.length > 0 && (
          <fieldset className="p-3 bg-white rounded-xl border border-amber-200 space-y-2">
            <legend className="text-[10px] font-black uppercase tracking-wider text-amber-800 px-1.5">
              Choose Supplier Hotel Tier / Option ({parsedData.options.length} Found)
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {parsedData.options.map((opt, idx) => {
                const checked = selectedOptionIdx === idx;
                const radioId = `${uid}-opt-${idx}`;
                return (
                  <label
                    key={idx}
                    htmlFor={radioId}
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                      checked ? 'bg-amber-50 border-amber-400 ring-1 ring-amber-300' : 'bg-stone-50/50 border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <input
                      id={radioId}
                      type="radio"
                      name={`${uid}-tier-group`}
                      checked={checked}
                      onChange={() => onSelectOptionIdx(idx)}
                      className="mt-0.5 accent-amber-600"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-black text-stone-900 truncate">{opt.name}</p>
                      <p className="text-[11px] font-bold text-emerald-700">
                        {opt.currency || activeCurrency} {(opt.totalPackageCost || opt.costPerPerson || 0).toLocaleString()}
                        {opt.costPerPerson && !opt.totalPackageCost ? ' / Person' : ''}
                      </p>
                      {opt.hotels && opt.hotels.length > 0 && (
                        <p className="text-[10px] text-stone-500 truncate mt-0.5">
                          {opt.hotels.map(h => h.hotelName).join(', ')}
                        </p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Group Size Pricing Slabs (when supplier quoted 2 Pax vs 4 Pax vs 6 Pax) */}
        {parsedData.paxSlabs && parsedData.paxSlabs.length > 0 && (
          <fieldset className="p-3 bg-white rounded-xl border border-indigo-200 space-y-2">
            <legend className="text-[10px] font-black uppercase tracking-wider text-indigo-800 px-1.5">
              Choose Pax Pricing Slab ({parsedData.paxSlabs.length} Found)
            </legend>
            <div className="flex flex-wrap gap-2">
              {parsedData.paxSlabs.map((slab, idx) => {
                const checked = selectedSlabIdx === idx;
                const slabId = `${uid}-slab-${idx}`;
                return (
                  <label
                    key={idx}
                    htmlFor={slabId}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer ${
                      checked ? 'bg-indigo-50 border-indigo-400 font-black text-indigo-950' : 'bg-stone-50 border-stone-200 font-bold text-stone-700'
                    }`}
                  >
                    <input
                      id={slabId}
                      type="radio"
                      name={`${uid}-slab-group`}
                      checked={checked}
                      onChange={() => onSelectSlabIdx(idx)}
                      className="accent-indigo-600"
                    />
                    <span>
                      {slab.label || `${slab.paxCount} Pax`} · {activeCurrency} {slab.costPerPerson.toLocaleString()}/PP
                      {slab.vehicle ? ` (${slab.vehicle})` : ''}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Pricing, Currency FX Rate & Markup Bar */}
        <div className="p-3 bg-emerald-50/90 border border-emerald-200 rounded-xl space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="size-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                <DollarSign size={14} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-black uppercase text-emerald-800 tracking-wider">
                    Supplier Net Pricing &amp; Markup
                  </span>
                  {activeCurrency === 'INR' && (
                    <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md">
                      Base Currency: INR (1:1)
                    </span>
                  )}
                  {parsedData.pricing?.taxStatus === 'inclusive' && (
                    <span className="text-[10px] font-bold bg-emerald-200/70 text-emerald-900 px-2 py-0.5 rounded-md">
                      Tax: All Inclusive
                    </span>
                  )}
                  {parsedData.pricing?.taxStatus === 'exclusive' && (
                    <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md">
                      Tax: Extra (Synced on Apply)
                    </span>
                  )}
                </div>
                {parsedData.pricing?.taxNotes && (
                  <span className="text-[10px] font-bold text-amber-800 block">
                    Tax note: {parsedData.pricing.taxNotes}
                  </span>
                )}
              </div>
            </div>

            <label htmlFor={`${uid}-dist`} className="flex items-center gap-2 text-xs font-bold text-emerald-900 cursor-pointer">
              <input
                id={`${uid}-dist`}
                type="checkbox"
                checked={distributeSupplierCost}
                onChange={(e) => onChangeDistributeSupplierCost(e.target.checked)}
                className="rounded border-emerald-300 size-4 accent-emerald-600 cursor-pointer"
              />
              Auto-distribute lump-sum cost across services
            </label>
          </div>

          <div className={`grid grid-cols-2 gap-2.5 ${activeCurrency !== 'INR' || showChildRateField ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
            <div className="space-y-1">
              <label htmlFor={`${uid}-curr`} className="text-[10px] font-black uppercase text-emerald-900">
                Quote Currency
              </label>
              <select
                id={`${uid}-curr`}
                value={activeCurrency}
                onChange={(e) => handleCurrencyChange(e.target.value)}
                className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-stone-900"
              >
                {!CURRENCY_CHOICES.includes(activeCurrency) && (
                  <option value={activeCurrency}>{activeCurrency}</option>
                )}
                {CURRENCY_CHOICES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            {activeCurrency !== 'INR' && (
              <div className="space-y-1">
                <label htmlFor={`${uid}-fx`} className="text-[10px] font-black uppercase text-emerald-900">
                  1 {activeCurrency} = ₹ INR
                </label>
                <input
                  id={`${uid}-fx`}
                  type="number"
                  min={0.0001}
                  step="any"
                  value={fxRateToInr}
                  onChange={(e) => onChangeFxRateToInr(Math.max(0.0001, parseFloat(e.target.value) || 1))}
                  className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-1.5 text-xs font-black text-stone-900"
                />
                {fxInfo.isApproximateFallback && (
                  <span className="text-[9px] font-bold text-amber-800 block">
                    {fxInfo.isKnown ? 'Approx rate — verify' : 'Unknown FX — enter INR rate'}
                  </span>
                )}
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor={`${uid}-total-cost`} className="text-[10px] font-black uppercase text-emerald-900">
                Total Net ({activeCurrency})
              </label>
              <input
                id={`${uid}-total-cost`}
                type="number"
                min={0}
                value={displayTotalPkg}
                onChange={(e) => {
                  const val = Math.max(0, parseFloat(e.target.value) || 0);
                  const syncedPp = computePerPersonFromTotal(val, currentAdults, currentChildren, currentChildRate);
                  onSelectOptionIdx(null);
                  onSelectSlabIdx(null);
                  onChangeParsedData(prev => prev ? {
                    ...prev,
                    pricing: {
                      ...(prev.pricing || {}),
                      totalPackageCost: val,
                      costPerPerson: syncedPp,
                      currency: activeCurrency,
                    },
                  } : null);
                }}
                className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-1.5 text-xs font-black text-stone-900"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor={`${uid}-pp-cost`} className="text-[10px] font-black uppercase text-emerald-900">
                Per Adult ({activeCurrency})
              </label>
              <input
                id={`${uid}-pp-cost`}
                type="number"
                min={0}
                value={displayPerPerson}
                onChange={(e) => {
                  const val = Math.max(0, parseFloat(e.target.value) || 0);
                  const syncedTotal = computeTotalFromPerPerson(val, currentAdults, currentChildren, currentChildRate);
                  onSelectOptionIdx(null);
                  onSelectSlabIdx(null);
                  onChangeParsedData(prev => prev ? {
                    ...prev,
                    pricing: {
                      ...(prev.pricing || {}),
                      costPerPerson: val,
                      totalPackageCost: syncedTotal,
                      currency: activeCurrency,
                    },
                  } : null);
                }}
                className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-1.5 text-xs font-black text-stone-900"
              />
            </div>

            {showChildRateField && (
              <div className="space-y-1">
                <label htmlFor={`${uid}-child-cost`} className="text-[10px] font-black uppercase text-emerald-900">
                  Per Child ({activeCurrency})
                </label>
                <input
                  id={`${uid}-child-cost`}
                  type="number"
                  min={0}
                  value={currentChildRate}
                  onChange={(e) => {
                    const cVal = Math.max(0, parseFloat(e.target.value) || 0);
                    const syncedTotal = computeTotalFromPerPerson(displayPerPerson, currentAdults, currentChildren, cVal);
                    onSelectOptionIdx(null);
                    onSelectSlabIdx(null);
                    onChangeParsedData(prev => prev ? {
                      ...prev,
                      pricing: {
                        ...(prev.pricing || {}),
                        childWithBedCost: cVal,
                        totalPackageCost: displayPerPerson > 0 ? syncedTotal : prev.pricing?.totalPackageCost,
                        currency: activeCurrency,
                      },
                    } : null);
                  }}
                  className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-1.5 text-xs font-black text-stone-900"
                />
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor={`${uid}-markup`} className="text-[10px] font-black uppercase text-emerald-900">
                Agency Markup %
              </label>
              <input
                id={`${uid}-markup`}
                type="number"
                min={0}
                max={200}
                step={0.5}
                value={defaultMarkupPercent}
                onChange={(e) => onChangeDefaultMarkupPercent(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-1.5 text-xs font-black text-stone-900"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Single-Row Accessible Tabs (WAI-ARIA arrow-key navigation) */}
      <div
        role="tablist"
        aria-label="Proposal preview sections"
        onKeyDown={handleTabKeyDown}
        className="dmc-tablist"
      >
        <button
          ref={el => { tabRefs.current[0] = el; }}
          id={`${uid}-tab-plan`}
          type="button"
          role="tab"
          tabIndex={activeTab === 'plan' ? 0 : -1}
          aria-selected={activeTab === 'plan'}
          aria-controls={`${uid}-panel-plan`}
          onClick={() => setActiveTab('plan')}
          className="dmc-tab flex items-center gap-1.5"
        >
          <Calendar size={14} aria-hidden="true" /> Day-by-Day Plan ({parsedData.daysPlan.length} Days)
        </button>
        <button
          ref={el => { tabRefs.current[1] = el; }}
          id={`${uid}-tab-validation`}
          type="button"
          role="tab"
          tabIndex={activeTab === 'validation' ? 0 : -1}
          aria-selected={activeTab === 'validation'}
          aria-controls={`${uid}-panel-validation`}
          onClick={() => setActiveTab('validation')}
          className="dmc-tab flex items-center gap-1.5"
        >
          <ShieldCheck size={14} aria-hidden="true" /> Checks &amp; Fixes
          {liveValidationReport.summary.pendingCriticalCount > 0 ? (
            <span className="ml-1 px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-black">
              {liveValidationReport.summary.pendingCriticalCount}
            </span>
          ) : liveValidationReport.summary.pendingWarningCount > 0 ? (
            <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-600 text-white text-[10px] font-black">
              {liveValidationReport.summary.pendingWarningCount}
            </span>
          ) : (
            <span className="ml-1 px-1.5 py-0.2 rounded-full bg-emerald-600 text-white text-[10px] font-black">
              OK
            </span>
          )}
        </button>
        <button
          ref={el => { tabRefs.current[2] = el; }}
          id={`${uid}-tab-terms`}
          type="button"
          role="tab"
          tabIndex={activeTab === 'terms' ? 0 : -1}
          aria-selected={activeTab === 'terms'}
          aria-controls={`${uid}-panel-terms`}
          onClick={() => setActiveTab('terms')}
          className="dmc-tab flex items-center gap-1.5"
        >
          <ListChecks size={14} aria-hidden="true" /> Inclusions ({parsedData.included.length}) &amp; Terms
        </button>
        <button
          ref={el => { tabRefs.current[3] = el; }}
          id={`${uid}-tab-source`}
          type="button"
          role="tab"
          tabIndex={activeTab === 'source' ? 0 : -1}
          aria-selected={activeTab === 'source'}
          aria-controls={`${uid}-panel-source`}
          onClick={() => setActiveTab('source')}
          className="dmc-tab flex items-center gap-1.5"
        >
          <FileCode2 size={14} aria-hidden="true" /> Original Source Text
        </button>
      </div>

      {/* Supplier Identity Stripped Banner (preserved for internal ops reference, excluded from guest PDF) */}
      {parsedData.supplierIdentity?.companyName && (
        <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong className="font-black text-slate-900">Supplier Detected &amp; Isolated:</strong>{' '}
            {parsedData.supplierIdentity.companyName}
            {parsedData.supplierIdentity.tagline ? ` (${parsedData.supplierIdentity.tagline})` : ''}
          </span>
          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
            Removed from Customer PDF Timeline
          </span>
        </div>
      )}

      {/* Tab Panel 1: Day-by-Day Plan */}
      <div id={`${uid}-panel-plan`} role="tabpanel" aria-labelledby={`${uid}-tab-plan`} hidden={activeTab !== 'plan'}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold text-stone-500">
              Click any item to edit type, time, cost, or description before importing.
            </p>
            <div className="flex items-center gap-2">
              {parsedData.daysPlan.length < parsedData.days && (
                <button
                  type="button"
                  onClick={() => {
                    const nextNum = (parsedData.daysPlan[parsedData.daysPlan.length - 1]?.day || 0) + 1;
                    onChangeParsedData(prev => prev ? {
                      ...prev,
                      daysPlan: [
                        ...prev.daysPlan,
                        { day: nextNum, title: `Day ${nextNum} Schedule`, items: [] },
                      ],
                    } : null);
                    setExpandedDays(prev => new Set(prev).add(nextNum));
                  }}
                  className="text-xs font-bold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3 py-1 rounded-lg border border-indigo-200 cursor-pointer flex items-center gap-1"
                >
                  <Plus size={12} /> Add Day ({parsedData.daysPlan.length}/{parsedData.days})
                </button>
              )}
              <button
                type="button"
                aria-expanded={allDaysExpanded}
                onClick={toggleAllDays}
                className="text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 px-3 py-1 rounded-lg border border-amber-200 cursor-pointer"
              >
                {allDaysExpanded ? 'Collapse All Days' : 'Expand All Days'}
              </button>
            </div>
          </div>

          {parsedData.daysPlan.length < parsedData.days && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-900 flex items-center gap-2">
              <AlertTriangle size={14} className="text-amber-600 shrink-0" />
              <span>
                Only {parsedData.daysPlan.length} of {parsedData.days} day(s) were extracted from the proposal. Click <strong>Add Day</strong> or try <strong>Re-run AI</strong> with another model if days were skipped.
              </span>
            </div>
          )}

          {parsedData.daysPlan.map((day) => {
            const isExpanded = expandedDays.has(day.day);
            const panelId = `${uid}-day-panel-${day.day}`;
            return (
              <div key={day.day} className="border border-stone-200 rounded-2xl overflow-hidden bg-white shadow-sm">
                <div className="flex items-center bg-stone-50/70 hover:bg-stone-100/70 transition-colors pr-2">
                  <h3 className="m-0 flex-1 min-w-0">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={panelId}
                      onClick={() => toggleDay(day.day)}
                      className="w-full flex items-center justify-between p-3.5 cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="size-6 rounded-lg bg-stone-900 text-white font-black text-[11px] flex items-center justify-center shrink-0">
                          D{day.day}
                        </span>
                        <div className="min-w-0">
                          <span className="text-xs font-black text-stone-900 block truncate">
                            {day.title}
                          </span>
                          <span className="text-[10px] text-stone-500 font-bold flex flex-wrap items-center gap-1.5 mt-0.5">
                            {day.dayRole && (
                              <span className="uppercase px-1.5 py-0.2 rounded bg-stone-200/70 text-stone-700 text-[9px] font-black">
                                {day.dayRole}
                              </span>
                            )}
                            {(day.startCity || day.endCity) && (
                              <span>{day.startCity || 'Start'} → {day.endCity || day.overnightCity || 'End'}</span>
                            )}
                            {day.overnightCity && <span>· Overnight: {day.overnightCity}</span>}
                            {day.sourceSnippet && (
                              <span className="text-emerald-700 bg-emerald-50 px-1 rounded border border-emerald-200 text-[9px]">
                                Supplier Verified{day.pageNumber ? ` (P.${day.pageNumber})` : ''}
                              </span>
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 ml-2">
                        <span className="text-[11px] font-bold text-stone-500 bg-white px-2 py-0.5 rounded-lg border border-stone-200">
                          {day.items.length} items
                        </span>
                        {isExpanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                      </div>
                    </button>
                  </h3>

                  {parsedData.daysPlan.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove Day ${day.day}`}
                      title={`Remove Day ${day.day}`}
                      onClick={() => removeDayAt(day.day)}
                      className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                <div id={panelId} hidden={!isExpanded} className="p-3.5 space-y-3 border-t border-stone-200">
                  {/* Editable Day Header Row + Route Role / Cities */}
                  <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                    <div className="sm:col-span-2 space-y-1">
                      <label htmlFor={`${uid}-dtitle-${day.day}`} className="text-[10px] font-bold text-stone-500 uppercase">
                        Day {day.day} Title
                      </label>
                      <input
                        id={`${uid}-dtitle-${day.day}`}
                        type="text"
                        value={day.title}
                        onChange={(e) => updateDayField(day.day, { title: e.target.value })}
                        className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-stone-900"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={`${uid}-drole-${day.day}`} className="text-[10px] font-bold text-stone-500 uppercase">
                        Day Role
                      </label>
                      <select
                        id={`${uid}-drole-${day.day}`}
                        value={day.dayRole || (day.day === parsedData.days ? 'departure' : day.day === 1 ? 'arrival' : 'sightseeing')}
                        onChange={(e) => updateDayField(day.day, { dayRole: e.target.value as DayRole })}
                        className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2 py-1.5 text-xs font-bold text-stone-900"
                      >
                        <option value="arrival">Arrival</option>
                        <option value="sightseeing">Sightseeing</option>
                        <option value="transfer">Transfer</option>
                        <option value="leisure">Leisure</option>
                        <option value="departure">Departure</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={`${uid}-dstart-${day.day}`} className="text-[10px] font-bold text-stone-500 uppercase">
                        Start City
                      </label>
                      <input
                        id={`${uid}-dstart-${day.day}`}
                        type="text"
                        value={day.startCity || ''}
                        placeholder="e.g. Varanasi"
                        onChange={(e) => updateDayField(day.day, { startCity: e.target.value })}
                        className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-stone-900"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={`${uid}-dend-${day.day}`} className="text-[10px] font-bold text-stone-500 uppercase">
                        End City
                      </label>
                      <input
                        id={`${uid}-dend-${day.day}`}
                        type="text"
                        value={day.endCity || ''}
                        placeholder="e.g. Prayagraj"
                        onChange={(e) => updateDayField(day.day, { endCity: e.target.value })}
                        className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-stone-900"
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor={`${uid}-dcity-${day.day}`} className="text-[10px] font-bold text-stone-500 uppercase">
                        Overnight City
                      </label>
                      <input
                        id={`${uid}-dcity-${day.day}`}
                        type="text"
                        value={day.overnightCity || ''}
                        placeholder="e.g. Srinagar"
                        onChange={(e) => updateDayField(day.day, { overnightCity: e.target.value })}
                        className="w-full bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-stone-900"
                      />
                    </div>
                  </div>

                  {day.notes && (
                    <div className="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200/60 text-[11px] text-amber-800 flex items-start gap-2">
                      <Info size={13} className="shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                      <span>{day.notes}</span>
                    </div>
                  )}

                  {/* Day Service Items */}
                  {day.items.map((item, iIdx) => {
                    const itemKey = `${day.day}-${iIdx}`;
                    const isEditing = editingItemKey === itemKey;

                    let masterMatch: { id: string; name: string; rackRate?: number } | null = null;
                    if (item.masterId !== null) {
                      if (item.type === 'hotel') {
                        const found = typeof item.masterId === 'string'
                          ? masterHotels.find(h => String(h.id) === String(item.masterId))
                          : matchMasterHotel(item.hotelDetails?.hotelName || item.title, day.overnightCity, masterHotels, masterLocations);
                        if (found) masterMatch = { id: found.id, name: found.name, rackRate: found.pricePerNight };
                      } else if (item.type === 'activity') {
                        const found = typeof item.masterId === 'string'
                          ? masterActivities.find(a => String(a.id) === String(item.masterId))
                          : matchMasterActivity(item.title, day.overnightCity, masterActivities, masterLocations);
                        if (found) masterMatch = { id: found.id, name: found.name, rackRate: found.cost };
                      } else if (item.type === 'transport') {
                        const found = typeof item.masterId === 'string'
                          ? masterTransports.find(t => String(t.id) === String(item.masterId))
                          : matchMasterTransport(item.transportDetails?.vehicleType || item.title, masterTransports);
                        if (found) masterMatch = { id: found.id, name: found.name, rackRate: found.baseRate };
                      }
                    }

                    const badge =
                      item.type === 'hotel'
                        ? { icon: <Hotel size={12} aria-hidden="true" />, bg: 'bg-indigo-50 text-indigo-700 border-indigo-200', label: 'Hotel' }
                        : item.type === 'transport'
                          ? { icon: <Car size={12} aria-hidden="true" />, bg: 'bg-emerald-50 text-emerald-700 border-emerald-200', label: 'Transfer' }
                          : item.type === 'flight'
                            ? { icon: <Plane size={12} aria-hidden="true" />, bg: 'bg-sky-50 text-sky-700 border-sky-200', label: 'Flight' }
                            : { icon: <Sparkles size={12} aria-hidden="true" />, bg: 'bg-amber-50 text-amber-700 border-amber-200', label: item.type };

                    const catalogOptions =
                      item.type === 'hotel'
                        ? masterHotels.filter(h => h.status !== 'Inactive').map(h => ({ id: h.id, label: `${h.name} (₹${Number(h.pricePerNight || 0).toLocaleString()}/n)` }))
                        : item.type === 'activity'
                          ? masterActivities.filter(a => a.status !== 'Inactive').map(a => ({ id: a.id, label: `${a.name} (₹${Number(a.cost || 0).toLocaleString()})` }))
                          : item.type === 'transport'
                            ? masterTransports.filter(t => t.status !== 'Inactive').map(t => ({ id: t.id, label: `${t.name} (₹${Number(t.baseRate || 0).toLocaleString()})` }))
                            : [];

                    const selectMasterVal = item.masterId === null ? '__none__' : (item.masterId || '__auto__');

                    return (
                      <div
                        key={itemKey}
                        className="p-3 rounded-xl border border-stone-200/90 bg-stone-50/40 space-y-2.5 hover:border-stone-300 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-md border flex items-center gap-1 ${badge.bg}`}>
                                {badge.icon} {badge.label}
                              </span>
                              <span className="text-xs font-black text-stone-900">
                                {item.title}
                              </span>
                              {masterMatch && (
                                <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-1">
                                  <Link2 size={10} /> Master: {masterMatch.name}
                                  {masterMatch.rackRate ? ` (Rack ₹${Number(masterMatch.rackRate).toLocaleString()})` : ''}
                                </span>
                              )}
                              {item.hotelDetails?.hotelName && (
                                <span className="text-[10px] bg-stone-100 text-stone-700 px-1.5 py-0.5 rounded font-semibold">
                                  {item.hotelDetails.hotelName}
                                </span>
                              )}
                              {item.hotelDetails?.mealPlan && (
                                <span className="text-[10px] bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded font-bold">
                                  {item.hotelDetails.mealPlan}
                                </span>
                              )}
                              {item.transportDetails?.vehicleType && (
                                <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-bold">
                                  {item.transportDetails.vehicleType} ({item.transportDetails.serviceMode || 'Private'})
                                </span>
                              )}
                              {item.type === 'flight' && (item.fromLocation || item.toLocation || item.airline) && (
                                <span className="text-[10px] bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded font-bold">
                                  {[item.airline, item.flightNumber, item.fromLocation && item.toLocation ? `${item.fromLocation}→${item.toLocation}` : ''].filter(Boolean).join(' · ')}
                                </span>
                              )}
                              {(item.cost ?? 0) > 0 && (
                                <span className="text-[10px] bg-stone-200 text-stone-800 px-1.5 py-0.5 rounded font-bold">
                                  {activeCurrency} {Number(item.cost).toLocaleString()}
                                </span>
                              )}
                            </div>
                            {item.description && !isEditing && (
                              <p className="text-[11px] text-stone-600 leading-relaxed">
                                {item.description}
                              </p>
                            )}
                          </div>

                          <div className="shrink-0 flex items-center gap-1.5">
                            {item.time && (
                              <span className="text-[10px] font-bold text-stone-500 flex items-center gap-1 mr-1">
                                <Clock size={11} aria-hidden="true" /> {item.time}
                              </span>
                            )}
                            <button
                              type="button"
                              aria-expanded={isEditing}
                              aria-label={`${isEditing ? 'Done editing' : 'Edit'} ${item.title} on Day ${day.day}`}
                              onClick={() => setEditingItemKey(isEditing ? null : itemKey)}
                              className="p-1.5 rounded-lg text-stone-500 hover:text-amber-700 hover:bg-amber-50 cursor-pointer"
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${item.title} from Day ${day.day}`}
                              onClick={() => deleteItem(day.day, iIdx)}
                              className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        {/* Expanded Inline Item Editor */}
                        {isEditing && (
                          <div className="pt-2.5 border-t border-stone-200/80 grid grid-cols-1 sm:grid-cols-4 gap-2">
                            <div className="space-y-1">
                              <label htmlFor={`${uid}-itype-${itemKey}`} className="text-[10px] font-bold text-stone-500">Type</label>
                              <select
                                id={`${uid}-itype-${itemKey}`}
                                value={item.type}
                                onChange={(e) => updateItemField(day.day, iIdx, { type: e.target.value as ParsedItineraryItem['type'], masterId: undefined })}
                                className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                              >
                                {SERVICE_TYPES.map(st => <option key={st.value} value={st.value}>{st.label}</option>)}
                              </select>
                            </div>
                            <div className="sm:col-span-2 space-y-1">
                              <label htmlFor={`${uid}-ititle-${itemKey}`} className="text-[10px] font-bold text-stone-500">Title</label>
                              <input
                                id={`${uid}-ititle-${itemKey}`}
                                type="text"
                                value={item.title}
                                onChange={(e) => updateItemField(day.day, iIdx, { title: e.target.value })}
                                className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                              />
                            </div>
                            <div className="space-y-1">
                              <label htmlFor={`${uid}-icost-${itemKey}`} className="text-[10px] font-bold text-stone-500">
                                Line Net ({activeCurrency})
                              </label>
                              <input
                                id={`${uid}-icost-${itemKey}`}
                                type="number"
                                min={0}
                                value={item.cost || 0}
                                onChange={(e) => updateItemField(day.day, iIdx, { cost: Math.max(0, parseFloat(e.target.value) || 0) })}
                                className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                              />
                            </div>

                            <div className="space-y-1">
                              <label htmlFor={`${uid}-itime-${itemKey}`} className="text-[10px] font-bold text-stone-500">Time</label>
                              <input
                                id={`${uid}-itime-${itemKey}`}
                                type="text"
                                value={item.time || ''}
                                placeholder="10:00"
                                onChange={(e) => updateItemField(day.day, iIdx, { time: e.target.value })}
                                className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                              />
                            </div>
                            <div className="space-y-1">
                              <label htmlFor={`${uid}-idur-${itemKey}`} className="text-[10px] font-bold text-stone-500">Duration</label>
                              <input
                                id={`${uid}-idur-${itemKey}`}
                                type="text"
                                value={item.duration || ''}
                                placeholder="2 Hours"
                                onChange={(e) => updateItemField(day.day, iIdx, { duration: e.target.value })}
                                className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                              />
                            </div>

                            {parsedData.daysPlan.length > 1 && (
                              <div className="space-y-1">
                                <label htmlFor={`${uid}-imoveday-${itemKey}`} className="text-[10px] font-bold text-stone-500">Move to Day</label>
                                <select
                                  id={`${uid}-imoveday-${itemKey}`}
                                  value={day.day}
                                  onChange={(e) => moveItemToDay(day.day, iIdx, Number(e.target.value))}
                                  className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                                >
                                  {parsedData.daysPlan.map(dOpt => (
                                    <option key={dOpt.day} value={dOpt.day}>Day {dOpt.day}</option>
                                  ))}
                                </select>
                              </div>
                            )}

                            {catalogOptions.length > 0 && (
                              <div className="space-y-1">
                                <label htmlFor={`${uid}-imaster-${itemKey}`} className="text-[10px] font-bold text-stone-500">Master Catalog Link</label>
                                <select
                                  id={`${uid}-imaster-${itemKey}`}
                                  value={selectMasterVal}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    updateItemField(day.day, iIdx, {
                                      masterId: v === '__auto__' ? undefined : (v === '__none__' ? null : v),
                                    });
                                  }}
                                  className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                                >
                                  <option value="__auto__">Auto Fuzzy Match</option>
                                  <option value="__none__">Keep Custom (Unlinked)</option>
                                  {catalogOptions.map(opt => (
                                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                                  ))}
                                </select>
                              </div>
                            )}

                            {item.type === 'hotel' && (
                              <>
                                <div className="sm:col-span-2 space-y-1">
                                  <label htmlFor={`${uid}-ihotelname-${itemKey}`} className="text-[10px] font-bold text-stone-500">Hotel Name</label>
                                  <input
                                    id={`${uid}-ihotelname-${itemKey}`}
                                    type="text"
                                    value={item.hotelDetails?.hotelName || ''}
                                    placeholder="e.g. Hotel Heevan"
                                    onChange={(e) => updateItemField(day.day, iIdx, {
                                      hotelDetails: { ...(item.hotelDetails || {}), hotelName: e.target.value },
                                    })}
                                    className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label htmlFor={`${uid}-iroom-${itemKey}`} className="text-[10px] font-bold text-stone-500">Room Category</label>
                                  <input
                                    id={`${uid}-iroom-${itemKey}`}
                                    type="text"
                                    value={item.hotelDetails?.roomType || ''}
                                    placeholder="e.g. Deluxe Room"
                                    onChange={(e) => updateItemField(day.day, iIdx, {
                                      hotelDetails: { ...(item.hotelDetails || {}), roomType: e.target.value },
                                    })}
                                    className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label htmlFor={`${uid}-imeal-${itemKey}`} className="text-[10px] font-bold text-stone-500">Meal Plan &amp; Stars</label>
                                  <div className="grid grid-cols-2 gap-1">
                                    <select
                                      id={`${uid}-imeal-${itemKey}`}
                                      value={item.hotelDetails?.mealPlan || parsedData.mealPlanCode || 'MAP'}
                                      onChange={(e) => updateItemField(day.day, iIdx, {
                                        hotelDetails: { ...(item.hotelDetails || {}), mealPlan: e.target.value },
                                      })}
                                      className="bg-white border border-stone-200 rounded-lg px-1.5 py-1 text-xs font-bold"
                                    >
                                      <option value="EP">EP</option>
                                      <option value="CP">CP</option>
                                      <option value="MAP">MAP</option>
                                      <option value="AP">AP</option>
                                      <option value="AI">AI</option>
                                    </select>
                                    <select
                                      aria-label="Star rating"
                                      value={item.hotelDetails?.starRating || '4 Star'}
                                      onChange={(e) => updateItemField(day.day, iIdx, {
                                        hotelDetails: { ...(item.hotelDetails || {}), starRating: e.target.value },
                                      })}
                                      className="bg-white border border-stone-200 rounded-lg px-1.5 py-1 text-xs font-bold"
                                    >
                                      <option value="3 Star">3★</option>
                                      <option value="4 Star">4★</option>
                                      <option value="5 Star">5★</option>
                                    </select>
                                  </div>
                                </div>
                                {!masterMatch && onQuickAddHotel && (
                                  <div className="sm:col-span-4 flex justify-end">
                                    <button
                                      type="button"
                                      disabled={savingMasterKey === itemKey}
                                      onClick={async () => {
                                        setSavingMasterKey(itemKey);
                                        try {
                                          const hName = item.hotelDetails?.hotelName || item.title;
                                          const added = await onQuickAddHotel(hName, day.overnightCity, item.hotelDetails?.starRating, item.cost);
                                          if (added) updateItemField(day.day, iIdx, { masterId: added.id });
                                        } finally {
                                          setSavingMasterKey(null);
                                        }
                                      }}
                                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 cursor-pointer flex items-center gap-1"
                                    >
                                      <Plus size={12} /> {savingMasterKey === itemKey ? 'Saving...' : 'Save Hotel to Master Catalog'}
                                    </button>
                                  </div>
                                )}
                              </>
                            )}

                            {item.type === 'transport' && (
                              <>
                                <div className="sm:col-span-2 space-y-1">
                                  <label htmlFor={`${uid}-iveh-${itemKey}`} className="text-[10px] font-bold text-stone-500">Vehicle</label>
                                  <input
                                    id={`${uid}-iveh-${itemKey}`}
                                    type="text"
                                    value={item.transportDetails?.vehicleType || ''}
                                    placeholder="e.g. Innova Crysta"
                                    onChange={(e) => updateItemField(day.day, iIdx, {
                                      transportDetails: { ...(item.transportDetails || {}), vehicleType: e.target.value },
                                    })}
                                    className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                                  />
                                </div>
                                <div className="sm:col-span-2 space-y-1">
                                  <label htmlFor={`${uid}-imode-${itemKey}`} className="text-[10px] font-bold text-stone-500">Service Mode</label>
                                  <select
                                    id={`${uid}-imode-${itemKey}`}
                                    value={item.transportDetails?.serviceMode || 'Private'}
                                    onChange={(e) => updateItemField(day.day, iIdx, {
                                      transportDetails: {
                                        ...(item.transportDetails || {}),
                                        serviceMode: e.target.value as 'Private' | 'SIC' | 'Self-Drive',
                                      },
                                    })}
                                    className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                                  >
                                    <option value="Private">Private Chauffeur</option>
                                    <option value="SIC">SIC (Shared Seat-in-Coach)</option>
                                    <option value="Self-Drive">Self-Drive</option>
                                  </select>
                                </div>
                                {!masterMatch && onQuickAddTransport && item.transportDetails?.vehicleType && (
                                  <div className="sm:col-span-4 flex justify-end">
                                    <button
                                      type="button"
                                      disabled={savingMasterKey === itemKey}
                                      onClick={async () => {
                                        setSavingMasterKey(itemKey);
                                        try {
                                          const added = await onQuickAddTransport(item.transportDetails!.vehicleType!, item.cost);
                                          if (added) updateItemField(day.day, iIdx, { masterId: added.id });
                                        } finally {
                                          setSavingMasterKey(null);
                                        }
                                      }}
                                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 cursor-pointer flex items-center gap-1"
                                    >
                                      <Plus size={12} /> {savingMasterKey === itemKey ? 'Saving...' : 'Save Vehicle to Master Catalog'}
                                    </button>
                                  </div>
                                )}
                              </>
                            )}

                            {item.type === 'flight' && (
                              <>
                                <div className="space-y-1">
                                  <label htmlFor={`${uid}-iair-${itemKey}`} className="text-[10px] font-bold text-stone-500">Airline</label>
                                  <input
                                    id={`${uid}-iair-${itemKey}`}
                                    type="text"
                                    value={item.airline || ''}
                                    placeholder="e.g. IndiGo"
                                    onChange={(e) => updateItemField(day.day, iIdx, { airline: e.target.value })}
                                    className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label htmlFor={`${uid}-iflt-${itemKey}`} className="text-[10px] font-bold text-stone-500">Flight #</label>
                                  <input
                                    id={`${uid}-iflt-${itemKey}`}
                                    type="text"
                                    value={item.flightNumber || ''}
                                    placeholder="e.g. 6E-213"
                                    onChange={(e) => updateItemField(day.day, iIdx, { flightNumber: e.target.value })}
                                    className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label htmlFor={`${uid}-ifrom-${itemKey}`} className="text-[10px] font-bold text-stone-500">From</label>
                                  <input
                                    id={`${uid}-ifrom-${itemKey}`}
                                    type="text"
                                    value={item.fromLocation || ''}
                                    placeholder="DEL"
                                    onChange={(e) => updateItemField(day.day, iIdx, { fromLocation: e.target.value })}
                                    className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label htmlFor={`${uid}-ito-${itemKey}`} className="text-[10px] font-bold text-stone-500">To</label>
                                  <input
                                    id={`${uid}-ito-${itemKey}`}
                                    type="text"
                                    value={item.toLocation || ''}
                                    placeholder="SXR"
                                    onChange={(e) => updateItemField(day.day, iIdx, { toLocation: e.target.value })}
                                    className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs font-bold"
                                  />
                                </div>
                              </>
                            )}

                            <div className="sm:col-span-4 space-y-1">
                              <label htmlFor={`${uid}-idesc-${itemKey}`} className="text-[10px] font-bold text-stone-500">Description</label>
                              <textarea
                                id={`${uid}-idesc-${itemKey}`}
                                rows={2}
                                value={item.description || ''}
                                onChange={(e) => updateItemField(day.day, iIdx, { description: e.target.value })}
                                className="w-full bg-white border border-stone-200 rounded-lg px-2 py-1 text-xs"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => addItemToDay(day.day)}
                    className="w-full py-2 border border-dashed border-stone-300 hover:border-amber-400 hover:bg-amber-50/40 rounded-xl text-xs font-bold text-stone-600 hover:text-amber-800 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={13} /> Add Service to Day {day.day}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tab Panel 2: Inclusions, Exclusions & Terms */}
      <div id={`${uid}-panel-terms`} role="tabpanel" aria-labelledby={`${uid}-tab-terms`} hidden={activeTab !== 'terms'}>
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/30 space-y-3">
              <h3 className="text-xs font-black text-emerald-900 flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-emerald-600" />
                Package Inclusions ({parsedData.included.length})
              </h3>
              <ul className="space-y-1.5">
                {parsedData.included.map((inc, i) => (
                  <li key={i} className="text-xs text-stone-700 flex items-start justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-emerald-100">
                    <span className="flex items-start gap-1.5">
                      <CheckCircle2 size={13} className="text-emerald-500 shrink-0 mt-0.5" />
                      <span>{inc}</span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove inclusion: ${inc}`}
                      onClick={() => onChangeParsedData(prev => prev ? {
                        ...prev,
                        included: prev.included.filter((_, idx) => idx !== i),
                      } : null)}
                      className="text-stone-400 hover:text-rose-600 shrink-0 cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-1.5">
                <label htmlFor={`${uid}-new-inc`} className="sr-only">Add inclusion</label>
                <input
                  id={`${uid}-new-inc`}
                  type="text"
                  value={newIncText}
                  onChange={(e) => setNewIncText(e.target.value)}
                  placeholder="Add an inclusion..."
                  className="flex-1 bg-white border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newIncText.trim()) return;
                    onChangeParsedData(prev => prev ? { ...prev, included: [...prev.included, newIncText.trim()] } : null);
                    setNewIncText('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50/30 space-y-3">
              <h3 className="text-xs font-black text-rose-900 flex items-center gap-1.5">
                <AlertCircle size={14} className="text-rose-600" />
                Package Exclusions ({parsedData.notIncluded.length})
              </h3>
              <ul className="space-y-1.5">
                {parsedData.notIncluded.map((exc, i) => (
                  <li key={i} className="text-xs text-stone-700 flex items-start justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-rose-100">
                    <span>• {exc}</span>
                    <button
                      type="button"
                      aria-label={`Remove exclusion: ${exc}`}
                      onClick={() => onChangeParsedData(prev => prev ? {
                        ...prev,
                        notIncluded: prev.notIncluded.filter((_, idx) => idx !== i),
                      } : null)}
                      className="text-stone-400 hover:text-rose-600 shrink-0 cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-1.5">
                <label htmlFor={`${uid}-new-exc`} className="sr-only">Add exclusion</label>
                <input
                  id={`${uid}-new-exc`}
                  type="text"
                  value={newExcText}
                  onChange={(e) => setNewExcText(e.target.value)}
                  placeholder="Add an exclusion..."
                  className="flex-1 bg-white border border-rose-200 rounded-lg px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newExcText.trim()) return;
                    onChangeParsedData(prev => prev ? { ...prev, notIncluded: [...prev.notIncluded, newExcText.trim()] } : null);
                    setNewExcText('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
                >
                  Add
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${uid}-terms`} className="text-xs font-black text-stone-700">
              Supplier Terms &amp; Cancellation Policy
            </label>
            <textarea
              id={`${uid}-terms`}
              rows={3}
              value={parsedData.termsAndConditions || ''}
              onChange={(e) => onChangeParsedData(prev => prev ? { ...prev, termsAndConditions: e.target.value } : null)}
              className="w-full bg-white border border-stone-200 rounded-xl p-3 text-xs text-stone-700"
            />
          </div>

          {/* Traveler FAQs Review & Editor */}
          <div className="p-4 rounded-2xl border border-stone-200 bg-stone-50/70 space-y-3">
            <h3 className="text-xs font-black text-stone-800 flex items-center gap-1.5">
              <HelpCircle size={14} className="text-amber-600" />
              Extracted Traveler FAQs ({parsedData.faqs?.length || 0})
            </h3>
            {(parsedData.faqs || []).length > 0 && (
              <div className="space-y-2">
                {(parsedData.faqs || []).map((faq, fIdx) => (
                  <div key={fIdx} className="p-3 rounded-xl bg-white border border-stone-200 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <input
                        type="text"
                        aria-label={`FAQ ${fIdx + 1} question`}
                        value={faq.q}
                        onChange={(e) => onChangeParsedData(prev => {
                          if (!prev) return null;
                          const next = [...(prev.faqs || [])];
                          next[fIdx] = { ...next[fIdx], q: e.target.value };
                          return { ...prev, faqs: next };
                        })}
                        className="flex-1 text-xs font-bold text-stone-900 bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1"
                      />
                      <button
                        type="button"
                        aria-label={`Remove FAQ ${fIdx + 1}`}
                        onClick={() => onChangeParsedData(prev => prev ? {
                          ...prev,
                          faqs: (prev.faqs || []).filter((_, idx) => idx !== fIdx),
                        } : null)}
                        className="p-1.5 text-stone-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      aria-label={`FAQ ${fIdx + 1} answer`}
                      value={faq.a}
                      onChange={(e) => onChangeParsedData(prev => {
                        if (!prev) return null;
                        const next = [...(prev.faqs || [])];
                        next[fIdx] = { ...next[fIdx], a: e.target.value };
                        return { ...prev, faqs: next };
                      })}
                      className="w-full text-xs text-stone-700 bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1"
                    />
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-1">
              <input
                type="text"
                aria-label="New FAQ question"
                placeholder="New question..."
                value={newFaqQ}
                onChange={(e) => setNewFaqQ(e.target.value)}
                className="sm:col-span-2 bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                aria-label="New FAQ answer"
                placeholder="Answer..."
                value={newFaqA}
                onChange={(e) => setNewFaqA(e.target.value)}
                className="sm:col-span-2 bg-white border border-stone-200 rounded-lg px-2.5 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newFaqQ.trim() || !newFaqA.trim()) return;
                  onChangeParsedData(prev => prev ? {
                    ...prev,
                    faqs: [...(prev.faqs || []), { q: newFaqQ.trim(), a: newFaqA.trim() }],
                  } : null);
                  setNewFaqQ('');
                  setNewFaqA('');
                }}
                className="px-3 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-bold cursor-pointer"
              >
                + Add FAQ
              </button>
            </div>
          </div>

          {/* Journey Highlights Sync (Synced to Page 1 Cover Highlights) */}
          <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/35 space-y-2.5">
            <h3 className="text-xs font-black text-amber-950 flex items-center gap-1.5">
              <Sparkles size={14} className="text-amber-600" aria-hidden="true" />
              Signature Highlights ({parsedData.highlights?.length || 0}/3)
            </h3>
            {(parsedData.highlights || []).length > 0 && (
              <ul className="space-y-1.5">
                {(parsedData.highlights || []).map((hl, hIdx) => (
                  <li key={hIdx} className="text-xs text-stone-700 flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-lg border border-amber-100">
                    <input
                      type="text"
                      aria-label={`Highlight ${hIdx + 1}`}
                      value={hl}
                      onChange={(e) => onChangeParsedData(prev => {
                        if (!prev) return null;
                        const next = [...(prev.highlights || [])];
                        next[hIdx] = e.target.value;
                        return { ...prev, highlights: next };
                      })}
                      className="flex-1 bg-transparent border-0 text-xs font-medium text-stone-800 focus:ring-0"
                    />
                    <button
                      type="button"
                      aria-label={`Remove highlight ${hIdx + 1}`}
                      onClick={() => onChangeParsedData(prev => prev ? {
                        ...prev,
                        highlights: (prev.highlights || []).filter((_, i) => i !== hIdx),
                      } : null)}
                      className="text-stone-400 hover:text-rose-600 shrink-0 cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {(parsedData.highlights?.length || 0) < 3 && (
              <div className="flex gap-1.5">
                <label htmlFor={`${uid}-new-hl`} className="sr-only">Add highlight</label>
                <input
                  id={`${uid}-new-hl`}
                  type="text"
                  value={newHighlightText}
                  onChange={(e) => setNewHighlightText(e.target.value)}
                  placeholder="Headline: Brief experience note..."
                  className="flex-1 bg-white border border-amber-200 rounded-lg px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newHighlightText.trim()) return;
                    onChangeParsedData(prev => prev ? {
                      ...prev,
                      highlights: [...(prev.highlights || []), newHighlightText.trim()].slice(0, 3),
                    } : null);
                    setNewHighlightText('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold cursor-pointer"
                >
                  Add Highlight
                </button>
              </div>
            )}
          </div>

          {/* Upgrades, Payment Schedule & Cancellation Sync Preview */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/30 space-y-2.5">
              <h3 className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                <ListChecks size={14} className="text-indigo-600" aria-hidden="true" />
                Upgrades &amp; Optional Add-ons ({parsedData.addons?.length || 0})
              </h3>
              {(parsedData.addons || []).length > 0 ? (
                <ul className="space-y-1.5">
                  {(parsedData.addons || []).map((addon, aIdx) => (
                    <li key={addon.id || aIdx} className="text-xs bg-white px-2.5 py-1.5 rounded-lg border border-indigo-100 flex items-center justify-between gap-2">
                      <span className="font-bold text-stone-800 truncate">{addon.label}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-black text-indigo-700">
                          {addon.price > 0
                            ? `${activeCurrency} ${addon.price.toLocaleString()}${addon.unit ? ` / ${addon.unit}` : ''}`
                            : (addon.rateText || 'On Request')}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove add-on ${addon.label}`}
                          onClick={() => onChangeParsedData(prev => prev ? {
                            ...prev,
                            addons: (prev.addons || []).filter((_, i) => i !== aIdx),
                          } : null)}
                          className="text-stone-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] text-stone-500">
                  No paid upgrades extracted directly — destination suggestions will load in Step 1 Trip Setup.
                </p>
              )}
              <div className="grid grid-cols-5 gap-1.5">
                <input
                  type="text"
                  aria-label="New upgrade or add-on name"
                  value={newAddonLabel}
                  onChange={(e) => setNewAddonLabel(e.target.value)}
                  placeholder="Add-on (e.g. VIP Darshan)..."
                  className="col-span-2 bg-white border border-indigo-200 rounded-lg px-2 py-1 text-xs"
                />
                <input
                  type="number"
                  min={0}
                  aria-label="Add-on price"
                  value={newAddonPrice}
                  onChange={(e) => setNewAddonPrice(e.target.value)}
                  placeholder="Rate (0=Req)"
                  className="bg-white border border-indigo-200 rounded-lg px-2 py-1 text-xs"
                />
                <input
                  type="text"
                  aria-label="Add-on unit"
                  value={newAddonUnit}
                  onChange={(e) => setNewAddonUnit(e.target.value)}
                  placeholder="Person"
                  className="bg-white border border-indigo-200 rounded-lg px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newAddonLabel.trim()) return;
                    const numeric = Math.max(0, Math.round(Number(newAddonPrice) || 0));
                    onChangeParsedData(prev => prev ? {
                      ...prev,
                      addons: [
                        ...(prev.addons || []),
                        {
                          id: `prev-addon-${Date.now()}`,
                          label: newAddonLabel.trim(),
                          price: numeric,
                          ...(numeric > 0 && newAddonUnit.trim() ? { unit: newAddonUnit.trim() } : {}),
                          ...(numeric === 0 ? { rateText: 'On Request' } : {}),
                        },
                      ],
                    } : null);
                    setNewAddonLabel('');
                    setNewAddonPrice('');
                  }}
                  className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                >
                  + Add
                </button>
              </div>
            </div>

            <div className="p-4 rounded-2xl border border-stone-200 bg-stone-50/70 space-y-2.5">
              <h3 className="text-xs font-black text-stone-800 flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-emerald-600" aria-hidden="true" />
                Extracted Payment &amp; Cancellation Rules
              </h3>
              {parsedData.paymentSchedule && parsedData.paymentSchedule.length > 0 ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-stone-500">Payment Milestones ({parsedData.paymentSchedule.length})</span>
                    <button
                      type="button"
                      onClick={() => onChangeParsedData(prev => prev ? { ...prev, paymentSchedule: undefined } : null)}
                      className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      Use Default 25%/75%
                    </button>
                  </div>
                  {parsedData.paymentSchedule.map((step, idx) => (
                    <p key={step.id || idx} className="text-[11px] bg-white px-2.5 py-1.5 rounded-lg border border-stone-200 text-stone-700">
                      <strong className="text-stone-900">{step.title}:</strong> {step.description}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-stone-500">
                  Payment Schedule: Uses editable Step 1 Trip Setup milestones.
                </p>
              )}

              {parsedData.cancellationTiers && parsedData.cancellationTiers.length > 0 ? (
                <div className="space-y-1 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase text-stone-500">Cancellation Slabs ({parsedData.cancellationTiers.length})</span>
                    <button
                      type="button"
                      onClick={() => onChangeParsedData(prev => prev ? { ...prev, cancellationTiers: undefined } : null)}
                      className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      Use Standard Tiers
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {parsedData.cancellationTiers.map((tier, idx) => (
                      <div key={tier.id || idx} className="text-[10px] bg-white px-2 py-1.5 rounded-lg border border-stone-200">
                        <span className="font-black text-stone-900 block">{tier.windowLabel}</span>
                        <span className="text-stone-600">{tier.feeLabel}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-stone-500">
                  Cancellation Policy: Uses editable Step 1 Trip Setup refund tiers.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Tab Panel 3: Visual Pages + Raw Source Inspection */}
      <div id={`${uid}-panel-source`} role="tabpanel" aria-labelledby={`${uid}-tab-source`} hidden={activeTab !== 'source'}>
        <div className="space-y-3">
          <p className="text-xs font-bold text-stone-600">
            Extracted Source Preview ({parsedData.fileKind || 'text'}
            {parsedData.ocrPagesRendered?.length ? ` · Vision OCR processed ${parsedData.ocrPagesRendered.length} page/image(s)` : ''})
          </p>

          {parsedData.sourceImages && parsedData.sourceImages.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold text-stone-500 flex items-center gap-1.5">
                <ImageIcon size={13} className="text-indigo-600" />
                Uploaded Screenshots / Rendered PDF Pages ({parsedData.sourceImages.length})
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {parsedData.sourceImages.map((img, idx) => {
                  const isZoomed = zoomedImageIdx === idx;
                  return (
                    <div
                      key={`${img.pageNumber}-${idx}`}
                      className={`rounded-xl border border-stone-200 bg-white overflow-hidden shadow-sm ${
                        isZoomed ? 'col-span-2 sm:col-span-3 md:col-span-4' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between px-2.5 py-1.5 bg-stone-50 border-b border-stone-200 text-[10px] font-bold text-stone-600">
                        <span className="truncate">{img.label || `Page ${img.pageNumber}`}</span>
                        <button
                          type="button"
                          onClick={() => setZoomedImageIdx(isZoomed ? null : idx)}
                          aria-label={isZoomed ? 'Shrink image' : 'Enlarge image'}
                          className="text-stone-500 hover:text-stone-900 cursor-pointer shrink-0 ml-1"
                        >
                          {isZoomed ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                        </button>
                      </div>
                      <img
                        src={img.dataUrl}
                        alt={img.label || `Page ${img.pageNumber}`}
                        className={`w-full object-contain bg-stone-100 ${isZoomed ? 'max-h-[460px]' : 'h-36'}`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <pre
            role="region"
            aria-label="Raw extracted supplier quotation text"
            tabIndex={0}
            className="max-h-80 overflow-auto rounded-2xl border border-stone-200 bg-stone-950 text-stone-100 p-4 text-[11px] leading-relaxed whitespace-pre-wrap font-mono"
          >
            <code>{parsedData.rawTextPreview || 'No plain text extracted (processed purely via uploaded image/OCR screenshots shown above).'}</code>
          </pre>
        </div>
      </div>

      {/* Tab Panel 4: Cross-Document Validation & AI Corrections */}
      <div id={`${uid}-panel-validation`} role="tabpanel" aria-labelledby={`${uid}-tab-validation`} hidden={activeTab !== 'validation'}>
        <ValidationPanel
          report={liveValidationReport}
          auditTrail={liveMaster.auditTrail}
          onDecision={handleValidationDecision}
          onRunAiAudit={handleRunAiAudit}
          isRunningAiAudit={isRunningAiAudit}
        />
      </div>
    </div>
  );
};
