import { isValidGstin } from './gstUtils';

/**
 * Returns today's calendar date in local YYYY-MM-DD format so due-date comparisons
 * never treat "due today" as overdue due to clock-time or UTC midnight offsets.
 */
export function getLocalTodayYMD(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Extracts a normalized YYYY-MM-DD string from MySQL DATETIME, ISO timestamps, or YYYY-MM-DD values.
 */
export function toYMDString(dateInput?: string | Date | null): string {
    if (!dateInput) return '';
    if (dateInput instanceof Date) {
        if (isNaN(dateInput.getTime())) return '';
        const y = dateInput.getFullYear();
        const m = String(dateInput.getMonth() + 1).padStart(2, '0');
        const d = String(dateInput.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    const raw = String(dateInput).trim();
    const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
    if (ymdMatch) {
        return `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
    }
    const parsed = new Date(raw);
    if (isNaN(parsed.getTime())) return '';
    return toYMDString(parsed);
}

/**
 * Formats a calendar date consistently in DD MMM YYYY (e.g., "05 Dec 2026") without UTC day shifts.
 */
export function formatDisplayDate(dateInput?: string | Date | null): string {
    const ymd = toYMDString(dateInput);
    if (!ymd) return '—';
    const [y, m, d] = ymd.split('-').map(Number);
    const localDate = new Date(y, m - 1, d);
    return localDate.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
}

/**
 * Determines whether an active Tax Invoice is strictly overdue by calendar day.
 */
export function isInvoiceOverdue(inv: any, todayYMD = getLocalTodayYMD()): boolean {
    if (!inv) return false;
    const docType = inv.document_type || 'Invoice';
    if (docType !== 'Invoice') return false;
    if (inv.status === 'Void' || inv.status === 'Draft' || inv.status === 'Paid') return false;
    if (inv.payment_status === 'Paid') return false;
    const dueYMD = toYMDString(inv.due_date);
    if (!dueYMD) return false;
    return dueYMD < todayYMD;
}

/**
 * Computes normalized invoice collection figures matching backend balance calculations.
 */
export function getInvoiceFinancials(inv: any) {
    const total = Number(inv?.total_amount || 0);
    const paid = Number(inv?.amount_paid || 0);
    const advance = Number(inv?.advance_received || 0);
    const collected = paid + advance;
    const balanceDue =
        inv?.payment_status === 'Paid' || inv?.status === 'Paid'
            ? 0
            : Math.max(0, Number((total - collected).toFixed(2)));
    const isFullyPaid =
        inv?.payment_status === 'Paid' ||
        inv?.status === 'Paid' ||
        (total > 0 && balanceDue <= 0.5);

    return { total, paid, advance, collected, balanceDue, isFullyPaid };
}

/**
 * Classifies a document into B2B, B2C, or NON_GST for table pills and filter badges.
 */
export function getGstClassification(inv: any): 'B2B' | 'B2C' | 'NON_GST' {
    if (Number(inv?.is_gst) === 0) return 'NON_GST';
    const gstin = String(inv?.client_gst || '').trim().toUpperCase();
    if (gstin.length >= 15 && isValidGstin(gstin)) return 'B2B';
    if (gstin.length >= 15) return 'B2B';
    return 'B2C';
}

/**
 * Formats the display document label using the official invoice_no when issued, else Draft reference.
 */
export function getDocumentDisplayNo(inv: any): string {
    if (inv?.invoice_no) return String(inv.invoice_no);
    const id = String(inv?.id || '');
    return id ? `Draft (#${id.substring(0, 6).toUpperCase()})` : 'New Draft';
}

/**
 * Builds a clean WhatsApp share link with phone normalization and accurate document number/balance.
 */
export function buildWhatsAppShareUrl(inv: any, companyName = 'SHRAWELLO Travel Hub'): string {
    const docTypeMap: Record<string, string> = {
        Invoice: 'Tax Invoice',
        Quotation: 'Quotation',
        Proforma: 'Proforma Invoice',
        CreditNote: 'Credit Note',
    };
    const docName = docTypeMap[inv?.document_type || 'Invoice'] || 'Document';
    const docNo = inv?.invoice_no ? `#${inv.invoice_no}` : `Draft #${String(inv?.id || '').substring(0, 6).toUpperCase()}`;
    const { total, balanceDue, isFullyPaid } = getInvoiceFinancials(inv);

    const statusLine =
        inv?.document_type === 'CreditNote'
            ? `Credit Amount: ₹${Math.round(total).toLocaleString('en-IN')}`
            : isFullyPaid
            ? 'Payment Status: Settled in Full'
            : balanceDue < total
            ? `Balance Due: ₹${Math.round(balanceDue).toLocaleString('en-IN')}`
            : `Payment Status: ${inv?.payment_status || inv?.status || 'Unpaid'}`;

    const message = [
        `Hi ${inv?.client_name || 'Guest'},`,
        '',
        `Here is your ${docName} (${docNo}) from ${companyName} for ₹${Math.round(total).toLocaleString('en-IN')}.`,
        statusLine,
        '',
        `Thank you for choosing ${companyName}!`,
    ].join('\n');

    const rawDigits = String(inv?.phone || '').replace(/\D/g, '');
    const normalizedPhone =
        rawDigits.length === 10
            ? `91${rawDigits}`
            : rawDigits.length >= 11
            ? rawDigits
            : '';

    return normalizedPhone
        ? `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`
        : `https://wa.me/?text=${encodeURIComponent(message)}`;
}
