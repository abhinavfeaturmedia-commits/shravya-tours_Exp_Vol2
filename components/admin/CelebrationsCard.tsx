import React, { useMemo, useState } from 'react';
import { Cake, Heart, History, Plane, MessageCircle, PlusCircle, Sparkles } from 'lucide-react';
import { Booking, Customer } from '../../types';
import { buildCelebrationsList, buildWhatsAppChatUrl, CelebrationKind, CelebrationReminder, PortalBirthdayCandidate } from '../../utils/celebrationUtils';

export interface CelebrationsCardProps {
    customers: Customer[];
    bookings: Booking[];
    portalUsers?: PortalBirthdayCandidate[];
    onQuickInquiry?: (customer: Customer) => void;
    compact?: boolean;
}

const KIND_STYLES: Record<CelebrationKind, { Icon: React.FC<any>; chip: string; iconBg: string }> = {
    birthday: {
        Icon: Cake,
        chip: 'bg-pink-100 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300',
        iconBg: 'bg-pink-50 text-pink-600 dark:bg-pink-950/50 dark:text-pink-400',
    },
    anniversary: {
        Icon: Heart,
        chip: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
        iconBg: 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400',
    },
    trip_memory: {
        Icon: History,
        chip: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
        iconBg: 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400',
    },
    vacation_month: {
        Icon: Plane,
        chip: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
        iconBg: 'bg-sky-50 text-sky-600 dark:bg-sky-950/50 dark:text-sky-400',
    },
};

export const CelebrationsCard: React.FC<CelebrationsCardProps> = ({
    customers,
    bookings,
    portalUsers = [],
    onQuickInquiry,
    compact = false,
}) => {
    const [showAllWindow, setShowAllWindow] = useState(false);

    const celebrations = useMemo(
        () => buildCelebrationsList(customers, bookings, 7, portalUsers),
        [customers, bookings, portalUsers]
    );

    const visibleItems = showAllWindow ? celebrations : celebrations.slice(0, compact ? 4 : 6);
    const todayCount = celebrations.filter(c => c.daysAway === 0).length;

    const handleSendWhatsApp = (item: CelebrationReminder) => {
        const url = buildWhatsAppChatUrl(item.phone, item.suggestedWhatsAppText);
        if (!url) return;
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleQuickLead = (item: CelebrationReminder) => {
        if (!onQuickInquiry) return;
        const cust = customers.find(c => String(c.id) === String(item.customerId));
        if (cust) {
            onQuickInquiry(cust);
            return;
        }
        if (String(item.customerId).startsWith('portal-')) {
            const pId = String(item.customerId).replace('portal-', '');
            const portalUser = portalUsers.find(p => String(p.id) === pId);
            if (portalUser) {
                onQuickInquiry({
                    id: '',
                    name: portalUser.name,
                    email: portalUser.email || '',
                    phone: portalUser.phone || portalUser.whatsapp || '',
                    whatsapp: portalUser.whatsapp || portalUser.phone || '',
                    location: '',
                    type: 'New',
                    bookingsCount: 0,
                    totalSpent: 0,
                    joinedDate: '',
                    status: 'Active',
                });
            }
        }
    };

    return (
        <section
            aria-label="Celebrate and Re-Book Reminders"
            className="bg-white dark:bg-[#151d29] rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 sm:p-5 space-y-3"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                    <div className="size-9 rounded-xl bg-gradient-to-br from-rose-500 to-amber-500 text-white flex items-center justify-center shadow-xs shrink-0">
                        <Sparkles size={18} aria-hidden="true" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h2 className="text-sm font-black text-slate-900 dark:text-white">
                                Celebrate &amp; Re-Book — Greet Today
                            </h2>
                            {todayCount > 0 && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                                    {todayCount} Today
                                </span>
                            )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Birthdays, anniversaries, preferred vacation months &amp; 1-year+ trip memories (next 7 days).
                        </p>
                    </div>
                </div>

                {celebrations.length > (compact ? 4 : 6) && (
                    <button
                        type="button"
                        onClick={() => setShowAllWindow(prev => !prev)}
                        className="text-xs font-bold text-primary hover:underline"
                    >
                        {showAllWindow ? 'Show Less' : `View All (${celebrations.length})`}
                    </button>
                )}
            </div>

            {celebrations.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50 rounded-xl px-3.5 py-2.5 border border-slate-100 dark:border-slate-800">
                    No birthdays, anniversaries, or trip memories due in the next 7 days. Add an <strong>Anniversary Date</strong> or <strong>Vacation Month</strong> on any customer profile to see reminders here!
                </p>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                    {visibleItems.map(item => {
                        const style = KIND_STYLES[item.kind];
                        const Icon = style.Icon;
                        const canWhatsApp = Boolean(buildWhatsAppChatUrl(item.phone, item.suggestedWhatsAppText));
                        const matchedCustomer = item.customerId
                            ? customers.find(c => String(c.id) === String(item.customerId))
                            : undefined;

                        return (
                            <div
                                key={item.id}
                                className="p-3 rounded-xl bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 flex flex-col justify-between gap-2.5"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-start gap-2.5 min-w-0">
                                        <div className={`size-8 rounded-lg flex items-center justify-center shrink-0 ${style.iconBg}`}>
                                            <Icon size={16} aria-hidden="true" />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                                                {item.title}
                                            </p>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                                {item.subtitle}
                                            </p>
                                        </div>
                                    </div>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${style.chip}`}>
                                        {item.badgeLabel}
                                    </span>
                                </div>

                                <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-slate-200/50 dark:border-slate-800">
                                    {onQuickInquiry && matchedCustomer && (
                                        <button
                                            type="button"
                                            onClick={() => handleQuickLead(item)}
                                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-primary hover:text-primary text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                                        >
                                            <PlusCircle size={12} aria-hidden="true" />
                                            <span>New Lead</span>
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        disabled={!canWhatsApp}
                                        onClick={() => handleSendWhatsApp(item)}
                                        title={canWhatsApp ? 'Send warm greeting on WhatsApp' : 'No WhatsApp/phone saved'}
                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                                    >
                                        <MessageCircle size={12} aria-hidden="true" />
                                        <span>Greet on WhatsApp</span>
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
};
