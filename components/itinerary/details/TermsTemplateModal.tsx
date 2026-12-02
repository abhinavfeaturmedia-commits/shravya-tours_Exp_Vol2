import React, { useId, useState } from 'react';
import { BookOpen, Check, FileText, Plus, Search, X } from 'lucide-react';
import { MasterTermsTemplate } from '../../../types';
import { NativeDialog } from '../../ui/NativeDialog';
import { cleanHtmlToPlainText } from './TripDetailsShared';

interface TermsTemplateModalProps {
    isOpen: boolean;
    onClose: () => void;
    activeTermsTemplates: MasterTermsTemplate[];
    selectedTemplateIds: string[];
    setSelectedTemplateIds: React.Dispatch<React.SetStateAction<string[]>>;
    isTemplateInTerms: (tmpl: MasterTermsTemplate) => boolean;
    onApplySelected: (mode: 'append' | 'replace') => void;
}

export const TermsTemplateModal: React.FC<TermsTemplateModalProps> = ({
    isOpen,
    onClose,
    activeTermsTemplates,
    selectedTemplateIds,
    setSelectedTemplateIds,
    isTemplateInTerms,
    onApplySelected,
}) => {
    const [termsSearch, setTermsSearch] = useState('');
    const [termsFilterCat, setTermsFilterCat] = useState<string>('All');
    const titleId = useId();
    const searchId = useId();

    const filteredTemplates = activeTermsTemplates.filter(t => {
        const matchCat = termsFilterCat === 'All' || t.category === termsFilterCat;
        const query = termsSearch.toLowerCase();
        const matchTitle = t.title?.toLowerCase().includes(query);
        const matchContent = cleanHtmlToPlainText(t.content).toLowerCase().includes(query);
        const matchCatText = t.category?.toLowerCase().includes(query);
        return matchCat && (matchTitle || matchContent || matchCatText);
    });

    return (
        <NativeDialog
            isOpen={isOpen}
            onClose={onClose}
            ariaLabelledBy={titleId}
            className="max-w-2xl w-full max-h-[85vh] rounded-3xl bg-white border border-stone-200 shadow-2xl flex flex-col overflow-hidden"
        >
            {/* Modal Header */}
            <div className="p-5 border-b border-stone-100 flex items-center justify-between bg-stone-50/50 shrink-0">
                <div className="flex items-center gap-3">
                    <div className="size-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
                        <BookOpen size={20} />
                    </div>
                    <div>
                        <h3 id={titleId} className="text-base font-black text-stone-900">
                            Master Terms &amp; Conditions
                        </h3>
                        <p className="text-xs text-stone-500">
                            Select pre-configured policy templates from Masters to insert into this package.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close Terms dialog"
                    className="p-2 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-xl transition-colors"
                >
                    <X size={18} />
                </button>
            </div>

            {/* Filter & Search Bar */}
            <div className="p-4 border-b border-stone-100 space-y-3 bg-white shrink-0">
                <div className="relative">
                    <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
                    <label htmlFor={searchId} className="sr-only">Search terms templates</label>
                    <input
                        id={searchId}
                        type="text"
                        value={termsSearch}
                        onChange={e => setTermsSearch(e.target.value)}
                        placeholder="Search policy name, cancellation rules, payment terms..."
                        className="w-full pl-9 pr-8 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                    />
                    {termsSearch && (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => setTermsSearch('')}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
                        >
                            <X size={13} />
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs hide-scrollbar">
                    {['All', 'Booking & Payment', 'Cancellation Policy', 'Travel Insurance', 'Pricing & Inclusions', 'Other'].map(cat => {
                        const isSelected = termsFilterCat === cat;
                        return (
                            <button
                                key={cat}
                                type="button"
                                onClick={() => setTermsFilterCat(cat)}
                                className={`px-2.5 py-1 rounded-lg font-bold text-xs whitespace-nowrap transition-all ${
                                    isSelected
                                        ? 'bg-stone-900 text-white'
                                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                                }`}
                            >
                                {cat}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* List */}
            <div className="p-4 overflow-y-auto space-y-2.5 flex-1 custom-scrollbar bg-stone-50/40">
                {filteredTemplates.map(tmpl => {
                    const isChecked = selectedTemplateIds.includes(tmpl.id);
                    const alreadyInTerms = isTemplateInTerms(tmpl);
                    const cleanContent = cleanHtmlToPlainText(tmpl.content);

                    return (
                        <button
                            key={tmpl.id}
                            type="button"
                            onClick={() => {
                                setSelectedTemplateIds(prev =>
                                    prev.includes(tmpl.id) ? prev.filter(id => id !== tmpl.id) : [...prev, tmpl.id]
                                );
                            }}
                            className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-start gap-3 ${
                                isChecked
                                    ? 'bg-amber-50/80 border-amber-400 shadow-xs'
                                    : 'bg-white border-stone-200 hover:border-amber-300'
                            }`}
                        >
                            <span
                                className={`mt-0.5 size-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                    isChecked ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white border-stone-300'
                                }`}
                            >
                                {isChecked && <Check size={12} strokeWidth={3} />}
                            </span>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap mb-1">
                                    <span className="text-xs font-black text-stone-900">{tmpl.title}</span>
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">
                                        {tmpl.category}
                                    </span>
                                    {alreadyInTerms && (
                                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 flex items-center gap-0.5">
                                            <Check size={10} /> In Itinerary
                                        </span>
                                    )}
                                </div>
                                <p className="text-[11px] text-stone-500 font-mono whitespace-pre-line line-clamp-3 bg-stone-50 p-2 rounded-xl border border-stone-100">
                                    {cleanContent || 'No content preview available'}
                                </p>
                            </div>
                        </button>
                    );
                })}

                {activeTermsTemplates.length === 0 && (
                    <div className="text-center py-12 space-y-3">
                        <FileText size={32} className="mx-auto text-stone-300" />
                        <p className="text-xs text-stone-500 font-bold">No Terms &amp; Conditions templates found in Masters.</p>
                        <a
                            href="/admin/masters?tab=terms"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 text-white rounded-xl text-xs font-bold hover:bg-amber-600 transition-colors"
                        >
                            <Plus size={12} /> Create Templates in Masters
                        </a>
                    </div>
                )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-stone-100 bg-white flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
                <div className="text-xs font-bold text-stone-500">
                    {selectedTemplateIds.length} of {activeTermsTemplates.length} templates selected
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex-1 sm:flex-none px-4 py-2 border border-stone-200 text-stone-600 hover:bg-stone-50 text-xs font-bold rounded-xl transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        disabled={selectedTemplateIds.length === 0}
                        onClick={() => onApplySelected('replace')}
                        className="flex-1 sm:flex-none px-3.5 py-2 border border-amber-300 text-amber-700 hover:bg-amber-50 text-xs font-bold rounded-xl transition-all disabled:opacity-50"
                    >
                        Replace All
                    </button>
                    <button
                        type="button"
                        disabled={selectedTemplateIds.length === 0}
                        onClick={() => onApplySelected('append')}
                        className="flex-1 sm:flex-none px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl shadow-xs transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
                    >
                        <Plus size={13} />
                        <span>Append to Terms</span>
                    </button>
                </div>
            </div>
        </NativeDialog>
    );
};
