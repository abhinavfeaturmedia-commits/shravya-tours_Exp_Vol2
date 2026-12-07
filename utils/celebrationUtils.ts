import { Booking, Customer } from '../types';
import { phonesMatch } from './phoneUtils';
import { todayDateStr, toPlainDateYMD } from './tourReadiness';

export type CelebrationKind = 'birthday' | 'anniversary' | 'trip_memory' | 'vacation_month';

export interface CelebrationReminder {
    id: string;
    kind: CelebrationKind;
    customerId: string;
    customerName: string;
    phone: string;
    daysAway: number; // 0 = Today
    title: string;
    subtitle: string;
    badgeLabel: string;
    suggestedWhatsAppText: string;
}

const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

function daysUntilAnnualMonthDay(ymd: string, todayYmd: string): number | null {
    const parts = ymd.split('-').map(Number);
    const tParts = todayYmd.split('-').map(Number);
    if (parts.length !== 3 || tParts.length !== 3) return null;

    const [, month, day] = parts;
    const [ty, tm, td] = tParts;
    if (!month || !day) return null;

    const todayUtc = Date.UTC(ty, tm - 1, td);

    // Handle Feb 29 on non-leap years gracefully as Feb 28
    const buildYearUtc = (yr: number) => {
        const isLeap = (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
        const safeDay = month === 2 && day === 29 && !isLeap ? 28 : day;
        return Date.UTC(yr, month - 1, safeDay);
    };

    let targetUtc = buildYearUtc(ty);
    if (targetUtc < todayUtc) {
        targetUtc = buildYearUtc(ty + 1);
    }

    return Math.round((targetUtc - todayUtc) / 86_400_000);
}

export interface PortalBirthdayCandidate {
    id: number;
    name: string;
    email?: string;
    phone?: string;
    whatsapp?: string;
    dob?: string;
    crmCustomerId?: string | null;
}

export function buildCelebrationsList(
    customers: Customer[] = [],
    bookings: Booking[] = [],
    windowDays = 7,
    portalUsers: PortalBirthdayCandidate[] = []
): CelebrationReminder[] {
    const todayYmd = todayDateStr();
    const todayMonthIndex = Number(todayYmd.slice(5, 7)) - 1; // 0..11
    const todayYear = Number(todayYmd.slice(0, 4));
    const currentMonthName = MONTH_NAMES[todayMonthIndex] || '';
    const nextMonthName = MONTH_NAMES[(todayMonthIndex + 1) % 12] || '';

    const items: CelebrationReminder[] = [];
    const seenKeys = new Set<string>();

    const pushItem = (item: CelebrationReminder) => {
        if (seenKeys.has(item.id)) return;
        seenKeys.add(item.id);
        items.push(item);
    };

    for (const c of customers) {
        const contactPhone = c.whatsapp || c.phone || c.altPhone || '';
        const firstName = (c.name || 'Friend').split(' ')[0];

        // 1. Birthday
        const dobYmd = toPlainDateYMD(c.dob);
        if (dobYmd) {
            const daysAway = daysUntilAnnualMonthDay(dobYmd, todayYmd);
            if (daysAway !== null && daysAway >= 0 && daysAway <= windowDays) {
                pushItem({
                    id: `bday-${c.id}`,
                    kind: 'birthday',
                    customerId: c.id,
                    customerName: c.name,
                    phone: contactPhone,
                    daysAway,
                    title: `${c.name}'s Birthday`,
                    subtitle: daysAway === 0 ? 'Celebrating today!' : `In ${daysAway} day${daysAway === 1 ? '' : 's'}`,
                    badgeLabel: daysAway === 0 ? 'Birthday Today' : `In ${daysAway}d`,
                    suggestedWhatsAppText: `Happy Birthday ${firstName} ji! 🎂✨ Wishing you a joyful year ahead from Shrawello Travel Hub. Let us know whenever you'd like to plan a celebratory getaway!`,
                });
            }
        }

        // 2. Wedding / Special Anniversary
        const annivYmd = toPlainDateYMD(c.anniversaryDate);
        if (annivYmd) {
            const daysAway = daysUntilAnnualMonthDay(annivYmd, todayYmd);
            if (daysAway !== null && daysAway >= 0 && daysAway <= windowDays) {
                pushItem({
                    id: `anniv-${c.id}`,
                    kind: 'anniversary',
                    customerId: c.id,
                    customerName: c.name,
                    phone: contactPhone,
                    daysAway,
                    title: `${c.name}'s Anniversary`,
                    subtitle: daysAway === 0 ? 'Celebrating today!' : `In ${daysAway} day${daysAway === 1 ? '' : 's'}`,
                    badgeLabel: daysAway === 0 ? 'Anniversary Today' : `In ${daysAway}d`,
                    suggestedWhatsAppText: `Happy Anniversary ${firstName} ji! 💐✨ Wishing you both wonderful memories together. Whenever you're ready for a special couples getaway, we're just a message away!`,
                });
            }
        }

        // 3. Preferred Vacation Month
        if (c.vacationMonth) {
            const vm = c.vacationMonth.trim().toLowerCase();
            if (vm === currentMonthName.toLowerCase() || vm === nextMonthName.toLowerCase()) {
                const isThisMonth = vm === currentMonthName.toLowerCase();
                pushItem({
                    id: `vac-${c.id}-${vm}`,
                    kind: 'vacation_month',
                    customerId: c.id,
                    customerName: c.name,
                    phone: contactPhone,
                    daysAway: isThisMonth ? 1 : 6,
                    title: `${c.name} · ${c.vacationMonth} Traveler`,
                    subtitle: isThisMonth ? `Usually travels in ${c.vacationMonth} (this month!)` : `Usually travels in ${c.vacationMonth} (next month)`,
                    badgeLabel: `${c.vacationMonth} Window`,
                    suggestedWhatsAppText: `Hi ${firstName} ji! ☀️ Since you usually love taking a holiday around ${c.vacationMonth}, we have some fresh seasonal packages ready. Should I share a few ideas?`,
                });
            }
        }
    }

    // 3b. Portal User Birthdays (deduplicated against CRM customers)
    const seenCustomerIds = new Set(customers.map(c => String(c.id)));
    const seenEmails = new Set(customers.map(c => c.email?.trim().toLowerCase()).filter(Boolean));
    for (const pu of portalUsers || []) {
        if (pu.crmCustomerId && seenCustomerIds.has(String(pu.crmCustomerId))) continue;
        const puEmail = pu.email?.trim().toLowerCase();
        if (puEmail && seenEmails.has(puEmail)) continue;
        if (customers.some(c => phonesMatch(pu.phone, c.phone) || phonesMatch(pu.whatsapp, c.whatsapp))) continue;

        const dobYmd = toPlainDateYMD(pu.dob);
        if (!dobYmd) continue;
        const daysAway = daysUntilAnnualMonthDay(dobYmd, todayYmd);
        if (daysAway === null || daysAway < 0 || daysAway > windowDays) continue;

        const contactPhone = pu.whatsapp || pu.phone || '';
        const firstName = (pu.name || 'Friend').split(' ')[0];
        pushItem({
            id: `bday-portal-${pu.id}`,
            kind: 'birthday',
            customerId: pu.crmCustomerId || `portal-${pu.id}`,
            customerName: pu.name,
            phone: contactPhone,
            daysAway,
            title: `${pu.name}'s Birthday (Portal)`,
            subtitle: daysAway === 0 ? 'Celebrating today! (BDAY15 active on portal)' : `In ${daysAway} day${daysAway === 1 ? '' : 's'} · Website User`,
            badgeLabel: daysAway === 0 ? 'Birthday Today' : `In ${daysAway}d`,
            suggestedWhatsAppText: `Happy Birthday ${firstName} ji! 🎂✨ Wishing you a joyful year ahead from Shrawello Travel Hub. Enjoy 15% off with code BDAY15 in your portal today!`,
        });
    }

    // 4. 1-Year+ Trip Memories from Past Non-Cancelled Bookings
    for (const b of bookings || []) {
        if (String(b.status) === 'Cancelled') continue;
        const bYmd = toPlainDateYMD(b.date);
        if (!bYmd) continue;

        const bookingYear = Number(bYmd.slice(0, 4));
        const yearsAgo = todayYear - bookingYear;
        if (yearsAgo < 1) continue;

        const daysAway = daysUntilAnnualMonthDay(bYmd, todayYmd);
        if (daysAway === null || daysAway < 0 || daysAway > windowDays) continue;

        const matchedCustomer =
            customers.find(c => (b.customerId && String(c.id) === String(b.customerId)) || phonesMatch(b.phone, c.phone)) ||
            null;

        const displayName = matchedCustomer?.name || b.customer || 'Valued Guest';
        const phone = matchedCustomer?.whatsapp || matchedCustomer?.phone || b.phone || '';
        const firstName = displayName.split(' ')[0];
        const tripLabel = b.title || 'Holiday Trip';

        pushItem({
            id: `mem-${b.id}`,
            kind: 'trip_memory',
            customerId: matchedCustomer?.id || b.customerId || '',
            customerName: displayName,
            phone,
            daysAway,
            title: `${displayName} · ${yearsAgo}-Yr Trip Memory`,
            subtitle: `${yearsAgo} year${yearsAgo === 1 ? '' : 's'} since "${tripLabel}"`,
            badgeLabel: daysAway === 0 ? `${yearsAgo} Yr Today` : `${yearsAgo} Yr Memory`,
            suggestedWhatsAppText: `Hi ${firstName} ji! 🌍 It's been ${yearsAgo} year${yearsAgo === 1 ? '' : 's'} since your wonderful ${tripLabel} with us! Hope those memories still bring a smile — ready to plan your next adventure?`,
        });
    }

    // Sort: Today first, then closest daysAway, then priority order
    const kindRank: Record<CelebrationKind, number> = {
        birthday: 0,
        anniversary: 1,
        trip_memory: 2,
        vacation_month: 3,
    };

    return items.sort((a, b) => {
        if (a.daysAway !== b.daysAway) return a.daysAway - b.daysAway;
        return kindRank[a.kind] - kindRank[b.kind];
    });
}

export function buildWhatsAppChatUrl(phone?: string, message?: string): string | null {
    if (!phone) return null;
    const digits = String(phone).replace(/\D/g, '');
    if (digits.length < 10) return null;
    const e164 = digits.length === 10 ? `91${digits}` : digits;
    return `https://wa.me/${e164}?text=${encodeURIComponent(message || '')}`;
}
