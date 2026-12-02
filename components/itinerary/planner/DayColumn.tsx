import React, { useState } from 'react';
import {
    Clock, Compass, Image, ListOrdered, MapPin, MoreHorizontal, Plus,
    RefreshCw, Sparkles, Trash2, Wand2
} from 'lucide-react';
import { DayMeta, ItineraryItem, useItinerary } from '../ItineraryContext';
import { useData } from '../../../context/DataContext';
import { api } from '../../../src/lib/api';
import { confirmAction } from '../../ui/ConfirmDialog';
import { useDayAiActions } from '../hooks/useDayAiActions';
import { AiDayRegenerateModal } from './AiPlannerModals';
import { ActivityCard } from './ActivityCard';
import { toast } from 'sonner';

interface DayColumnProps {
    day: number;
    totalDays: number;
    theme: string;
    locationId: string;
    cityName?: string;
    items: ItineraryItem[];
    meta: DayMeta;
    allDays: number[];
    onAdd: () => void;
    onRemove: (id: string) => void;
    onUpdate: (id: string, updates: Partial<ItineraryItem>) => void;
    onUpdateMeta: (m: DayMeta) => void;
    onClearDay: () => void;
    onRemoveDay?: () => void;
    onDuplicateTo: (targetDay: number) => void;
    onFocusDay?: () => void;
}

export const DayColumn: React.FC<DayColumnProps> = ({
    day,
    totalDays,
    theme,
    locationId,
    cityName,
    items,
    meta,
    allDays,
    onAdd,
    onRemove,
    onUpdate,
    onUpdateMeta,
    onClearDay,
    onRemoveDay,
    onDuplicateTo,
    onFocusDay,
}) => {
    const { reorderItems, sortDayByTime, formatCurrency } = useItinerary();
    const { masterLocations } = useData();
    const [showMenu, setShowMenu] = useState(false);
    const [showRegenModal, setShowRegenModal] = useState(false);

    const {
        isRegeneratingDay,
        isPolishingDay,
        handleRegenerateDay,
        handlePolishDayDescriptions,
        handleAddHiddenGem,
    } = useDayAiActions({
        day,
        locationId,
        cityName,
        items,
        meta,
        onClearDay,
        onUpdate,
        onUpdateMeta,
    });

    const hasHotel = items.some(i => i.type === 'hotel');
    const dayTotal = items.reduce(
        (sum, item) => sum + (Number(item.netCost) || 0) * Math.max(1, Number(item.quantity) || 1),
        0
    );
    const hasItems = items.length > 0;
    const sortedItems = [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const typeCount: Record<string, number> = {};
    for (const item of items) {
        const key = String(item.type || 'activity');
        typeCount[key] = (typeCount[key] || 0) + 1;
    }
    const breakdownRules = Object.keys(typeCount)
        .map(type => {
            const count = typeCount[type];
            return `${count} ${type.charAt(0).toUpperCase() + type.slice(1)}${count > 1 ? 's' : ''}`;
        })
        .join(' • ');

    return (
        <div
            className="w-80 shrink-0 flex flex-col bg-white/85 rounded-2xl border border-stone-200/80 shadow-xs overflow-hidden transition-all duration-200"
            onDragOver={e => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
            }}
            onDrop={e => {
                e.preventDefault();
                const sourceId = e.dataTransfer.getData('text/plain');
                if (sourceId) {
                    reorderItems(day, sourceId, items.length);
                }
            }}
        >
            {/* Column header */}
            <div className="shrink-0 px-4 pt-4 pb-3 border-b border-stone-100 bg-white relative">
                <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                            <p className="text-[11px] font-black text-amber-600 uppercase tracking-widest">Day {day}</p>
                            <span className="text-[9px] font-bold text-stone-500 border border-stone-200 px-1.5 py-0.5 rounded flex items-center gap-1 truncate max-w-[115px]">
                                <MapPin size={8} className="shrink-0" />
                                {masterLocations?.find(l => String(l.id) === String(locationId))?.name || cityName || 'Multi-City'}
                            </span>
                            {onFocusDay && (
                                <button
                                    type="button"
                                    onClick={onFocusDay}
                                    title="Open focused Day Editor"
                                    className="ml-auto text-[9px] font-black text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded flex items-center gap-1"
                                >
                                    <ListOrdered size={9} /> Focus
                                </button>
                            )}
                        </div>
                        <input
                            type="text"
                            aria-label={`Day ${day} theme title`}
                            value={meta.theme ?? theme}
                            onChange={e => onUpdateMeta({ ...meta, theme: e.target.value })}
                            placeholder={theme}
                            className="text-sm font-black text-stone-800 bg-transparent border-none outline-none w-full focus:border-b-2 focus:border-amber-300 leading-tight placeholder:text-stone-300"
                        />
                        {meta.image && (
                            <div className="mt-1.5 h-10 w-full rounded-lg overflow-hidden border border-stone-100">
                                <img src={meta.image} alt={`Day ${day} cover`} className="w-full h-full object-cover" />
                            </div>
                        )}
                    </div>

                    <div className="relative">
                        <button
                            type="button"
                            aria-label={`Day ${day} actions menu`}
                            onClick={() => setShowMenu(v => !v)}
                            className="size-7 rounded-lg hover:bg-stone-100 flex items-center justify-center text-stone-400"
                        >
                            <MoreHorizontal size={14} />
                        </button>
                        {showMenu && (
                            <div className="absolute right-0 top-8 bg-white shadow-xl rounded-xl border border-stone-100 py-1 z-30 w-52 text-xs font-bold text-stone-600">
                                <button
                                    type="button"
                                    onClick={() => { onAdd(); setShowMenu(false); }}
                                    className="w-full px-4 py-2 text-left hover:bg-stone-50 flex items-center gap-2"
                                >
                                    <Plus size={12} /> Add Service
                                </button>
                                {items.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            sortDayByTime(day);
                                            setShowMenu(false);
                                            toast.success(`Sorted Day ${day} chronologically`);
                                        }}
                                        className="w-full px-4 py-2 text-left hover:bg-stone-50 flex items-center gap-2"
                                    >
                                        <Clock size={12} /> Sort Chronologically
                                    </button>
                                )}

                                <div className="border-t border-stone-100 my-1 pt-1 bg-violet-50/40">
                                    <p className="px-4 py-1 text-[9px] font-black uppercase tracking-widest text-violet-600 flex items-center gap-1">
                                        <Sparkles size={10} /> AI Day Assistant
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => { setShowRegenModal(true); setShowMenu(false); }}
                                        className="w-full px-4 py-1.5 text-left hover:bg-violet-100/60 text-violet-700 flex items-center gap-2"
                                    >
                                        <Wand2 size={11} /> Regenerate Day…
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { setShowMenu(false); handlePolishDayDescriptions(); }}
                                        disabled={isPolishingDay || items.length === 0}
                                        className="w-full px-4 py-1.5 text-left hover:bg-violet-100/60 text-violet-700 flex items-center gap-2 disabled:opacity-40"
                                    >
                                        <Sparkles size={11} /> Polish Descriptions
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { setShowMenu(false); handleAddHiddenGem(); }}
                                        className="w-full px-4 py-1.5 text-left hover:bg-violet-100/60 text-violet-700 flex items-center gap-2"
                                    >
                                        <Compass size={11} /> Add Hidden Gem
                                    </button>
                                </div>

                                <label className="w-full px-4 py-2 text-left hover:bg-stone-50 flex items-center gap-2 cursor-pointer border-t border-stone-100">
                                    <Image size={12} /> {meta.image ? 'Change Cover' : 'Add Cover Image'}
                                    <input
                                        type="file"
                                        className="hidden"
                                        accept="image/*"
                                        onChange={async e => {
                                            const file = e.target.files?.[0];
                                            if (!file) return;
                                            if (file.size > 8 * 1024 * 1024) {
                                                toast.error('File is too large. Max 8MB');
                                                return;
                                            }
                                            setShowMenu(false);
                                            const toastId = toast.loading('Uploading day image...');
                                            try {
                                                const url = await api.uploadFile(file, 'documents');
                                                onUpdateMeta({ ...meta, image: url });
                                                toast.success('Day cover uploaded', { id: toastId });
                                            } catch (err: any) {
                                                toast.error(`Failed: ${err.message}`, { id: toastId });
                                            }
                                        }}
                                    />
                                </label>

                                {allDays.filter(d => d !== day).length > 0 && (
                                    <div className="border-t border-stone-100 mt-1 pt-1">
                                        <p className="px-4 py-1 text-[9px] uppercase tracking-widest text-stone-400">Duplicate to…</p>
                                        {allDays.filter(d => d !== day).map(targetDay => (
                                            <button
                                                key={targetDay}
                                                type="button"
                                                onClick={() => { onDuplicateTo(targetDay); setShowMenu(false); toast.success(`Copied Day ${day} → Day ${targetDay}`); }}
                                                className="w-full px-4 py-1.5 text-left hover:bg-indigo-50 text-indigo-600 flex items-center gap-2"
                                            >
                                                <RefreshCw size={11} /> Day {targetDay}
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {hasItems && (
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            const ok = await confirmAction({
                                                title: `Clear Day ${day}`,
                                                message: `Clear all ${items.length} items from Day ${day}?`,
                                                confirmLabel: 'Clear Day',
                                                tone: 'danger',
                                            });
                                            if (ok) onClearDay();
                                            setShowMenu(false);
                                        }}
                                        className="w-full px-4 py-2 text-left hover:bg-red-50 text-red-600 flex items-center gap-2 border-t border-stone-100 mt-1"
                                    >
                                        <Trash2 size={12} /> Clear Day Items
                                    </button>
                                )}

                                {onRemoveDay && allDays.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => { setShowMenu(false); onRemoveDay(); }}
                                        className="w-full px-4 py-2 text-left hover:bg-red-50 text-red-700 flex items-center gap-2"
                                    >
                                        <Trash2 size={12} /> Remove Day Column
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {hasItems && (
                    <div className="mt-2.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wide">
                        <span className="text-stone-400 truncate pr-2 max-w-[170px]" title={breakdownRules}>
                            {breakdownRules}
                        </span>
                        {dayTotal > 0 && (
                            <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 tabular-nums">
                                {formatCurrency(dayTotal)}
                            </span>
                        )}
                    </div>
                )}

                <div className="mt-2">
                    <textarea
                        aria-label={`Day ${day} notes`}
                        value={meta.notes || ''}
                        onChange={e => onUpdateMeta({ ...meta, notes: e.target.value })}
                        placeholder="Day notes (logistics, tips, reminders…)"
                        rows={1}
                        className="w-full text-[10px] text-stone-600 bg-stone-50 border border-stone-100 rounded-lg px-2 py-1.5 outline-none resize-none focus:ring-1 focus:ring-amber-300 placeholder:text-stone-300"
                    />
                </div>

                {hasItems && !hasHotel && day < totalDays && (
                    <div className="mt-2 text-[10px] font-bold text-amber-700 bg-amber-50 px-2.5 py-1.5 rounded border border-amber-200 border-dashed flex items-center gap-1.5">
                        <span className="size-2 rounded-full bg-amber-500 inline-block" />
                        No overnight hotel assigned
                    </div>
                )}
            </div>

            {/* Scrollable card list */}
            <div className="flex-1 overflow-y-auto p-3 space-y-3 relative custom-scrollbar">
                {sortedItems.length > 1 && (
                    <div className="absolute left-8 top-6 bottom-6 w-0.5 border-l-2 border-dashed border-stone-200 -z-10" />
                )}

                {sortedItems.map((item, idx) => (
                    <ActivityCard
                        key={item.id}
                        item={item}
                        index={idx}
                        isFirst={idx === 0}
                        isLast={idx === sortedItems.length - 1}
                        onRemove={() => onRemove(item.id)}
                        onUpdate={onUpdate}
                    />
                ))}

                {!hasItems && (
                    <div className="h-full flex flex-col items-center justify-center text-center p-4">
                        <div className="size-12 rounded-full bg-stone-100 mb-3 flex items-center justify-center border border-stone-200">
                            <MapPin size={20} className="text-stone-400" />
                        </div>
                        <p className="text-xs font-bold text-stone-600 mb-1">No plans yet</p>
                        <p className="text-[10px] text-stone-400 mb-4 px-2">Build a memorable day by adding hotels, activities, and transport.</p>
                        <button
                            type="button"
                            onClick={onAdd}
                            className="w-full py-2 bg-white border border-stone-200 hover:border-amber-300 hover:text-amber-600 text-stone-600 text-[11px] font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow-sm"
                        >
                            <Plus size={12} /> Explore Services
                        </button>
                    </div>
                )}
            </div>

            {hasItems && (
                <button
                    type="button"
                    onClick={onAdd}
                    className="shrink-0 m-3 mt-0 rounded-xl border-2 border-dashed border-stone-300 hover:border-amber-400 bg-stone-50 hover:bg-amber-50 text-stone-500 hover:text-amber-600 flex items-center justify-center gap-2 py-2.5 transition-all"
                >
                    <Plus size={14} strokeWidth={3} />
                    <span className="text-[11px] font-black uppercase tracking-wider">Add Service</span>
                </button>
            )}

            <AiDayRegenerateModal
                isOpen={showRegenModal}
                onClose={() => setShowRegenModal(false)}
                dayNumber={day}
                destinationName={masterLocations?.find(l => l.id === locationId)?.name || 'Destination'}
                cityName={cityName}
                onRegenerate={inst => handleRegenerateDay(inst, () => setShowRegenModal(false))}
                isProcessing={isRegeneratingDay}
            />
        </div>
    );
};
