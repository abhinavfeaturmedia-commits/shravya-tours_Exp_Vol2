import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Package } from '../../types';
import { COMPANY_WHATSAPP } from '../../src/lib/constants';
import {
  CATEGORY_FALLBACK_IMAGES,
  CircuitCategory,
  CircuitDestination,
  getCircuitLegEstimates,
  INDIA_CIRCUITS,
  matchLivePackageForCircuit,
  MONTH_LABELS,
} from '../../src/data/indiaCircuitsData';
import { formatPrice } from '../../utils/packageUtils';
import { formatPackageDisplayTitle } from './customerPortalTypes';
import { IndiaAtlasMap } from './explorer/IndiaAtlasMap';
import { CircuitCompareDialog } from './explorer/CircuitCompareDialog';

export type { CircuitDestination };

type DepartureHubFilter = 'All' | 'Mumbai' | 'Pune' | 'Delhi';
type MoodFilter = 'all' | CircuitCategory;
type TravelerPreset = 'solo' | 'couple' | 'family';
type StayTier = 'comfort' | 'boutique' | 'luxury';

const LOCAL_SHORTLIST_KEY = 'shrawello_circuit_shortlist_v1';

const MOOD_FILTERS: Array<{ key: MoodFilter; label: string; icon: string }> = [
  { key: 'all', label: 'All Circuits', icon: 'travel_explore' },
  { key: 'spiritual', label: 'Spiritual Trails', icon: 'temple_hindu' },
  { key: 'himalayas', label: 'Himalayan Escapes', icon: 'landscape' },
  { key: 'coastal', label: 'Beach & Backwaters', icon: 'waves' },
  { key: 'royal', label: 'Royal Heritage', icon: 'castle' },
  { key: 'weekend', label: 'Weekend Road Trips', icon: 'directions_car' },
];

const TRAVELER_PRESETS: Array<{ key: TravelerPreset; label: string; multiplier: number; note: string }> = [
  { key: 'solo', label: 'Solo (1A)', multiplier: 1.2, note: '1 Adult (single room)' },
  { key: 'couple', label: 'Couple (2A)', multiplier: 2, note: '2 Adults sharing' },
  { key: 'family', label: 'Family (2A+2C)', multiplier: 3.1, note: '2 Adults + 2 Kids' },
];

const STAY_TIERS: Array<{ key: StayTier; label: string; multiplier: number }> = [
  { key: 'comfort', label: '3★ Comfort', multiplier: 1 },
  { key: 'boutique', label: '4★ Boutique', multiplier: 1.25 },
  { key: 'luxury', label: '5★ Luxury', multiplier: 1.58 },
];

const loadLocalShortlist = (): string[] => {
  try {
    const raw = localStorage.getItem(LOCAL_SHORTLIST_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export interface InteractiveIndiaExplorerProps {
  packages?: Package[];
  onOpenConcierge?: () => void;
  onRequestQuote?: (destination: string, packageId?: string) => void;
  wishlistedIds?: string[];
  onToggleWishlist?: (packageId: string) => void;
}

export const InteractiveIndiaExplorer: React.FC<InteractiveIndiaExplorerProps> = ({
  packages = [],
  onOpenConcierge,
  onRequestQuote,
  wishlistedIds = [],
  onToggleWishlist,
}) => {
  const [selectedMood, setSelectedMood] = useState<MoodFilter>('all');
  const [selectedDeparture, setSelectedDeparture] = useState<DepartureHubFilter>('All');
  const [activeDestinationId, setActiveDestinationId] = useState<string>('varanasi-ayodhya');

  // Interactive Planner Controls (Budget Estimator, Day Preview, Compare, Local Shortlist)
  const [travelerPreset, setTravelerPreset] = useState<TravelerPreset>('couple');
  const [stayTier, setStayTier] = useState<StayTier>('boutique');
  const [showDayPreview, setShowDayPreview] = useState<boolean>(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompareModal, setShowCompareModal] = useState<boolean>(false);
  const [localShortlistIds, setLocalShortlistIds] = useState<string[]>(loadLocalShortlist);

  // Pre-match every circuit with live active packages from DataContext
  const matchedPackagesByCircuit = useMemo(() => {
    const map = new Map<string, Package | null>();
    for (const circuit of INDIA_CIRCUITS) {
      map.set(circuit.id, matchLivePackageForCircuit(circuit, packages));
    }
    return map;
  }, [packages]);

  // Mood counts reflecting the chosen departure hub
  const moodCounts = useMemo(() => {
    const counts: Record<MoodFilter, number> = {
      all: 0,
      spiritual: 0,
      himalayas: 0,
      coastal: 0,
      royal: 0,
      weekend: 0,
    };
    for (const c of INDIA_CIRCUITS) {
      if (selectedDeparture === 'All' || c.departureHubs.includes(selectedDeparture)) {
        counts.all += 1;
        counts[c.category] += 1;
      }
    }
    return counts;
  }, [selectedDeparture]);

  // Filter destinations based on mood and departure hub
  const filteredDestinations = useMemo(() => {
    return INDIA_CIRCUITS.filter((d) => {
      const matchesMood = selectedMood === 'all' || d.category === selectedMood;
      const matchesDept = selectedDeparture === 'All' || d.departureHubs.includes(selectedDeparture);
      return matchesMood && matchesDept;
    });
  }, [selectedMood, selectedDeparture]);

  const filteredIdSet = useMemo(
    () => new Set(filteredDestinations.map((d) => d.id)),
    [filteredDestinations]
  );

  // Active circuit strictly mirrors filtered results (returns null when filter combo has 0 hits)
  const activeDest = useMemo(() => {
    if (filteredDestinations.length === 0) return null;
    return filteredDestinations.find((d) => d.id === activeDestinationId) || filteredDestinations[0];
  }, [activeDestinationId, filteredDestinations]);

  // Display resolvers merging live DB packages safely (never displaying ₹0)
  const getDisplayPrice = (circuit: CircuitDestination): number => {
    const live = matchedPackagesByCircuit.get(circuit.id);
    if (live && Number(live.price) > 0) return Math.round(Number(live.price));
    return circuit.price;
  };

  const getDisplayDuration = (circuit: CircuitDestination): string => {
    const live = matchedPackagesByCircuit.get(circuit.id);
    if (live && Number(live.days) >= 2) {
      return `${live.days} Days / ${live.days - 1} Nights`;
    }
    return circuit.duration;
  };

  const getDisplayImage = (circuit: CircuitDestination): string => {
    const live = matchedPackagesByCircuit.get(circuit.id);
    if (live?.image && /^https?:\/\/|^\//i.test(live.image)) {
      return live.image;
    }
    return circuit.image;
  };

  const getMatchedPackageId = (circuit: CircuitDestination): string | undefined => {
    const live = matchedPackagesByCircuit.get(circuit.id);
    return live?.id || circuit.packageId;
  };

  // Active spotlight resolved metadata
  const activeLivePkg = activeDest ? matchedPackagesByCircuit.get(activeDest.id) || null : null;
  const activePrice = activeDest ? getDisplayPrice(activeDest) : 0;
  const activeDuration = activeDest ? getDisplayDuration(activeDest) : '';
  const activeImage = activeDest ? getDisplayImage(activeDest) : '';
  const activePackageId = activeDest ? getMatchedPackageId(activeDest) : undefined;
  const activeLegs = useMemo(
    () => (activeDest ? getCircuitLegEstimates(activeDest) : []),
    [activeDest]
  );
  const totalRouteKm = useMemo(
    () => activeLegs.reduce((sum, l) => sum + l.distanceKm, 0),
    [activeLegs]
  );

  // Quick Budget Estimator math
  const travelerInfo = TRAVELER_PRESETS.find((t) => t.key === travelerPreset) || TRAVELER_PRESETS[1];
  const stayInfo = STAY_TIERS.find((s) => s.key === stayTier) || STAY_TIERS[1];
  const isGroupPriced = activeLivePkg?.pricingMode === 'group';
  const estimatedTotalBudget = useMemo(() => {
    if (!activeDest) return 0;
    if (isGroupPriced) {
      const groupScale = travelerPreset === 'family' ? 1.25 : travelerPreset === 'solo' ? 0.72 : 1;
      return Math.round((activePrice * groupScale * stayInfo.multiplier) / 100) * 100;
    }
    return Math.round((activePrice * travelerInfo.multiplier * stayInfo.multiplier) / 100) * 100;
  }, [activeDest, activePrice, isGroupPriced, travelerPreset, travelerInfo.multiplier, stayInfo.multiplier]);

  // Day-by-Day preview items (prefers live package itinerary if present)
  const previewDays = useMemo(() => {
    if (!activeDest) return [];
    if (activeLivePkg?.itinerary && activeLivePkg.itinerary.length > 0) {
      return activeLivePkg.itinerary.slice(0, 6).map((item, idx) => ({
        day: item.day || idx + 1,
        title: item.title || `Day ${idx + 1}`,
        summary: item.desc || '',
      }));
    }
    return activeDest.sampleDays;
  }, [activeDest, activeLivePkg]);

  const isSavedInWishlist = activeDest
    ? activePackageId
      ? wishlistedIds.includes(activePackageId)
      : localShortlistIds.includes(activeDest.id)
    : false;

  const handleToggleCircuitSave = () => {
    if (!activeDest) return;
    if (activePackageId && onToggleWishlist) {
      onToggleWishlist(activePackageId);
      return;
    }
    setLocalShortlistIds((prev) => {
      const exists = prev.includes(activeDest.id);
      const next = exists ? prev.filter((id) => id !== activeDest.id) : [...prev, activeDest.id];
      try {
        localStorage.setItem(LOCAL_SHORTLIST_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      toast.success(
        exists
          ? `${activeDest.shortLabel} removed from circuit shortlist.`
          : `${activeDest.shortLabel} shortlisted! Tap Customize anytime for a tailored quote.`
      );
      return next;
    });
  };

  const handleToggleCompare = (circuitId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(circuitId)) {
        return prev.filter((id) => id !== circuitId);
      }
      if (prev.length >= 2) {
        return [prev[1], circuitId];
      }
      const next = [...prev, circuitId];
      if (next.length === 2) {
        toast.success('2 circuits ready — click "Compare Now" to view side-by-side!');
      }
      return next;
    });
  };

  const getWhatsAppLink = (dest: CircuitDestination, estimatedTotal?: number) => {
    const deptText = selectedDeparture !== 'All' ? ` from ${selectedDeparture}` : '';
    const budgetText = estimatedTotal
      ? ` for ${travelerInfo.label} (${stayInfo.label}, est. ${formatPrice(estimatedTotal)})`
      : ` (approx ${formatPrice(getDisplayPrice(dest))}/person)`;
    const text = `Hi Shrawello Concierge! I am interested in the ${dest.name}${deptText} (${getDisplayDuration(dest)})${budgetText} shown on my customer portal. Please share available dates and a customized quote!`;
    return `https://wa.me/${COMPANY_WHATSAPP}?text=${encodeURIComponent(text)}`;
  };

  const compareCircuits = useMemo(
    () =>
      compareIds
        .map((id) => INDIA_CIRCUITS.find((c) => c.id === id))
        .filter((c): c is CircuitDestination => Boolean(c)),
    [compareIds]
  );

  return (
    <section
      aria-labelledby="india-circuits-heading"
      className="bg-white rounded-3xl border border-[#EDE8DF] p-5 sm:p-8 shadow-xs space-y-6 sm:space-y-7 animate-in fade-in duration-300"
    >
      {/* Screen-reader polite announcement when active circuit changes */}
      <div className="visually-hidden" aria-live="polite">
        {activeDest ? `Selected ${activeDest.name}, ${activeDuration}` : 'No matching circuits for selected filters'}
      </div>

      {/* ── Section Header ── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#EDE8DF]">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#C9732A] bg-[#C9732A]/10 px-3 py-0.5 rounded-full inline-flex items-center gap-1">
              <span className="material-symbols-outlined text-[13px]" aria-hidden="true">travel_explore</span>
              Interactive Circuit Explorer
            </span>
            <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full hidden sm:inline-flex items-center gap-1">
              <span className="material-symbols-outlined text-[12px]" aria-hidden="true">verified</span>
              {INDIA_CIRCUITS.length} Curated India Circuits
            </span>
          </div>
          <h2 id="india-circuits-heading" className="text-xl sm:text-2xl font-display font-black text-slate-900 tracking-tight">
            Explore India&apos;s Premier Holiday Circuits
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-xl leading-relaxed">
            Tap any pin or state on the Survey of India atlas to trace multi-city routes, real driving distances, seasonality, and instant budget estimates.
          </p>
        </div>

        {/* Departure City Selector */}
        <div
          className="flex items-center gap-1.5 bg-[#F9F7F2] p-1.5 rounded-2xl border border-[#EDE8DF] self-start lg:self-auto"
          role="group"
          aria-label="Filter circuits by departure city"
        >
          <span className="text-[10px] font-bold uppercase text-slate-400 pl-2 pr-1">Departing:</span>
          {(['All', 'Mumbai', 'Pune', 'Delhi'] as DepartureHubFilter[]).map((city) => {
            const active = selectedDeparture === city;
            return (
              <button
                key={city}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedDeparture(city)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs border border-[#E2D9CC]'
                    : 'text-slate-500 hover:text-slate-800 border border-transparent'
                }`}
              >
                {city}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Mood & Theme Filter Strip + Compare Pill ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          className="circuit-filter-scroller gap-2 pb-1 no-scrollbar"
          role="group"
          aria-label="Filter circuits by travel theme"
        >
          {MOOD_FILTERS.map((pill) => {
            const count = moodCounts[pill.key];
            const isActive = selectedMood === pill.key;
            const isZero = count === 0;
            return (
              <button
                key={pill.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setSelectedMood(pill.key);
                  const firstMatch = INDIA_CIRCUITS.find(
                    (d) =>
                      (pill.key === 'all' || d.category === pill.key) &&
                      (selectedDeparture === 'All' || d.departureHubs.includes(selectedDeparture))
                  );
                  if (firstMatch) setActiveDestinationId(firstMatch.id);
                }}
                className={`px-3.5 py-2 rounded-full text-xs font-bold transition-all whitespace-nowrap inline-flex items-center gap-1.5 border ${
                  isActive
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : isZero
                    ? 'bg-slate-50 text-slate-400 border-slate-200 hover:bg-slate-100'
                    : 'bg-[#F9F7F2] text-slate-700 hover:bg-[#EDE8DF] border-[#EDE8DF]'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  {pill.icon}
                </span>
                <span>{pill.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : isZero
                      ? 'bg-slate-200/70 text-slate-400'
                      : 'bg-white text-slate-600 border border-[#E2D9CC]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Side-by-Side Compare Tray Trigger */}
        {compareIds.length > 0 && (
          <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto bg-[#FDF3E7] border border-[#E8CAA4] rounded-full pl-3 pr-1.5 py-1">
            <span className="text-[11px] font-bold text-[#9A4E15]">
              Compare ({compareIds.length}/2)
            </span>
            <button
              type="button"
              disabled={compareIds.length < 2}
              onClick={() => setShowCompareModal(true)}
              className="px-2.5 py-1 rounded-full bg-[#C9732A] hover:bg-[#A85E1E] disabled:bg-slate-300 text-white text-[10px] font-black transition-colors"
            >
              {compareIds.length < 2 ? 'Pick 1 more' : 'Compare Now'}
            </button>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              aria-label="Clear circuit comparison list"
              className="size-6 rounded-full hover:bg-[#F5E1C8] text-[#9A4E15] flex items-center justify-center"
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">close</span>
            </button>
          </div>
        )}
      </div>

      {/* ── Main Dual-View: Upgraded India Map + Spotlight Card ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* LEFT: Upgraded Survey of India Vector Atlas */}
        <div className="lg:col-span-6">
          <IndiaAtlasMap
            circuits={INDIA_CIRCUITS}
            filteredIds={filteredIdSet}
            activeCircuit={activeDest}
            selectedDeparture={selectedDeparture}
            onSelectCircuit={(id) => {
              setActiveDestinationId(id);
              setShowDayPreview(false);
            }}
            getDisplayPrice={getDisplayPrice}
            getDisplayDuration={getDisplayDuration}
          />
        </div>

        {/* RIGHT: Circuit Spotlight Card or Friendly Empty State */}
        <div className="lg:col-span-6 circuit-explorer-spotlight">
          {!activeDest ? (
            <div className="bg-[#FDFBF7] rounded-3xl border border-[#EDE8DF] p-8 sm:p-10 text-center space-y-4 min-h-[420px] flex flex-col items-center justify-center">
              <div className="size-14 rounded-2xl bg-[#FDF3E7] text-[#C9732A] border border-[#ECCBA8] flex items-center justify-center">
                <span className="material-symbols-outlined text-3xl" aria-hidden="true">explore_off</span>
              </div>
              <div className="space-y-1.5 max-w-sm">
                <h3 className="text-lg font-display font-bold text-slate-900">
                  No {MOOD_FILTERS.find((m) => m.key === selectedMood)?.label || 'circuits'} departing from {selectedDeparture}
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Our curated trips in this theme currently originate from other hubs, or we can plan a custom departure for you.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedDeparture('All')}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                >
                  Show All Departures
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDeparture('All');
                    setSelectedMood('all');
                  }}
                  className="px-4 py-2.5 rounded-xl bg-white hover:bg-[#F4EEE4] border border-[#EDE8DF] text-slate-700 text-xs font-bold transition-colors"
                >
                  Reset All Filters
                </button>
              </div>
            </div>
          ) : (
            <article className="bg-[#FDFBF7] rounded-3xl border border-[#EDE8DF] overflow-hidden shadow-xs flex flex-col justify-between">
              {/* Media Region: Cover Photo & Top Badges */}
              <div className="h-52 relative overflow-hidden bg-slate-900 group">
                <img
                  src={activeImage}
                  alt={activeDest.name}
                  onError={(e) => {
                    const el = e.currentTarget;
                    const fallback = CATEGORY_FALLBACK_IMAGES[activeDest.category];
                    if (el.src !== activeDest.image && activeImage !== activeDest.image) {
                      el.src = activeDest.image;
                    } else if (el.src !== fallback) {
                      el.src = fallback;
                    }
                  }}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />

                {/* Top Badges */}
                <div className="absolute top-3.5 left-4 right-4 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="bg-[#C9732A] text-white text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full shadow-sm">
                      {activeDest.categoryLabel}
                    </span>
                    {activeLivePkg && (
                      <span className="bg-emerald-600/95 backdrop-blur-sm text-white text-[9.5px] font-bold px-2.5 py-1 rounded-full shadow-sm inline-flex items-center gap-1">
                        <span className="material-symbols-outlined text-[12px]" aria-hidden="true">bolt</span>
                        Live Rate
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleCompare(activeDest.id)}
                      aria-pressed={compareIds.includes(activeDest.id)}
                      className={`h-8 px-2.5 rounded-full backdrop-blur-sm text-[10px] font-bold flex items-center gap-1 shadow-sm transition-colors ${
                        compareIds.includes(activeDest.id)
                          ? 'bg-slate-900 text-white border border-[#C9732A]'
                          : 'bg-white/95 text-slate-800 hover:bg-white'
                      }`}
                      title="Compare two circuits side-by-side"
                    >
                      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">compare_arrows</span>
                      <span>{compareIds.includes(activeDest.id) ? 'Comparing' : 'Compare'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleCircuitSave}
                      aria-pressed={isSavedInWishlist}
                      aria-label={isSavedInWishlist ? `Remove ${activeDest.name} from wishlist` : `Save ${activeDest.name} to wishlist`}
                      className="size-8 rounded-full bg-white/95 backdrop-blur-sm flex items-center justify-center shadow-sm text-rose-500 hover:scale-105 transition-transform"
                      title={isSavedInWishlist ? 'Saved in Shortlist' : 'Save to Shortlist'}
                    >
                      <span
                        className="material-symbols-outlined text-[18px]"
                        style={{ fontVariationSettings: isSavedInWishlist ? "'FILL' 1" : "'FILL' 0" }}
                        aria-hidden="true"
                      >
                        favorite
                      </span>
                    </button>

                    <span className="bg-white/95 backdrop-blur-sm text-slate-800 text-[10px] font-bold px-3 py-1 rounded-full shadow-sm">
                      {activeDuration}
                    </span>
                  </div>
                </div>

                {/* Title & Tagline Overlay */}
                <hgroup className="absolute bottom-3.5 left-4 right-4">
                  <h3 className="text-xl sm:text-2xl font-display font-black text-white drop-shadow-md leading-tight">
                    {activeLivePkg ? formatPackageDisplayTitle(activeLivePkg.title) : activeDest.name}
                  </h3>
                  <p className="text-xs text-white/85 font-medium mt-0.5">{activeDest.tagline}</p>
                </hgroup>
              </div>

              {/* Card Body */}
              <div className="p-5 sm:p-6 space-y-5">
                {/* Starting Price + 12-Month Seasonality Strip */}
                <div className="p-3.5 bg-white rounded-2xl border border-[#EDE8DF] space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Starting From
                      </span>
                      <div className="flex items-baseline gap-1">
                        <span className="text-xl font-black text-[#2D6A4F]">{formatPrice(activePrice)}</span>
                        <span className="text-[10px] text-slate-500 font-medium">
                          {isGroupPriced ? '/ trip' : '/ person'}
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Best Season
                      </span>
                      <span className="text-xs font-bold text-slate-800">
                        {activeDest.bestSeason.split('(')[0].trim()}
                      </span>
                    </div>
                  </div>

                  {/* 12-Month Visual Seasonality Indicator (accessible shapes + legend, not color alone) */}
                  <div className="pt-2 border-t border-[#F2ECE2]">
                    <div className="flex items-center justify-between text-[9.5px] text-slate-500 mb-1.5">
                      <span className="font-bold uppercase tracking-wider text-slate-400">Monthly Travel Window</span>
                      <span>★ Peak • ● Pleasant • – Off-Peak</span>
                    </div>
                    <div className="grid grid-cols-12 gap-1" aria-label={`Monthly travel seasonality for ${activeDest.name}`}>
                      {activeDest.bestMonths.map((quality, idx) => (
                        <div
                          key={idx}
                          title={`${MONTH_LABELS[idx]}: ${quality === 'peak' ? 'Peak Season' : quality === 'pleasant' ? 'Pleasant Weather' : 'Off-Peak / Monsoon'}`}
                          className={`text-center py-1 rounded-md text-[9px] font-bold border ${
                            quality === 'peak'
                              ? 'bg-emerald-600 text-white border-emerald-700'
                              : quality === 'pleasant'
                              ? 'bg-amber-50 text-amber-900 border-amber-300'
                              : 'bg-slate-100 text-slate-400 border-slate-200'
                          }`}
                        >
                          <span className="block leading-none">{MONTH_LABELS[idx]}</span>
                          <span className="block text-[7px] leading-none mt-0.5" aria-hidden="true">
                            {quality === 'peak' ? '★' : quality === 'pleasant' ? '●' : '–'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Quick Family & Stay Tier Budget Estimator */}
                <div className="p-3.5 bg-white rounded-2xl border border-[#EDE8DF] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[15px] text-[#C9732A]" aria-hidden="true">calculate</span>
                      Quick Trip Budget Estimator
                    </h4>
                    <div className="text-right">
                      <span className="text-xs font-black text-slate-900">{formatPrice(estimatedTotalBudget)}</span>
                      <span className="text-[10px] text-slate-500 ml-1">est. total</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="flex gap-1 bg-[#F9F7F2] p-1 rounded-xl border border-[#EDE8DF]" role="group" aria-label="Select traveler group">
                      {TRAVELER_PRESETS.map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          aria-pressed={travelerPreset === t.key}
                          onClick={() => setTravelerPreset(t.key)}
                          className={`flex-1 py-1 px-1.5 rounded-lg text-[10px] font-bold transition-all ${
                            travelerPreset === t.key
                              ? 'bg-white text-slate-900 shadow-2xs border border-[#E2D9CC]'
                              : 'text-slate-500 hover:text-slate-800 border border-transparent'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex gap-1 bg-[#F9F7F2] p-1 rounded-xl border border-[#EDE8DF]" role="group" aria-label="Select stay tier">
                      {STAY_TIERS.map((tier) => (
                        <button
                          key={tier.key}
                          type="button"
                          aria-pressed={stayTier === tier.key}
                          onClick={() => setStayTier(tier.key)}
                          className={`flex-1 py-1 px-1.5 rounded-lg text-[10px] font-bold transition-all ${
                            stayTier === tier.key
                              ? 'bg-white text-slate-900 shadow-2xs border border-[#E2D9CC]'
                              : 'text-slate-500 hover:text-slate-800 border border-transparent'
                          }`}
                        >
                          {tier.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Curated Travel Route with Verified Transit Distances */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[15px] text-[#C9732A]" aria-hidden="true">route</span>
                      Curated Travel Route
                    </h4>
                    {totalRouteKm > 0 && (
                      <span className="text-[10px] font-bold text-[#2D6A4F] bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                        ~{totalRouteKm} km circuit
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeDest.routeStops.map((stop, idx) => {
                      const leg = activeLegs[idx];
                      return (
                        <React.Fragment key={`${activeDest.id}-stop-pill-${idx}`}>
                          <span className="px-2.5 py-1 bg-white text-slate-800 text-xs font-bold rounded-lg border border-[#EDE8DF] shadow-2xs inline-flex items-center gap-1.5">
                            <span className="size-4 rounded-full bg-[#C9732A]/15 text-[#9A4E15] text-[10px] font-black flex items-center justify-center">
                              {idx + 1}
                            </span>
                            <span>{stop.shortName}</span>
                          </span>
                          {leg && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-500 bg-[#F4EFEA] px-2 py-0.5 rounded-md"
                              title={`Estimated ${leg.mode} leg: ${leg.from} to ${leg.to}`}
                            >
                              <span className="material-symbols-outlined text-[12px] text-[#C9732A]" aria-hidden="true">
                                {leg.mode === 'ferry' ? 'directions_boat' : 'arrow_forward'}
                              </span>
                              <span>{leg.durationLabel}</span>
                            </span>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>

                {/* Key Inclusions & Highlights */}
                <div>
                  <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2">
                    Trip Inclusions &amp; Experiences
                  </h4>
                  <ul className="space-y-1.5 text-xs text-slate-600">
                    {activeDest.highlights.map((h, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="material-symbols-outlined text-[16px] text-emerald-600 shrink-0 mt-0.5" aria-hidden="true">
                          check_circle
                        </span>
                        <span className="leading-snug">{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Expandable Day-by-Day Preview */}
                {previewDays.length > 0 && (
                  <div className="border-t border-[#EDE8DF] pt-3">
                    <button
                      type="button"
                      aria-expanded={showDayPreview}
                      onClick={() => setShowDayPreview((prev) => !prev)}
                      className="w-full flex items-center justify-between text-left py-1 text-xs font-bold text-slate-800 hover:text-[#C9732A] transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[16px] text-[#C9732A]" aria-hidden="true">
                          calendar_month
                        </span>
                        <span>Day-by-Day Sample Itinerary ({previewDays.length} Days)</span>
                      </span>
                      <span className="material-symbols-outlined text-[18px] text-slate-400" aria-hidden="true">
                        {showDayPreview ? 'expand_less' : 'expand_more'}
                      </span>
                    </button>

                    {showDayPreview && (
                      <ol className="mt-2.5 space-y-2 border-l-2 border-[#E8D5BC] ml-2 pl-3.5">
                        {previewDays.map((d) => (
                          <li key={d.day} className="text-xs">
                            <p className="font-bold text-slate-900">
                              <span className="text-[#C9732A] mr-1.5">Day {d.day}:</span>
                              {d.title}
                            </p>
                            {d.summary && (
                              <p className="text-[11px] text-slate-500 mt-0.5 leading-snug line-clamp-2">
                                {d.summary}
                              </p>
                            )}
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}

                {/* Conversion Actions Footer */}
                <footer className="pt-3 border-t border-[#EDE8DF] flex flex-col sm:flex-row gap-2.5">
                  <a
                    href={getWhatsAppLink(activeDest, estimatedTotalBudget)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all flex items-center justify-center gap-2"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">chat</span>
                    <span>Inquire on WhatsApp</span>
                  </a>

                  <Link
                    to={
                      activePackageId
                        ? `/packages/${activePackageId}`
                        : `/packages?search=${encodeURIComponent(activeDest.packageKeywords[0])}`
                    }
                    className="py-3 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all text-center flex items-center justify-center gap-1.5"
                  >
                    <span>View Itinerary</span>
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">arrow_forward</span>
                  </Link>

                  <button
                    type="button"
                    onClick={() =>
                      onRequestQuote
                        ? onRequestQuote(activeDest.name, activePackageId)
                        : onOpenConcierge?.()
                    }
                    className="py-3 px-4 bg-white hover:bg-slate-50 text-slate-700 border border-[#EDE8DF] rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5"
                    title="Request Custom Quote"
                  >
                    <span className="material-symbols-outlined text-[17px]" aria-hidden="true">tune</span>
                    <span>Customize</span>
                  </button>
                </footer>
              </div>
            </article>
          )}
        </div>
      </div>

      {/* ── Mobile Horizontal Swipeable Carousel (small screens) ── */}
      {filteredDestinations.length > 0 && (
        <div className="lg:hidden space-y-3 pt-2">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
            Swipe Regional Circuits ({filteredDestinations.length})
          </h3>
          <div className="flex gap-3.5 overflow-x-auto pb-3 no-scrollbar snap-x snap-proximity">
            {filteredDestinations.map((dest) => {
              const price = getDisplayPrice(dest);
              const duration = getDisplayDuration(dest);
              const img = getDisplayImage(dest);
              const isSelected = activeDest?.id === dest.id;
              return (
                <div
                  key={dest.id}
                  className={`min-w-[245px] max-w-[245px] snap-start bg-[#FDFBF7] rounded-2xl border p-3 space-y-2.5 transition-all ${
                    isSelected
                      ? 'border-[#C9732A] shadow-md ring-2 ring-[#C9732A]/20'
                      : 'border-[#EDE8DF]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveDestinationId(dest.id)}
                    className="w-full text-left space-y-2"
                  >
                    <div className="h-28 rounded-xl overflow-hidden relative bg-slate-200">
                      <img
                        src={img}
                        alt={dest.name}
                        onError={(e) => {
                          const el = e.currentTarget;
                          const fallback = CATEGORY_FALLBACK_IMAGES[dest.category];
                          if (el.src !== fallback) el.src = fallback;
                        }}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-2 left-2 bg-slate-900/75 text-white text-[9px] font-bold px-2 py-0.5 rounded">
                        {duration}
                      </span>
                    </div>
                    <div>
                      <h4 className="font-bold text-xs text-slate-900 line-clamp-1">{dest.name}</h4>
                      <span className="text-[11px] text-[#2D6A4F] font-black">
                        {formatPrice(price)} <span className="font-normal text-slate-500">/ person</span>
                      </span>
                    </div>
                  </button>
                  <a
                    href={getWhatsAppLink(dest)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[14px]" aria-hidden="true">chat</span>
                    WhatsApp Deal
                  </a>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Side-by-Side Comparison Native <dialog> ── */}
      <CircuitCompareDialog
        open={showCompareModal}
        onClose={() => setShowCompareModal(false)}
        circuits={compareCircuits}
        getDisplayPrice={getDisplayPrice}
        getDisplayDuration={getDisplayDuration}
        getDisplayImage={getDisplayImage}
        getMatchedPackageId={getMatchedPackageId}
        onRemoveCircuit={(id) => {
          setCompareIds((prev) => {
            const next = prev.filter((x) => x !== id);
            if (next.length < 2) setShowCompareModal(false);
            return next;
          });
        }}
        onRequestQuote={(destName, pkgId) => {
          if (onRequestQuote) onRequestQuote(destName, pkgId);
          else onOpenConcierge?.();
        }}
      />
    </section>
  );
};
