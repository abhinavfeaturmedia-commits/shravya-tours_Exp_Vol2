import React, { useState, useRef, useCallback, useId, useMemo, useEffect } from 'react';
import {
  UploadCloud, Sparkles, CheckCircle2, AlertCircle,
  X, ChevronDown, ArrowRight, MessageSquare, Copy, Check, FileUp, FileText, Trash2
} from 'lucide-react';
import {
  ExtractionStyleMode,
  parseDmcItinerary,
  ParsedDmcPackage,
  DMC_AI_MODELS,
} from '../../../src/lib/pdfItineraryParser';
import { buildItineraryPayloadFromParsedDmc } from '../../../src/lib/proposalApplyHelpers';
import { buildMasterItineraryFromParsed } from '../../../src/lib/masterItinerarySchema';
import { validateMasterItinerary } from '../../../src/lib/itineraryValidator';
import { getInrRateForCurrency } from '../../../utils/currencyUtils';
import { useItinerary } from '../ItineraryContext';
import { useData } from '../../../context/DataContext';
import { NativeDialog } from '../../ui/NativeDialog';
import { ProposalPreviewEditor } from './ProposalPreviewEditor';
import { MasterHotel, MasterLocation, MasterTransport } from '../../../types';
import { toast } from 'sonner';

interface PdfItineraryImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

const ACCEPTED_EXTENSIONS = /\.(pdf|png|jpe?g|webp|docx|xlsx|xls|csv|txt)$/i;

const SAMPLE_WHATSAPP_QUOTE = `*KASHMIR DELIGHT 5N / 6D PACKAGE*
Guest: 2 Adults (Twin Sharing)

*DAY-BY-DAY ITINERARY:*
Day 1: Srinagar Airport Pick-up & Shikara Cruise on Dal Lake. Overnight stay at Srinagar.
Day 2: Srinagar to Gulmarg Excursion (54 km). Enjoy Gulmarg Gondola Cable Car Ride & snow activities. Return to Srinagar for dinner.
Day 3: Srinagar to Pahalgam Valley via Saffron fields & Awantipora ruins. Visit Betaab Valley & Aru Valley. Overnight at Pahalgam.
Day 4: Pahalgam scenic drive back to Srinagar. Check-in to Premium Heritage Houseboat on Nigeen Lake.
Day 5: Full Day Sonmarg (Meadow of Gold) Day Trip. Visit Thajiwas Glacier. Evening shopping in Lal Chowk.
Day 6: Morning breakfast & airport drop at Srinagar Airport.

*HOTELS (MAP Plan - Breakfast & Dinner):*
• Srinagar (3N): Hotel Heevan / Grand Mumtaz (Deluxe Room)
• Pahalgam (1N): Pine N Peak / Hotel Heevan (Deluxe Room)
• Srinagar (1N): Wangnoo Heritage Houseboat (Deluxe Room)

*TRANSPORT & VEHICLE:*
• 1x Dedicated Private Innova Crysta for all transfers and sightseeing.

*NET SUPPLIER QUOTE:*
• Rate: INR 22,500/- Per Person (Total INR 45,000 for 2 Adults)
• Inclusions: 5N stay, MAPAI meal plan, Innova vehicle, 1-hr Shikara ride, toll, parking, driver allowance.
• Exclusions: Airfare, Gondola tickets, pony rides, Pahalgam local cab.`;

export const PdfItineraryImportModal: React.FC<PdfItineraryImportModalProps> = ({
  isOpen,
  onClose,
  onSuccess
}) => {
  const uid = useId();
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  const modalTitleId = `${safeUid}-title`;
  const modelPopoverId = `${safeUid}-model-popover`;
  const modelAnchorName = `--dmc-model-${safeUid}`;
  const fileInputId = `${safeUid}-file`;
  const rawTextId = `${safeUid}-rawtext`;
  const progressId = `${safeUid}-progress`;

  const {
    updateTripDetails, replaceAllItems, updateDayMeta, updateExtraBuilderData, updateTaxConfig,
    items: currentItems, tripDetails, fxRates, setFaqs, faqs
  } = useItinerary();
  const {
    masterMealPlans, masterLocations, masterRoomTypes,
    masterHotels, masterActivities, masterTransports,
    addMasterLocation, addMasterHotel, addMasterTransport
  } = useData();

  // Input Mode & Retained Source (preserved across retries, cleared after Apply)
  const [inputMode, setInputMode] = useState<'pdf' | 'text'>('pdf');
  const [extractionStyle, setExtractionStyle] = useState<ExtractionStyleMode>('polish');
  const [rawText, setRawText] = useState<string>('');
  const [files, setFiles] = useState<File[]>([]);
  const [lastInput, setLastInput] = useState<File[] | string | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>('auto');

  const [dragActive, setDragActive] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [progressStatus, setProgressStatus] = useState<string>('');
  const [progressPercent, setProgressPercent] = useState<number | undefined>(undefined);
  const [parsedData, setParsedData] = useState<ParsedDmcPackage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Application Options
  const [applyMode, setApplyMode] = useState<'replace' | 'append'>('replace');
  const [distributeSupplierCost, setDistributeSupplierCost] = useState<boolean>(true);
  const [defaultMarkupPercent, setDefaultMarkupPercent] = useState<number>(15);
  const [selectedOptionIdx, setSelectedOptionIdx] = useState<number | null>(null);
  const [selectedSlabIdx, setSelectedSlabIdx] = useState<number | null>(null);
  const [fxRateToInr, setFxRateToInr] = useState<number>(1);
  const [fallbackPopoverOpen, setFallbackPopoverOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const modelPopoverRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const supportsNativePopover = typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

  const activeModelObj = DMC_AI_MODELS.find(m => m.id === selectedModel) || DMC_AI_MODELS[0];
  const hasExistingDraft = currentItems.length > 0 || (tripDetails.destinations?.length || 0) > 0;

  const masterParserHints = useMemo(() => ({
    locations: (masterLocations || []).filter(l => l.status !== 'Inactive').map(l => l.name),
    hotels: (masterHotels || []).filter(h => h.status !== 'Inactive').map(h => h.name),
    transports: (masterTransports || []).filter(t => t.status !== 'Inactive').map(t => t.name),
  }), [masterLocations, masterHotels, masterTransports]);

  // Live elapsed counter & abort cleanup during extraction
  useEffect(() => {
    if (!isProcessing) {
      setElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSec(s => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isProcessing]);

  const executeExtraction = useCallback(async (
    input: File[] | string,
    modelOverride?: string,
    styleOverride?: ExtractionStyleMode
  ) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const activeStyle = styleOverride || extractionStyle;

    setIsProcessing(true);
    setErrorMsg(null);
    setLastInput(input);
    setElapsedSec(0);
    setProgressPercent(10);
    setProgressStatus('Preparing quotation input...');

    try {
      const result = await parseDmcItinerary(
        input,
        (status, pct) => {
          setProgressStatus(status);
          if (typeof pct === 'number') setProgressPercent(pct);
        },
        modelOverride || selectedModel,
        masterParserHints,
        controller.signal,
        activeStyle
      );

      if (controller.signal.aborted) return;

      setParsedData(result);
      setSelectedOptionIdx(result.options?.length ? 0 : null);
      setSelectedSlabIdx(result.paxSlabs?.length ? 0 : null);
      const curr = result.options?.[0]?.currency || result.pricing?.currency || 'INR';
      setFxRateToInr(getInrRateForCurrency(curr, fxRates).rateToInr);

      const servicesCount = result.daysPlan.reduce((acc, d) => acc + d.items.length, 0);
      if (result.source === 'ai') {
        if (result.aiFallbackUsed) {
          toast.info(`Completed via free OpenRouter failover (${result.daysPlan.length} days, ${servicesCount} services). Review & validate before applying.`);
        } else {
          toast.success(`Free OpenRouter AI extracted ${result.daysPlan.length} days and ${servicesCount} services!`);
        }
      } else {
        toast.warning(`Used offline backup parser (${result.daysPlan.length} days). Please run Checks & Fixes before applying.`);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        toast.info('Proposal analysis cancelled.');
        return;
      }
      console.error('[PdfItineraryImportModal] Error:', err);
      setErrorMsg(err.message || 'Failed to extract itinerary. Please check the file or text.');
      toast.error(err.message || 'Failed to process proposal.');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsProcessing(false);
    }
  }, [selectedModel, extractionStyle, masterParserHints, fxRates]);

  const handleCancelExtraction = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsProcessing(false);
    setProgressStatus('');
    setProgressPercent(undefined);
    setElapsedSec(0);
  }, []);

  const handleFilesSelected = useCallback(async (selectedFiles: File[], mode: 'replace_or_run' | 'append_queue' = 'replace_or_run') => {
    const valid: File[] = [];
    const invalidNames: string[] = [];

    selectedFiles.forEach(f => {
      if (ACCEPTED_EXTENSIONS.test(f.name)) {
        valid.push(f);
      } else {
        invalidNames.push(f.name);
      }
    });

    if (invalidNames.length > 0) {
      toast.error(`Skipped unsupported file(s): ${invalidNames.join(', ')}. Use PDF, Image, Word, or Excel.`);
    }
    if (valid.length === 0) return;

    if (mode === 'append_queue') {
      setErrorMsg(null);
      setFiles(prev => {
        const next = [...prev, ...valid];
        toast.success(`Added ${valid.length} file(s) (${next.length} queued). Click "Analyze Files with AI" when ready.`);
        return next;
      });
      setInputMode('pdf');
      return;
    }

    setFiles(valid);
    // Automatically run when picking/dropping documents or multiple selected files
    await executeExtraction(valid);
  }, [executeExtraction]);

  // Support Ctrl+V image screenshot paste from clipboard anywhere inside the import modal
  useEffect(() => {
    if (!isOpen || isProcessing || parsedData) return;

    const handlePaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items || []);
      const pastedImages: File[] = [];
      items.forEach((item, idx) => {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = (blob.type.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '');
            const namedFile = new File([blob], `pasted-screenshot-${Date.now()}-${idx + 1}.${ext}`, {
              type: blob.type || 'image/png',
            });
            pastedImages.push(namedFile);
          }
        }
      });

      if (pastedImages.length > 0) {
        e.preventDefault();
        handleFilesSelected(pastedImages, 'append_queue');
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen, isProcessing, parsedData, handleFilesSelected]);

  const handleTextSubmit = async () => {
    if (!rawText.trim() || rawText.trim().length < 30) {
      toast.error('Please paste a substantial supplier itinerary or WhatsApp quotation message.');
      return;
    }
    await executeExtraction(rawText);
  };

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setDragActive(true);
    else if (e.type === 'dragleave') setDragActive(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) {
      handleFilesSelected(dropped, 'replace_or_run');
    }
  }, [handleFilesSelected]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length > 0) {
      handleFilesSelected(picked, files.length > 0 ? 'append_queue' : 'replace_or_run');
    }
  };

  const handleQuickAddLocation = async (cityName: string) => {
    const newLoc: MasterLocation = {
      id: `LOC-${Date.now()}`,
      name: cityName.trim(),
      type: 'City',
      region: parsedData?.destination || 'Custom',
      status: 'Active',
    };
    await Promise.resolve(addMasterLocation(newLoc));
    toast.success(`Added "${newLoc.name}" to Master Locations!`);
  };

  const handleQuickAddHotel = async (
    hotelName: string,
    cityName?: string,
    starRating?: string,
    cost?: number
  ): Promise<MasterHotel | null> => {
    const cleanName = hotelName.trim();
    if (!cleanName) return null;
    const matchedCity = (masterLocations || []).find(
      l => cityName && l.name.toLowerCase() === cityName.trim().toLowerCase()
    );
    const ratingMatch = String(starRating || '').match(/(\d)/);
    const newHotel: MasterHotel = {
      id: `HTL-${Date.now()}`,
      name: cleanName,
      locationId: matchedCity?.id || '',
      rating: ratingMatch ? Math.min(5, Math.max(1, parseInt(ratingMatch[1], 10))) : 4,
      amenities: ['WiFi'],
      pricePerNight: Math.max(0, Math.round(Number(cost) || 0)),
      status: 'Active',
    };
    await Promise.resolve(addMasterHotel(newHotel));
    toast.success(`Added "${newHotel.name}" to Master Hotels!`);
    return newHotel;
  };

  const handleQuickAddTransport = async (
    vehicleName: string,
    cost?: number
  ): Promise<MasterTransport | null> => {
    const cleanName = vehicleName.trim();
    if (!cleanName) return null;
    const typeGuess: MasterTransport['type'] =
      /tempo|traveller|bus|coach/i.test(cleanName) ? 'Tempo Traveller'
        : /innova|suv|ertiga|xylo|crysta|hycross/i.test(cleanName) ? 'SUV'
          : 'Sedan';
    const newVehicle: MasterTransport = {
      id: `TRN-${Date.now()}`,
      name: cleanName,
      type: typeGuess,
      capacity: typeGuess === 'Tempo Traveller' ? 12 : typeGuess === 'SUV' ? 6 : 4,
      baseRate: Math.max(0, Math.round(Number(cost) || 0)),
      rateType: 'per_day',
      status: 'Active',
    };
    await Promise.resolve(addMasterTransport(newVehicle));
    toast.success(`Added "${newVehicle.name}" to Master Transport!`);
    return newVehicle;
  };

  const resetImporterState = useCallback(() => {
    setParsedData(null);
    setFiles([]);
    setRawText('');
    setLastInput(null);
    setErrorMsg(null);
    setProgressStatus('');
    setProgressPercent(undefined);
    setElapsedSec(0);
    setSelectedOptionIdx(null);
    setSelectedSlabIdx(null);
    setFxRateToInr(1);
  }, []);

  const handleApplyToItinerary = () => {
    if (!parsedData) return;

    const payload = buildItineraryPayloadFromParsedDmc(
      parsedData,
      { currentItems, tripDetails, fxRates, faqs },
      {
        masterLocations,
        masterHotels,
        masterActivities,
        masterTransports,
        masterRoomTypes,
        masterMealPlans,
      },
      {
        applyMode,
        distributeSupplierCost,
        defaultMarkupPercent,
        explicitFxToInr: fxRateToInr,
        selectedOptionIndex: selectedOptionIdx,
        selectedSlabIndex: selectedSlabIdx,
      }
    );

    updateTripDetails(payload.tripDetailsPatch);
    if (payload.nextFaqs) {
      setFaqs(payload.nextFaqs);
    }
    if (payload.taxConfigPatch) {
      updateTaxConfig(payload.taxConfigPatch);
    }
    Object.entries(payload.dayMetaUpdates).forEach(([dayStr, meta]) => {
      updateDayMeta(Number(dayStr), meta);
    });
    const finalMaster = payload.masterItinerary || buildMasterItineraryFromParsed(parsedData);
    const finalValidation = validateMasterItinerary(finalMaster);
    updateExtraBuilderData({
      masterItinerary: finalMaster,
      validationReport: finalValidation,
      supplierIdentity: finalMaster.supplierIdentity,
      lastImportedAt: new Date().toISOString(),
    });
    replaceAllItems(payload.itemsToApply);

    const catalogNote = payload.matchedCatalogCount > 0
      ? ` · ${payload.matchedCatalogCount} matched to Master Catalog`
      : '';
    const taxNote = payload.taxConfigPatch
      ? (payload.taxConfigPatch.taxMode === 'none' ? ' · All taxes included applied' : ' · GST/TCS tax settings synced')
      : '';
    if (applyMode === 'append' && hasExistingDraft) {
      toast.success(`Appended ${parsedData.daysPlan.length} days${catalogNote}${taxNote}!`, { duration: 5000 });
    } else {
      toast.success(`Itinerary loaded (${payload.itemsToApply.length} services${catalogNote}${taxNote})!`, { duration: 6000 });
    }

    resetImporterState();
    onSuccess?.();
    onClose();
  };

  const handleBackToInput = () => {
    setParsedData(null);
    setErrorMsg(null);
    setProgressStatus('');
    setProgressPercent(undefined);
  };

  const handleSelectModel = (modelId: string) => {
    setSelectedModel(modelId);
    if (supportsNativePopover) {
      (modelPopoverRef.current as any)?.hidePopover?.();
    } else {
      setFallbackPopoverOpen(false);
    }
  };

  return (
    <NativeDialog
      isOpen={isOpen}
      onClose={isProcessing ? () => {} : onClose}
      closedBy={isProcessing ? 'none' : 'any'}
      ariaLabelledBy={modalTitleId}
      className="max-w-5xl w-[calc(100%-1.5rem)] max-h-[92vh] bg-white rounded-3xl shadow-2xl border border-stone-200/90 flex flex-col overflow-hidden"
    >
      {/* Top Gradient Accent Bar */}
      <div className="h-1.5 w-full bg-gradient-to-r from-amber-500 via-amber-400 to-amber-600 shrink-0" />

      {/* ── Modal Header ───────────────────────────────────────────── */}
      <div className="px-5 py-3 border-b border-stone-200/80 bg-stone-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="size-10 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center border border-amber-500/20 shadow-sm shrink-0">
            <FileUp size={20} className="stroke-[2.2]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 id={modalTitleId} className="text-base font-black text-stone-900 tracking-tight m-0">
                Import Supplier / DMC Proposal
              </h1>
              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider bg-gradient-to-r from-amber-500 to-amber-600 text-white px-2.5 py-0.5 rounded-full shadow-sm">
                <Sparkles size={10} aria-hidden="true" /> AI Powered
              </span>
            </div>
            <p className="text-xs text-stone-500 mt-0.5">
              Extract multi-page PDFs, WhatsApp quotes, screenshots, Word &amp; Excel rate cards into the builder.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
          {/* AI Engine Selector (always available when idle so user can switch & re-run) */}
          {!isProcessing && (
            <div className="relative">
              <button
                type="button"
                {...(supportsNativePopover ? { popovertarget: modelPopoverId } as any : {})}
                onClick={!supportsNativePopover ? () => setFallbackPopoverOpen(v => !v) : undefined}
                style={{ anchorName: modelAnchorName } as React.CSSProperties}
                className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-stone-200/90 shadow-sm hover:border-amber-400 transition-all text-xs font-bold text-stone-700 cursor-pointer"
              >
                <span className="text-sm shrink-0" aria-hidden="true">{activeModelObj.icon}</span>
                <span className="truncate max-w-[140px] sm:max-w-[180px] text-stone-900 font-extrabold">
                  {activeModelObj.name}
                </span>
                <span className={`text-[9px] px-1.5 rounded border font-semibold hidden md:inline-block ${activeModelObj.badgeColor}`}>
                  {activeModelObj.tag}
                </span>
                <ChevronDown size={13} className="text-stone-400 shrink-0" aria-hidden="true" />
              </button>

              <div
                ref={modelPopoverRef}
                id={modelPopoverId}
                {...(supportsNativePopover ? { popover: 'auto' } as any : {})}
                hidden={!supportsNativePopover && !fallbackPopoverOpen}
                style={{ positionAnchor: modelAnchorName } as React.CSSProperties}
                className="dmc-model-popover p-2"
              >
                <div className="px-3 py-2 border-b border-stone-100 flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-stone-400">
                    Select AI Engine
                  </span>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    Free OpenRouter Only
                  </span>
                </div>
                <div className="mt-1 space-y-1 max-h-[300px] overflow-y-auto p-1">
                  {DMC_AI_MODELS.map((model) => {
                    const isSelected = selectedModel === model.id;
                    return (
                      <button
                        key={model.id}
                        type="button"
                        onClick={() => handleSelectModel(model.id)}
                        className={`w-full text-left p-2.5 rounded-xl cursor-pointer transition-all flex items-start gap-3 border ${
                          isSelected
                            ? 'bg-amber-50/90 border-amber-300 shadow-sm'
                            : 'border-transparent hover:bg-stone-50 hover:border-stone-200'
                        }`}
                      >
                        <span className="size-9 rounded-xl bg-white border border-stone-200 flex items-center justify-center text-lg shrink-0" aria-hidden="true">
                          {model.icon}
                        </span>
                        <span className="flex-1 min-w-0 block">
                          <span className="flex items-center justify-between gap-1">
                            <span className="text-xs font-black text-stone-900 truncate">{model.name}</span>
                            <span className={`text-[9px] font-black uppercase px-1.5 rounded border shrink-0 ${model.badgeColor}`}>
                              {model.tag}
                            </span>
                          </span>
                          <span className="text-[11px] text-stone-500 mt-0.5 leading-tight block">
                            {model.description}
                          </span>
                        </span>
                        {isSelected && <Check size={16} className="text-amber-600 shrink-0 mt-1" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            aria-label={isProcessing ? 'Cancel extraction' : 'Close import modal'}
            onClick={isProcessing ? handleCancelExtraction : onClose}
            className="size-9 rounded-xl flex items-center justify-center text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* ── Modal Body ─────────────────────────────────────────────── */}
      <div className="flex-1 dmc-scroll-region p-4 sm:p-5 space-y-4">
        {/* 7-Stage AI Processing Stepper */}
        {(() => {
          const stages = [
            '1. Upload',
            '2. Extract',
            '3. Review',
            '4. Master Plan',
            '5. Validate',
            '6. Approve Fixes',
            '7. Final PDF',
          ];
          const activeStageIdx = isProcessing
            ? 1
            : parsedData
              ? 4
              : (files.length > 0 || rawText.trim().length > 0 ? 0 : 0);
          return (
            <nav aria-label="AI proposal workflow stages" className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {stages.map((label, sIdx) => {
                const isDoneStage = !isProcessing && parsedData && sIdx < 4;
                const isCurrent = sIdx === activeStageIdx;
                return (
                  <span
                    key={label}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-black whitespace-nowrap border ${
                      isCurrent
                        ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                        : isDoneStage
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-stone-100 text-stone-500 border-stone-200'
                    }`}
                  >
                    {label}
                  </span>
                );
              })}
            </nav>
          );
        })()}

        {errorMsg && (
          <div role="alert" className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-start gap-3">
            <AlertCircle size={18} className="text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1">
              <p className="text-xs font-bold text-rose-800">Extraction Error</p>
              <p className="text-xs text-rose-600 mt-0.5">{errorMsg}</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {lastInput && (
                <button
                  type="button"
                  onClick={() => executeExtraction(lastInput)}
                  className="text-xs font-bold text-rose-700 underline hover:text-rose-900 cursor-pointer"
                >
                  Try Again
                </button>
              )}
              <button
                type="button"
                onClick={handleBackToInput}
                className="text-xs font-semibold text-rose-500 hover:text-rose-800 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* ── Input Screen ─────────────────────────────────────────── */}
        {!parsedData && !isProcessing && (
          <div className="space-y-5">
            <div className="flex justify-center">
              <div role="tablist" aria-label="Import input method" className="inline-flex p-1 bg-stone-100 rounded-2xl border border-stone-200/80 shadow-inner">
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'pdf'}
                  onClick={() => setInputMode('pdf')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    inputMode === 'pdf' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  <UploadCloud size={15} className={inputMode === 'pdf' ? 'text-amber-500' : ''} aria-hidden="true" />
                  Upload File (PDF / Image / Word / Excel)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputMode === 'text'}
                  onClick={() => setInputMode('text')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    inputMode === 'text' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
                  }`}
                >
                  <MessageSquare size={15} className={inputMode === 'text' ? 'text-amber-500' : ''} aria-hidden="true" />
                  Paste WhatsApp / Email Text
                </button>
              </div>
            </div>

            <fieldset className="rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5">
              <legend className="text-[11px] font-black uppercase tracking-wider text-stone-700 px-2">
                Content Presentation Style
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-1">
                <label
                  htmlFor={`${safeUid}-style-polish`}
                  className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                    extractionStyle === 'polish'
                      ? 'bg-amber-50 border-amber-400 ring-1 ring-amber-300'
                      : 'bg-white border-stone-200 hover:border-stone-300'
                  }`}
                >
                  <input
                    id={`${safeUid}-style-polish`}
                    type="radio"
                    name={`${safeUid}-extraction-style`}
                    checked={extractionStyle === 'polish'}
                    onChange={() => setExtractionStyle('polish')}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span className="min-w-0">
                    <span className="text-xs font-black text-stone-900 block">
                      Polish for Customer Proposal (Recommended)
                    </span>
                    <span className="text-[11px] text-stone-500 leading-snug block mt-0.5">
                      Expands brief WhatsApp/DMC shorthand into warm, concrete sightseeing blocks while keeping hotels &amp; rates exact.
                    </span>
                  </span>
                </label>

                <label
                  htmlFor={`${safeUid}-style-exact`}
                  className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                    extractionStyle === 'exact'
                      ? 'bg-amber-50 border-amber-400 ring-1 ring-amber-300'
                      : 'bg-white border-stone-200 hover:border-stone-300'
                  }`}
                >
                  <input
                    id={`${safeUid}-style-exact`}
                    type="radio"
                    name={`${safeUid}-extraction-style`}
                    checked={extractionStyle === 'exact'}
                    onChange={() => setExtractionStyle('exact')}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span className="min-w-0">
                    <span className="text-xs font-black text-stone-900 block">
                      Exact DMC Text
                    </span>
                    <span className="text-[11px] text-stone-500 leading-snug block mt-0.5">
                      Keeps original supplier wording while still fixing broken wraps, clocks, titles, and city-hotel links.
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>

            {inputMode === 'pdf' && (
              <div className="space-y-4">
                <div
                  onDragEnter={handleDrag}
                  onDragLeave={handleDrag}
                  onDragOver={handleDrag}
                  onDrop={handleDrop}
                  className={`border-2 border-dashed rounded-3xl p-7 sm:p-9 text-center transition-all relative overflow-hidden ${
                    dragActive
                      ? 'border-amber-500 bg-amber-50/60 scale-[0.99]'
                      : 'border-stone-300 hover:border-amber-400 hover:bg-stone-50/70 bg-stone-50/30'
                  }`}
                >
                  <input
                    id={fileInputId}
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.xls,.csv,.txt"
                    onChange={handleFileInputChange}
                    className="visually-hidden"
                  />

                  <div className="size-16 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4 shadow-sm border border-amber-200">
                    <UploadCloud size={30} aria-hidden="true" />
                  </div>

                  <h2 className="text-base font-black text-stone-900 tracking-tight">
                    Drop supplier proposal files or paste screenshots (Ctrl+V)
                  </h2>
                  <p className="text-xs text-stone-500 mt-1.5 max-w-lg mx-auto leading-relaxed">
                    Upload one or multiple PDFs, WhatsApp screenshots (PNG/JPG/WebP), Word (.docx), or Excel/CSV rate sheets together.
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                    <label
                      htmlFor={fileInputId}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs shadow-sm cursor-pointer transition-colors"
                    >
                      <UploadCloud size={14} aria-hidden="true" /> {files.length > 0 ? 'Add More Files' : 'Choose File(s)'}
                    </label>
                    {files.length > 0 && (
                      <button
                        type="button"
                        onClick={() => executeExtraction(files)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-black text-white font-black text-xs shadow-sm cursor-pointer"
                      >
                        <Sparkles size={14} aria-hidden="true" /> Analyze {files.length} {files.length === 1 ? 'File' : 'Files'} with AI
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 mt-6">
                    {['Multi-File & Screenshot Merge', 'Ctrl+V Image Paste', '12-Page Vision OCR', 'Multi-Currency & Tax Sync'].map(pill => (
                      <span key={pill} className="inline-flex items-center gap-1.5 text-xs font-bold bg-white text-stone-700 px-3 py-1.5 rounded-xl border border-stone-200 shadow-sm">
                        <CheckCircle2 size={13} className="text-emerald-500" aria-hidden="true" /> {pill}
                      </span>
                    ))}
                  </div>
                </div>

                {files.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black uppercase tracking-wider text-stone-600">
                        Queued Files ({files.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setFiles([])}
                        className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                      >
                        Clear Queue
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {files.map((queuedFile, idx) => (
                        <div
                          key={`${queuedFile.name}-${idx}`}
                          className="inline-flex items-center gap-2 bg-white border border-stone-200 px-3 py-1.5 rounded-xl text-xs font-bold text-stone-800 shadow-sm"
                        >
                          <FileText size={13} className="text-amber-600 shrink-0" aria-hidden="true" />
                          <span className="max-w-[200px] truncate">{queuedFile.name}</span>
                          <span className="text-[10px] text-stone-400 font-normal">
                            {queuedFile.size > 1024 * 1024
                              ? `${(queuedFile.size / (1024 * 1024)).toFixed(1)} MB`
                              : `${Math.max(1, Math.round(queuedFile.size / 1024))} KB`}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${queuedFile.name}`}
                            onClick={() => setFiles(prev => prev.filter((_, i) => i !== idx))}
                            className="text-stone-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {inputMode === 'text' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label htmlFor={rawTextId} className="text-xs font-black text-stone-700 flex items-center gap-1.5">
                    <MessageSquare size={14} className="text-amber-500" aria-hidden="true" />
                    Paste DMC WhatsApp Quote or Supplier Proposal Email
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setRawText(SAMPLE_WHATSAPP_QUOTE);
                      toast.info('Sample Kashmir quotation loaded! Click "Analyze Text with AI".');
                    }}
                    className="text-xs font-bold text-amber-700 hover:text-amber-900 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200 hover:bg-amber-100 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <Copy size={12} aria-hidden="true" /> Load Sample Kashmir Quote
                  </button>
                </div>

                <div className="relative">
                  <textarea
                    id={rawTextId}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder="Paste your DMC WhatsApp quote or supplier proposal email here..."
                    rows={10}
                    className="w-full rounded-2xl border border-stone-300 p-4 text-xs text-stone-800 placeholder:text-stone-400 leading-relaxed font-mono bg-stone-50/30"
                  />
                  {rawText && (
                    <span className="absolute bottom-3 right-3 text-[10px] font-bold text-stone-500 bg-white/90 border border-stone-200 px-2 py-0.5 rounded-md">
                      {rawText.length} characters
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1 flex-wrap gap-3">
                  <p className="text-[11px] text-stone-500">
                    Extracts days, hotel tiers, vehicles, inclusions, foreign currencies, and Master matches.
                  </p>
                  <button
                    type="button"
                    onClick={handleTextSubmit}
                    disabled={!rawText.trim()}
                    className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-black text-xs shadow-md shadow-amber-500/20 transition-all cursor-pointer"
                  >
                    <Sparkles size={14} aria-hidden="true" /> Analyze Text with AI
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Honest Progress Indicator + Restored Shrawello Video ─── */}
        {isProcessing && (
          <div className="py-5 sm:py-6 flex flex-col items-center justify-center text-center space-y-4 max-w-lg mx-auto">
            {/* Shrawello Brand Intelligence Badge */}
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-gradient-to-r from-amber-500/10 via-amber-500/20 to-amber-500/10 border border-amber-500/30 text-amber-700 shadow-sm">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
              </span>
              <span className="text-[10px] font-black tracking-widest uppercase">
                Shrawello Neural Travel Intelligence
              </span>
            </div>

            {/* Restored Cinematic Video Container */}
            <div className="relative w-full aspect-video rounded-2xl overflow-hidden border border-amber-500/30 shadow-xl bg-stone-950">
              <video
                src="/shrawello_loading.mp4"
                autoPlay
                loop
                muted
                playsInline
                aria-hidden="true"
                className="w-full h-full object-cover"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-stone-950/75 via-transparent to-stone-950/20 pointer-events-none"
              />
              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-[11px] text-white/95 bg-stone-950/80 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/10 shadow-lg pointer-events-none">
                <div className="flex items-center gap-2 truncate">
                  <Sparkles size={13} className="text-amber-400 animate-spin motion-reduce:animate-none shrink-0" aria-hidden="true" />
                  <span className="font-semibold text-[11px] tracking-wide truncate">
                    {progressStatus || 'Processing document...'}
                  </span>
                </div>
                {typeof progressPercent === 'number' && (
                  <span className="text-[10px] font-mono text-amber-300 font-bold shrink-0 ml-2">
                    {progressPercent}%
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1.5 w-full max-w-md">
              <label htmlFor={progressId} className="text-sm font-black text-stone-900 block">
                Analyzing Proposal with {activeModelObj.name}
              </label>
              <progress
                id={progressId}
                max={100}
                value={progressPercent}
                className="dmc-progress"
              />
              <div className="flex items-center justify-between text-[11px] text-stone-500 font-semibold pt-1 gap-2">
                <span role="status" aria-live="polite" className="truncate">
                  {progressStatus || 'Processing document...'}
                  {elapsedSec >= 4 ? ` (${elapsedSec}s elapsed)` : ''}
                </span>
                {typeof progressPercent === 'number' && (
                  <span className="font-mono font-bold text-amber-700 shrink-0 ml-2">
                    {progressPercent}%
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── Editable Preview Stage ───────────────────────────────── */}
        {parsedData && !isProcessing && (
          <ProposalPreviewEditor
            parsedData={parsedData}
            onChangeParsedData={setParsedData}
            fxRates={fxRates}
            fxRateToInr={fxRateToInr}
            onChangeFxRateToInr={setFxRateToInr}
            distributeSupplierCost={distributeSupplierCost}
            onChangeDistributeSupplierCost={setDistributeSupplierCost}
            defaultMarkupPercent={defaultMarkupPercent}
            onChangeDefaultMarkupPercent={setDefaultMarkupPercent}
            selectedOptionIdx={selectedOptionIdx}
            onSelectOptionIdx={(idx) => {
              setSelectedOptionIdx(idx);
              if (idx !== null && parsedData.options?.[idx]?.currency) {
                setFxRateToInr(getInrRateForCurrency(parsedData.options[idx].currency, fxRates).rateToInr);
              }
            }}
            selectedSlabIdx={selectedSlabIdx}
            onSelectSlabIdx={setSelectedSlabIdx}
            masterLocations={masterLocations || []}
            masterHotels={masterHotels || []}
            masterActivities={masterActivities || []}
            masterTransports={masterTransports || []}
            onQuickAddLocation={handleQuickAddLocation}
            onQuickAddHotel={handleQuickAddHotel}
            onQuickAddTransport={handleQuickAddTransport}
            extractionStyle={extractionStyle}
            onRetryWithAi={lastInput ? (styleOverride) => {
              if (styleOverride) setExtractionStyle(styleOverride);
              executeExtraction(lastInput, selectedModel, styleOverride);
            } : undefined}
            onResetInput={handleBackToInput}
          />
        )}
      </div>

      {/* ── Modal Footer ───────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-stone-200 bg-stone-50 shrink-0">
        <button
          type="button"
          onClick={isProcessing ? handleCancelExtraction : onClose}
          className={`px-4 py-2.5 text-xs font-bold rounded-xl transition-colors cursor-pointer ${
            isProcessing
              ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
              : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/60'
          }`}
        >
          {isProcessing ? 'Cancel Analysis' : 'Cancel'}
        </button>

        {parsedData && !isProcessing && (
          <div className="flex flex-wrap items-center gap-3">
            {hasExistingDraft && (
              <fieldset className="flex items-center gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-stone-200 shadow-sm text-[11px] font-bold">
                <legend className="sr-only">Apply mode</legend>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name={`${safeUid}-apply-mode`}
                    checked={applyMode === 'replace'}
                    onChange={() => setApplyMode('replace')}
                    className="accent-amber-600"
                  />
                  <span>Replace All</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name={`${safeUid}-apply-mode`}
                    checked={applyMode === 'append'}
                    onChange={() => setApplyMode('append')}
                    className="accent-amber-600"
                  />
                  <span>Append to Draft</span>
                </label>
              </fieldset>
            )}

            <button
              type="button"
              onClick={handleApplyToItinerary}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs shadow-md shadow-amber-500/20 transition-all cursor-pointer"
            >
              Apply to Itinerary ({parsedData.daysPlan.length} Days) <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </NativeDialog>
  );
};
