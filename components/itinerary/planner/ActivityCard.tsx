import React, { useMemo, useRef, useState } from 'react';
import {
    AlertTriangle, ChevronDown, ChevronUp, Clock, GripVertical,
    IndianRupee, RefreshCw, Trash2, Wand2
} from 'lucide-react';
import { ItineraryItem, useItinerary } from '../ItineraryContext';
import { useData } from '../../../context/DataContext';
import { ROOM_SHARING_OPTIONS, RoomSharingType } from '../../../types';
import { polishItineraryCopy } from '../../../src/lib/gemini';
import { normalizeTimeTo24h } from '../../../utils/timeUtils';
import BrandSelect from '../../ui/BrandSelect';
import { SERVICE_STYLE } from './plannerUtils';
import { toast } from 'sonner';

interface ActivityCardProps {
    item: ItineraryItem;
    index: number;
    isFirst: boolean;
    isLast: boolean;
    onRemove: () => void;
    onUpdate: (id: string, updates: Partial<ItineraryItem>) => void;
}

export const ActivityCard: React.FC<ActivityCardProps> = ({
    item,
    index,
    isFirst,
    isLast,
    onRemove,
    onUpdate,
}) => {
    const { moveItem, reorderItems, tripDetails, formatCurrency } = useItinerary();
    const { masterRoomTypes, masterMealPlans, masterHotels, masterActivities, masterTransports } = useData();
    const [expanded, setExpanded] = useState(false);
    const [isPolishing, setIsPolishing] = useState(false);
    const [isDragOver, setIsDragOver] = useState(false);
    const cardRef = useRef<HTMLDivElement>(null);

    const activeSharing: RoomSharingType = item.roomSharing || tripDetails.roomSharing || 'Double';
    const activeMealPlan =
        masterMealPlans.find(mp => mp.id === item.mealPlanId || mp.code === item.mealPlanId) ||
        masterMealPlans.find(mp => mp.code === tripDetails.mealPlanCode);
    const mealCode = activeMealPlan?.code || tripDetails.mealPlanCode || 'CP';

    const style = SERVICE_STYLE[item.type] ?? SERVICE_STYLE.other;
    const Icon = style.Icon;

    // Resolve master catalog record dynamically so image & live price persist cleanly across reloads
    const matchedMaster = useMemo(() => {
        if (!item.masterId) return null;
        if (item.type === 'hotel') return masterHotels.find(h => String(h.id) === String(item.masterId)) || null;
        if (item.type === 'activity') return masterActivities.find(a => String(a.id) === String(item.masterId)) || null;
        if (item.type === 'transport') return masterTransports.find(t => String(t.id) === String(item.masterId)) || null;
        return null;
    }, [item.masterId, item.type, masterHotels, masterActivities, masterTransports]);

    const livePrice = useMemo(() => {
        if (!matchedMaster) return null;
        if (item.type === 'hotel') return (matchedMaster as any).pricePerNight ?? null;
        if (item.type === 'activity') return (matchedMaster as any).cost ?? null;
        if (item.type === 'transport') return (matchedMaster as any).baseRate ?? null;
        return null;
    }, [matchedMaster, item.type]);

    const masterImage: string | undefined = (matchedMaster as any)?.image || item.masterData?.image;
    const isPriceChanged = livePrice !== null && Number(livePrice) !== Number(item.netCost);
    const normalizedTime = normalizeTimeTo24h(item.time, item.time || '');

    const handlePolishSingle = async () => {
        setIsPolishing(true);
        const toastId = toast.loading('Elevating description with AI...');
        try {
            const res = await polishItineraryCopy(item.title, item.description || '', item.type);
            if (res?.title && res?.description) {
                onUpdate(item.id, { title: res.title, description: res.description });
                toast.success('Description elevated to brochure copy!', { id: toastId });
            }
        } catch {
            toast.error('Failed to polish copy', { id: toastId });
        } finally {
            setIsPolishing(false);
        }
    };

    const lineNetTotal = (Number(item.netCost) || 0) * Math.max(1, Number(item.quantity) || 1);

    return (
        <div
            ref={cardRef}
            className={`flex gap-2 isolate relative min-w-0 transition-colors ${
                isDragOver ? 'border-t-2 border-t-indigo-500 pt-1' : ''
            }`}
            onDragOver={e => {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
                if (!isDragOver) setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={e => {
                e.preventDefault();
                e.stopPropagation();
                setIsDragOver(false);
                const sourceId = e.dataTransfer.getData('text/plain');
                if (sourceId && sourceId !== item.id) {
                    reorderItems(item.day, sourceId, index);
                }
            }}
        >
            {/* Timeline Connector Dot */}
            <div className="w-6 flex shrink-0 justify-center pt-3">
                <div className={`size-3 shrink-0 rounded-full border-2 border-white shadow-sm ring-1 ring-stone-200 z-10 ${style.accent}`} />
            </div>

            {/* Card Content */}
            <div className={`flex-1 min-w-0 rounded-xl border ${style.border} ${style.bg} shadow-xs hover:shadow-md transition-all group overflow-hidden`}>
                <div className="p-3">
                    {/* Top row: handle + badge + actions */}
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            {/* Dedicated Drag Handle (touch-action: none isolated to handle only) */}
                            <button
                                type="button"
                                draggable
                                onDragStart={e => {
                                    e.dataTransfer.setData('text/plain', item.id);
                                    e.dataTransfer.effectAllowed = 'move';
                                    if (cardRef.current) {
                                        cardRef.current.classList.add('opacity-60');
                                    }
                                }}
                                onDragEnd={() => {
                                    if (cardRef.current) {
                                        cardRef.current.classList.remove('opacity-60');
                                    }
                                }}
                                style={{ touchAction: 'none' }}
                                aria-label={`Drag to reorder ${item.title}`}
                                title="Drag to reorder"
                                className="size-6 flex items-center justify-center rounded-md text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-grab active:cursor-grabbing shrink-0"
                            >
                                <GripVertical size={13} />
                            </button>

                            <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-md flex items-center gap-1 ${style.badgeBg} ${style.badgeText}`}>
                                <Icon size={10} />
                                {item.type}
                            </span>

                            {(item.quantity || 1) > 1 && (
                                <span className="text-[10px] font-black text-stone-600 bg-stone-100 px-1.5 py-0.5 rounded-md border border-stone-200">
                                    ×{item.quantity}
                                </span>
                            )}

                            {(item.id.startsWith('AI-') || item.id.startsWith('ai-')) && !item.masterId && (
                                <span className="text-[9px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md flex items-center gap-1">
                                    <AlertTriangle size={8} /> Custom
                                </span>
                            )}

                            {item.type === 'hotel' && (
                                <>
                                    <span
                                        className={`text-[9px] font-black px-1.5 py-0.5 rounded-md border ${
                                            activeSharing === 'Triple'
                                                ? 'text-amber-900 bg-amber-100 border-amber-300'
                                                : 'text-stone-700 bg-stone-100 border-stone-200'
                                        }`}
                                    >
                                        {activeSharing} Sharing
                                    </span>
                                    <span className="text-[9px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-md">
                                        {mealCode}
                                    </span>
                                </>
                            )}
                        </div>

                        {/* Keyboard-accessible action controls */}
                        <div className="flex items-center gap-1 opacity-75 sm:opacity-60 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shrink-0">
                            <button
                                type="button"
                                onClick={handlePolishSingle}
                                disabled={isPolishing}
                                title="Polish copy with AI"
                                aria-label={`Polish ${item.title} with AI`}
                                className="size-6 rounded-md flex items-center justify-center text-stone-400 hover:text-violet-600 hover:bg-violet-50 transition-colors"
                            >
                                <Wand2 size={12} className={isPolishing ? 'animate-spin text-violet-600' : ''} />
                            </button>
                            <button
                                type="button"
                                onClick={() => moveItem(item.id, 'up')}
                                disabled={isFirst}
                                aria-label={`Move ${item.title} up`}
                                className="size-6 rounded-md flex items-center justify-center text-stone-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-25 transition-colors"
                            >
                                <ChevronUp size={13} strokeWidth={3} />
                            </button>
                            <button
                                type="button"
                                onClick={() => moveItem(item.id, 'down')}
                                disabled={isLast}
                                aria-label={`Move ${item.title} down`}
                                className="size-6 rounded-md flex items-center justify-center text-stone-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-25 transition-colors"
                            >
                                <ChevronDown size={13} strokeWidth={3} />
                            </button>
                            <button
                                type="button"
                                onClick={onRemove}
                                aria-label={`Remove ${item.title}`}
                                className="size-6 rounded-md flex items-center justify-center text-stone-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                            >
                                <Trash2 size={12} />
                            </button>
                        </div>
                    </div>

                    {/* Editable Title */}
                    <input
                        aria-label="Service title"
                        value={item.title}
                        onChange={e => onUpdate(item.id, { title: e.target.value })}
                        placeholder="Service Name"
                        className="w-full font-black text-sm text-stone-800 bg-transparent border-none p-0 focus:ring-0 outline-none placeholder:text-stone-300 mb-1"
                    />

                    {/* Time, Quantity & Cost Row */}
                    <div className="flex items-center flex-wrap gap-1.5 text-[11px] font-bold text-stone-500 mt-1.5 min-w-0">
                        <div className="flex items-center gap-1 bg-stone-50 border border-stone-200/80 rounded-md px-2 py-0.5 focus-within:border-amber-400 shrink-0">
                            <Clock size={10} className={style.badgeText} />
                            <input
                                type="time"
                                aria-label={`Time for ${item.title}`}
                                value={/^\d{2}:\d{2}$/.test(normalizedTime) ? normalizedTime : ''}
                                onChange={e => onUpdate(item.id, { time: e.target.value })}
                                className="bg-transparent border-none p-0 text-[10px] font-bold text-stone-700 outline-none"
                            />
                        </div>

                        <div className="flex items-center gap-1 bg-stone-50 border border-stone-200/80 rounded-md px-1.5 py-0.5 shrink-0">
                            <span className="text-[9px] text-stone-400 uppercase">Qty</span>
                            <input
                                type="number"
                                min={1}
                                aria-label={`Quantity for ${item.title}`}
                                value={item.quantity || 1}
                                onChange={e => onUpdate(item.id, { quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                                className="w-9 text-center bg-transparent border-none p-0 text-[10px] font-black text-stone-800 outline-none"
                            />
                        </div>

                        <div className="flex gap-1 ml-auto shrink-0 items-center">
                            {isPriceChanged && (
                                <button
                                    type="button"
                                    onClick={() => livePrice !== null && onUpdate(item.id, { netCost: livePrice })}
                                    title={`Sync to catalog base cost: ₹${livePrice?.toLocaleString('en-IN')}`}
                                    className="flex items-center gap-0.5 text-[9px] font-black text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 hover:bg-amber-100"
                                >
                                    <RefreshCw size={8} /> Sync
                                </button>
                            )}
                            <div
                                className={`flex items-center gap-0.5 rounded border ${
                                    isPriceChanged ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200/70'
                                }`}
                                title="Unit Net Cost (INR)"
                            >
                                <IndianRupee size={9} className={`ml-1.5 shrink-0 ${isPriceChanged ? 'text-amber-600' : 'text-emerald-600'}`} />
                                <input
                                    type="number"
                                    min={0}
                                    step={50}
                                    aria-label={`Unit net cost in INR for ${item.title}`}
                                    value={Number(item.netCost) || ''}
                                    placeholder="0"
                                    onChange={e => onUpdate(item.id, { netCost: parseFloat(e.target.value) || 0 })}
                                    onFocus={e => e.target.select()}
                                    className={`w-16 text-right bg-transparent border-none p-0 pr-1.5 py-0.5 outline-none text-[10px] font-black ${
                                        isPriceChanged ? 'text-amber-700' : 'text-emerald-700'
                                    }`}
                                />
                            </div>
                            {(item.quantity || 1) > 1 && lineNetTotal > 0 && (
                                <span className="text-[10px] font-black text-stone-500 tabular-nums">
                                    = {formatCurrency(lineNetTotal)}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Description */}
                    {item.type === 'note' ? (
                        <textarea
                            aria-label="Note text"
                            value={item.description || ''}
                            onChange={e => onUpdate(item.id, { description: e.target.value })}
                            placeholder="Write your note here…"
                            rows={2}
                            className="w-full mt-2 text-[11px] font-medium text-stone-600 bg-stone-50/70 rounded-lg border border-stone-200 p-2 focus:ring-1 focus:ring-amber-300 outline-none resize-y leading-relaxed"
                        />
                    ) : (
                        <>
                            <button
                                type="button"
                                onClick={() => setExpanded(v => !v)}
                                className="text-[10px] text-stone-400 hover:text-stone-700 font-semibold mt-2 text-left transition-colors flex items-center gap-1"
                            >
                                {expanded ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                                {expanded ? 'Hide details' : item.description ? 'Edit description' : '+ Add description'}
                            </button>
                            {expanded && (
                                <textarea
                                    aria-label={`Description for ${item.title}`}
                                    value={item.description || ''}
                                    onChange={e => onUpdate(item.id, { description: e.target.value })}
                                    placeholder="Add notes or brochure copy…"
                                    rows={2}
                                    className="w-full mt-1.5 text-[11px] font-medium text-stone-600 bg-stone-50/70 rounded-lg border border-stone-200 p-2 focus:ring-1 focus:ring-amber-300 outline-none resize-y leading-relaxed"
                                />
                            )}
                        </>
                    )}

                    {/* Hotel-specific */}
                    {item.type === 'hotel' && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-2 pt-2 border-t border-stone-100">
                            <BrandSelect
                                aria-label="Hotel room category"
                                value={item.roomTypeId || ''}
                                onChange={e => onUpdate(item.id, { roomTypeId: e.target.value })}
                                className="text-[10px] font-bold bg-stone-100 border-none rounded-md px-2 py-1 text-stone-700 outline-none"
                            >
                                <option value="">Room Category</option>
                                {masterRoomTypes.filter(r => r.status === 'Active').map(r => (
                                    <option key={r.id} value={r.id}>{r.name}</option>
                                ))}
                            </BrandSelect>

                            <BrandSelect
                                aria-label="Room occupancy sharing"
                                value={item.roomSharing || tripDetails.roomSharing || 'Double'}
                                onChange={e => onUpdate(item.id, { roomSharing: e.target.value as RoomSharingType })}
                                className={`text-[10px] font-black rounded-md px-2 py-1 outline-none border ${
                                    activeSharing === 'Triple'
                                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                                        : 'bg-stone-100 text-stone-700 border-transparent'
                                }`}
                            >
                                {ROOM_SHARING_OPTIONS.map(opt => (
                                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                                ))}
                            </BrandSelect>

                            <BrandSelect
                                aria-label="Hotel meal plan"
                                value={item.mealPlanId || masterMealPlans.find(m => m.code === tripDetails.mealPlanCode)?.id || tripDetails.mealPlanCode || ''}
                                onChange={e => onUpdate(item.id, { mealPlanId: e.target.value })}
                                className="text-[10px] font-bold bg-stone-100 border-none rounded-md px-2 py-1 text-stone-700 outline-none"
                            >
                                <option value="">Meal Plan</option>
                                {masterMealPlans.filter(mp => mp.status === 'Active').map(mp => (
                                    <option key={mp.id} value={mp.id}>{mp.code} - {mp.name}</option>
                                ))}
                            </BrandSelect>
                        </div>
                    )}

                    {/* Flight-specific */}
                    {item.type === 'flight' && (
                        <div className="grid grid-cols-2 gap-1.5 mt-2 pt-2 border-t border-stone-100">
                            <input
                                type="text"
                                placeholder="From (e.g. DEL)"
                                value={item.fromLocation || ''}
                                onChange={e => onUpdate(item.id, { fromLocation: e.target.value })}
                                className="text-[10px] font-bold bg-stone-100 border-none rounded-md px-2 py-1 text-stone-700 outline-none"
                            />
                            <input
                                type="text"
                                placeholder="To (e.g. BOM)"
                                value={item.toLocation || ''}
                                onChange={e => onUpdate(item.id, { toLocation: e.target.value })}
                                className="text-[10px] font-bold bg-stone-100 border-none rounded-md px-2 py-1 text-stone-700 outline-none"
                            />
                            <input
                                type="text"
                                placeholder="Airline"
                                value={item.airline || ''}
                                onChange={e => onUpdate(item.id, { airline: e.target.value })}
                                className="text-[10px] font-bold bg-stone-100 border-none rounded-md px-2 py-1 text-stone-700 outline-none"
                            />
                            <input
                                type="text"
                                placeholder="Flight No."
                                value={item.flightNumber || ''}
                                onChange={e => onUpdate(item.id, { flightNumber: e.target.value })}
                                className="text-[10px] font-bold bg-stone-100 border-none rounded-md px-2 py-1 text-stone-700 outline-none"
                            />
                        </div>
                    )}
                </div>

                {/* Dynamically resolved Master Catalog thumbnail */}
                {masterImage && (
                    <div className="mx-3 mb-3 h-20 rounded-lg overflow-hidden border border-stone-100">
                        <img src={masterImage} alt={item.title} className="w-full h-full object-cover" />
                    </div>
                )}
            </div>
        </div>
    );
};
