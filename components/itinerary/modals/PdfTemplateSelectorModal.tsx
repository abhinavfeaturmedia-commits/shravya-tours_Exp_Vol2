import React, { useEffect, useId, useRef, useState } from 'react';
import { BookOpen, Briefcase, Check, Download, Loader2, Sparkles, X, Zap } from 'lucide-react';
import {
    ItineraryPdfTemplateId,
    PDF_TEMPLATE_OPTIONS,
    PdfTemplateOptionMeta,
} from '../../../utils/itineraryPdfGenerator';

interface PdfTemplateSelectorModalProps {
    isOpen: boolean;
    initialTemplateId?: ItineraryPdfTemplateId;
    isGenerating?: boolean;
    onClose: () => void;
    onConfirmDownload: (templateId: ItineraryPdfTemplateId) => void;
}

const TEMPLATE_ICONS: Record<ItineraryPdfTemplateId, React.ReactNode> = {
    portfolio: <Briefcase size={16} />,
    magazine: <BookOpen size={16} />,
    express: <Zap size={16} />,
};

/**
 * Mini CSS-only layout preview showing the real Shrawello template structure
 * so team members can recognize each style at a glance before downloading.
 */
const TemplateMiniPreview: React.FC<{ option: PdfTemplateOptionMeta }> = ({ option }) => {
    const { id, primaryHex, accentHex, surfaceHex } = option;

    if (id === 'magazine') {
        return (
            <div
                className="w-full h-28 rounded-xl border border-stone-200 p-2 flex flex-col gap-1.5 overflow-hidden shadow-inner"
                style={{ backgroundColor: '#FFFFFF' }}
                aria-hidden="true"
            >
                {/* Full-bleed cover simulation */}
                <div className="relative h-14 rounded-lg overflow-hidden p-2 flex flex-col justify-between" style={{ backgroundColor: primaryHex }}>
                    <span className="inline-block w-12 h-2 rounded-full" style={{ backgroundColor: accentHex }} />
                    <div className="bg-white/95 rounded px-1.5 py-1 shadow-xs">
                        <div className="w-20 h-1.5 rounded" style={{ backgroundColor: primaryHex }} />
                        <div className="w-12 h-1 rounded mt-1 opacity-60" style={{ backgroundColor: accentHex }} />
                    </div>
                </div>
                {/* Editorial 2-column story + photo preview */}
                <div className="grid grid-cols-3 gap-1.5 flex-1">
                    <div className="col-span-2 rounded p-1.5 flex flex-col gap-1" style={{ backgroundColor: surfaceHex }}>
                        <div className="w-10 h-1.5 rounded" style={{ backgroundColor: primaryHex }} />
                        <div className="w-full h-1 rounded bg-slate-300" />
                        <div className="w-4/5 h-1 rounded bg-slate-300" />
                    </div>
                    <div className="rounded opacity-90" style={{ backgroundColor: accentHex }} />
                </div>
            </div>
        );
    }

    if (id === 'express') {
        return (
            <div
                className="w-full h-28 rounded-xl border border-stone-200 p-2 flex flex-col gap-1.5 overflow-hidden shadow-inner"
                style={{ backgroundColor: '#FFFFFF' }}
                aria-hidden="true"
            >
                {/* Split Navy Header + Orange Price Hero */}
                <div className="grid grid-cols-3 gap-1.5 h-8">
                    <div className="col-span-2 rounded-md p-1.5 flex flex-col justify-center gap-1" style={{ backgroundColor: primaryHex }}>
                        <div className="w-14 h-1.5 rounded bg-white/90" />
                        <div className="w-10 h-1 rounded bg-white/50" />
                    </div>
                    <div className="rounded-md p-1.5 flex flex-col items-center justify-center gap-1" style={{ backgroundColor: accentHex }}>
                        <div className="w-8 h-2 rounded bg-white" />
                        <div className="w-6 h-1 rounded bg-white/75" />
                    </div>
                </div>
                {/* Compact 1-line-per-day table preview */}
                <div className="flex-1 rounded-md border border-slate-200 p-1.5 flex flex-col gap-1" style={{ backgroundColor: surfaceHex }}>
                    <div className="h-2 rounded-xs w-full" style={{ backgroundColor: primaryHex }} />
                    <div className="h-1.5 rounded-xs w-full bg-slate-200" />
                    <div className="h-1.5 rounded-xs w-full bg-white" />
                    <div className="h-1.5 rounded-xs w-full bg-slate-200" />
                </div>
            </div>
        );
    }

    // Default: Executive Portfolio
    return (
        <div
            className="w-full h-28 rounded-xl border border-stone-200 p-2 flex flex-col gap-1.5 overflow-hidden shadow-inner"
            style={{ backgroundColor: surfaceHex }}
            aria-hidden="true"
        >
            {/* Split Dark Coastal Ink + Photo Hero */}
            <div className="grid grid-cols-5 h-10 rounded-lg overflow-hidden">
                <div className="col-span-3 p-1.5 flex flex-col justify-between" style={{ backgroundColor: primaryHex }}>
                    <div className="w-10 h-1 rounded" style={{ backgroundColor: accentHex }} />
                    <div className="w-16 h-1.5 rounded bg-white" />
                    <div className="w-12 h-1 rounded bg-white/60" />
                </div>
                <div className="col-span-2 opacity-85" style={{ backgroundColor: accentHex }} />
            </div>
            {/* 4 Snapshot KPI boxes */}
            <div className="grid grid-cols-4 gap-1 h-4">
                {[0, 1, 2, 3].map((k) => (
                    <div
                        key={k}
                        className="rounded-xs border border-stone-200 bg-white"
                        style={k === 3 ? { borderColor: accentHex, backgroundColor: '#FDFAF2' } : undefined}
                    />
                ))}
            </div>
            {/* Formal table preview */}
            <div className="flex-1 rounded-md border border-stone-200 bg-white p-1 flex flex-col gap-1">
                <div className="h-2 rounded-xs w-full" style={{ backgroundColor: primaryHex }} />
                <div className="h-1.5 rounded-xs w-11/12 bg-stone-200" />
                <div className="h-1.5 rounded-xs w-10/12 bg-stone-100" />
            </div>
        </div>
    );
};

export const PdfTemplateSelectorModal: React.FC<PdfTemplateSelectorModalProps> = ({
    isOpen,
    initialTemplateId = 'portfolio',
    isGenerating = false,
    onClose,
    onConfirmDownload,
}) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const pressedOutsideRef = useRef(false);
    const titleId = useId();
    const [selectedId, setSelectedId] = useState<ItineraryPdfTemplateId>(initialTemplateId);

    useEffect(() => {
        if (isOpen) {
            setSelectedId(initialTemplateId);
        }
    }, [isOpen, initialTemplateId]);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;

        if (isOpen) {
            if (!dialog.open) {
                dialog.showModal();
            }
        } else if (dialog.open) {
            dialog.close();
        }
    }, [isOpen]);

    // Light-dismiss fallback for browsers without native <dialog closedby="any">
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

        const isOutside = (e: PointerEvent) => {
            const r = dialog.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };

        const onPointerDown = (e: PointerEvent) => {
            pressedOutsideRef.current = isOutside(e);
        };

        const onPointerUp = (e: PointerEvent) => {
            if (pressedOutsideRef.current && isOutside(e)) {
                dialog.close();
            }
            pressedOutsideRef.current = false;
        };

        dialog.addEventListener('pointerdown', onPointerDown);
        dialog.addEventListener('pointerup', onPointerUp);
        return () => {
            dialog.removeEventListener('pointerdown', onPointerDown);
            dialog.removeEventListener('pointerup', onPointerUp);
        };
    }, []);

    const activeOption = PDF_TEMPLATE_OPTIONS.find((o) => o.id === selectedId) || PDF_TEMPLATE_OPTIONS[0];

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            onClose={() => {
                if (dialogRef.current) dialogRef.current.returnValue = '';
                onClose();
            }}
            {...({ closedby: 'any' } as any)}
            className="selector-dialog w-[calc(100%-1.5rem)] max-w-4xl max-h-[92vh] p-0 m-auto bg-white rounded-3xl shadow-2xl border border-stone-200 overflow-hidden"
        >
            <div className="flex flex-col max-h-[92vh]">
                {/* Header */}
                <div className="p-5 sm:px-6 bg-slate-950 text-white flex items-center justify-between gap-4 border-b border-slate-800">
                    <div>
                        <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-amber-400 mb-1">
                            <Sparkles size={12} /> Shrawello Brand Studio
                        </div>
                        <h1 id={titleId} className="text-lg sm:text-xl font-black tracking-tight text-white">
                            Choose Your Itinerary PDF Style
                        </h1>
                        <p className="text-xs text-slate-300 mt-0.5">
                            Pick the presentation style that best fits your guest, then download immediately.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => dialogRef.current?.close()}
                        aria-label="Close template picker"
                        className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* 3 Template Cards */}
                <div className="p-5 sm:p-6 overflow-y-auto bg-stone-50/70">
                    <div role="radiogroup" aria-label="PDF Template Style" className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {PDF_TEMPLATE_OPTIONS.map((option, idx) => {
                            const isSelected = selectedId === option.id;
                            return (
                                <button
                                    key={option.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={isSelected}
                                    autoFocus={isSelected || (idx === 0 && !selectedId)}
                                    onClick={() => setSelectedId(option.id)}
                                    className={`text-left rounded-2xl p-4 transition-all border-2 flex flex-col gap-3 relative ${
                                        isSelected
                                            ? 'bg-white border-amber-500 shadow-lg shadow-amber-500/10 ring-2 ring-amber-400/30'
                                            : 'bg-white/90 border-stone-200 hover:border-stone-300 hover:bg-white'
                                    }`}
                                >
                                    {/* Mini wireframe preview */}
                                    <TemplateMiniPreview option={option} />

                                    {/* Title & Selection indicator */}
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="flex items-center gap-1.5 text-sm font-black text-stone-900">
                                                <span style={{ color: option.accentHex }}>{TEMPLATE_ICONS[option.id]}</span>
                                                {option.name}
                                            </div>
                                            <p className="text-[11px] font-semibold text-stone-500 mt-0.5">{option.subtitle}</p>
                                        </div>
                                        <span
                                            className={`size-6 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                                                isSelected
                                                    ? 'bg-amber-500 border-amber-500 text-white'
                                                    : 'bg-stone-100 border-stone-200 text-transparent'
                                            }`}
                                        >
                                            <Check size={13} strokeWidth={3} />
                                        </span>
                                    </div>

                                    {/* Badges */}
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <span
                                            className="text-[10px] font-bold px-2 py-0.5 rounded-full text-white"
                                            style={{ backgroundColor: option.primaryHex }}
                                        >
                                            {option.pagesLabel}
                                        </span>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200">
                                            {option.bestFor}
                                        </span>
                                    </div>

                                    {/* Bullet highlights */}
                                    <ul className="space-y-1 pt-1 border-t border-stone-100 mt-auto">
                                        {option.highlights.map((hl) => (
                                            <li key={hl} className="text-[11px] text-stone-600 flex items-start gap-1.5 leading-snug">
                                                <span className="mt-1 size-1.5 rounded-full shrink-0" style={{ backgroundColor: option.accentHex }} />
                                                <span>{hl}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Footer Actions */}
                <div className="p-4 sm:px-6 bg-white border-t border-stone-200 flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="text-xs text-stone-500">
                        Selected: <span className="font-black text-stone-900">{activeOption.name}</span> ({activeOption.pagesLabel})
                    </div>
                    <div className="flex items-center gap-2.5 w-full sm:w-auto">
                        <button
                            type="button"
                            onClick={() => dialogRef.current?.close()}
                            disabled={isGenerating}
                            className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl border border-stone-200 text-stone-600 font-bold text-xs hover:bg-stone-50 transition-colors disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={() => onConfirmDownload(selectedId)}
                            disabled={isGenerating}
                            className="flex-1 sm:flex-initial px-5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-white font-black text-xs shadow-lg shadow-slate-900/20 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                            {isGenerating ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                            {isGenerating ? 'Generating PDF...' : `Download ${activeOption.name}`}
                        </button>
                    </div>
                </div>
            </div>
        </dialog>
    );
};
