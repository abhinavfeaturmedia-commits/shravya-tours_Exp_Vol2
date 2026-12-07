import React from 'react';
import { Link } from 'react-router-dom';
import { PortalDialog } from '../PortalDialog';
import { CircuitDestination, getCircuitLegEstimates, MONTH_LABELS } from '../../../src/data/indiaCircuitsData';
import { formatPrice } from '../../../utils/packageUtils';
import { COMPANY_WHATSAPP } from '../../../src/lib/constants';

export interface CircuitCompareDialogProps {
  open: boolean;
  onClose: () => void;
  circuits: CircuitDestination[];
  getDisplayPrice: (circuit: CircuitDestination) => number;
  getDisplayDuration: (circuit: CircuitDestination) => string;
  getDisplayImage: (circuit: CircuitDestination) => string;
  getMatchedPackageId: (circuit: CircuitDestination) => string | undefined;
  onRemoveCircuit: (id: string) => void;
  onRequestQuote: (destination: string, packageId?: string) => void;
}

export const CircuitCompareDialog: React.FC<CircuitCompareDialogProps> = ({
  open,
  onClose,
  circuits,
  getDisplayPrice,
  getDisplayDuration,
  getDisplayImage,
  getMatchedPackageId,
  onRemoveCircuit,
  onRequestQuote,
}) => {
  return (
    <PortalDialog
      open={open}
      onClose={onClose}
      title="Compare India Holiday Circuits"
      maxWidthClass="max-w-4xl"
    >
      <div className="p-5 sm:p-6 space-y-5">
        {circuits.length < 2 ? (
          <div className="rounded-2xl border border-[#EDE8DF] bg-[#FDFBF7] p-6 text-center space-y-2">
            <span className="material-symbols-outlined text-3xl text-[#C9732A]" aria-hidden="true">
              compare_arrows
            </span>
            <p className="text-sm font-bold text-slate-900">Select 2 circuits to compare side-by-side</p>
            <p className="text-xs text-slate-500">
              Use the Compare button on any spotlight card while exploring pins on the India map.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {circuits.slice(0, 2).map((circuit) => {
              const price = getDisplayPrice(circuit);
              const duration = getDisplayDuration(circuit);
              const image = getDisplayImage(circuit);
              const pkgId = getMatchedPackageId(circuit);
              const legs = getCircuitLegEstimates(circuit);
              const totalKm = legs.reduce((acc, l) => acc + l.distanceKm, 0);
              const waText = `Hi Shrawello Concierge! I compared circuits on my portal and would like details for ${circuit.name} (${duration}, starting ${formatPrice(price)}/person).`;
              const waHref = `https://wa.me/${COMPANY_WHATSAPP}?text=${encodeURIComponent(waText)}`;

              return (
                <article
                  key={circuit.id}
                  className="rounded-2xl border border-[#EDE8DF] bg-[#FDFBF7] overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="relative h-40 bg-slate-900">
                      <img src={image} alt={circuit.name} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" />
                      <button
                        type="button"
                        onClick={() => onRemoveCircuit(circuit.id)}
                        aria-label={`Remove ${circuit.name} from comparison`}
                        className="absolute top-3 right-3 size-7 rounded-full bg-white/90 hover:bg-white text-slate-700 flex items-center justify-center shadow-sm"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">close</span>
                      </button>
                      <div className="absolute bottom-3 left-3.5 right-3.5">
                        <span className="inline-block text-[9px] font-black uppercase tracking-wider bg-[#C9732A] text-white px-2.5 py-0.5 rounded-full mb-1">
                          {circuit.categoryLabel}
                        </span>
                        <h3 className="text-base font-display font-bold text-white leading-tight">
                          {circuit.name}
                        </h3>
                      </div>
                    </div>

                    <div className="p-4 space-y-4">
                      {/* Core Stats */}
                      <dl className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-white border border-[#EDE8DF]">
                        <div>
                          <dt className="text-[9px] font-bold uppercase text-slate-400">Starting</dt>
                          <dd className="text-sm font-black text-[#2D6A4F]">{formatPrice(price)}</dd>
                        </div>
                        <div>
                          <dt className="text-[9px] font-bold uppercase text-slate-400">Duration</dt>
                          <dd className="text-xs font-bold text-slate-800 mt-0.5">{duration}</dd>
                        </div>
                        <div>
                          <dt className="text-[9px] font-bold uppercase text-slate-400">Circuit Travel</dt>
                          <dd className="text-xs font-bold text-slate-800 mt-0.5">
                            {totalKm > 0 ? `~${totalKm} km` : `${circuit.routeStops.length} Stops`}
                          </dd>
                        </div>
                      </dl>

                      {/* Departure Hubs */}
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                          Recommended Departure Hubs
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {circuit.departureHubs.map((hub) => (
                            <span
                              key={hub}
                              className="px-2.5 py-0.5 rounded-full bg-white border border-[#EDE8DF] text-[11px] font-bold text-slate-700"
                            >
                              {hub}
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* 12-Month Season Bar */}
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Season ({circuit.bestSeason.split('(')[0].trim()})
                          </p>
                          <span className="text-[9px] text-slate-500 font-semibold">★ Peak • ● Pleasant</span>
                        </div>
                        <div className="grid grid-cols-12 gap-1" aria-label={`Seasonality chart for ${circuit.name}`}>
                          {circuit.bestMonths.map((q, idx) => (
                            <div
                              key={idx}
                              title={`${MONTH_LABELS[idx]}: ${q === 'peak' ? 'Peak' : q === 'pleasant' ? 'Pleasant' : 'Off-Peak'}`}
                              className={`text-center py-1 rounded text-[9px] font-bold border ${
                                q === 'peak'
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : q === 'pleasant'
                                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                                  : 'bg-slate-100 text-slate-400 border-slate-200'
                              }`}
                            >
                              <span className="block leading-none">{MONTH_LABELS[idx]}</span>
                              <span className="block text-[7px] leading-none mt-0.5" aria-hidden="true">
                                {q === 'peak' ? '★' : q === 'pleasant' ? '●' : '–'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Highlights */}
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                          Top Highlights
                        </p>
                        <ul className="space-y-1.5 text-xs text-slate-600">
                          {circuit.highlights.slice(0, 3).map((h, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <span className="material-symbols-outlined text-[14px] text-emerald-600 shrink-0 mt-0.5" aria-hidden="true">
                                check_circle
                              </span>
                              <span className="leading-snug">{h}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>

                  <div className="p-4 pt-0 flex flex-wrap gap-2">
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">chat</span>
                      WhatsApp
                    </a>
                    <Link
                      to={pkgId ? `/packages/${pkgId}` : `/packages?search=${encodeURIComponent(circuit.packageKeywords[0])}`}
                      onClick={onClose}
                      className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1 transition-colors"
                    >
                      Itinerary
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onRequestQuote(circuit.name, pkgId);
                      }}
                      className="py-2.5 px-3 rounded-xl bg-white hover:bg-slate-50 border border-[#EDE8DF] text-slate-700 text-xs font-bold transition-colors"
                    >
                      Quote
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </PortalDialog>
  );
};
