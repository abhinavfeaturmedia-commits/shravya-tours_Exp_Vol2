import React, { useEffect, useId, useState } from 'react';
import { Bell, Calendar, Clock, MessageCircle, Phone, Mail, X } from 'lucide-react';
import { NativeDialog } from '../ui/NativeDialog';
import { FollowUpType, Lead } from '../../types';
import { addDaysToDateStr, todayDateStr } from '../../utils/tourReadiness';

export interface StageFollowUpDialogProps {
    isOpen: boolean;
    lead: Lead | null;
    newStatus: string;
    onClose: () => void;
    onSchedule: (payload: {
        lead: Lead;
        scheduledAt: string;
        type: FollowUpType;
        description: string;
    }) => Promise<void> | void;
}

const DEFAULT_TIME = '11:00';

export const StageFollowUpDialog: React.FC<StageFollowUpDialogProps> = ({
    isOpen,
    lead,
    newStatus,
    onClose,
    onSchedule,
}) => {
    const titleId = useId();
    const dateInputId = useId();
    const noteInputId = useId();

    const [followUpType, setFollowUpType] = useState<FollowUpType>('Call');
    const [customDateTime, setCustomDateTime] = useState('');
    const [note, setNote] = useState('');
    const [showCustomPicker, setShowCustomPicker] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        if (!isOpen || !lead) return;
        const tomorrow = addDaysToDateStr(todayDateStr(), 1) || todayDateStr();
        setCustomDateTime(`${tomorrow}T${DEFAULT_TIME}`);
        setFollowUpType(newStatus === 'Offer Sent' ? 'WhatsApp' : 'Call');
        setNote(
            newStatus === 'Offer Sent'
                ? `Follow up on quote / offer sent for ${lead.destination || 'trip'}`
                : `Follow up (${newStatus}) regarding ${lead.destination || 'trip inquiry'}`
        );
        setShowCustomPicker(false);
        setIsSaving(false);
    }, [isOpen, lead, newStatus]);

    if (!lead) return null;

    const handleQuickPreset = async (daysFromToday: number) => {
        if (isSaving) return;
        const targetDate = addDaysToDateStr(todayDateStr(), daysFromToday) || todayDateStr();
        setIsSaving(true);
        try {
            await onSchedule({
                lead,
                scheduledAt: `${targetDate}T${DEFAULT_TIME}`,
                type: followUpType,
                description: note.trim() || `Follow up (${newStatus})`,
            });
            onClose();
        } finally {
            setIsSaving(false);
        }
    };

    const handleCustomSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!customDateTime || isSaving) return;
        setIsSaving(true);
        try {
            await onSchedule({
                lead,
                scheduledAt: customDateTime,
                type: followUpType,
                description: note.trim() || `Follow up (${newStatus})`,
            });
            onClose();
        } finally {
            setIsSaving(false);
        }
    };

    const typeChoices: Array<{ value: FollowUpType; label: string; Icon: React.FC<any> }> = [
        { value: 'Call', label: 'Call', Icon: Phone },
        { value: 'WhatsApp', label: 'WhatsApp', Icon: MessageCircle },
        { value: 'Email', label: 'Email', Icon: Mail },
    ];

    return (
        <NativeDialog
            isOpen={isOpen}
            onClose={onClose}
            ariaLabelledBy={titleId}
            closedBy="any"
            className="w-[calc(100%-1.5rem)] max-w-md p-0 m-auto bg-white dark:bg-[#1A2633] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
        >
            <div className="p-5 sm:p-6 space-y-4">
                {/* Header */}
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="size-10 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                            <Bell size={20} aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <h1 id={titleId} className="text-base font-black text-slate-900 dark:text-white leading-tight">
                                Set Next Follow-Up?
                            </h1>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                {lead.name} moved to <span className="font-bold text-primary">{newStatus}</span>
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close reminder dialog"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Channel Selector */}
                <fieldset>
                    <legend className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                        Reminder Channel
                    </legend>
                    <div className="grid grid-cols-3 gap-2">
                        {typeChoices.map(({ value, label, Icon }) => {
                            const selected = followUpType === value;
                            return (
                                <label
                                    key={value}
                                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-all focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-1 ${
                                        selected
                                            ? 'bg-primary/10 border-primary text-primary'
                                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name="stage-followup-type"
                                        value={value}
                                        checked={selected}
                                        onChange={() => setFollowUpType(value)}
                                        className="sr-only"
                                    />
                                    <Icon size={14} aria-hidden="true" />
                                    <span>{label}</span>
                                </label>
                            );
                        })}
                    </div>
                </fieldset>

                {/* Note */}
                <div>
                    <label htmlFor={noteInputId} className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                        Reminder Note
                    </label>
                    <input
                        id={noteInputId}
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="e.g. Check if client reviewed quote"
                        className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary"
                    />
                </div>

                {/* 1-Click Presets */}
                <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        1-Click Quick Schedule (11:00 AM)
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                        <button
                            type="button"
                            autoFocus
                            disabled={isSaving}
                            onClick={() => handleQuickPreset(1)}
                            className="px-3 py-2.5 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold shadow-sm transition-all active:scale-95 disabled:opacity-60"
                        >
                            Tomorrow
                        </button>
                        <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleQuickPreset(2)}
                            className="px-3 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold transition-all active:scale-95 disabled:opacity-60"
                        >
                            In 2 Days
                        </button>
                        <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleQuickPreset(5)}
                            className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all active:scale-95 disabled:opacity-60"
                        >
                            In 5 Days
                        </button>
                    </div>
                </div>

                {/* Custom Picker Toggle & Form */}
                {showCustomPicker ? (
                    <form onSubmit={handleCustomSubmit} className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                        <div>
                            <label htmlFor={dateInputId} className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                                Custom Date &amp; Time
                            </label>
                            <input
                                id={dateInputId}
                                type="datetime-local"
                                required
                                value={customDateTime}
                                onChange={(e) => setCustomDateTime(e.target.value)}
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary"
                            />
                        </div>
                        <div className="flex items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                Skip
                            </button>
                            <button
                                type="submit"
                                disabled={isSaving}
                                className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold shadow-sm flex items-center gap-1.5 disabled:opacity-60"
                            >
                                <Clock size={14} aria-hidden="true" />
                                <span>Save Custom Reminder</span>
                            </button>
                        </div>
                    </form>
                ) : (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <button
                            type="button"
                            onClick={() => setShowCustomPicker(true)}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline px-2 py-1 rounded-lg hover:bg-primary/5"
                        >
                            <Calendar size={14} aria-hidden="true" />
                            <span>Pick Custom Date &amp; Time</span>
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                            Skip for Now
                        </button>
                    </div>
                )}
            </div>
        </NativeDialog>
    );
};
