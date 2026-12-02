import { useState } from 'react';
import { createSafeId, DayMeta, ItineraryItem, ServiceType, useItinerary } from '../ItineraryContext';
import { useData } from '../../../context/DataContext';
import { polishDayItems, polishItineraryCopy, regenerateSingleDay } from '../../../src/lib/gemini';
import { normalizeTimeTo24h } from '../../../utils/timeUtils';
import { toast } from 'sonner';

interface UseDayAiActionsParams {
    day: number;
    locationId: string;
    cityName?: string;
    items: ItineraryItem[];
    meta: DayMeta;
    onClearDay: () => void;
    onUpdate: (id: string, updates: Partial<ItineraryItem>) => void;
    onUpdateMeta: (meta: DayMeta) => void;
}

/**
 * Shared hook encapsulating Day-level AI actions (Regenerate Day, Batched Polish Copy, Add Hidden Gem).
 * Eliminates duplication between DayColumn and DayEditorModal.
 */
export function useDayAiActions({
    day,
    locationId,
    cityName,
    items,
    meta,
    onClearDay,
    onUpdate,
    onUpdateMeta,
}: UseDayAiActionsParams) {
    const { addItem, tripDetails } = useItinerary();
    const { masterLocations } = useData();
    const [isRegeneratingDay, setIsRegeneratingDay] = useState(false);
    const [isPolishingDay, setIsPolishingDay] = useState(false);

    const resolveLocationName = () =>
        masterLocations?.find(l => String(l.id) === String(locationId))?.name || cityName || 'Destination';

    const getDefaultQtyForType = (type: ServiceType) => {
        if (type === 'hotel') return Math.max(1, tripDetails.roomsCount || 1);
        if (type === 'activity' || type === 'flight' || type === 'visa') {
            return Math.max(1, (tripDetails.adults || 2) + (tripDetails.children || 0));
        }
        return 1;
    };

    const handleRegenerateDay = async (instruction: string, onSuccess?: () => void) => {
        setIsRegeneratingDay(true);
        const locName = resolveLocationName();
        const toastId = toast.loading(`Re-planning Day ${day} in ${locName} with AI...`);
        try {
            const res = await regenerateSingleDay({
                dayNumber: day,
                destination: locName,
                city: cityName || locName,
                currentItems: items,
                promptInstruction: instruction,
            });

            if (res) {
                if (res.title || res.notes) {
                    onUpdateMeta({
                        ...meta,
                        theme: res.title || meta.theme,
                        notes: res.notes || meta.notes,
                    });
                }
                if (res.items && Array.isArray(res.items)) {
                    onClearDay();
                    res.items.forEach((act: any, idx: number) => {
                        const sType: ServiceType = ['hotel', 'activity', 'transport', 'flight', 'guide', 'note', 'visa'].includes(act.type)
                            ? act.type
                            : 'activity';
                        addItem({
                            id: createSafeId('ai'),
                            type: sType,
                            day,
                            title: act.title || act.description?.split(':')[0] || 'Service Item',
                            description: act.description || '',
                            netCost: Number(act.cost) || 0,
                            baseMarkupPercent: 15,
                            extraMarkupFlat: 0,
                            quantity: getDefaultQtyForType(sType),
                            time: normalizeTimeTo24h(act.time, `${String(Math.min(20, 9 + idx * 2)).padStart(2, '0')}:00`),
                            duration: act.duration || '2 Hours',
                            ...(sType === 'hotel'
                                ? {
                                    roomSharing: tripDetails.roomSharing || 'Double',
                                    mealPlanId: tripDetails.mealPlanId,
                                }
                                : {}),
                        });
                    });
                    toast.success(`Day ${day} re-planned successfully!`, { id: toastId });
                    onSuccess?.();
                }
            }
        } catch (e: any) {
            toast.error(e?.message || 'Failed to regenerate day', { id: toastId });
        } finally {
            setIsRegeneratingDay(false);
        }
    };

    const handlePolishDayDescriptions = async () => {
        if (items.length === 0) {
            toast.error('No items to polish on this day');
            return;
        }
        setIsPolishingDay(true);
        const locName = resolveLocationName();
        const toastId = toast.loading(`Polishing ${items.length} Day ${day} item(s) in a single AI batch...`);
        try {
            const batchResults = await polishDayItems(
                items.map(i => ({ id: i.id, title: i.title, description: i.description, type: i.type })),
                locName
            );

            if (batchResults.length > 0) {
                let updatedCount = 0;
                batchResults.forEach(polished => {
                    if (polished?.id && (polished.title || polished.description)) {
                        const match = items.find(i => i.id === polished.id);
                        if (match) {
                            onUpdate(match.id, {
                                title: polished.title || match.title,
                                description: polished.description || match.description,
                            });
                            updatedCount++;
                        }
                    }
                });
                if (updatedCount > 0) {
                    toast.success(`Elevated ${updatedCount} item(s) on Day ${day} to brochure copy!`, { id: toastId });
                    return;
                }
            }

            // Fallback single-item polish if model omitted matching IDs
            for (const item of items) {
                try {
                    const polished = await polishItineraryCopy(item.title, item.description || '', item.type, locName);
                    if (polished?.title && polished?.description) {
                        onUpdate(item.id, { title: polished.title, description: polished.description });
                    }
                } catch {
                    // Continue remaining items
                }
            }
            toast.success(`Day ${day} descriptions polished!`, { id: toastId });
        } catch (e: any) {
            toast.error(e?.message || 'Failed to polish day items', { id: toastId });
        } finally {
            setIsPolishingDay(false);
        }
    };

    const handleAddHiddenGem = async () => {
        const locName = resolveLocationName();
        const toastId = toast.loading(`Discovering a local hidden gem for Day ${day}...`);
        try {
            const res = await regenerateSingleDay({
                dayNumber: day,
                destination: locName,
                currentItems: items,
                promptInstruction: 'Suggest 1 authentic, unique local secret spot or experiential hidden gem not found in standard tourist guides.',
            });

            if (res?.items && res.items.length > 0) {
                const gem = res.items[0];
                const gType: ServiceType = ['hotel', 'activity', 'transport', 'flight', 'guide', 'note', 'visa'].includes(gem.type)
                    ? gem.type
                    : 'activity';
                addItem({
                    id: createSafeId('gem'),
                    type: gType,
                    day,
                    title: `✨ ${gem.title || 'Local Hidden Gem'}`,
                    description: gem.description || '',
                    netCost: Number(gem.cost) || 0,
                    baseMarkupPercent: 15,
                    extraMarkupFlat: 0,
                    quantity: getDefaultQtyForType(gType),
                    time: normalizeTimeTo24h(gem.time, '16:00'),
                    duration: gem.duration || '1.5 Hours',
                });
                toast.success(`Hidden gem added to Day ${day}!`, { id: toastId });
            }
        } catch (e: any) {
            toast.error(e?.message || 'Could not fetch hidden gem', { id: toastId });
        }
    };

    return {
        isRegeneratingDay,
        isPolishingDay,
        handleRegenerateDay,
        handlePolishDayDescriptions,
        handleAddHiddenGem,
    };
}
