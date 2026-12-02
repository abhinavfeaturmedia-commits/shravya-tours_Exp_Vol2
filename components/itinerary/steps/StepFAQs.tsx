import React, { useState } from 'react';
import { createSafeId, FAQItem, useItinerary } from '../ItineraryContext';
import { useData } from '../../../context/DataContext';
import {
    HelpCircle, Plus, Trash2, ArrowUp, ArrowDown, RotateCcw,
    ArrowRight, ArrowLeft, Sparkles, CheckCircle2
} from 'lucide-react';
import { generateDestinationFAQs } from '../../../src/lib/gemini';
import { toast } from 'sonner';

interface Props {
    onBack?: () => void;
    onDone?: () => void;
}

const LADAKH_DEFAULTS: FAQItem[] = [
    { q: 'What is the best time to visit Leh Ladakh?', a: 'The best time to visit Leh Ladakh is from mid-May to September when the roads are open and weather is pleasant.' },
    { q: 'Which is the best tourist vehicle for Ladakh?', a: 'For Ladakh\'s terrain, 4x4 SUVs like Scorpio, Innova, or Tempo Travellers for larger groups are best suited.' },
    { q: 'How to prevent altitude sickness (AMS)?', a: 'Acclimatize in Leh for the first 24-48 hours. Hydrate well, avoid strenuous physical activity, and carry Diamox if prescribed.' },
    { q: 'Is oxygen cylinder required for Ladakh?', a: 'Hotels in Leh have oxygen cylinders available, and we carry portable oxygen support in our private vehicles for high-altitude passes.' },
];

const GENERAL_DEFAULTS: FAQItem[] = [
    { q: 'What is the best time to visit this destination?', a: 'The best time depends on the local season. Generally, autumn through spring offers the most pleasant sightseeing weather.' },
    { q: 'What kind of transport is provided?', a: 'We provide private comfortable tourist vehicles (SUV, Sedan, or Tempo Traveller matched to your group size) with experienced local drivers.' },
    { q: 'Are meals included in the package?', a: 'Meals follow your selected package dining plan (CP, MAP, AP, or AI) as specified in the inclusions section.' },
    { q: 'What is the cancellation policy for this tour?', a: 'Free cancellation or flexible rescheduling policies follow the Terms & Conditions attached to your quote.' },
];

const withStableIds = (list: FAQItem[]): FAQItem[] =>
    list.map(item => ({
        id: item.id || createSafeId('faq'),
        q: item.q || '',
        a: item.a || '',
    }));

export const StepFAQs: React.FC<Props> = ({ onBack, onDone }) => {
    const { faqs, setFaqs, tripDetails, items } = useItinerary();
    const { masterLocations } = useData();
    const [isGeneratingFaqs, setIsGeneratingFaqs] = useState(false);

    const destinationName =
        masterLocations?.find((l: any) => String(l.id) === String(tripDetails.destination))?.name ||
        tripDetails.destination ||
        '';

    const isLadakh =
        destinationName.toLowerCase().includes('ladakh') ||
        destinationName.toLowerCase().includes('leh') ||
        tripDetails.title.toLowerCase().includes('ladakh') ||
        tripDetails.title.toLowerCase().includes('leh');

    const totalTravelers = (tripDetails.adults || 2) + (tripDetails.children || 0);
    const guestStr = `${tripDetails.adults || 2} Adults${tripDetails.children ? `, ${tripDetails.children} Children` : ''}`;

    const handleAdd = () => {
        setFaqs(prev => [...prev, { id: createSafeId('faq'), q: '', a: '' }]);
    };

    const handleUpdate = (index: number, key: 'q' | 'a', value: string) => {
        setFaqs(prev =>
            prev.map((item, idx) =>
                idx === index ? { ...item, id: item.id || createSafeId('faq'), [key]: value } : item
            )
        );
    };

    const handleDelete = (index: number) => {
        setFaqs(prev => prev.filter((_, idx) => idx !== index));
        toast.success('FAQ removed');
    };

    const handleMove = (index: number, direction: 'up' | 'down') => {
        setFaqs(prev => {
            const list = [...prev];
            const targetIdx = direction === 'up' ? index - 1 : index + 1;
            if (targetIdx < 0 || targetIdx >= list.length) return prev;
            const temp = list[index];
            list[index] = list[targetIdx];
            list[targetIdx] = temp;
            return list;
        });
    };

    const handleResetToDefaults = () => {
        const defaults = withStableIds(isLadakh ? LADAKH_DEFAULTS : GENERAL_DEFAULTS);
        setFaqs(defaults);
        toast.success(`Populated ${isLadakh ? 'Leh/Ladakh' : 'general'} default FAQs!`);
    };

    const handleGenerateAiFaqs = async () => {
        if (!destinationName && (!tripDetails.destinations || tripDetails.destinations.length === 0)) {
            toast.error('Please select a destination in Trip Setup first.');
            return;
        }
        setIsGeneratingFaqs(true);
        const toastId = toast.loading(`Generating tailored FAQs for ${destinationName}...`);
        try {
            const transportItem = items.find(i => i.type === 'transport');
            const vehicleName = transportItem?.title || undefined;

            const destinationsList = (tripDetails.destinations || []).map(d => {
                const locName = masterLocations?.find(l => String(l.id) === String(d.locationId))?.name || 'Destination';
                return { name: locName, nights: d.nights };
            });

            const aiFaqs = await generateDestinationFAQs({
                destination: destinationName,
                destinationsList: destinationsList.length > 0 ? destinationsList : undefined,
                days: tripDetails.days,
                travelers: guestStr,
                tripStyle: tripDetails.title || 'Custom Tour',
                included: tripDetails.included || [],
                notIncluded: tripDetails.notIncluded || [],
                items: items || [],
                vehicleName,
            });

            if (aiFaqs && Array.isArray(aiFaqs) && aiFaqs.length > 0) {
                setFaqs(withStableIds(aiFaqs));
                toast.success(`Generated ${aiFaqs.length} tailored FAQs grounded in itinerary & terms!`, { id: toastId });
            } else {
                toast.error('Could not generate FAQs, loaded defaults.', { id: toastId });
                handleResetToDefaults();
            }
        } catch (err: any) {
            toast.error(err?.message || 'AI FAQ Generation failed', { id: toastId });
        } finally {
            setIsGeneratingFaqs(false);
        }
    };

    const handleNext = () => {
        const hasEmpty = faqs.some(f => !f.q.trim() || !f.a.trim());
        if (hasEmpty) {
            toast.warning('Some FAQs have empty questions or answers. Please fill or delete them.');
        }
        onDone?.();
    };

    return (
        <div className="min-h-full p-6 md:p-10 flex flex-col max-w-4xl mx-auto">
            {/* Title Block */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div>
                    <p className="text-xs font-black text-amber-600 uppercase tracking-widest mb-1">
                        Step 3 of 5 · Traveler FAQs
                    </p>
                    <h2 className="text-2xl font-black text-stone-900 leading-tight">Package FAQs</h2>
                    <p className="text-sm text-stone-500 mt-1">
                        Configure reassuring questions and answers shown on your web proposal and client brochure.
                    </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={handleGenerateAiFaqs}
                        disabled={isGeneratingFaqs}
                        className="flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-95"
                    >
                        <Sparkles size={13} className={isGeneratingFaqs ? 'animate-spin' : ''} />
                        {isGeneratingFaqs ? 'Analyzing Itinerary…' : 'AI Generate Tailored FAQs'}
                    </button>
                    <button
                        type="button"
                        onClick={handleResetToDefaults}
                        className="flex items-center gap-1.5 px-4 py-2.5 border border-stone-200 hover:border-amber-400 bg-white text-stone-700 hover:text-amber-600 rounded-xl text-xs font-bold shadow-sm transition-all"
                    >
                        <RotateCcw size={13} />
                        Reset Defaults
                    </button>
                </div>
            </div>

            {/* Context Badge */}
            <div className="mb-6 bg-gradient-to-r from-violet-50/80 to-amber-50/60 border border-violet-100 rounded-2xl p-3.5 flex items-center justify-between gap-3 text-xs text-stone-600">
                <div className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-violet-600 shrink-0" />
                    <span>
                        AI FAQ Generator synchronizes with your <strong>{tripDetails.days}-day plan</strong>,{' '}
                        <strong>{items.length} services</strong>, and{' '}
                        <strong>{(tripDetails.included || []).length} inclusions / {(tripDetails.notIncluded || []).length} exclusions</strong>.
                    </span>
                </div>
                <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-white font-bold text-[10px] text-violet-700 border border-violet-200">
                    {totalTravelers} Guests
                </span>
            </div>

            {/* FAQs List */}
            <div className="flex-1 space-y-4 mb-8">
                {faqs.length > 0 ? (
                    faqs.map((faq, idx) => {
                        const rowKey = faq.id || `faq-row-${idx}`;
                        const qId = `${rowKey}-q`;
                        const aId = `${rowKey}-a`;

                        return (
                            <div
                                key={rowKey}
                                className="bg-white rounded-2xl border border-stone-200 p-5 shadow-sm space-y-3 relative group hover:border-amber-400/60 hover:shadow-md transition-all"
                            >
                                <div className="absolute right-4 top-4 flex items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => handleMove(idx, 'up')}
                                        disabled={idx === 0}
                                        aria-label={`Move FAQ ${idx + 1} up`}
                                        className="p-1.5 hover:bg-stone-100 rounded-lg text-stone-400 hover:text-stone-700 disabled:opacity-30 transition-colors"
                                    >
                                        <ArrowUp size={15} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleMove(idx, 'down')}
                                        disabled={idx === faqs.length - 1}
                                        aria-label={`Move FAQ ${idx + 1} down`}
                                        className="p-1.5 hover:bg-stone-100 rounded-lg text-stone-400 hover:text-stone-700 disabled:opacity-30 transition-colors"
                                    >
                                        <ArrowDown size={15} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleDelete(idx)}
                                        aria-label={`Remove FAQ ${idx + 1}`}
                                        className="p-1.5 hover:bg-red-50 rounded-lg text-red-400 hover:text-red-600 transition-colors"
                                    >
                                        <Trash2 size={15} />
                                    </button>
                                </div>

                                <div className="space-y-1.5 pr-24">
                                    <label htmlFor={qId} className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-stone-400">
                                        <HelpCircle size={12} className="text-amber-500" /> FAQ Question #{idx + 1}
                                    </label>
                                    <input
                                        id={qId}
                                        type="text"
                                        value={faq.q}
                                        onChange={e => handleUpdate(idx, 'q', e.target.value)}
                                        placeholder="e.g. What is the cancellation policy?"
                                        className="w-full bg-stone-50/50 border border-stone-200 rounded-xl px-4 py-2.5 font-bold text-sm text-stone-900 focus:ring-2 focus:ring-amber-400 focus:border-transparent outline-none transition-all placeholder:font-normal placeholder:text-stone-400"
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label htmlFor={aId} className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-stone-400">
                                        Answer Details
                                    </label>
                                    <textarea
                                        id={aId}
                                        value={faq.a}
                                        onChange={e => handleUpdate(idx, 'a', e.target.value)}
                                        placeholder="Provide a clear, detailed answer here..."
                                        rows={3}
                                        className="w-full bg-stone-50/50 border border-stone-200 rounded-xl px-4 py-2.5 font-medium text-sm text-stone-900 focus:ring-2 focus:ring-amber-400 focus:border-transparent outline-none transition-all placeholder:font-normal placeholder:text-stone-400 resize-y leading-relaxed"
                                    />
                                </div>
                            </div>
                        );
                    })
                ) : (
                    <div className="bg-white border border-dashed border-stone-300 rounded-3xl p-12 text-center flex flex-col items-center justify-center gap-3">
                        <HelpCircle size={36} className="text-stone-300" />
                        <div>
                            <p className="font-bold text-stone-700">No FAQs added yet</p>
                            <p className="text-xs text-stone-400 max-w-xs mx-auto mt-1">
                                Add custom FAQs or click &quot;AI Generate Tailored FAQs&quot; / &quot;Reset Defaults&quot; above.
                            </p>
                        </div>
                    </div>
                )}

                <button
                    type="button"
                    onClick={handleAdd}
                    className="w-full flex items-center justify-center gap-2 py-3 border-2 border-dashed border-stone-300 hover:border-amber-400 hover:bg-amber-50 rounded-2xl text-stone-500 hover:text-amber-600 transition-all text-xs font-bold"
                >
                    <Plus size={15} />
                    Add Custom FAQ Question
                </button>
            </div>

            {/* Navigation Buttons */}
            <div className="flex justify-between items-center gap-4 pt-6 border-t border-stone-200">
                <button
                    type="button"
                    onClick={onBack}
                    className="flex items-center gap-2 px-5 py-3 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold rounded-xl text-sm transition-all"
                >
                    <ArrowLeft size={16} />
                    Back to Board
                </button>
                <button
                    type="button"
                    onClick={handleNext}
                    className="flex items-center gap-2 px-6 py-3 bg-stone-900 hover:bg-stone-700 text-white font-black rounded-xl shadow transition-all active:scale-95 text-sm"
                >
                    Continue to Pricing
                    <ArrowRight size={16} />
                </button>
            </div>
        </div>
    );
};
