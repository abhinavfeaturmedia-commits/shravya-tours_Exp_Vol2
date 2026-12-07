import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  INDIA_DEPARTURE_HUBS,
  INDIA_OUTLINE_PATH,
  INDIA_REGION_VIEWBOXES,
  INDIA_STATES,
  IndiaRegionKey,
  projectGeoToSvg,
} from '../../../src/data/indiaMapAtlas';
import { CircuitCategory, CircuitDestination } from '../../../src/data/indiaCircuitsData';
import { formatPrice } from '../../../utils/packageUtils';

export interface IndiaAtlasMapProps {
  circuits: CircuitDestination[];
  filteredIds: Set<string>;
  activeCircuit: CircuitDestination | null;
  selectedDeparture: 'All' | 'Mumbai' | 'Pune' | 'Delhi';
  onSelectCircuit: (id: string) => void;
  getDisplayPrice: (circuit: CircuitDestination) => number;
  getDisplayDuration: (circuit: CircuitDestination) => string;
}

const CATEGORY_ICON_MAP: Record<CircuitCategory, string> = {
  spiritual: 'temple_hindu',
  himalayas: 'landscape',
  coastal: 'waves',
  royal: 'castle',
  weekend: 'directions_car',
};

const SVG_W = 500;
const SVG_H = 580;

// Subtle cartographic graticule lines computed from real WGS84 meridians & parallels
const LAT_LINES = [12, 20, 28, 34].map((lat) => {
  const left = projectGeoToSvg(67.5, lat);
  const right = projectGeoToSvg(97.5, lat);
  return { lat, y: left.y, x1: left.x, x2: right.x };
});

const LON_LINES = [72, 80, 88, 94].map((lon) => {
  const top = projectGeoToSvg(lon, 37.2);
  const bottom = projectGeoToSvg(lon, 7.5);
  return { lon, x: top.x, y1: top.y, y2: bottom.y };
});

function buildCurvedPath(x1: number, y1: number, x2: number, y2: number, bend = 0.2): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  // Perpendicular arc control point
  const cx = mx - dy * bend;
  const cy = my + dx * bend;
  return `M ${x1} ${y1} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2} ${y2}`;
}

export const IndiaAtlasMap: React.FC<IndiaAtlasMapProps> = ({
  circuits,
  filteredIds,
  activeCircuit,
  selectedDeparture,
  onSelectCircuit,
  getDisplayPrice,
  getDisplayDuration,
}) => {
  const [region, setRegion] = useState<IndiaRegionKey>('all');
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);
  const [focusedPinId, setFocusedPinId] = useState<string | null>(null);
  const [hoveredStateId, setHoveredStateId] = useState<string | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origDx: number; origDy: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origDx: 0,
    origDy: 0,
  });
  const stageRef = useRef<HTMLDivElement>(null);

  // If the selected circuit is outside the zoomed region after filter changes, gently return to All India
  useEffect(() => {
    if (!activeCircuit || region === 'all') return;
    const [bx, by, bw, bh] = INDIA_REGION_VIEWBOXES[region].viewBox;
    const inside =
      activeCircuit.x >= bx &&
      activeCircuit.x <= bx + bw &&
      activeCircuit.y >= by &&
      activeCircuit.y <= by + bh;
    if (!inside) {
      setRegion('all');
      setZoom(1);
      setPan({ dx: 0, dy: 0 });
    }
  }, [activeCircuit?.id]);

  // Compute clamped SVG viewBox [vx, vy, vw, vh]
  const viewBox = useMemo<[number, number, number, number]>(() => {
    const [bx, by, bw, bh] = INDIA_REGION_VIEWBOXES[region].viewBox;
    const vw = bw / zoom;
    const vh = bh / zoom;
    const rawVx = bx + (bw - vw) / 2 + pan.dx;
    const rawVy = by + (bh - vh) / 2 + pan.dy;
    const vx = Math.max(-10, Math.min(SVG_W + 10 - vw, rawVx));
    const vy = Math.max(-10, Math.min(SVG_H + 10 - vh, rawVy));
    return [Number(vx.toFixed(1)), Number(vy.toFixed(1)), Number(vw.toFixed(1)), Number(vh.toFixed(1))];
  }, [region, zoom, pan]);

  const [vx, vy, vw, vh] = viewBox;

  // Map SVG point to percentage within the rendered viewBox container
  const toStagePercent = (x: number, y: number) => {
    const leftPct = ((x - vx) / vw) * 100;
    const topPct = ((y - vy) / vh) * 100;
    const isVisible = leftPct >= -4 && leftPct <= 104 && topPct >= -4 && topPct <= 104;
    return { leftPct, topPct, isVisible };
  };

  // Map stateId -> best matching filtered circuit
  const stateCircuitMap = useMemo(() => {
    const map = new Map<string, CircuitDestination[]>();
    for (const c of circuits) {
      if (!filteredIds.has(c.id)) continue;
      for (const st of c.stateIds) {
        if (!map.has(st)) map.set(st, []);
        map.get(st)!.push(c);
      }
    }
    return map;
  }, [circuits, filteredIds]);

  const activeStateSet = useMemo(() => new Set(activeCircuit?.stateIds || []), [activeCircuit]);
  const hoveredStateObj = useMemo(
    () => (hoveredStateId ? INDIA_STATES.find((s) => s.id === hoveredStateId) || null : null),
    [hoveredStateId]
  );

  // Active Departure Hub & origin arc to selected circuit's gateway stop
  const activeHub = useMemo(() => {
    if (selectedDeparture === 'All') return null;
    return INDIA_DEPARTURE_HUBS.find((h) => h.id === selectedDeparture) || null;
  }, [selectedDeparture]);

  const departureArcPath = useMemo(() => {
    if (!activeHub || !activeCircuit || activeCircuit.routeStops.length === 0) return null;
    const destStop = activeCircuit.routeStops[0];
    const dist = Math.hypot(destStop.x - activeHub.x, destStop.y - activeHub.y);
    if (dist < 14) return null;
    return buildCurvedPath(activeHub.x, activeHub.y, destStop.x, destStop.y, -0.22);
  }, [activeHub, activeCircuit]);

  // Multi-stop trail segments inside activeCircuit
  const activeStopLegPaths = useMemo(() => {
    if (!activeCircuit || activeCircuit.routeStops.length < 2) return [];
    const stops = activeCircuit.routeStops;
    return stops.slice(0, -1).map((stop, idx) => {
      const next = stops[idx + 1];
      const bend = idx % 2 === 0 ? 0.14 : -0.14;
      return buildCurvedPath(stop.x, stop.y, next.x, next.y, bend);
    });
  }, [activeCircuit]);

  const handleRegionSelect = (nextRegion: IndiaRegionKey) => {
    setRegion(nextRegion);
    setZoom(1);
    setPan({ dx: 0, dy: 0 });
  };

  const handleZoom = (delta: number) => {
    setZoom((prev) => {
      const next = Math.max(1, Math.min(2.2, Number((prev + delta).toFixed(2))));
      if (next === 1) setPan({ dx: 0, dy: 0 });
      return next;
    });
  };

  const handleResetView = () => {
    setRegion('all');
    setZoom(1);
    setPan({ dx: 0, dy: 0 });
  };

  // Pointer drag pan ONLY when zoomed in (zoom > 1 or non-all region) so mobile scrolling is never blocked
  const canDragPan = zoom > 1 || region !== 'all';

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canDragPan) return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origDx: pan.dx,
      origDy: pan.dy,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxSvg = ((dragRef.current.startX - e.clientX) / rect.width) * vw;
    const dySvg = ((dragRef.current.startY - e.clientY) / rect.height) * vh;
    setPan({
      dx: Math.max(-180, Math.min(180, dragRef.current.origDx + dxSvg)),
      dy: Math.max(-200, Math.min(200, dragRef.current.origDy + dySvg)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.active) {
      dragRef.current.active = false;
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
  };

  const previewCircuitId = hoveredPinId || focusedPinId;

  return (
    <div className="india-atlas-shell bg-gradient-to-b from-[#EDF5F9] via-[#F5F9FB] to-[#F7F3EC] rounded-3xl p-3 sm:p-5 border border-[#DFD8CA] relative flex flex-col justify-between min-h-[500px] sm:min-h-[560px] shadow-inner select-none">
      {/* ── Top Map Header: Official Watermark + Live State Readout + Zoom Controls ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 z-20">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-600 bg-white/90 backdrop-blur-sm px-2.5 py-1 rounded-full border border-[#E2D9CC] shadow-2xs truncate">
            <span className="size-1.5 rounded-full bg-emerald-600 shrink-0" aria-hidden="true" />
            <span>Survey of India Atlas</span>
          </span>
          {hoveredStateObj && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold text-[#9A4E15] bg-[#FDF1E5] border border-[#ECCBA8] px-2.5 py-1 rounded-full">
              {hoveredStateObj.name}
              {stateCircuitMap.has(hoveredStateObj.id) ? ' • Tap to view' : ''}
            </span>
          )}
        </div>

        {/* Zoom & Reset Toolbar */}
        <div className="flex items-center gap-1 bg-white/90 backdrop-blur-sm p-1 rounded-xl border border-[#E2D9CC] shadow-2xs" role="group" aria-label="Map zoom controls">
          <button
            type="button"
            onClick={() => handleZoom(-0.35)}
            disabled={zoom <= 1}
            aria-label="Zoom out map"
            className="size-7 rounded-lg flex items-center justify-center text-slate-700 hover:bg-[#F4EFEA] disabled:opacity-35 disabled:pointer-events-none transition-colors"
            title="Zoom out"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">remove</span>
          </button>
          <span className="text-[10px] font-mono font-bold text-slate-600 px-1 min-w-[34px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => handleZoom(0.35)}
            disabled={zoom >= 2.2}
            aria-label="Zoom in map"
            className="size-7 rounded-lg flex items-center justify-center text-slate-700 hover:bg-[#F4EFEA] disabled:opacity-35 disabled:pointer-events-none transition-colors"
            title="Zoom in"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">add</span>
          </button>
          {(region !== 'all' || zoom > 1) && (
            <button
              type="button"
              onClick={handleResetView}
              aria-label="Reset map to All India"
              className="px-2 h-7 rounded-lg text-[10px] font-bold text-[#C9732A] hover:bg-[#FDF3E7] border-l border-[#EDE8DF] ml-0.5 transition-colors"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* ── Region Quick-Focus Bar ── */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2.5 z-20" role="group" aria-label="Focus map region">
        {(Object.keys(INDIA_REGION_VIEWBOXES) as IndiaRegionKey[]).map((key) => {
          const item = INDIA_REGION_VIEWBOXES[key];
          const isCurrent = region === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isCurrent}
              onClick={() => handleRegionSelect(key)}
              className={`px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap border transition-all ${
                isCurrent
                  ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                  : 'bg-white/85 text-slate-600 border-[#E2D9CC] hover:bg-white hover:text-slate-900'
              }`}
            >
              {item.shortLabel}
            </button>
          );
        })}
      </div>

      {/* ── Interactive Map Canvas Stage (SVG + Percentage-Locked Accessible Pins) ── */}
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`w-full max-w-[440px] mx-auto relative aspect-[500/580] rounded-2xl overflow-hidden bg-gradient-to-br from-[#EAF3F8] via-[#F2F8FB] to-[#E6F1F7] border border-[#D9E5EC] shadow-xs ${
          canDragPan ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        <svg
          role="img"
          aria-label="Interactive Survey of India map showing 36 states and union territories, curated holiday circuits, and travel routes"
          viewBox={`${vx} ${vy} ${vw} ${vh}`}
          className="w-full h-full block"
          preserveAspectRatio="xMidYMid meet"
        >
          <title>India Holiday Circuits Atlas</title>
          <defs>
            <radialGradient id="india-sea-glow" cx="50%" cy="48%" r="60%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#DCEBF3" stopOpacity="0.25" />
            </radialGradient>
            <filter id="india-drop-shadow" x="-5%" y="-5%" width="110%" height="110%">
              <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#64748B" floodOpacity="0.14" />
            </filter>
          </defs>

          {/* Subtle Ocean Depth & Graticule Meridians */}
          <rect x="-20" y="-20" width="540" height="620" fill="url(#india-sea-glow)" />

          <g stroke="#94A3B8" strokeWidth="0.6" vectorEffect="non-scaling-stroke" strokeDasharray="3 4" opacity="0.28">
            {LAT_LINES.map((line) => (
              <line key={`lat-${line.lat}`} x1={line.x1} y1={line.y} x2={line.x2} y2={line.y} />
            ))}
            {LON_LINES.map((line) => (
              <line key={`lon-${line.lon}`} x1={line.x} y1={line.y1} x2={line.x} y2={line.y2} />
            ))}
          </g>

          {/* Maritime & Cartographic Water Labels */}
          <g fill="#5E8094" fontFamily="system-ui, -apple-system, sans-serif" fontWeight="700" letterSpacing="2" opacity="0.72" className="pointer-events-none">
            <text x="54" y="452" fontSize="8.5" textAnchor="middle">ARABIAN SEA</text>
            <text x="315" y="425" fontSize="8.5" textAnchor="middle">BAY OF BENGAL</text>
            <text x="230" y="566" fontSize="8" textAnchor="middle">INDIAN OCEAN</text>
          </g>

          {/* Island Territory Inset Frames (Lakshadweep + Andaman & Nicobar) */}
          <g fill="none" stroke="#85A7BA" strokeWidth="0.8" vectorEffect="non-scaling-stroke" strokeDasharray="2.5 2.5" opacity="0.65" className="pointer-events-none">
            <rect x="82" y="484" width="38" height="74" rx="8" />
            <rect x="387" y="454" width="38" height="124" rx="8" />
          </g>
          <g fill="#4E7083" fontFamily="system-ui, -apple-system, sans-serif" fontWeight="700" fontSize="6.5" opacity="0.85" className="pointer-events-none">
            <text x="101" y="479" textAnchor="middle">Lakshadweep</text>
            <text x="406" y="449" textAnchor="middle">Andaman &amp; Nicobar</text>
          </g>

          {/* Compass Rose Watermark (Bottom-Left) */}
          <g transform="translate(36, 534)" opacity="0.45" className="pointer-events-none">
            <circle cx="0" cy="0" r="14" fill="none" stroke="#64748B" strokeWidth="0.8" />
            <path d="M 0 -12 L 2.5 -2.5 L 12 0 L 2.5 2.5 L 0 12 L -2.5 2.5 L -12 0 L -2.5 -2.5 Z" fill="#94A3B8" opacity="0.45" />
            <path d="M 0 -12 L 2.5 -2.5 L -2.5 -2.5 Z" fill="#C9732A" />
            <text x="0" y="-16" textAnchor="middle" fontSize="7" fontWeight="800" fill="#475569">N</text>
          </g>

          {/* ── 36 States & Union Territories (Survey of India Vector Shapes) ── */}
          <g filter="url(#india-drop-shadow)">
            {INDIA_STATES.map((st) => {
              const isInActiveCircuit = activeStateSet.has(st.id);
              const matchingCircuits = stateCircuitMap.get(st.id) || [];
              const hasFilteredCircuit = matchingCircuits.length > 0;
              const isHovered = hoveredStateId === st.id;

              let fill = '#F6F0E6';
              let stroke = '#D2C6B4';
              if (isInActiveCircuit) {
                fill = '#FCE7D2';
                stroke = '#D98A48';
              } else if (isHovered && hasFilteredCircuit) {
                fill = '#E3F2EA';
                stroke = '#2D6A4F';
              } else if (isHovered) {
                fill = '#EDE4D5';
                stroke = '#B9AA94';
              } else if (hasFilteredCircuit) {
                fill = '#F1F7F3';
              }

              return (
                <path
                  key={st.id}
                  d={st.path}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isInActiveCircuit ? 1.05 : 0.75}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                  className={`transition-colors duration-200 ${hasFilteredCircuit ? 'cursor-pointer' : 'cursor-default'}`}
                  onMouseEnter={() => setHoveredStateId(st.id)}
                  onMouseLeave={() => setHoveredStateId((prev) => (prev === st.id ? null : prev))}
                  onClick={() => {
                    if (matchingCircuits.length > 0) {
                      // Cycle if state has multiple circuits (e.g., Maharashtra)
                      const currIdx = matchingCircuits.findIndex((c) => c.id === activeCircuit?.id);
                      const next = matchingCircuits[(currIdx + 1) % matchingCircuits.length];
                      onSelectCircuit(next.id);
                    }
                  }}
                />
              );
            })}
          </g>

          {/* ── Seamless Survey of India Outer National Border ── */}
          <path
            d={INDIA_OUTLINE_PATH}
            fill="none"
            stroke="#9C8C74"
            strokeWidth="1.45"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            className="pointer-events-none"
          />

          {/* ── Departure Hub -> Gateway Arc (when Mumbai, Pune, or Delhi is chosen) ── */}
          {departureArcPath && activeHub && (
            <g className="pointer-events-none">
              <path
                d={departureArcPath}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="3.5"
                vectorEffect="non-scaling-stroke"
                opacity="0.7"
              />
              <path
                d={departureArcPath}
                fill="none"
                stroke="#2D6A4F"
                strokeWidth="1.9"
                strokeDasharray="5 4"
                vectorEffect="non-scaling-stroke"
                className="circuit-arc-flow"
              />
            </g>
          )}

          {/* ── Active Circuit Multi-Stop Route Trail ── */}
          {activeCircuit && activeStopLegPaths.length > 0 && (
            <g className="pointer-events-none">
              {activeStopLegPaths.map((d, idx) => (
                <React.Fragment key={`${activeCircuit.id}-leg-${idx}`}>
                  <path
                    d={d}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="4.2"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    opacity="0.85"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke="#C9732A"
                    strokeWidth="2.3"
                    strokeDasharray="5 3.5"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    className="circuit-arc-flow"
                  />
                </React.Fragment>
              ))}

              {/* Numbered Stop Markers (skip index 0 if very close to primary pin, or show 2..N neatly) */}
              {activeCircuit.routeStops.map((stop, idx) => {
                const distToMainPin = Math.hypot(stop.x - activeCircuit.x, stop.y - activeCircuit.y);
                if (distToMainPin < 6) return null;
                return (
                  <g key={`${activeCircuit.id}-stop-${stop.shortName}`} transform={`translate(${stop.x}, ${stop.y})`}>
                    <circle r={4.8 / Math.sqrt(zoom)} fill="#FFFFFF" stroke="#C9732A" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
                    <text
                      y={1.6 / Math.sqrt(zoom)}
                      textAnchor="middle"
                      fontSize={5.2 / Math.sqrt(zoom)}
                      fontWeight="900"
                      fill="#9A4E15"
                    >
                      {idx + 1}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* ── Leader Lines for Pin Labels & Departure Hub Indicator ── */}
          <g className="pointer-events-none">
            {circuits.map((dest) => {
              const isFiltered = filteredIds.has(dest.id);
              const isSelected = activeCircuit?.id === dest.id;
              if (!isFiltered && !isSelected) return null;
              const endX = dest.x + dest.labelOffset.dx * 0.65;
              const endY = dest.y + dest.labelOffset.dy * 0.65;
              return (
                <line
                  key={`leader-${dest.id}`}
                  x1={dest.x}
                  y1={dest.y}
                  x2={endX}
                  y2={endY}
                  stroke={isSelected ? '#C9732A' : '#94A3B8'}
                  strokeWidth={isSelected ? '1.3' : '0.9'}
                  vectorEffect="non-scaling-stroke"
                  opacity={isSelected ? 0.9 : 0.65}
                />
              );
            })}

            {activeHub && (
              <g transform={`translate(${activeHub.x}, ${activeHub.y})`}>
                <circle r={7 / Math.sqrt(zoom)} fill="#2D6A4F" fillOpacity="0.18" />
                <circle r={4 / Math.sqrt(zoom)} fill="#2D6A4F" stroke="#FFFFFF" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
              </g>
            )}
          </g>
        </svg>

        {/* ── HTML Overlay: Departure Hub Tag ── */}
        {activeHub && (() => {
          const pos = toStagePercent(activeHub.x, activeHub.y);
          if (!pos.isVisible) return null;
          const isMumbai = activeHub.id === 'Mumbai';
          const isPune = activeHub.id === 'Pune';
          return (
            <div
              style={{ left: `${pos.leftPct}%`, top: `${pos.topPct}%` }}
              className={`absolute pointer-events-none z-10 -translate-y-1/2 ${
                isMumbai
                  ? '-translate-x-full -ml-2.5 -mt-2.5'
                  : isPune
                  ? 'ml-2.5 -mt-3'
                  : '-translate-x-1/2 -mt-5'
              }`}
            >
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#2D6A4F] text-white text-[9px] font-black shadow-sm whitespace-nowrap border border-white">
                <span className="material-symbols-outlined text-[10px]" aria-hidden="true">flight_takeoff</span>
                {activeHub.id}
              </span>
            </div>
          );
        })()}

        {/* ── HTML Overlay: Interactive Accessible Destination Pins & Labels ── */}
        <div className="absolute inset-0 pointer-events-none z-20">
          {circuits.map((dest) => {
            const pos = toStagePercent(dest.x, dest.y);
            if (!pos.isVisible) return null;

            const isFiltered = filteredIds.has(dest.id);
            const isSelected = activeCircuit?.id === dest.id;
            const isPreviewed = previewCircuitId === dest.id && !isSelected;
            const displayPrice = getDisplayPrice(dest);
            const displayDuration = getDisplayDuration(dest);

            // Label anchor alignment relative to pin center
            const labelTranslateClass =
              dest.labelSide === 'left'
                ? 'right-full mr-2 top-1/2 -translate-y-1/2'
                : dest.labelSide === 'top'
                ? 'bottom-full mb-1.5 left-1/2 -translate-x-1/2'
                : dest.labelSide === 'bottom'
                ? 'top-full mt-1.5 left-1/2 -translate-x-1/2'
                : 'left-full ml-2 top-1/2 -translate-y-1/2';

            // Smart hovercard flip so preview cards never clip outside map borders
            const flipCardLeft = pos.leftPct > 56;
            const flipCardBelow = pos.topPct < 30;

            return (
              <div
                key={dest.id}
                style={{ left: `${pos.leftPct}%`, top: `${pos.topPct}%` }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 ${
                  isSelected ? 'z-30' : isPreviewed ? 'z-40' : isFiltered ? 'z-20' : 'z-10 opacity-25'
                }`}
              >
                {!isFiltered ? (
                  <span
                    aria-hidden="true"
                    className="block size-2.5 rounded-full bg-slate-400 border border-white shadow-2xs"
                  />
                ) : (
                  <div className="relative flex items-center justify-center">
                    {/* Pulse beacon on selected pin (strictly motion-safe) */}
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute size-8 rounded-full bg-[#C9732A]/30 motion-safe:animate-ping pointer-events-none"
                      />
                    )}

                    {/* Native <button> meeting >=24x24px WCAG target size with clean visible focus ring */}
                    <button
                      type="button"
                      onClick={() => onSelectCircuit(dest.id)}
                      onMouseEnter={() => setHoveredPinId(dest.id)}
                      onMouseLeave={() => setHoveredPinId((prev) => (prev === dest.id ? null : prev))}
                      onFocus={() => setFocusedPinId(dest.id)}
                      onBlur={() => setFocusedPinId((prev) => (prev === dest.id ? null : prev))}
                      aria-pressed={isSelected}
                      aria-label={`${dest.name}, ${displayDuration}, starting from ${formatPrice(displayPrice)}`}
                      className={`pointer-events-auto relative min-w-[26px] min-h-[26px] flex items-center justify-center rounded-full transition-transform duration-200 focus-visible:outline-2 focus-visible:outline-[#C9732A] focus-visible:outline-offset-2 ${
                        isSelected ? 'scale-110' : 'hover:scale-110'
                      }`}
                    >
                      <span
                        className={`flex items-center justify-center rounded-full border-2 border-white shadow-md transition-colors ${
                          isSelected
                            ? 'size-6 bg-[#C9732A] text-white'
                            : 'w-[18px] h-[18px] bg-[#2D6A4F] text-white hover:bg-[#C9732A]'
                        }`}
                      >
                        <span
                          className="material-symbols-outlined leading-none"
                          style={{ fontSize: isSelected ? '13px' : '10px' }}
                          aria-hidden="true"
                        >
                          {CATEGORY_ICON_MAP[dest.category]}
                        </span>
                      </span>

                      {/* Crisp HTML City Pill Label */}
                      <span
                        style={{
                          transform:
                            dest.id === 'mahabaleshwar'
                              ? 'translateY(8px)'
                              : dest.id === 'shirdi'
                              ? 'translateY(-6px)'
                              : undefined,
                        }}
                        className={`absolute ${labelTranslateClass} px-1.5 py-0.5 rounded-md text-[9.5px] font-extrabold leading-tight whitespace-nowrap shadow-xs border transition-colors ${
                          isSelected
                            ? 'bg-slate-900 text-white border-[#C9732A]'
                            : 'bg-white/95 text-slate-800 border-[#DFD6C7] hover:border-[#C9732A]'
                        }`}
                      >
                        {dest.shortLabel}
                      </span>
                    </button>

                    {/* Lightweight Hover / Keyboard-Focus Preview Popover */}
                    {isPreviewed && (
                      <div
                        role="status"
                        className={`pointer-events-none absolute w-48 rounded-2xl bg-slate-900 text-white p-2.5 shadow-xl border border-slate-700/80 text-left ${
                          flipCardBelow ? 'top-full mt-3' : 'bottom-full mb-3'
                        } ${flipCardLeft ? 'right-0' : 'left-0'}`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span className="text-[9px] font-black uppercase tracking-wider text-[#F4A261]">
                            {dest.categoryLabel}
                          </span>
                          <span className="text-[9px] font-bold text-slate-300">{displayDuration}</span>
                        </div>
                        <p className="text-xs font-bold leading-snug line-clamp-1">{dest.name}</p>
                        <p className="text-[10px] text-slate-300 line-clamp-1 mt-0.5">{dest.tagline}</p>
                        <div className="mt-1.5 pt-1.5 border-t border-slate-700/80 flex items-center justify-between">
                          <span className="text-[11px] font-black text-emerald-400">
                            {formatPrice(displayPrice)}
                            <span className="text-[9px] font-normal text-slate-400"> /person</span>
                          </span>
                          <span className="text-[9px] font-bold text-[#F4A261]">Click to open →</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Map Legend & Interaction Hint ── */}
      <div className="pt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-full bg-[#C9732A] inline-block border border-white shadow-2xs" aria-hidden="true" />
            Active Circuit
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-full bg-[#2D6A4F] inline-block border border-white shadow-2xs" aria-hidden="true" />
            Available Pin
          </span>
          {activeHub && (
            <span className="inline-flex items-center gap-1 font-bold text-[#2D6A4F]">
              <span className="w-3 border-t-2 border-dashed border-[#2D6A4F] inline-block" aria-hidden="true" />
              From {activeHub.id}
            </span>
          )}
        </div>
        <span className="text-slate-400">
          {canDragPan ? 'Drag map to pan • Tap pin or state' : 'Tap any pin or state to inspect route'}
        </span>
      </div>
    </div>
  );
};
