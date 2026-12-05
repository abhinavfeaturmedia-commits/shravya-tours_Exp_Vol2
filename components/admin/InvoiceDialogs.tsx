import React, { useEffect, useRef, useState } from 'react';
import {
    AlertCircle, Archive, ArrowRight, Ban, Calendar, Check, CheckCircle2,
    Clock, Copy, CreditCard, Download, Edit, ExternalLink, FileSpreadsheet,
    FileText, History, Loader2, Lock, Mail, MessageCircle, ShieldAlert, Wallet, X
} from 'lucide-react';
import { toast } from 'sonner';
import { getAvailableFinancialYears } from '../../utils/gstUtils';
import { exportConsolidatedGstWorkbook } from '../../src/lib/gstExportEngine';
import { BatchProgress } from '../../utils/batchInvoiceDownloader';
import {
    formatDisplayDate,
    getDocumentDisplayNo,
    getGstClassification,
    getInvoiceFinancials,
    getLocalTodayYMD,
    isInvoiceOverdue
} from '../../utils/invoiceHelpers';
import BrandSelect from '../ui/BrandSelect';
import BrandDatePicker from '../ui/BrandDatePicker';

interface NativeDialogProps {
    open: boolean;
    onClose: () => void;
    labelledBy?: string;
    ariaLabel?: string;
    className?: string;
    allowCancel?: boolean;
    children: React.ReactNode;
}

/**
 * Reusable top-layer <dialog> wrapper using showModal() and native browser light-dismiss/Esc handling.
 */
export const NativeDialog: React.FC<NativeDialogProps> = ({
    open,
    onClose,
    labelledBy,
    ariaLabel,
    className = 'portal-dialog max-w-md',
    allowCancel = true,
    children
}) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const suppressNextBackdropClickRef = useRef(false);

    useEffect(() => {
        const el = dialogRef.current;
        if (!el || !open) return;
        if (!el.open) {
            el.showModal();
        }
        return () => {
            if (el.open) {
                el.close();
            }
        };
    }, [open]);

    if (!open) return null;

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={labelledBy}
            aria-label={ariaLabel}
            className={className}
            onCancel={(e) => {
                if (!allowCancel) e.preventDefault();
            }}
            onClose={onClose}
            onMouseDown={(e) => {
                // Keep modal open when the first outside click closes a portaled date/select popup
                if (e.target === dialogRef.current && dialogRef.current?.querySelector('[data-portal-popup="true"]')) {
                    suppressNextBackdropClickRef.current = true;
                }
            }}
            onClick={(e) => {
                if (suppressNextBackdropClickRef.current) {
                    suppressNextBackdropClickRef.current = false;
                    return;
                }
                if (allowCancel && e.target === dialogRef.current) {
                    dialogRef.current?.close();
                }
            }}
        >
            {children}
        </dialog>
    );
};

interface ConfirmDeleteDialogProps {
    open: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    loading?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}

export const ConfirmDeleteDialog: React.FC<ConfirmDeleteDialogProps> = ({
    open,
    title,
    message,
    confirmLabel = 'Delete Draft',
    loading = false,
    onConfirm,
    onCancel
}) => (
    <NativeDialog open={open} onClose={onCancel} labelledBy="confirm-delete-title" className="portal-dialog max-w-sm">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6">
            <div className="flex items-start gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400">
                    <AlertCircle size={20} />
                </div>
                <div>
                    <h4 id="confirm-delete-title" className="font-bold text-slate-800 dark:text-white text-sm">{title}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">{message}</p>
                </div>
            </div>
            <div className="flex gap-2 justify-end">
                <button
                    type="button"
                    autoFocus
                    onClick={onCancel}
                    disabled={loading}
                    className="px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-all"
                >
                    Cancel
                </button>
                <button
                    type="button"
                    onClick={onConfirm}
                    disabled={loading}
                    className="px-4 py-2 text-sm font-bold text-white rounded-xl transition-all bg-red-600 hover:bg-red-700 disabled:opacity-50"
                >
                    {loading ? 'Deleting…' : confirmLabel}
                </button>
            </div>
        </div>
    </NativeDialog>
);

interface VoidDocumentDialogProps {
    invoice: any | null;
    loading: boolean;
    onConfirm: (reason: string) => void;
    onCancel: () => void;
}

const VOID_REASON_PRESETS = [
    'Cancelled by client',
    'Duplicate document issued by mistake',
    'Incorrect GSTIN / billing details — reissued',
    'Trip cancelled prior to departure'
];

export const VoidDocumentDialog: React.FC<VoidDocumentDialogProps> = ({
    invoice,
    loading,
    onConfirm,
    onCancel
}) => {
    const [reason, setReason] = useState(VOID_REASON_PRESETS[0]);

    useEffect(() => {
        if (invoice) {
            setReason(VOID_REASON_PRESETS[0]);
        }
    }, [invoice]);

    return (
        <NativeDialog open={!!invoice} onClose={onCancel} labelledBy="void-doc-title" className="portal-dialog max-w-md">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">
                            <Ban size={20} />
                        </div>
                        <div>
                            <h4 id="void-doc-title" className="font-bold text-slate-900 dark:text-white text-sm">
                                Void {invoice ? getDocumentDisplayNo(invoice) : 'Document'}
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                Rule 46 compliant cancellation: marks the document Void for GSTR-1 Table 13 while preserving serial number history.
                            </p>
                        </div>
                    </div>
                    <button type="button" onClick={onCancel} className="text-slate-400 hover:text-slate-600 dark:hover:text-white" aria-label="Close dialog">
                        <X size={18} />
                    </button>
                </div>

                <div className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">Quick Reason</span>
                    <div className="flex flex-wrap gap-1.5">
                        {VOID_REASON_PRESETS.map(preset => (
                            <button
                                key={preset}
                                type="button"
                                onClick={() => setReason(preset)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                                    reason === preset
                                        ? 'bg-purple-600 text-white border-purple-600'
                                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-purple-400'
                                }`}
                            >
                                {preset}
                            </button>
                        ))}
                    </div>
                </div>

                <div>
                    <label htmlFor="void-reason-input" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                        Audit Reason
                    </label>
                    <textarea
                        id="void-reason-input"
                        rows={2}
                        value={reason}
                        onChange={e => setReason(e.target.value)}
                        placeholder="Specify cancellation reason for audit & CA records..."
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-purple-500/40"
                    />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                        type="button"
                        autoFocus
                        onClick={onCancel}
                        disabled={loading}
                        className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl"
                    >
                        Keep Document
                    </button>
                    <button
                        type="button"
                        disabled={loading || !reason.trim()}
                        onClick={() => onConfirm(reason.trim())}
                        className="px-4 py-2 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-xl disabled:opacity-50"
                    >
                        {loading ? 'Voiding…' : 'Confirm Void'}
                    </button>
                </div>
            </div>
        </NativeDialog>
    );
};

interface RecordPaymentDialogProps {
    invoice: any | null;
    getToken: () => string | null;
    onSuccess: () => void;
    onClose: () => void;
}

export const RecordPaymentDialog: React.FC<RecordPaymentDialogProps> = ({
    invoice,
    getToken,
    onSuccess,
    onClose
}) => {
    const financials = getInvoiceFinancials(invoice);
    const [amount, setAmount] = useState<string>('');
    const [method, setMethod] = useState<string>('UPI');
    const [date, setDate] = useState<string>(getLocalTodayYMD());
    const [note, setNote] = useState<string>('');
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (invoice) {
            const { balanceDue } = getInvoiceFinancials(invoice);
            setAmount(balanceDue > 0 ? String(balanceDue.toFixed(2)) : '');
            setMethod('UPI');
            setDate(getLocalTodayYMD());
            setNote('');
        }
    }, [invoice]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!invoice) return;
        const payNum = Number(amount);
        if (!isFinite(payNum) || payNum <= 0) {
            toast.error('Please enter a valid payment amount above zero');
            return;
        }
        setSubmitting(true);
        try {
            const res = await fetch(`/api/invoices/${encodeURIComponent(invoice.id)}/record-payment`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${getToken()}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ amount: payNum, method, date, note })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                toast.error(data.error || 'Failed to record payment');
                return;
            }
            toast.success(`Recorded ₹${payNum.toLocaleString('en-IN')} via ${method}`);
            onSuccess();
            onClose();
        } catch {
            toast.error('Network error while recording payment');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <NativeDialog open={!!invoice} onClose={onClose} labelledBy="record-pay-title" className="portal-dialog max-w-md">
            <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-6 space-y-4">
                <div className="flex items-start justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                            <CreditCard size={20} />
                        </div>
                        <div>
                            <h4 id="record-pay-title" className="font-bold text-slate-900 dark:text-white text-sm">
                                Record Payment
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                {invoice ? `${getDocumentDisplayNo(invoice)} · ${invoice.client_name || 'Client'}` : ''}
                            </p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-white" aria-label="Close dialog">
                        <X size={18} />
                    </button>
                </div>

                {invoice && (
                    <div className="grid grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200/70 dark:border-slate-700/70 text-center">
                        <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Total</span>
                            <span className="text-xs font-black text-slate-900 dark:text-white">₹{Math.round(financials.total).toLocaleString('en-IN')}</span>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Collected</span>
                            <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">₹{Math.round(financials.collected).toLocaleString('en-IN')}</span>
                        </div>
                        <div>
                            <span className="text-[10px] font-bold uppercase text-slate-400 block">Balance Due</span>
                            <span className="text-xs font-black text-amber-600 dark:text-amber-400">₹{Math.round(financials.balanceDue).toLocaleString('en-IN')}</span>
                        </div>
                    </div>
                )}

                <div className="space-y-3">
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label htmlFor="pay-amount-input" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                Amount Received (₹)
                            </label>
                            {financials.balanceDue > 0 && (
                                <div className="flex gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setAmount((financials.balanceDue * 0.5).toFixed(2))}
                                        className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-amber-100 hover:text-amber-700"
                                    >
                                        50%
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setAmount(financials.balanceDue.toFixed(2))}
                                        className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300"
                                    >
                                        Full Balance
                                    </button>
                                </div>
                            )}
                        </div>
                        <input
                            id="pay-amount-input"
                            type="number"
                            step="0.01"
                            min="1"
                            max={financials.balanceDue > 0 ? financials.balanceDue + 0.5 : undefined}
                            required
                            value={amount}
                            onChange={e => setAmount(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500/40"
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="pay-method-select" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                                Payment Mode
                            </label>
                            <BrandSelect
                                id="pay-method-select"
                                value={method}
                                onChange={e => setMethod(e.target.value)}
                                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white outline-none"
                            >
                                <option value="UPI">UPI</option>
                                <option value="Bank Transfer">Bank Transfer / NEFT / IMPS</option>
                                <option value="Cash">Cash</option>
                                <option value="Card">Card</option>
                                <option value="Cheque">Cheque</option>
                            </BrandSelect>
                        </div>
                        <div>
                            <label htmlFor="pay-date-input" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                                Received Date
                            </label>
                            <BrandDatePicker
                                id="pay-date-input"
                                type="date"
                                labelText="Received Date"
                                required
                                value={date}
                                onChange={e => setDate(e.target.value)}
                                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white outline-none hover:border-emerald-400 focus:ring-2 focus:ring-emerald-500/40 transition-all"
                            />
                        </div>
                    </div>

                    <div>
                        <label htmlFor="pay-note-input" className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                            UTR / Reference / Notes
                        </label>
                        <input
                            id="pay-note-input"
                            type="text"
                            value={note}
                            onChange={e => setNote(e.target.value)}
                            placeholder="e.g. UTR 432198..., GPay from Rajesh"
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500/40"
                        />
                    </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={submitting || financials.balanceDue <= 0}
                        className="px-5 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                    >
                        {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                        <span>{submitting ? 'Saving…' : 'Confirm Payment'}</span>
                    </button>
                </div>
            </form>
        </NativeDialog>
    );
};

interface InvoiceQuickViewDrawerProps {
    invoiceId: string | null;
    summaryRow: any | null;
    getToken: () => string | null;
    downloadingId: string | null;
    onClose: () => void;
    onDownloadPDF: (inv: any, copyType?: string) => void;
    onEmail: (inv: any) => void;
    onWhatsApp: (inv: any) => void;
    onRecordPayment: (inv: any) => void;
    onConvertToInvoice: (inv: any) => void;
    onCreateCreditNote: (inv: any) => void;
    onOpenEditor: (inv: any) => void;
    onOpenBooking: (bookingId: string) => void;
    onVoidDocument: (inv: any) => void;
    onDeleteDraft: (id: string) => void;
}

export const InvoiceQuickViewDrawer: React.FC<InvoiceQuickViewDrawerProps> = ({
    invoiceId,
    summaryRow,
    getToken,
    downloadingId,
    onClose,
    onDownloadPDF,
    onEmail,
    onWhatsApp,
    onRecordPayment,
    onConvertToInvoice,
    onCreateCreditNote,
    onOpenEditor,
    onOpenBooking,
    onVoidDocument,
    onDeleteDraft
}) => {
    const [loading, setLoading] = useState(false);
    const [details, setDetails] = useState<{
        invoice: any;
        items: any[];
        customFields: any[];
        transactions: any[];
        auditLogs: any[];
    } | null>(null);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!invoiceId) {
            setDetails(null);
            return;
        }
        const controller = new AbortController();
        setLoading(true);
        fetch(`/api/invoices/${encodeURIComponent(invoiceId)}/details`, {
            headers: { 'Authorization': `Bearer ${getToken()}` },
            signal: controller.signal
        })
            .then(async res => {
                if (!res.ok) throw new Error('Failed to load document details');
                const json = await res.json();
                setDetails(json.data || null);
            })
            .catch(err => {
                if (err?.name !== 'AbortError') {
                    toast.error('Could not load invoice details');
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, [invoiceId, getToken]);

    const inv = details?.invoice || summaryRow;
    const financials = getInvoiceFinancials(inv);
    const docType = inv?.document_type || 'Invoice';
    const isLocked = Boolean(Number(inv?.is_locked) === 1 || inv?.invoice_no || inv?.status === 'Void' || inv?.payment_status === 'Paid');
    const overdue = isInvoiceOverdue(inv);
    const gstClass = getGstClassification(inv);

    const handleCopy = () => {
        if (!inv?.invoice_no) return;
        navigator.clipboard.writeText(inv.invoice_no);
        setCopied(true);
        toast.success(`Copied ${inv.invoice_no}`);
        setTimeout(() => setCopied(false), 1800);
    };

    return (
        <NativeDialog
            open={!!invoiceId}
            onClose={onClose}
            labelledBy="drawer-invoice-title"
            className="invoice-drawer-dialog"
        >
            <div className="h-full w-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
                {/* Drawer Header */}
                <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/90">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <h2 id="drawer-invoice-title" className="text-lg font-black font-mono text-slate-900 dark:text-white truncate">
                                {inv ? getDocumentDisplayNo(inv) : 'Loading…'}
                            </h2>
                            {inv?.invoice_no && (
                                <button
                                    type="button"
                                    onClick={handleCopy}
                                    className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                                    title="Copy document number"
                                >
                                    {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                                </button>
                            )}
                            {inv && (
                                <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                    docType === 'CreditNote'
                                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400'
                                        : docType === 'Quotation'
                                        ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400'
                                        : docType === 'Proforma'
                                        ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400'
                                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                                }`}>
                                    {docType === 'CreditNote' ? 'Credit Note' : docType}
                                </span>
                            )}
                            {inv && (
                                <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                    inv.status === 'Void'
                                        ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300'
                                        : financials.isFullyPaid
                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                        : overdue
                                        ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}>
                                    {inv.status === 'Void' ? 'Void' : financials.isFullyPaid ? 'Paid' : overdue ? 'Overdue' : (inv.status || 'Draft')}
                                </span>
                            )}
                            {inv && (
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    gstClass === 'B2B'
                                        ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                                        : gstClass === 'NON_GST'
                                        ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                        : 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                                }`}>
                                    {gstClass === 'NON_GST' ? 'Non-GST' : gstClass}
                                </span>
                            )}
                            {isLocked && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-400">
                                    <Lock size={11} /> Locked
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            {inv?.client_name || 'Client'} {inv?.booking_id ? `· Booking #${String(inv.booking_id).substring(0, 8).toUpperCase()}` : ''}
                        </p>
                    </div>
                    <button
                        type="button"
                        autoFocus
                        onClick={onClose}
                        aria-label="Close invoice drawer"
                        className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Drawer Body */}
                <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 custom-scrollbar">
                    {inv && (
                        <>
                            {/* Void Alert Banner */}
                            {inv.status === 'Void' && (
                                <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/50 text-xs text-purple-800 dark:text-purple-200 flex items-start gap-2.5">
                                    <ShieldAlert size={16} className="flex-shrink-0 mt-0.5 text-purple-600 dark:text-purple-400" />
                                    <div>
                                        <span className="font-bold block">Document Cancelled / Void</span>
                                        <span className="text-[11px] opacity-90">{inv.void_reason || 'Marked Void for GST Table 13 record retention.'}</span>
                                    </div>
                                </div>
                            )}

                            {/* Financial Strip */}
                            <div className="grid grid-cols-3 gap-3">
                                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70">
                                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Grand Total</span>
                                    <span className="text-lg font-black text-slate-900 dark:text-white">₹{Math.round(financials.total).toLocaleString('en-IN')}</span>
                                </div>
                                <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40">
                                    <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400 block">
                                        {docType === 'CreditNote' ? 'Tax Component' : 'Collected'}
                                    </span>
                                    <span className="text-lg font-black text-emerald-700 dark:text-emerald-400">
                                        ₹{Math.round(docType === 'CreditNote' ? Number(inv.tax_total || 0) : financials.collected).toLocaleString('en-IN')}
                                    </span>
                                </div>
                                <div className={`p-3.5 rounded-xl border ${
                                    financials.balanceDue > 0 && docType !== 'CreditNote' && inv.status !== 'Void'
                                        ? 'bg-amber-50/80 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/40'
                                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70'
                                }`}>
                                    <span className="text-[10px] font-bold uppercase text-slate-500 block">Balance Due</span>
                                    <span className={`text-lg font-black ${
                                        financials.balanceDue > 0 && docType !== 'CreditNote' && inv.status !== 'Void'
                                            ? 'text-amber-700 dark:text-amber-400'
                                            : 'text-slate-700 dark:text-slate-300'
                                    }`}>
                                        ₹{docType === 'CreditNote' || inv.status === 'Void' ? '0' : Math.round(financials.balanceDue).toLocaleString('en-IN')}
                                    </span>
                                </div>
                            </div>

                            {/* Client & GST Metadata */}
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 grid grid-cols-2 gap-3 text-xs">
                                <div>
                                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Client & Contact</span>
                                    <p className="font-bold text-slate-900 dark:text-white mt-0.5">{inv.client_name || 'Unnamed Client'}</p>
                                    {inv.phone && <p className="text-slate-500 font-mono text-[11px]">{inv.phone}</p>}
                                    {inv.email && <p className="text-slate-500 text-[11px] truncate">{inv.email}</p>}
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold uppercase text-slate-400 block">GST & Supply</span>
                                    <p className="font-mono font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                                        {inv.client_gst ? `GSTIN: ${inv.client_gst}` : gstClass === 'NON_GST' ? 'Non-GST Voucher' : 'B2C Unregistered'}
                                    </p>
                                    <p className="text-slate-500 text-[11px]">
                                        POS: {inv.place_of_supply || 'Maharashtra'} ({inv.place_of_supply_code || '27'}) · {inv.gst_type === 'IGST' ? 'IGST' : 'CGST+SGST'}
                                    </p>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Dates</span>
                                    <p className="text-slate-700 dark:text-slate-300 mt-0.5">Issued: <span className="font-semibold">{formatDisplayDate(inv.issue_date || inv.created_at)}</span></p>
                                    <p className={overdue ? 'text-red-600 font-bold' : 'text-slate-500'}>Due: {formatDisplayDate(inv.due_date)}</p>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Linked Booking</span>
                                    {inv.booking_id ? (
                                        <button
                                            type="button"
                                            onClick={() => onOpenBooking(inv.booking_id)}
                                            className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 font-bold hover:bg-blue-100 dark:hover:bg-blue-900/40"
                                        >
                                            <span>#{String(inv.booking_id).substring(0, 8).toUpperCase()}</span>
                                            <ExternalLink size={11} />
                                        </button>
                                    ) : (
                                        <p className="text-slate-400 italic mt-0.5">Standalone document</p>
                                    )}
                                </div>
                            </div>
                        </>
                    )}

                    {loading && (
                        <div className="py-10 flex items-center justify-center gap-2 text-xs font-semibold text-slate-400">
                            <Loader2 size={16} className="animate-spin text-amber-500" />
                            <span>Loading line items, payments, and audit logs…</span>
                        </div>
                    )}

                    {/* Line Items Table */}
                    {!loading && details && (
                        <>
                            <div>
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                                    Line Items ({details.items.length})
                                </h3>
                                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                                    <table className="w-full text-xs text-left">
                                        <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold">
                                            <tr>
                                                <th className="p-2.5">Description</th>
                                                <th className="p-2.5">SAC</th>
                                                <th className="p-2.5 text-right">Qty × Days/Km</th>
                                                <th className="p-2.5 text-right">Rate</th>
                                                <th className="p-2.5 text-right">Total</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                            {details.items.length === 0 ? (
                                                <tr><td colSpan={5} className="p-4 text-center text-slate-400 italic">No line items recorded</td></tr>
                                            ) : details.items.map((item, idx) => {
                                                const qty = Math.max(1, Number(item.quantity || 1));
                                                const daysKm = Number(item.total_days_km || 1);
                                                const rate = Number(item.unit_price || 0);
                                                const lineTotal = Number(item.total || 0) > 0
                                                    ? Number(item.total)
                                                    : qty * daysKm * rate * (1 + Number(item.tax_rate || 0) / 100);
                                                return (
                                                    <tr key={item.id || idx}>
                                                        <td className="p-2.5 font-medium text-slate-800 dark:text-slate-200">
                                                            {item.description}
                                                            {item.vehicle_no && (
                                                                <span className="block text-[10px] font-mono text-slate-400">{item.vehicle_no}</span>
                                                            )}
                                                        </td>
                                                        <td className="p-2.5 font-mono text-slate-500">{item.hsn_sac || '9964'}</td>
                                                        <td className="p-2.5 text-right font-mono text-slate-600 dark:text-slate-300">
                                                            {qty > 1 ? `${qty} × ${daysKm}` : daysKm}
                                                        </td>
                                                        <td className="p-2.5 text-right font-mono text-slate-600 dark:text-slate-300">
                                                            ₹{Math.round(rate).toLocaleString('en-IN')}
                                                        </td>
                                                        <td className="p-2.5 text-right font-mono font-bold text-slate-900 dark:text-white">
                                                            ₹{Math.round(lineTotal).toLocaleString('en-IN')}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* Custom Adjustments */}
                            {details.customFields.length > 0 && (
                                <div>
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                                        Additional Charges & Adjustments
                                    </h3>
                                    <div className="space-y-1.5">
                                        {details.customFields.map((cf, idx) => (
                                            <div key={cf.id || idx} className="flex justify-between text-xs px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                                                <span className="text-slate-700 dark:text-slate-300 font-medium">{cf.label}</span>
                                                <span className={`font-mono font-bold ${cf.is_deduction ? 'text-rose-600' : 'text-slate-900 dark:text-white'}`}>
                                                    {cf.is_deduction ? '-' : '+'}₹{Math.round(Number(cf.amount || 0)).toLocaleString('en-IN')}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Recorded Payments */}
                            <div>
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                                    <Wallet size={13} /> Payment Ledger ({details.transactions.length})
                                </h3>
                                {details.transactions.length === 0 ? (
                                    <p className="text-xs text-slate-400 italic px-3 py-2 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                                        No recorded payment transactions linked yet.
                                    </p>
                                ) : (
                                    <div className="space-y-2">
                                        {details.transactions.map((tx, idx) => (
                                            <div key={tx.id || idx} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 text-xs">
                                                <div>
                                                    <span className="font-bold text-slate-800 dark:text-white">
                                                        {tx.type || 'Payment'} via {tx.method || 'Bank'}
                                                    </span>
                                                    <span className="block text-[11px] text-slate-500">
                                                        {formatDisplayDate(tx.date)} {tx.notes ? `· ${tx.notes}` : ''}
                                                    </span>
                                                </div>
                                                <div className="text-right">
                                                    <span className={`font-mono font-black ${tx.type === 'Refund' ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                                        {tx.type === 'Refund' ? '-' : '+'}₹{Math.round(Number(tx.amount || 0)).toLocaleString('en-IN')}
                                                    </span>
                                                    <span className="block text-[10px] font-bold uppercase text-slate-400">{tx.status || 'Verified'}</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Audit Trail */}
                            {details.auditLogs.length > 0 && (
                                <div>
                                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                                        <History size={13} /> Audit Trail ({details.auditLogs.length})
                                    </h3>
                                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1 custom-scrollbar">
                                        {details.auditLogs.map((log, idx) => (
                                            <div key={log.id || idx} className="text-[11px] p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
                                                <div className="flex justify-between font-bold text-slate-700 dark:text-slate-300">
                                                    <span>{log.action}</span>
                                                    <span className="text-slate-400 font-normal">
                                                        {log.timestamp ? new Date(log.timestamp).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                                                    </span>
                                                </div>
                                                <p className="text-slate-500 dark:text-slate-400 mt-0.5">{log.details}</p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* Drawer Footer Actions */}
                {inv && (
                    <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-2">
                            <button
                                type="button"
                                disabled={downloadingId === inv.id}
                                onClick={() => onDownloadPDF(inv, 'ORIGINAL FOR RECIPIENT')}
                                className="px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-400 flex items-center gap-1.5 disabled:opacity-50"
                            >
                                <Download size={14} /> PDF
                            </button>
                            <button
                                type="button"
                                onClick={() => onEmail(inv)}
                                className="px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-indigo-600 dark:text-indigo-400 hover:border-indigo-400 flex items-center gap-1.5"
                            >
                                <Mail size={14} /> Email
                            </button>
                            <button
                                type="button"
                                onClick={() => onWhatsApp(inv)}
                                className="px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 hover:border-emerald-400 flex items-center gap-1.5"
                            >
                                <MessageCircle size={14} /> WhatsApp
                            </button>
                            {!isLocked && (
                                <button
                                    type="button"
                                    onClick={() => onDeleteDraft(inv.id)}
                                    className="px-3 py-2 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-1"
                                >
                                    Delete Draft
                                </button>
                            )}
                            {isLocked && inv.status !== 'Void' && !(financials.isFullyPaid && docType === 'Invoice' && inv.invoice_no) && (
                                <button
                                    type="button"
                                    onClick={() => onVoidDocument(inv)}
                                    className="px-3 py-2 rounded-xl text-xs font-bold text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/30 flex items-center gap-1"
                                >
                                    <Ban size={13} /> Void
                                </button>
                            )}
                        </div>

                        <div className="flex flex-wrap gap-2">
                            {(docType === 'Quotation' || docType === 'Proforma') && inv.status !== 'Void' && (
                                <button
                                    type="button"
                                    onClick={() => onConvertToInvoice(inv)}
                                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                                >
                                    <ArrowRight size={14} /> Convert to Invoice
                                </button>
                            )}
                            {docType === 'Invoice' && inv.invoice_no && inv.status !== 'Void' && (
                                <button
                                    type="button"
                                    onClick={() => onCreateCreditNote(inv)}
                                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50 hover:bg-rose-100 flex items-center gap-1.5"
                                >
                                    <FileText size={14} /> Credit Note
                                </button>
                            )}
                            {!financials.isFullyPaid && inv.status !== 'Void' && docType !== 'CreditNote' && financials.balanceDue > 0 && (
                                <button
                                    type="button"
                                    onClick={() => onRecordPayment(inv)}
                                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                                >
                                    <CreditCard size={14} /> Record Payment
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => onOpenEditor(inv)}
                                className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white flex items-center gap-1.5"
                            >
                                <Edit size={14} /> {isLocked ? 'Open Full View' : 'Edit / Issue'}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </NativeDialog>
    );
};

interface Gstr1SummaryDialogProps {
    open: boolean;
    gstr1Fy: string;
    gstr1Loading: boolean;
    gstr1Data: any;
    onChangeFy: (fy: string) => void;
    onClose: () => void;
}

export const Gstr1SummaryDialog: React.FC<Gstr1SummaryDialogProps> = ({
    open,
    gstr1Fy,
    gstr1Loading,
    gstr1Data,
    onChangeFy,
    onClose
}) => {
    const fyOptions = getAvailableFinancialYears(3, 1);

    return (
        <NativeDialog open={open} onClose={onClose} labelledBy="gstr1-dialog-title" className="portal-dialog max-w-3xl">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-h-[90dvh] overflow-y-auto p-6 space-y-6 custom-scrollbar">
                <div className="flex justify-between items-start border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div>
                        <h3 id="gstr1-dialog-title" className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                            <FileSpreadsheet className="text-amber-500" size={20} />
                            GSTR-1 Document & Tax Summary
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Compliant Table 13 Document Summary & Output Tax breakdown for CA/GST filing
                        </p>
                    </div>
                    <button type="button" autoFocus onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-white" aria-label="Close GSTR-1 dialog">
                        <X size={20} />
                    </button>
                </div>

                {/* FY Filter & Quick Export Row */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200/60 dark:border-slate-700">
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Financial Year:</span>
                        <BrandSelect
                            value={gstr1Fy}
                            onChange={e => onChangeFy(e.target.value)}
                            className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-white cursor-pointer"
                        >
                            {fyOptions.map(opt => (
                                <option key={opt.fy} value={opt.fy}>{opt.label}</option>
                            ))}
                        </BrandSelect>
                        {gstr1Loading && <Loader2 size={16} className="animate-spin text-orange-500" />}
                    </div>

                    {gstr1Data && (
                        <div className="flex flex-wrap gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    if (!gstr1Data?.invoices) return;
                                    exportConsolidatedGstWorkbook(gstr1Data.invoices, {
                                        filename: `Consolidated GST Details for SHRAWELLO Travel Hub Invoices - FY ${gstr1Fy}.xlsx`,
                                        financialYear: gstr1Fy
                                    });
                                    toast.success('Consolidated GST Excel exported');
                                }}
                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-emerald-600/20"
                            >
                                <FileSpreadsheet size={13} /> Consolidated GST Excel
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    if (!gstr1Data?.table13_document_summary) return;
                                    const headers = ['Nature of Document', 'Sr. No. From', 'Sr. No. To', 'Total Issued', 'Cancelled', 'Net Issued'];
                                    const lines = [
                                        headers.join(','),
                                        ...gstr1Data.table13_document_summary.map((r: any) => [
                                            `"${r.nature_of_document}"`,
                                            `"${r.from_serial_no}"`,
                                            `"${r.to_serial_no}"`,
                                            r.total_number,
                                            r.cancelled_number,
                                            r.net_issued_number
                                        ].join(','))
                                    ];
                                    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
                                    const a = document.createElement('a');
                                    a.href = URL.createObjectURL(blob);
                                    a.download = `GSTR1-Table13-Summary-FY${gstr1Fy}.csv`;
                                    a.click();
                                    URL.revokeObjectURL(a.href);
                                    toast.success('Table 13 CSV exported');
                                }}
                                className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm"
                            >
                                <Download size={13} /> Table 13 CSV
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    if (!gstr1Data?.invoices) return;
                                    const headers = ['Invoice No', 'Doc Type', 'Date', 'Client Name', 'Client GSTIN', 'Place of Supply', 'Taxable Value', 'Tax Total', 'Total Amount', 'GST Type', 'Status'];
                                    const lines = [
                                        headers.join(','),
                                        ...gstr1Data.invoices.map((r: any) => [
                                            `"${r.invoice_no || '#' + (r.id || '').substring(0, 6)}"`,
                                            `"${r.document_type || 'Invoice'}"`,
                                            `"${formatDisplayDate(r.issue_date)}"`,
                                            `"${(r.client_name || '').replace(/"/g, '""')}"`,
                                            `"${r.client_gst || ''}"`,
                                            `"${r.place_of_supply || 'Maharashtra'} (${r.place_of_supply_code || '27'})"`,
                                            Number(r.subtotal || 0).toFixed(2),
                                            Number(r.tax_total || 0).toFixed(2),
                                            Number(r.total_amount || 0).toFixed(2),
                                            `"${r.gst_type || 'CGST_SGST'}"`,
                                            `"${r.status || ''}"`
                                        ].join(','))
                                    ];
                                    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
                                    const a = document.createElement('a');
                                    a.href = URL.createObjectURL(blob);
                                    a.download = `GSTR1-Sales-Register-FY${gstr1Fy}.csv`;
                                    a.click();
                                    URL.revokeObjectURL(a.href);
                                    toast.success('Full Sales Register CSV exported');
                                }}
                                className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm shadow-amber-500/20"
                            >
                                <Download size={13} /> Full CA CSV
                            </button>
                        </div>
                    )}
                </div>

                {gstr1Data ? (
                    <div className="space-y-6">
                        <div>
                            <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2.5">
                                Outward Supplies Tax Summary (FY {gstr1Fy})
                            </h4>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase">Taxable Turnover</p>
                                    <p className="text-base font-black text-slate-900 dark:text-white mt-1">
                                        ₹{Math.round(gstr1Data.sales_summary?.total_taxable_value || 0).toLocaleString('en-IN')}
                                    </p>
                                    <span className="text-[10px] text-slate-400 block mt-0.5">{gstr1Data.sales_summary?.total_count || 0} active documents</span>
                                </div>
                                <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase">Integrated GST (IGST)</p>
                                    <p className="text-base font-black text-blue-600 dark:text-blue-400 mt-1">
                                        ₹{Math.round(gstr1Data.sales_summary?.total_igst || 0).toLocaleString('en-IN')}
                                    </p>
                                    <span className="text-[10px] text-slate-400 block mt-0.5">Inter-state supplies</span>
                                </div>
                                <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase">CGST + SGST</p>
                                    <p className="text-base font-black text-purple-600 dark:text-purple-400 mt-1">
                                        ₹{Math.round((gstr1Data.sales_summary?.total_cgst || 0) + (gstr1Data.sales_summary?.total_sgst || 0)).toLocaleString('en-IN')}
                                    </p>
                                    <span className="text-[10px] text-slate-400 block mt-0.5">Intra-state supplies</span>
                                </div>
                                <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase">Total GST Output</p>
                                    <p className="text-base font-black text-emerald-600 dark:text-emerald-400 mt-1">
                                        ₹{Math.round(gstr1Data.sales_summary?.total_tax || 0).toLocaleString('en-IN')}
                                    </p>
                                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold block mt-0.5">B2B: {gstr1Data.sales_summary?.b2b_count || 0} · B2C: {gstr1Data.sales_summary?.b2c_count || 0}</span>
                                </div>
                            </div>
                        </div>

                        <div>
                            <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
                                Table 13: Summary of Documents Issued (Rule 46 / 48)
                            </h4>
                            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                                <table className="w-full text-xs text-left">
                                    <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold">
                                        <tr>
                                            <th className="p-2.5">Nature of Document</th>
                                            <th className="p-2.5">Sr. No. From</th>
                                            <th className="p-2.5">Sr. No. To</th>
                                            <th className="p-2.5 text-center">Total Issued</th>
                                            <th className="p-2.5 text-center">Cancelled</th>
                                            <th className="p-2.5 text-center">Net Issued</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {gstr1Data.table13_document_summary?.map((row: any, idx: number) => (
                                            <tr key={idx} className="font-mono hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                                                <td className="p-2.5 font-sans font-semibold text-slate-800 dark:text-slate-200">{row.nature_of_document}</td>
                                                <td className="p-2.5 text-slate-700 dark:text-slate-300 font-semibold">{row.from_serial_no}</td>
                                                <td className="p-2.5 text-slate-700 dark:text-slate-300 font-semibold">{row.to_serial_no}</td>
                                                <td className="p-2.5 text-center font-bold text-slate-900 dark:text-white">{row.total_number}</td>
                                                <td className="p-2.5 text-center text-rose-500 font-bold">{row.cancelled_number}</td>
                                                <td className="p-2.5 text-center text-emerald-600 dark:text-emerald-400 font-bold">{row.net_issued_number}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {gstr1Data.invoices && gstr1Data.invoices.length > 0 && (
                            <div>
                                <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">
                                    Document Register ({gstr1Data.invoices.length} entries for FY {gstr1Fy})
                                </h4>
                                <div className="max-h-48 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl text-xs">
                                    <table className="w-full text-left">
                                        <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold sticky top-0">
                                            <tr>
                                                <th className="p-2">Document No</th>
                                                <th className="p-2">Client</th>
                                                <th className="p-2">Date</th>
                                                <th className="p-2">GSTIN</th>
                                                <th className="p-2 text-right">Taxable</th>
                                                <th className="p-2 text-right">Tax</th>
                                                <th className="p-2 text-right">Total</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                            {gstr1Data.invoices.map((inv: any) => (
                                                <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                                    <td className="p-2 font-mono font-bold text-slate-800 dark:text-slate-200">
                                                        {getDocumentDisplayNo(inv)}
                                                    </td>
                                                    <td className="p-2 text-slate-700 dark:text-slate-300 font-medium">{inv.client_name}</td>
                                                    <td className="p-2 text-slate-500">{formatDisplayDate(inv.issue_date)}</td>
                                                    <td className="p-2 font-mono text-[11px] text-slate-500">{inv.client_gst || 'B2C (Retail)'}</td>
                                                    <td className="p-2 text-right font-mono">₹{Math.round(Number(inv.subtotal || 0)).toLocaleString('en-IN')}</td>
                                                    <td className="p-2 text-right font-mono text-amber-600 dark:text-amber-400">₹{Math.round(Number(inv.tax_total || 0)).toLocaleString('en-IN')}</td>
                                                    <td className="p-2 text-right font-mono font-bold text-slate-900 dark:text-white">₹{Math.round(Number(inv.total_amount || 0)).toLocaleString('en-IN')}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="py-12 text-center text-slate-400">Loading GSTR-1 summary for FY {gstr1Fy}...</div>
                )}

                <div className="flex justify-end pt-4 border-t border-slate-100 dark:border-slate-800">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-5 py-2 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl"
                    >
                        Close
                    </button>
                </div>
            </div>
        </NativeDialog>
    );
};

export const BatchProgressDialog: React.FC<{ progress: BatchProgress | null }> = ({ progress }) => (
    <NativeDialog
        open={!!progress}
        onClose={() => {}}
        allowCancel={false}
        labelledBy="batch-progress-title"
        className="portal-dialog max-w-md"
    >
        {progress && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 text-center space-y-5">
                <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 mx-auto flex items-center justify-center shadow-inner">
                    <Archive size={32} className="animate-bounce" />
                </div>

                <div>
                    <h3 id="batch-progress-title" className="text-lg font-black text-slate-900 dark:text-white">Compiling Invoices ZIP</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Generating official Rule 46 PDFs and compressing into a single ZIP archive.</p>
                </div>

                <div className="space-y-2">
                    <div className="flex justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
                        <span className="truncate max-w-[240px] text-left">{progress.message}</span>
                        <span className="font-mono text-amber-600 dark:text-amber-400">{progress.percent}%</span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2.5 overflow-hidden border border-slate-200/50 dark:border-slate-700/50">
                        <div
                            className="bg-gradient-to-r from-amber-500 to-orange-500 h-2.5 rounded-full transition-all duration-300 ease-out"
                            style={{ width: `${progress.percent}%` }}
                        />
                    </div>
                    <p className="text-[11px] text-slate-400 font-mono">
                        Processed {progress.current} of {progress.total} documents
                    </p>
                </div>

                <div className="p-3 bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40 rounded-xl text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-2 text-left">
                    <AlertCircle size={15} className="flex-shrink-0 text-amber-600" />
                    <span>Please keep this window open while PDFs are being generated and compressed.</span>
                </div>
            </div>
        )}
    </NativeDialog>
);
