import React, { useId, useState } from 'react';
import {
    ArrowLeft, ArrowRight, Bike, Calendar, Car, CheckCircle2, Clock, Compass,
    Hotel, MapPin, MoreHorizontal, Plane, Plus, RefreshCw, Sparkles,
    StickyNote, Trash2, Wand2, X
} from 'lucide-react';
import { DayMeta, ItineraryItem, ServiceType, useItinerary } from '../ItineraryContext';
import { useData } from '../../../context/DataContext';
import { confirmAction } from '../../ui/ConfirmDialog';
import { NativeDialog } from '../../ui/NativeDialog';
import { useDayAiActions } from '../hooks/useDayAiActions';
import { AiDayRegenerateModal } from './AiPlannerModals';
import { ActivityCard } from './ActivityCard';
import { ScheduledDayLocation } from './plannerUtils';
import { toast } from 'sonner';

interface DayEditorModalProps {
    day: number;
    totalDays: number;
    theme: string;
    locationId: string;
    cityName: string;
    scheduledItem?: ScheduledDayLocation;
    prevScheduledCity?: string;
    items: ItineraryItem[];
    meta: DayMeta;
    allDays: number[];
    onClose: () => void;
    onOpenService: (sType: ServiceType) => void;
    onRemove: (id: string) => void;
    onUpdate: (id: string, updates: Partial<ItineraryItem>) => void;
    onUpdateMeta: (m: DayMeta) => void;
    onClearDay: () => void;
    onDuplicateTo: (targetDay: number) => void;
    onPrevDay: () => void;
    onNextDay: () => void;
    onFinish: () => void;
}

export const DayEditorModal: React.FC<DayEditorModalProps> = ({
    day,
    totalDays,
    theme,
    locationId,
    cityName,
    scheduledItem,
    prevScheduledCity,
    items,
    meta,
    allDays,
    onClose,
    onOpenService,
    onRemove,
    onUpdate,
    onUpdateMeta,
    onClearDay,
    onDuplicateTo,
    onPrevDay,
    onNextDay,
    onFinish,
}) => {
    const { tripDetails, sortDayByTime, formatCurrency } = useItinerary();
    const { masterLocations } = useData();
    const [showMenu, setShowMenu] = useState(false);
    const [showNotesDrawer, setShowNotesDrawer] = useState(Boolean(meta.notes));
    const [showRegenModal, setShowRegenModal] = useState(false);

    const titleId = useId();
    const notesId = useId();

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

    const isTransit = Boolean(scheduledItem?.isTransitDay || (prevScheduledCity && prevScheduledCity !== cityName && day > 1));
    const hasTransitService = items.some(i => i.type === 'transport' || i.type === 'flight');

    return (
        <NativeDialog
            isOpen={true}
            onClose={onClose}
            ariaLabelledBy={titleId}
            className="max-w-3xl w-full max-h-[85vh] rounded-2xl bg-[#FAF7F2] border border-stone-200/90 shadow-2xl flex flex-col overflow-hidden"
        >
            {/* 1. Modal Top Bar */}
            <div className="p-4 sm:p-5 border-b border-stone-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black tracking-widest bg-amber-100 text-amber-900 uppercase">
                            Day {day} of {totalDays}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-stone-100 text-stone-700 flex items-center gap-1 border border-stone-200">
                            <MapPin size={11} className="text-amber-600" />
                            {cityName}
                            {scheduledItem?.nightsInCity ? ` · ${scheduledItem.nightsInCity}N Stay` : (tripDetails.nights === 0 ? ' · Day Excursion' : '')}
                        </span>
                        {hasItems && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 flex items-center gap-1 border border-emerald-200">
                                <CheckCircle2 size={11} /> {items.length} {items.length === 1 ? 'Service' : 'Services'}
                            </span>
                        )}
                        {dayTotal > 0 && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-stone-900 text-white tabular-nums">
                                {formatCurrency(dayTotal)} Net
                            </span>
                        )}
                    </div>

                    <input
                        id={titleId}
                        type="text"
                        aria-label={`Day ${day} headline`}
                        value={meta.theme ?? theme}
                        onChange={e => onUpdateMeta({ ...meta, theme: e.target.value })}
                        placeholder={theme}
                        className="text-lg sm:text-xl font-black text-stone-900 bg-transparent border-b border-transparent hover:border-stone-300 focus:border-amber-500 outline-none w-full py-0.5 transition-all"
                    />
                </div>

                {/* Controls */}
                <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                    <button
                        type="button"
                        onClick={() => setShowRegenModal(true)}
                        className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200"
                    >
                        <Wand2 size={13} />
                        <span className="hidden sm:inline">AI Re-Plan</span>
                    </button>
                    <button
                        type="button"
                        onClick={handlePolishDayDescriptions}
                        disabled={isPolishingDay || items.length === 0}
                        className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 disabled:opacity-40"
                    >
                        <Sparkles size={13} />
                        <span className="hidden sm:inline">{isPolishingDay ? 'Polishing…' : 'Polish'}</span>
                    </button>

                    <div className="relative">
                        <button
                            type="button"
                            aria-label="More Day Options"
                            onClick={() => setShowMenu(v => !v)}
                            className="size-8 rounded-xl hover:bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-500"
                        >
                            <MoreHorizontal size={15} />
                        </button>
                        {showMenu && (
                            <div className="absolute right-0 top-10 bg-white shadow-xl rounded-xl border border-stone-200 py-1.5 z-30 w-52 text-xs font-bold text-stone-600">
                                {items.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            sortDayByTime(day);
                                            setShowMenu(false);
                                            toast.success(`Sorted Day ${day} by time`);
                                        }}
                                        className="w-full px-4 py-2 text-left hover:bg-stone-50 flex items-center gap-2"
                                    >
                                        <Clock size={13} /> Sort by Time
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => { setShowMenu(false); handleAddHiddenGem(); }}
                                    className="w-full px-4 py-2 text-left hover:bg-violet-50 text-violet-700 flex items-center gap-2"
                                >
                                    <Compass size={13} /> Add Hidden Gem
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setShowNotesDrawer(v => !v); setShowMenu(false); }}
                                    className="w-full px-4 py-2 text-left hover:bg-stone-50 flex items-center gap-2"
                                >
                                    <StickyNote size={13} /> {showNotesDrawer ? 'Hide Day Notes' : 'Edit Day Notes'}
                                </button>
                                {allDays.filter(d => d !== day).length > 0 && (
                                    <div className="border-t border-stone-100 mt-1 pt-1">
                                        <p className="px-4 py-1 text-[9px] uppercase tracking-widest text-stone-400">Duplicate to Day…</p>
                                        {allDays.filter(d => d !== day).map(targetDay => (
                                            <button
                                                key={targetDay}
                                                type="button"
                                                onClick={() => { onDuplicateTo(targetDay); setShowMenu(false); toast.success(`Copied Day ${day} → Day ${targetDay}`); }}
                                                className="w-full px-4 py-1.5 text-left hover:bg-indigo-50 text-indigo-600 flex items-center gap-2 text-xs"
                                            >
                                                <RefreshCw size={11} /> Day {targetDay}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                {items.length > 0 && (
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
                                        className="w-full px-4 py-2 text-left hover:bg-rose-50 text-rose-600 flex items-center gap-2 border-t border-stone-100 mt-1"
                                    >
                                        <Trash2 size={13} /> Clear Day
                                    </button>
                                )}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close Day Editor"
                        className="size-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center ml-1"
                    >
                        <X size={17} />
                    </button>
                </div>
            </div>

            {/* 2. Hero Quick-Add Toolbar */}
            <div className="p-3.5 bg-amber-500/10 border-b border-amber-500/20 shrink-0">
                <p className="text-[10px] font-black uppercase tracking-wider text-amber-900 mb-2 flex items-center gap-1">
                    <Plus size={12} strokeWidth={3} /> Quick-Add Services to Day {day}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <button
                        type="button"
                        onClick={() => onOpenService('hotel')}
                        className="flex items-center justify-center gap-1.5 py-2 px-3 bg-white hover:bg-rose-50 border border-stone-200 hover:border-rose-300 text-stone-700 hover:text-rose-600 rounded-xl text-xs font-black shadow-2xs"
                    >
                        <Hotel size={13} className="text-rose-500" />
                        <span>+ Hotel Stay</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => onOpenService('transport')}
                        className="flex items-center justify-center gap-1.5 py-2 px-3 bg-white hover:bg-emerald-50 border border-stone-200 hover:border-emerald-300 text-stone-700 hover:text-emerald-600 rounded-xl text-xs font-black shadow-2xs"
                    >
                        <Car size={13} className="text-emerald-500" />
                        <span>+ Cab / Transfer</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => onOpenService('activity')}
                        className="flex items-center justify-center gap-1.5 py-2 px-3 bg-white hover:bg-orange-50 border border-stone-200 hover:border-orange-300 text-stone-700 hover:text-orange-600 rounded-xl text-xs font-black shadow-2xs"
                    >
                        <Bike size={13} className="text-orange-500" />
                        <span>+ Sightseeing</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => onOpenService('flight')}
                        className="flex items-center justify-center gap-1.5 py-2 px-3 bg-white hover:bg-blue-50 border border-stone-200 hover:border-blue-300 text-stone-700 hover:text-blue-600 rounded-xl text-xs font-black shadow-2xs"
                    >
                        <Plane size={13} className="text-blue-500" />
                        <span>+ Flight</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => onOpenService('note')}
                        className="flex items-center justify-center gap-1.5 py-2 px-3 bg-white hover:bg-yellow-50 border border-stone-200 hover:border-yellow-400 text-stone-700 hover:text-yellow-700 rounded-xl text-xs font-black shadow-2xs"
                    >
                        <StickyNote size={13} className="text-yellow-500" />
                        <span>+ Note / Tip</span>
                    </button>
                </div>
            </div>

            {/* 3. Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 custom-scrollbar">
                {isTransit && (
                    <div className={`p-3 rounded-xl border flex items-center justify-between gap-2.5 text-xs ${
                        hasTransitService ? 'bg-blue-50 border-blue-200 text-blue-900' : 'bg-amber-50 border-amber-300 text-amber-900'
                    }`}>
                        <div className="flex items-center gap-2">
                            <Car size={15} className={hasTransitService ? 'text-blue-600' : 'text-amber-700'} />
                            <span className="font-semibold">
                                Intercity Transit: {prevScheduledCity || 'Previous City'} → {cityName}
                            </span>
                        </div>
                        {!hasTransitService && (
                            <button
                                type="button"
                                onClick={() => onOpenService('transport')}
                                className="px-2 py-0.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px]"
                            >
                                + Add Intercity Cab
                            </button>
                        )}
                    </div>
                )}

                {!hasHotel && day < totalDays && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2.5 text-xs text-rose-900">
                        <div className="flex items-center gap-2">
                            <Hotel size={15} className="text-rose-600 shrink-0" />
                            <span className="font-semibold">No hotel assigned for overnight stay in {cityName}.</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => onOpenService('hotel')}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px]"
                        >
                            + Add Hotel
                        </button>
                    </div>
                )}

                <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h4 className="text-xs font-black uppercase tracking-wider text-stone-700 flex items-center gap-2">
                            <Calendar size={14} className="text-amber-600" />
                            Day {day} Schedule ({items.length} {items.length === 1 ? 'Service' : 'Services'})
                        </h4>
                        <div className="flex items-center gap-3">
                            {sortedItems.length > 1 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        sortDayByTime(day);
                                        toast.success(`Sorted Day ${day} chronologically`);
                                    }}
                                    className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
                                >
                                    <Clock size={12} /> Sort by Time
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setShowNotesDrawer(v => !v)}
                                className="text-[11px] font-bold text-stone-500 hover:text-stone-800 flex items-center gap-1"
                            >
                                <StickyNote size={12} />
                                <span>{showNotesDrawer ? 'Hide Notes' : 'Add Logistics Notes'}</span>
                            </button>
                        </div>
                    </div>

                    {showNotesDrawer && (
                        <div className="p-3 rounded-xl bg-stone-100/70 border border-stone-200">
                            <label htmlFor={notesId} className="text-[10px] font-bold uppercase tracking-wider text-stone-500 block mb-1">
                                Day Logistics &amp; Driver Guidance
                            </label>
                            <textarea
                                id={notesId}
                                value={meta.notes || ''}
                                onChange={e => onUpdateMeta({ ...meta, notes: e.target.value })}
                                placeholder="Add baggage notes, driver contact tips, dress codes, or meeting points…"
                                rows={2}
                                className="w-full text-xs text-stone-700 bg-white border border-stone-200 rounded-lg p-2 outline-none focus:ring-1 focus:ring-amber-400 resize-none"
                            />
                        </div>
                    )}

                    {!hasItems ? (
                        <div className="bg-white rounded-2xl border-2 border-dashed border-stone-300 p-8 text-center space-y-3">
                            <div className="size-12 rounded-xl bg-amber-50 text-amber-600 mx-auto flex items-center justify-center border border-amber-200">
                                <Plus size={20} />
                            </div>
                            <div>
                                <h5 className="font-bold text-stone-800 text-sm">Day {day} is ready to be built</h5>
                                <p className="text-xs text-stone-400 max-w-sm mx-auto mt-1">
                                    Use any Quick-Add button above to schedule services in {cityName}.
                                </p>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-3">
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
                        </div>
                    )}
                </div>
            </div>

            {/* 4. Bottom Progression Bar */}
            <div className="p-4 border-t border-stone-200 bg-white flex items-center justify-between gap-3 shrink-0">
                <button
                    type="button"
                    onClick={onPrevDay}
                    disabled={day <= 1}
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 disabled:opacity-30 disabled:pointer-events-none text-xs font-bold"
                >
                    <ArrowLeft size={14} />
                    <span>Previous Day</span>
                </button>

                <span className="text-xs font-bold text-stone-400">Day {day} of {totalDays}</span>

                {day < totalDays ? (
                    <button
                        type="button"
                        onClick={onNextDay}
                        className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs shadow-md transition-all"
                    >
                        <span>Save &amp; Continue to Day {day + 1}</span>
                        <ArrowRight size={14} />
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={onFinish}
                        className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md transition-all"
                    >
                        <CheckCircle2 size={15} />
                        <span>Complete All Days &amp; Set Pricing</span>
                        <ArrowRight size={14} />
                    </button>
                )}
            </div>

            <AiDayRegenerateModal
                isOpen={showRegenModal}
                onClose={() => setShowRegenModal(false)}
                dayNumber={day}
                destinationName={masterLocations?.find(l => l.id === locationId)?.name || cityName || 'Destination'}
                cityName={cityName}
                onRegenerate={inst => handleRegenerateDay(inst, () => setShowRegenModal(false))}
                isProcessing={isRegeneratingDay}
            />
        </NativeDialog>
    );
};
