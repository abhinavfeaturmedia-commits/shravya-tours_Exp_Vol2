import { Booking, Customer, Expense, Lead, Package } from '../types';
import { normalisePhoneLast10 } from './phoneUtils';
import { addDaysToDateStr, parseDay, todayDateStr, toPlainDateYMD } from './tourReadiness';

export type AnalyticsTimeRange = 'all' | '7days' | '30days' | 'thisMonth' | 'thisYear';

export const MONTH_SHORT_NAMES = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

/**
 * Computes net verified cash collected on a single booking (Verified payments minus Verified refunds).
 */
export function getBookingNetPaid(booking: Partial<Booking> | any): number {
    const txs = booking?.transactions || [];
    const paid = txs
        .filter((t: any) => t.type === 'Payment' && t.status === 'Verified')
        .reduce((sum: number, t: any) => sum + (Number(t.amount) || 0), 0);
    const refunded = txs
        .filter((t: any) => t.type === 'Refund' && t.status === 'Verified')
        .reduce((sum: number, t: any) => sum + (Number(t.amount) || 0), 0);
    return Math.max(0, paid - refunded);
}

/**
 * Sums direct supplier commitments (COGS) excluding cancelled supplier bookings.
 */
export function getActiveSupplierCost(booking: Partial<Booking> | any): number {
    return (booking?.supplierBookings || []).reduce((sum: number, sb: any) => {
        if (sb.bookingStatus === 'Cancelled') return sum;
        return sum + (Number(sb.cost) || 0);
    }, 0);
}

/**
 * Sums supplier payments already paid out, excluding cancelled supplier bookings.
 */
export function getActiveSupplierPaid(booking: Partial<Booking> | any): number {
    return (booking?.supplierBookings || []).reduce((sum: number, sb: any) => {
        if (sb.bookingStatus === 'Cancelled') return sum;
        return sum + (Number(sb.paidAmount) || 0);
    }, 0);
}

/**
 * Returns true for active corporate OPEX entries (excludes cancelled/rejected and vendor COGS duplicates).
 */
export function isActiveOperationalExpense(exp: Partial<Expense> | any): boolean {
    if (!exp) return false;
    if (exp.status === 'Cancelled' || exp.status === 'Rejected') return false;
    if (exp.title?.startsWith('Vendor Payment') || exp.notes?.includes('Vendor:')) return false;
    return true;
}

/**
 * Returns true for unpaid/pending corporate OPEX obligations.
 */
export function isUnpaidOperationalExpense(exp: Partial<Expense> | any): boolean {
    if (!isActiveOperationalExpense(exp)) return false;
    return exp.status === 'Pending' || exp.status === 'Unpaid';
}

/**
 * Returns true for verified incoming unlinked bank deposit transactions.
 */
export function isVerifiedUnlinkedPayment(tx: any): boolean {
    return Boolean(tx && tx.type === 'Payment' && tx.status === 'Verified');
}

/**
 * Normalizes a transaction date (supporting multiple backend column aliases) to YYYY-MM-DD without UTC drift.
 */
export function getTransactionDateYMD(tx: any): string | null {
    return toPlainDateYMD(tx?.date || tx?.payment_date || tx?.created_at || tx?.createdAt);
}

/**
 * Resolves a booking's creation calendar date (falling back to travel date if createdAt is missing).
 */
export function getBookingCreatedYMD(booking: Partial<Booking> | any): string | null {
    return toPlainDateYMD(booking?.createdAt || booking?.date);
}

/**
 * Checks whether a calendar date string falls inside the selected Analytics time range using Temporal-safe dates.
 */
export function isDateWithinRange(
    rawDate: string | null | undefined,
    timeRange: AnalyticsTimeRange,
    todayYmd: string = todayDateStr()
): boolean {
    if (timeRange === 'all') return true;
    const ymd = toPlainDateYMD(rawDate);
    if (!ymd) return false;

    if (timeRange === '7days') {
        const threshold = addDaysToDateStr(todayYmd, -7) || todayYmd;
        return ymd >= threshold && ymd <= todayYmd;
    }
    if (timeRange === '30days') {
        const threshold = addDaysToDateStr(todayYmd, -30) || todayYmd;
        return ymd >= threshold && ymd <= todayYmd;
    }
    if (timeRange === 'thisMonth') {
        return ymd.slice(0, 7) === todayYmd.slice(0, 7);
    }
    if (timeRange === 'thisYear') {
        return ymd.slice(0, 4) === todayYmd.slice(0, 4);
    }
    return true;
}

/**
 * Extracts a clean destination label from a booking using linked package location or common title separators.
 */
export function extractDestinationLabel(
    booking: Partial<Booking> | any,
    packages: Partial<Package>[] = []
): string {
    if (booking?.packageId && packages.length > 0) {
        const pkg = packages.find(p => String(p.id) === String(booking.packageId));
        if (pkg?.location && typeof pkg.location === 'string' && !/^[0-9a-f-]{36}$/i.test(pkg.location)) {
            return pkg.location.trim();
        }
    }
    const rawTitle = String(booking?.title || '').trim();
    if (!rawTitle) return 'Custom Package';
    const splitParts = rawTitle.split(/\s*(?:-|–|—|\||:)\s*/);
    return (splitParts[0] || rawTitle).trim() || 'Custom Package';
}

/**
 * Matches all non-cancelled bookings belonging to a given lead across direct IDs, customer IDs, email, and phone.
 */
export function findMatchingBookingsForLead(
    lead: Partial<Lead> | any,
    bookings: Partial<Booking>[]
): Partial<Booking>[] {
    if (!lead || !bookings?.length) return [];
    const leadEmail = (lead.email || '').trim().toLowerCase();
    const leadPhone10 = normalisePhoneLast10(lead.phone || lead.whatsapp || '');
    const seenIds = new Set<string>();
    const matches: Partial<Booking>[] = [];

    for (const bk of bookings) {
        if (!bk || bk.status === 'Cancelled') continue;
        const bkId = String(bk.id || '');
        if (seenIds.has(bkId)) continue;

        const directIdMatch =
            (bk.leadId && String(bk.leadId) === String(lead.id)) ||
            (lead.convertedBookingId && String(bk.id) === String(lead.convertedBookingId)) ||
            ((lead as any).bookingId && String(bk.id) === String((lead as any).bookingId));

        const customerIdMatch =
            Boolean(lead.customerId && (bk as any).customerId && String((bk as any).customerId) === String(lead.customerId));

        const emailMatch =
            Boolean(leadEmail && bk.email && bk.email.trim().toLowerCase() === leadEmail);

        const bkPhone10 = normalisePhoneLast10(bk.phone || bk.whatsapp || '');
        const phoneMatch = Boolean(leadPhone10 && bkPhone10 && leadPhone10 === bkPhone10);

        if (directIdMatch || customerIdMatch || emailMatch || phoneMatch) {
            seenIds.add(bkId);
            matches.push(bk);
        }
    }

    return matches;
}

/**
 * Builds fast lookup totals for customers by ID, email, and normalized 10-digit phone.
 */
export function computeCustomerSpendByKey(bookings: Partial<Booking>[], customers: Partial<Customer>[]) {
    const spentByCustomerId = new Map<string, number>();
    const spentByEmail = new Map<string, number>();
    const spentByPhone = new Map<string, number>();

    for (const b of bookings || []) {
        if (!b || b.status === 'Cancelled') continue;
        const amt = Number(b.amount) || 0;
        if ((b as any).customerId) {
            const cid = String((b as any).customerId);
            spentByCustomerId.set(cid, (spentByCustomerId.get(cid) || 0) + amt);
        }
        const email = (b.email || '').trim().toLowerCase();
        if (email) {
            spentByEmail.set(email, (spentByEmail.get(email) || 0) + amt);
        }
        const phone10 = normalisePhoneLast10(b.phone || b.whatsapp || '');
        if (phone10) {
            spentByPhone.set(phone10, (spentByPhone.get(phone10) || 0) + amt);
        }
    }

    const emailToCity = new Map<string, string>();
    const idToCity = new Map<string, string>();
    const phoneToCity = new Map<string, string>();
    for (const c of customers || []) {
        if (!c?.location) continue;
        if (c.id) idToCity.set(String(c.id), c.location);
        if (c.email) emailToCity.set(c.email.trim().toLowerCase(), c.location);
        const p10 = normalisePhoneLast10(c.phone || '');
        if (p10) phoneToCity.set(p10, c.location);
    }

    const resolveSpent = (c: Partial<Customer>): number => {
        if (c.id && spentByCustomerId.has(String(c.id))) {
            return spentByCustomerId.get(String(c.id))!;
        }
        const email = (c.email || '').trim().toLowerCase();
        if (email && spentByEmail.has(email)) {
            return spentByEmail.get(email)!;
        }
        const phone10 = normalisePhoneLast10(c.phone || '');
        if (phone10 && spentByPhone.has(phone10)) {
            return spentByPhone.get(phone10)!;
        }
        return Number(c.totalSpent) || 0;
    };

    const resolveCity = (b: Partial<Booking>): string => {
        if ((b as any).customerId && idToCity.has(String((b as any).customerId))) {
            return idToCity.get(String((b as any).customerId))!;
        }
        const email = (b.email || '').trim().toLowerCase();
        if (email && emailToCity.has(email)) {
            return emailToCity.get(email)!;
        }
        const phone10 = normalisePhoneLast10(b.phone || b.whatsapp || '');
        if (phone10 && phoneToCity.has(phone10)) {
            return phoneToCity.get(phone10)!;
        }
        return 'Unknown';
    };

    return { resolveSpent, resolveCity };
}

/**
 * Escapes a CSV cell value safely against embedded quotes and spreadsheet formula injection.
 */
export function escapeCsvCell(value: unknown): string {
    if (value === null || value === undefined) return '""';
    let str = String(value);
    if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Builds and triggers download of a UTF-8 BOM CSV file with safe escaping.
 */
export function downloadSafeCsv(
    headers: string[],
    rows: (string | number | boolean | null | undefined)[][],
    filename: string
): void {
    const csvLines = [
        headers.map(escapeCsvCell).join(','),
        ...rows.map(row => row.map(escapeCsvCell).join(',')),
    ];
    const blob = new Blob([`\uFEFF${csvLines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

/**
 * Formats a YYYY-MM-DD calendar string into a localized short date without timezone drift.
 */
export function formatCalendarDateShort(rawDate: string | null | undefined): string {
    const d = parseDay(rawDate);
    if (!d) return rawDate ? String(rawDate) : '—';
    return d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
}

/**
 * Parses URL month/year parameters (supports "YYYY-MM", or "Apr" + "2026", or "04" + "2026") into "YYYY-MM".
 */
export function resolveYearMonthFilter(monthParam?: string | null, yearParam?: string | null): string | null {
    if (!monthParam) return null;
    const trimmed = monthParam.trim();
    if (/^\d{4}-\d{1,2}$/.test(trimmed)) {
        const [y, m] = trimmed.split('-');
        return `${y}-${String(Number(m)).padStart(2, '0')}`;
    }
    const yr = yearParam && /^\d{4}$/.test(yearParam.trim())
        ? yearParam.trim()
        : String(new Date().getFullYear());
    const idx = MONTH_SHORT_NAMES.findIndex(m => m.toLowerCase() === trimmed.toLowerCase());
    if (idx >= 0) {
        return `${yr}-${String(idx + 1).padStart(2, '0')}`;
    }
    const num = Number(trimmed);
    if (!isNaN(num) && num >= 1 && num <= 12) {
        return `${yr}-${String(num).padStart(2, '0')}`;
    }
    return null;
}
