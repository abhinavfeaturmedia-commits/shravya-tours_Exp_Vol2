import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    PhoneCall, AlertTriangle, FileClock, CheckCircle2,
    MessageCircle, ArrowUpRight, Sun, Sparkles
} from 'lucide-react';
import { Booking, FollowUp, Lead, Proposal } from '../../types';
import { addDaysToDateStr, todayDateStr, toPlainDateYMD } from '../../utils/tourReadiness';
import { buildWhatsAppChatUrl } from '../../utils/celebrationUtils';

export interface MorningHuddleCardProps {
    leads: Lead[];
    bookings: Booking[];
    followUps: FollowUp[];
    proposals: Proposal[];
    onMarkFollowUpDone?: (followUpId: string) => void;
    effectiveScope?: 'all' | 'department' | 'assigned';
    currentStaffId?: string;
}

function getNetPaidAmount(b: Booking): number {
    const paid = (b.transactions || [])
        .filter((t: any) => t.type === 'Payment' && t.status === 'Verified')
        .reduce((s: number, t: any) => s + (Number(t.amount) || 0), 0);
    const refunded = (b.transactions || [])
        .filter((t: any) => t.type === 'Refund' && t.status === 'Verified')
        .reduce((s: number, t: any) => s + (Number(t.amount) || 0), 0);
    return Math.max(0, paid - refunded);
}

function daysBetweenCalendar(fromYmd: string, toYmd: string): number {
    const [fy, fm, fd] = fromYmd.split('-').map(Number);
    const [ty, tm, td] = toYmd.split('-').map(Number);
    return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

export const MorningHuddleCard: React.FC<MorningHuddleCardProps> = ({
    leads,
    bookings,
    followUps,
    proposals,
    onMarkFollowUpDone,
    effectiveScope = 'all',
    currentStaffId,
}) => {
    const navigate = useNavigate();
    const today = todayDateStr();
    const in48Hours = addDaysToDateStr(today, 2) || today;
    const threeDaysAgo = addDaysToDateStr(today, -3) || today;

    const leadMap = useMemo(() => {
        const m = new Map<string, Lead>();
        for (const l of leads || []) m.set(String(l.id), l);
        return m;
    }, [leads]);

    // Bucket 1: Calls / Follow-Ups Due Today or Overdue
    const callsDueToday = useMemo(() => {
        return (followUps || [])
            .filter(f => {
                if (f.status !== 'Pending' && f.status !== 'Scheduled') return false;
                const fYmd = toPlainDateYMD(f.scheduledAt);
                if (!fYmd || fYmd > today) return false;
                if (effectiveScope !== 'all') {
                    const hasScopedLead = f.leadId && leadMap.has(String(f.leadId));
                    const isMine = currentStaffId && f.assignedTo && String(f.assignedTo) === String(currentStaffId);
                    if (!hasScopedLead && !isMine) return false;
                }
                return true;
            })
            .map(f => {
                const fYmd = toPlainDateYMD(f.scheduledAt) || today;
                const isOverdue = fYmd < today;
                const lead = f.leadId ? leadMap.get(String(f.leadId)) : undefined;
                return {
                    ...f,
                    isOverdue,
                    fYmd,
                    lead,
                    displayName: lead?.name || f.leadName || 'Lead Follow-up',
                };
            })
            .sort((a, b) => {
                if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
                return new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime();
            });
    }, [followUps, today, effectiveScope, leadMap, currentStaffId]);

    // Bucket 2: Trips Leaving in 48 Hours
    const tripsLeavingSoon = useMemo(() => {
        return (bookings || [])
            .filter(b => {
                if (b.status === 'Cancelled' || b.liveStatus === 'Cancelled') return false;
                const bYmd = toPlainDateYMD(b.date);
                if (!bYmd) return false;
                return bYmd >= today && bYmd <= in48Hours;
            })
            .map(b => {
                const bYmd = toPlainDateYMD(b.date) || today;
                const daysAway = daysBetweenCalendar(today, bYmd);
                const netPaid = getNetPaidAmount(b);
                const balance = Math.max(0, (Number(b.amount) || 0) - netPaid);
                const hasDriver = Boolean(
                    b.driverName ||
                    b.supplierBookings?.some(sb => sb.serviceType?.includes('Transport') && sb.driverName)
                );
                const warnings: string[] = [];
                if (!hasDriver) warnings.push('No Driver');
                if (balance > 0) warnings.push(`Bal ₹${Math.round(balance / 1000)}k`);
                if (b.status === 'Pending') warnings.push('Pending');

                return {
                    booking: b,
                    daysAway,
                    dayLabel: daysAway === 0 ? 'Today' : daysAway === 1 ? 'Tomorrow' : 'In 2 Days',
                    warnings,
                };
            })
            .sort((a, b) => a.daysAway - b.daysAway);
    }, [bookings, today, in48Hours]);

    // Bucket 3: Hot Quotes Waiting 3+ Days
    const staleQuotes = useMemo(() => {
        return (proposals || [])
            .filter(p => {
                if (p.status !== 'Sent') return false;
                const pYmd = toPlainDateYMD(p.createdAt);
                if (!pYmd || pYmd > threeDaysAgo) return false;
                const lead = p.leadId ? leadMap.get(String(p.leadId)) : undefined;
                if (effectiveScope !== 'all' && !lead) return false;
                if (lead && (lead.status === 'Converted' || lead.status === 'Cold')) return false;
                return true;
            })
            .map(p => {
                const pYmd = toPlainDateYMD(p.createdAt) || threeDaysAgo;
                const daysWaiting = Math.max(3, daysBetweenCalendar(pYmd, today));
                const lead = p.leadId ? leadMap.get(String(p.leadId)) : undefined;
                return {
                    proposal: p,
                    lead,
                    daysWaiting,
                };
            })
            .sort((a, b) => b.daysWaiting - a.daysWaiting);
    }, [proposals, threeDaysAgo, today, leadMap, effectiveScope]);

    const totalActionItems = callsDueToday.length + tripsLeavingSoon.length + staleQuotes.length;

    return (
        <section
            aria-label="60-Second Morning Huddle"
            className="bg-white dark:bg-[#1A2633] rounded-3xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                    <div className="size-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shadow-xs shrink-0">
                        <Sun size={18} aria-hidden="true" />
                    </div>
                    <div>
                        <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                            60-Second Morning Huddle
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                {totalActionItems} Action{totalActionItems === 1 ? '' : 's'} Today
                            </span>
                        </h2>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Your daily 3-bucket priority board — calls due, upcoming departures, and quotes needing a nudge.
                        </p>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Bucket 1: Calls Due Today */}
                <div className="rounded-2xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-900 dark:text-white">
                                <PhoneCall size={15} aria-hidden="true" className="text-blue-600 dark:text-blue-400" />
                                Calls Due Today
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                callsDueToday.length > 0
                                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            }`}>
                                {callsDueToday.length}
                            </span>
                        </div>

                        {callsDueToday.length === 0 ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400 py-3 flex items-center gap-1.5">
                                <Sparkles size={14} aria-hidden="true" className="text-emerald-500" />
                                All follow-ups caught up for today!
                            </p>
                        ) : (
                            <div className="space-y-2">
                                {callsDueToday.slice(0, 4).map(item => (
                                    <div
                                        key={item.id}
                                        className="p-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => item.leadId && navigate(`/admin/leads?id=${encodeURIComponent(item.leadId)}`)}
                                            className="min-w-0 flex-1 text-left group"
                                        >
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate group-hover:text-primary">
                                                    {item.displayName}
                                                </span>
                                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                                                    item.isOverdue
                                                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                                        : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                                }`}>
                                                    {item.isOverdue ? 'Overdue' : 'Today'}
                                                </span>
                                            </div>
                                            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                                {item.type}: {item.description || 'Follow-up scheduled'}
                                            </p>
                                        </button>
                                        {onMarkFollowUpDone && (
                                            <button
                                                type="button"
                                                onClick={() => onMarkFollowUpDone(item.id)}
                                                title="Mark follow-up done"
                                                aria-label={`Mark follow-up with ${item.displayName} done`}
                                                className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors shrink-0"
                                            >
                                                <CheckCircle2 size={16} />
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => navigate('/admin/leads?filter=overdue')}
                        className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 self-start"
                    >
                        <span>Open Leads Agenda</span>
                        <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                </div>

                {/* Bucket 2: Trips Leaving in 48 Hours */}
                <div className="rounded-2xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-900 dark:text-white">
                                <AlertTriangle size={15} aria-hidden="true" className="text-amber-600 dark:text-amber-400" />
                                Trips Leaving in 48h
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                tripsLeavingSoon.length > 0
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                    : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            }`}>
                                {tripsLeavingSoon.length}
                            </span>
                        </div>

                        {tripsLeavingSoon.length === 0 ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                                No departures scheduled in the next 48 hours.
                            </p>
                        ) : (
                            <div className="space-y-2">
                                {tripsLeavingSoon.slice(0, 4).map(({ booking, dayLabel, warnings }) => (
                                    <button
                                        key={booking.id}
                                        type="button"
                                        onClick={() => navigate(`/admin/bookings?id=${encodeURIComponent(booking.id)}`)}
                                        className="w-full text-left p-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 hover:border-amber-400 transition-colors"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                                {booking.customer} · {booking.title}
                                            </span>
                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 shrink-0">
                                                {dayLabel}
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1 mt-1">
                                            {warnings.length > 0 ? (
                                                warnings.map(w => (
                                                    <span key={w} className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                                                        {w}
                                                    </span>
                                                ))
                                            ) : (
                                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                                                    Ready to Depart
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => navigate('/admin/operations')}
                        className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-1 self-start"
                    >
                        <span>Check Operations Board</span>
                        <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                </div>

                {/* Bucket 3: Hot Quotes Waiting 3+ Days */}
                <div className="rounded-2xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-900 dark:text-white">
                                <FileClock size={15} aria-hidden="true" className="text-purple-600 dark:text-purple-400" />
                                Quotes Waiting 3+ Days
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                staleQuotes.length > 0
                                    ? 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
                                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            }`}>
                                {staleQuotes.length}
                            </span>
                        </div>

                        {staleQuotes.length === 0 ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                                No sent quotes waiting over 3 days without a response!
                            </p>
                        ) : (
                            <div className="space-y-2">
                                {staleQuotes.slice(0, 4).map(({ proposal, lead, daysWaiting }) => {
                                    const waUrl = lead
                                        ? buildWhatsAppChatUrl(
                                              lead.whatsapp || lead.phone,
                                              `Hi ${lead.name}! Just checking in on the "${proposal.title}" quote we shared ${daysWaiting} days ago. Would you like any tweaks to the hotels or price?`
                                          )
                                        : null;
                                    return (
                                        <div
                                            key={proposal.id}
                                            className="p-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2"
                                        >
                                            <button
                                                type="button"
                                                onClick={() => navigate(`/admin/proposals/${encodeURIComponent(proposal.id)}`)}
                                                className="min-w-0 flex-1 text-left group"
                                            >
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate group-hover:text-purple-600">
                                                        {lead?.name || proposal.title}
                                                    </span>
                                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300 shrink-0">
                                                        {daysWaiting}d ago
                                                    </span>
                                                </div>
                                                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                                    {proposal.title}
                                                </p>
                                            </button>
                                            {waUrl && (
                                                <a
                                                    href={waUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    title="Nudge client on WhatsApp"
                                                    aria-label={`Follow up with ${lead?.name} on WhatsApp`}
                                                    className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors shrink-0"
                                                >
                                                    <MessageCircle size={16} />
                                                </a>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => navigate('/admin/proposals')}
                        className="text-[11px] font-bold text-purple-600 dark:text-purple-400 hover:underline inline-flex items-center gap-1 self-start"
                    >
                        <span>View All Proposals</span>
                        <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                </div>
            </div>
        </section>
    );
};
