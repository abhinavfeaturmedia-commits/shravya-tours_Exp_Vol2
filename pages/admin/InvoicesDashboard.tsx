import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
    FileText, Plus, Search, Edit, Trash2, Download, CheckCircle2,
    AlertCircle, Clock, Wallet, ChevronLeft, ChevronRight, Loader2, X, Mail,
    FileSpreadsheet, ArrowRight, Copy, Check, Archive, FolderArchive, CheckSquare,
    CalendarRange, Lock, Eye, CreditCard, Ban, MessageCircle,
    Settings as SettingsIcon, ArrowUpDown, ArrowUp, ArrowDown, RotateCcw
} from 'lucide-react';
import { toast } from 'sonner';
import { useSettings } from '../../context/SettingsContext';
import { generateTrueInvoicePDF } from '../../utils/pdfGenerator';
import { ActionMenu } from '../../components/ui/ActionMenu';
import { SendEmailModal } from '../../components/admin/SendEmailModal';
import { GstExportModal } from '../../components/admin/GstExportModal';
import { getIndianFinancialYear } from '../../utils/gstUtils';
import { downloadInvoicesAsZip, InvoiceCopyType, BatchProgress } from '../../utils/batchInvoiceDownloader';
import { BatchInvoicesDownloadModal } from '../../components/admin/BatchInvoicesDownloadModal';
import BrandSelect from '../../components/ui/BrandSelect';
import BrandDatePicker from '../../components/ui/BrandDatePicker';
import {
    BatchProgressDialog,
    ConfirmDeleteDialog,
    Gstr1SummaryDialog,
    InvoiceQuickViewDrawer,
    RecordPaymentDialog,
    VoidDocumentDialog
} from '../../components/admin/InvoiceDialogs';
import {
    buildWhatsAppShareUrl,
    formatDisplayDate,
    getDocumentDisplayNo,
    getGstClassification,
    getInvoiceFinancials,
    getLocalTodayYMD,
    isInvoiceOverdue
} from '../../utils/invoiceHelpers';

type SortColumn = 'created_at' | 'invoice_no' | 'client_name' | 'issue_date' | 'due_date' | 'total_amount' | 'status';
type QuickKpiFilter = null | 'total_invoiced' | 'pending' | 'overdue' | 'paid_this_month';

const DOC_TYPE_TABS = [
    { id: 'All', label: 'All Documents' },
    { id: 'Invoice', label: 'Tax Invoices' },
    { id: 'Quotation', label: 'Quotations' },
    { id: 'Proforma', label: 'Proformas' },
    { id: 'CreditNote', label: 'Credit Notes' },
] as const;

const STATUS_PILLS = ['All', 'Draft', 'Sent', 'Partially Paid', 'Paid', 'Overdue', 'Void'] as const;

const STATUS_BADGE_CLASSES: Record<string, string> = {
    Paid: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    'Partially Paid': 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
    Sent: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
    Overdue: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
    Draft: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
    Void: 'bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300',
};

const DOC_TYPE_BADGE_CLASSES: Record<string, string> = {
    CreditNote: 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400',
    Quotation: 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400',
    Proforma: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400',
    Invoice: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400',
};

const EMPTY_STATS = {
    grossTaxInvoiced: 0,
    creditNotesAmount: 0,
    totalRevenue: 0,
    pendingAmount: 0,
    pendingCount: 0,
    overdueAmount: 0,
    overdueCount: 0,
    paidThisMonthCount: 0,
    paidThisMonthAmount: 0,
    totalCount: 0,
    creditNoteCount: 0,
    quotationsCount: 0,
    proformasCount: 0,
    draftsCount: 0,
    allDocumentsCount: 0,
};

export const InvoicesDashboard: React.FC = () => {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const bookingIdParam = searchParams.get('booking_id');
    const { settings } = useSettings();

    const [invoices, setInvoices] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [downloadingId, setDownloadingId] = useState<string | null>(null);

    // Filtering, sorting & pagination state
    const [searchInput, setSearchInput] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState<string>('All');
    const [filterDocType, setFilterDocType] = useState<string>('All');
    const [filterGstMode, setFilterGstMode] = useState<string>('All');
    const [dateFrom, setDateFrom] = useState<string>('');
    const [dateTo, setDateTo] = useState<string>('');
    const [quickKpiFilter, setQuickKpiFilter] = useState<QuickKpiFilter>(null);
    const [sortBy, setSortBy] = useState<SortColumn>('created_at');
    const [sortAsc, setSortAsc] = useState<boolean>(false);
    const [page, setPage] = useState<number>(1);
    const [totalRows, setTotalRows] = useState<number>(0);
    const limit = 25;
    const [liveAnnouncement, setLiveAnnouncement] = useState('');

    // KPI Stats
    const [stats, setStats] = useState(EMPTY_STATS);

    // Modals, dialogs & drawer state
    const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [voidTarget, setVoidTarget] = useState<any | null>(null);
    const [voiding, setVoiding] = useState(false);
    const [paymentTarget, setPaymentTarget] = useState<any | null>(null);
    const [quickViewInvoice, setQuickViewInvoice] = useState<any | null>(null);
    const [emailModalInvoice, setEmailModalInvoice] = useState<any | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);

    // Multi-Select & Batch ZIP Download state
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [isBatchDownloading, setIsBatchDownloading] = useState(false);
    const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
    const [showBatchModal, setShowBatchModal] = useState(false);

    // GSTR-1 CA Summary & Export Modals
    const [showGstr1Modal, setShowGstr1Modal] = useState(false);
    const [showExportModal, setShowExportModal] = useState(false);
    const [gstr1Fy, setGstr1Fy] = useState(getIndianFinancialYear());
    const [gstr1Loading, setGstr1Loading] = useState(false);
    const [gstr1Data, setGstr1Data] = useState<any>(null);

    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const todayYMD = useMemo(() => getLocalTodayYMD(), []);

    const getToken = useCallback(
        () => localStorage.getItem('shravya_jwt') || localStorage.getItem('token') || localStorage.getItem('auth_token'),
        []
    );

    const fetchStats = useCallback(async () => {
        try {
            const res = await fetch('/api/invoices/stats', {
                headers: { 'Authorization': `Bearer ${getToken()}` }
            });
            if (!res.ok) return;
            const d = (await res.json()).data || {};
            setStats({
                grossTaxInvoiced: Number(d.grossTaxInvoiced || 0),
                creditNotesAmount: Number(d.creditNotesAmount || 0),
                totalRevenue: Number(d.totalRevenue || 0),
                pendingAmount: Number(d.pendingAmount || 0),
                pendingCount: Number(d.pendingCount || 0),
                overdueAmount: Number(d.overdueAmount || 0),
                overdueCount: Number(d.overdueCount || 0),
                paidThisMonthCount: Number(d.paidThisMonthCount || 0),
                paidThisMonthAmount: Number(d.paidThisMonthAmount || 0),
                totalCount: Number(d.totalCount || 0),
                creditNoteCount: Number(d.creditNoteCount || 0),
                quotationsCount: Number(d.quotationsCount || 0),
                proformasCount: Number(d.proformasCount || 0),
                draftsCount: Number(d.draftsCount || 0),
                allDocumentsCount: Number(d.allDocumentsCount || 0),
            });
        } catch (e) {
            console.error('stats fetch failed', e);
        }
    }, [getToken]);

    const buildInvoicesQueryUrl = useCallback((targetPage: number) => {
        const params = new URLSearchParams({
            order: sortBy,
            asc: String(sortAsc),
            limit: String(limit),
            page: String(targetPage),
            include_total: 'true'
        });

        if (filterDocType !== 'All') {
            params.set('eq_document_type', filterDocType);
        }

        if (quickKpiFilter === 'pending') {
            params.set('pending_only', 'true');
        } else if (quickKpiFilter === 'paid_this_month') {
            params.set('paid_this_month', 'true');
        } else if (quickKpiFilter === 'overdue' || filterStatus === 'Overdue') {
            params.set('overdue_only', 'true');
        } else if (filterStatus === 'Partially Paid') {
            params.set('eq_payment_status', 'Partially Paid');
        } else if (filterStatus === 'Paid') {
            params.set('paid_effective', 'true');
        } else if (filterStatus !== 'All') {
            params.set('eq_status', filterStatus);
        }

        if (filterGstMode !== 'All') {
            params.set('gst_filter', filterGstMode);
        }
        if (dateFrom) params.set('start_date', dateFrom);
        if (dateTo) params.set('end_date', dateTo);
        if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
        if (bookingIdParam) params.set('eq_booking_id', bookingIdParam);

        return `/api/crud/invoices?${params.toString()}`;
    }, [sortBy, sortAsc, filterDocType, filterStatus, quickKpiFilter, filterGstMode, dateFrom, dateTo, debouncedSearch, bookingIdParam]);

    const fetchInvoices = useCallback(async (signal?: AbortSignal) => {
        setLoading(true);
        try {
            const url = buildInvoicesQueryUrl(page);
            const res = await fetch(url, {
                headers: { 'Authorization': `Bearer ${getToken()}` },
                signal
            });
            if (!res.ok) throw new Error('Failed to load invoices');
            const d = await res.json();
            const rows = Array.isArray(d.data) ? d.data : [];
            const serverTotal = typeof d.total === 'number' ? d.total : rows.length;
            setInvoices(rows);
            setTotalRows(serverTotal);
            setLiveAnnouncement(`Showing ${rows.length} of ${serverTotal} matching documents on page ${page}.`);
        } catch (err: any) {
            if (err?.name !== 'AbortError') {
                toast.error('Failed to load invoices');
            }
        } finally {
            if (!signal?.aborted) {
                setLoading(false);
            }
        }
    }, [buildInvoicesQueryUrl, getToken, page]);

    // Debounce search input cleanly before triggering query
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchInput);
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [searchInput]);

    useEffect(() => {
        fetchStats();
    }, [fetchStats]);

    useEffect(() => {
        const controller = new AbortController();
        fetchInvoices(controller.signal);
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return () => controller.abort();
    }, [fetchInvoices]);

    const refreshDashboard = useCallback(() => {
        fetchStats();
        fetchInvoices();
    }, [fetchStats, fetchInvoices]);

    const fetchGstr1Summary = useCallback(async (fy = gstr1Fy) => {
        setGstr1Loading(true);
        try {
            const res = await fetch(`/api/invoices/gstr1-summary?financial_year=${encodeURIComponent(fy)}`, {
                headers: { 'Authorization': `Bearer ${getToken()}` }
            });
            if (res.ok) {
                const d = await res.json();
                setGstr1Data(d.data || d);
            } else {
                toast.error('Failed to fetch GSTR-1 summary');
            }
        } catch {
            toast.error('Failed to fetch GSTR-1 summary');
        } finally {
            setGstr1Loading(false);
        }
    }, [getToken, gstr1Fy]);

    const handleKpiClick = (kpi: Exclude<QuickKpiFilter, null>) => {
        setPage(1);
        if (quickKpiFilter === kpi) {
            setQuickKpiFilter(null);
            setFilterStatus('All');
            return;
        }
        setQuickKpiFilter(kpi);
        if (kpi === 'total_invoiced') {
            setFilterDocType('Invoice');
            setFilterStatus('All');
        } else if (kpi === 'pending') {
            setFilterDocType('Invoice');
            setFilterStatus('All');
        } else if (kpi === 'overdue') {
            setFilterDocType('Invoice');
            setFilterStatus('Overdue');
        } else if (kpi === 'paid_this_month') {
            setFilterDocType('Invoice');
            setFilterStatus('Paid');
        }
    };

    const handleSort = (col: SortColumn) => {
        setPage(1);
        if (sortBy === col) {
            setSortAsc(prev => !prev);
        } else {
            setSortBy(col);
            setSortAsc(col === 'client_name' || col === 'status');
        }
    };

    const handleClearAllFilters = () => {
        setSearchInput('');
        setDebouncedSearch('');
        setFilterStatus('All');
        setFilterDocType('All');
        setFilterGstMode('All');
        setDateFrom('');
        setDateTo('');
        setQuickKpiFilter(null);
        setPage(1);
        if (bookingIdParam) {
            const next = new URLSearchParams(searchParams);
            next.delete('booking_id');
            setSearchParams(next);
        }
    };

    const hasActiveFilters = Boolean(
        debouncedSearch ||
        filterStatus !== 'All' ||
        filterDocType !== 'All' ||
        filterGstMode !== 'All' ||
        dateFrom ||
        dateTo ||
        quickKpiFilter ||
        bookingIdParam
    );

    const handleDownloadPDF = async (inv: any, copyType = 'ORIGINAL FOR RECIPIENT') => {
        if (downloadingId) return;
        setDownloadingId(inv.id);
        const docLabel = getDocumentDisplayNo(inv);
        const tid = toast.loading(`Preparing PDF for ${docLabel} (${copyType})...`);
        try {
            const [r1, r2, r3] = await Promise.all([
                fetch(`/api/crud/invoice_items?eq_invoice_id=${encodeURIComponent(inv.id)}`, { headers: { 'Authorization': `Bearer ${getToken()}` } }),
                fetch(`/api/crud/invoices/${encodeURIComponent(inv.id)}`, { headers: { 'Authorization': `Bearer ${getToken()}` } }),
                fetch(`/api/crud/invoice_custom_fields?eq_invoice_id=${encodeURIComponent(inv.id)}`, { headers: { 'Authorization': `Bearer ${getToken()}` } }),
            ]);
            const [d1, d2, d3] = await Promise.all([r1.json(), r2.json(), r3.json()]);
            const items = d1.data || [];
            const fullInv = r2.ok && d2?.data ? d2.data : inv;
            const cfMapped = (d3.data || []).map((cf: any) => ({
                label: cf.label || '',
                amount: Number(cf.amount || 0),
                is_deduction: Boolean(cf.is_deduction)
            }));
            let fieldLabels: Record<string, string> = {};
            if (fullInv.field_labels) {
                try { fieldLabels = JSON.parse(fullInv.field_labels); } catch {}
            }
            generateTrueInvoicePDF(
                { ...fullInv, copy_type: copyType },
                items,
                settings.company,
                settings.finance,
                cfMapped,
                fieldLabels
            );
            toast.success(`PDF (${copyType}) downloaded!`, { id: tid });
        } catch {
            toast.error('Failed to generate PDF', { id: tid });
        } finally {
            setDownloadingId(null);
        }
    };

    const handleDeleteDraft = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            const res = await fetch(`/api/crud/invoices/${encodeURIComponent(deleteTarget)}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${getToken()}` }
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                toast.success('Draft document deleted');
                setDeleteTarget(null);
                if (quickViewInvoice?.id === deleteTarget) setQuickViewInvoice(null);
                setSelectedIds(prev => {
                    const next = new Set(prev);
                    next.delete(deleteTarget);
                    return next;
                });
                setPage(1);
                refreshDashboard();
            } else {
                toast.error(data.error || 'Could not delete document');
            }
        } catch {
            toast.error('Delete failed');
        } finally {
            setDeleting(false);
        }
    };

    const handleVoidDocument = async (reason: string) => {
        if (!voidTarget) return;
        setVoiding(true);
        try {
            const res = await fetch(`/api/invoices/${encodeURIComponent(voidTarget.id)}/void`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${getToken()}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ reason })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                toast.error(data.error || 'Failed to void document');
                return;
            }
            toast.success(`Marked ${getDocumentDisplayNo(voidTarget)} as Void`);
            setVoidTarget(null);
            if (quickViewInvoice?.id === voidTarget.id) setQuickViewInvoice(null);
            refreshDashboard();
        } catch {
            toast.error('Network error while voiding document');
        } finally {
            setVoiding(false);
        }
    };

    const copyToClipboard = (text: string, id: string) => {
        navigator.clipboard.writeText(text);
        setCopiedId(id);
        toast.success(`Copied ${text}`);
        setTimeout(() => setCopiedId(null), 2000);
    };

    const handleToggleSelect = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const handleSelectAllVisible = (checked: boolean) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            invoices.forEach(inv => {
                if (checked) next.add(inv.id);
                else next.delete(inv.id);
            });
            return next;
        });
    };

    const executeBatchDownload = async (copyType: InvoiceCopyType) => {
        if (selectedIds.size === 0) {
            toast.info('Please select at least one document to download');
            return;
        }

        const visibleMap = new Map<string, any>();
        invoices.forEach(inv => visibleMap.set(inv.id, inv));
        const allIds: string[] = Array.from<string>(selectedIds);
        const missingIds = allIds.filter(id => !visibleMap.has(id));
        let targets = allIds.map(id => visibleMap.get(id)).filter(Boolean);

        if (missingIds.length > 0) {
            try {
                const fetched = await Promise.all(
                    missingIds.map(async id => {
                        const res = await fetch(`/api/crud/invoices/${encodeURIComponent(id)}`, {
                            headers: { 'Authorization': `Bearer ${getToken()}` }
                        });
                        if (!res.ok) return null;
                        const d = await res.json();
                        return d?.data || d;
                    })
                );
                targets = [...targets, ...fetched.filter(Boolean)];
            } catch (err) {
                console.error('Error fetching missing invoice data', err);
            }
        }

        if (targets.length === 0) {
            toast.error('Could not locate documents for download');
            return;
        }

        setIsBatchDownloading(true);
        setBatchProgress({
            current: 0,
            total: targets.length,
            message: 'Initializing ZIP packaging...',
            percent: 0
        });

        try {
            const result = await downloadInvoicesAsZip({
                invoices: targets,
                companySettings: settings.company,
                financeSettings: settings.finance,
                copyType,
                onProgress: prog => setBatchProgress(prog),
                getToken
            });

            if (result.success) {
                if (result.failedCount > 0) {
                    toast.warning(`Downloaded ${result.count} documents. ${result.failedCount} had errors (see report in ZIP).`);
                } else {
                    toast.success(`Successfully downloaded ${result.count} documents in ZIP!`);
                }
                setSelectedIds(new Set());
                setShowBatchModal(false);
            }
        } catch (err: any) {
            console.error('Batch download error:', err);
            toast.error(err?.message || 'Failed to download batch ZIP');
        } finally {
            setIsBatchDownloading(false);
            setBatchProgress(null);
        }
    };

    const handleConvertToInvoice = (inv: any) => {
        navigate(`/admin/invoices/new?convert_from=${encodeURIComponent(inv.id)}&type=Invoice`);
    };

    const handleDuplicateAsDraft = (inv: any) => {
        const docType = inv.document_type || 'Invoice';
        navigate(`/admin/invoices/new?convert_from=${encodeURIComponent(inv.id)}&type=${encodeURIComponent(docType)}`);
    };

    const handleWhatsAppShare = (inv: any) => {
        const url = buildWhatsAppShareUrl(inv, settings.company?.companyName);
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const hasMore = page * limit < totalRows;
    const totalPages = Math.max(1, Math.ceil(totalRows / limit));

    const getDocTabCount = (tabId: string): number | null => {
        if (tabId === 'All') return stats.allDocumentsCount || null;
        if (tabId === 'Invoice') return stats.totalCount || null;
        if (tabId === 'Quotation') return stats.quotationsCount || null;
        if (tabId === 'Proforma') return stats.proformasCount || null;
        if (tabId === 'CreditNote') return stats.creditNoteCount || null;
        return null;
    };

    const renderSortIcon = (col: SortColumn) => {
        if (sortBy !== col) return <ArrowUpDown size={12} className="text-slate-300 dark:text-slate-600" />;
        return sortAsc
            ? <ArrowUp size={12} className="text-amber-600 dark:text-amber-400" />
            : <ArrowDown size={12} className="text-amber-600 dark:text-amber-400" />;
    };

    const SkeletonRow = () => (
        <tr className="border-b border-slate-50 dark:border-slate-700/50 animate-pulse">
            <td className="py-4 px-4 text-center"><div className="h-4 w-4 bg-slate-100 dark:bg-slate-700/40 rounded mx-auto" /></td>
            {[64, 110, 56, 72, 72, 64, 56, 40].map((w, i) => (
                <td key={i} className="py-4 px-5"><div className="h-4 bg-slate-100 dark:bg-slate-700/40 rounded" style={{ width: `${w}px` }} /></td>
            ))}
        </tr>
    );

    const kpiCards = [
        {
            id: 'total_invoiced' as const,
            label: 'Net Tax Invoiced',
            value: stats.totalRevenue,
            sub: stats.creditNotesAmount > 0
                ? `${stats.totalCount} active · Gross ₹${Math.round(stats.grossTaxInvoiced).toLocaleString('en-IN')} − CN ₹${Math.round(stats.creditNotesAmount).toLocaleString('en-IN')}`
                : `${stats.totalCount} active Tax Invoices · ${stats.draftsCount} Drafts`,
            icon: <Wallet size={16} />,
            iconCls: 'bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400',
            ringCls: 'ring-2 ring-orange-500 border-orange-300 dark:border-orange-500/60',
        },
        {
            id: 'pending' as const,
            label: 'Pending Receivables',
            value: stats.pendingAmount,
            sub: `${stats.pendingCount} active invoice${stats.pendingCount !== 1 ? 's' : ''} awaiting balance`,
            icon: <Clock size={16} />,
            iconCls: 'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
            ringCls: 'ring-2 ring-blue-500 border-blue-300 dark:border-blue-500/60',
        },
        {
            id: 'overdue' as const,
            label: 'Overdue',
            value: stats.overdueAmount,
            sub: `${stats.overdueCount} past due date`,
            icon: <AlertCircle size={16} />,
            iconCls: 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400',
            valColor: 'text-red-600 dark:text-red-400',
            ringCls: 'ring-2 ring-red-500 border-red-300 dark:border-red-500/60',
        },
        {
            id: 'paid_this_month' as const,
            label: 'Settled (This Month)',
            value: stats.paidThisMonthAmount,
            sub: `${stats.paidThisMonthCount} invoice${stats.paidThisMonthCount !== 1 ? 's' : ''} collected this month`,
            icon: <CheckCircle2 size={16} />,
            iconCls: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
            valColor: 'text-emerald-700 dark:text-emerald-400',
            ringCls: 'ring-2 ring-emerald-500 border-emerald-300 dark:border-emerald-500/60',
        },
    ];

    return (
        <div className="flex flex-col h-full bg-[#f8f9fa] dark:bg-[#1A2633] admin-page-bg">
            {/* Dialogs & Slide-Over Drawer */}
            <ConfirmDeleteDialog
                open={!!deleteTarget}
                title="Delete Draft Document"
                message="This permanently removes the draft and all its line items. Issued or locked GST documents cannot be deleted — void them instead."
                confirmLabel={deleting ? 'Deleting…' : 'Delete Draft'}
                loading={deleting}
                onConfirm={handleDeleteDraft}
                onCancel={() => setDeleteTarget(null)}
            />

            <VoidDocumentDialog
                invoice={voidTarget}
                loading={voiding}
                onConfirm={handleVoidDocument}
                onCancel={() => setVoidTarget(null)}
            />

            <RecordPaymentDialog
                invoice={paymentTarget}
                getToken={getToken}
                onSuccess={refreshDashboard}
                onClose={() => setPaymentTarget(null)}
            />

            <InvoiceQuickViewDrawer
                invoiceId={quickViewInvoice?.id || null}
                summaryRow={quickViewInvoice}
                getToken={getToken}
                downloadingId={downloadingId}
                onClose={() => setQuickViewInvoice(null)}
                onDownloadPDF={handleDownloadPDF}
                onEmail={inv => { setQuickViewInvoice(null); setEmailModalInvoice(inv); }}
                onWhatsApp={handleWhatsAppShare}
                onRecordPayment={inv => setPaymentTarget(inv)}
                onConvertToInvoice={handleConvertToInvoice}
                onCreateCreditNote={inv => navigate(`/admin/invoices/new?type=CreditNote&original_id=${encodeURIComponent(inv.id)}&original_no=${encodeURIComponent(inv.invoice_no || '')}`)}
                onOpenEditor={inv => navigate(`/admin/invoices/edit/${encodeURIComponent(inv.id)}`)}
                onOpenBooking={bId => navigate(`/admin/bookings?search=${encodeURIComponent(bId)}`)}
                onVoidDocument={inv => setVoidTarget(inv)}
                onDeleteDraft={id => setDeleteTarget(id)}
            />

            {/* Header */}
            <div className="px-4 sm:px-8 py-5 sm:py-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white font-display tracking-tight">
                        Invoices & GST Billing
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                        Rule 46 compliant sequential invoicing, quotations, payments, and GSTR-1 filings.
                    </p>
                </div>
                <div className="flex gap-2.5 flex-wrap items-center">
                    <button
                        type="button"
                        onClick={() => navigate('/admin/settings?tab=finance')}
                        title="Configure GSTIN, Invoice Prefix & Payment Defaults"
                        className="flex items-center gap-1.5 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm px-3 py-2.5 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-all"
                    >
                        <SettingsIcon size={15} />
                        <span className="hidden sm:inline">GST & Prefix</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setShowGstr1Modal(true);
                            fetchGstr1Summary(gstr1Fy);
                        }}
                        className="flex items-center gap-2 bg-slate-900 hover:bg-black text-amber-400 font-bold rounded-xl text-xs sm:text-sm px-4 py-2.5 shadow-sm transition-all border border-slate-800"
                    >
                        <FileSpreadsheet size={16} /> GSTR-1 CA Summary
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowExportModal(true)}
                        className="flex items-center gap-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm px-4 py-2.5 shadow-sm hover:bg-slate-50 hover:border-emerald-400 dark:hover:border-emerald-600 transition-all cursor-pointer"
                    >
                        <FileSpreadsheet size={16} className="text-emerald-600 dark:text-emerald-400" /> Export GST Reports
                    </button>
                    <button
                        type="button"
                        onClick={() => setShowBatchModal(true)}
                        className="flex items-center gap-2 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm px-4 py-2.5 shadow-sm hover:bg-slate-50 hover:border-amber-400 dark:hover:border-amber-600 transition-all cursor-pointer"
                        title="Download multiple invoices packaged in a ZIP archive"
                    >
                        <Archive size={16} className="text-amber-500" />
                        <span>Download ZIP</span>
                        {selectedIds.size > 0 && (
                            <span className="bg-amber-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded-full">
                                {selectedIds.size}
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate('/admin/invoices/new')}
                        className="flex items-center gap-2 bg-[#F59E0B] hover:bg-[#D97706] text-white font-bold rounded-xl text-xs sm:text-sm px-5 py-2.5 shadow-lg shadow-[#F59E0B]/20 active:scale-95 transition-all"
                    >
                        <Plus size={18} /> New Document
                    </button>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 sm:px-8 pb-8" ref={scrollContainerRef}>
                {/* Interactive KPI Summary Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 mb-6">
                    {kpiCards.map(card => {
                        const isActive = quickKpiFilter === card.id;
                        return (
                            <button
                                key={card.id}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => handleKpiClick(card.id)}
                                className={`text-left bg-white dark:bg-slate-800 rounded-2xl p-5 sm:p-6 border shadow-sm hover:shadow-md transition-all cursor-pointer ${
                                    isActive ? card.ringCls : 'border-slate-100 dark:border-slate-700'
                                }`}
                            >
                                <div className="flex justify-between items-start mb-3">
                                    <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{card.label}</h3>
                                    <div className={`w-8 h-8 rounded-lg ${card.iconCls} flex items-center justify-center`}>{card.icon}</div>
                                </div>
                                <p className={`text-2xl sm:text-3xl font-black mb-1 ${card.valColor || 'text-slate-900 dark:text-white'}`}>
                                    ₹{Math.round(card.value).toLocaleString('en-IN')}
                                </p>
                                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-snug">{card.sub}</p>
                            </button>
                        );
                    })}
                </div>

                {/* Main Table Card */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden flex flex-col">
                    {/* Document Series Tabs (single non-wrapping horizontal row with underline indicator) */}
                    <div
                        role="tablist"
                        aria-label="Document series filter"
                        className="px-4 pt-2 pb-0 border-b border-slate-100 dark:border-slate-700 flex flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar"
                    >
                        {DOC_TYPE_TABS.map(tab => {
                            const selected = filterDocType === tab.id;
                            const count = getDocTabCount(tab.id);
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={selected}
                                    onClick={() => {
                                        setFilterDocType(tab.id);
                                        if (quickKpiFilter) setQuickKpiFilter(null);
                                        setPage(1);
                                    }}
                                    className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-all whitespace-nowrap flex items-center gap-2 flex-shrink-0 ${
                                        selected
                                            ? 'border-orange-500 text-orange-600 dark:text-orange-400 bg-orange-50/40 dark:bg-orange-500/5'
                                            : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                    }`}
                                >
                                    <span>{tab.label}</span>
                                    {count !== null && (
                                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                            selected
                                                ? 'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300'
                                                : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400'
                                        }`}>
                                            {count}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {/* Multi-Faceted Filter & Search Toolbar */}
                    <div className="p-4 border-b border-slate-100 dark:border-slate-700 space-y-3">
                        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                            {/* Status Pills */}
                            <div className="flex items-center gap-1 flex-wrap">
                                {STATUS_PILLS.map(s => {
                                    const active = filterStatus === s && !quickKpiFilter;
                                    return (
                                        <button
                                            key={s}
                                            type="button"
                                            onClick={() => {
                                                setQuickKpiFilter(null);
                                                setFilterStatus(s);
                                                setPage(1);
                                            }}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                                active
                                                    ? 'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300 ring-1 ring-orange-300 dark:ring-orange-500/40'
                                                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700/50'
                                            }`}
                                        >
                                            {s}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Search + GST Mode + Date Range */}
                            <div className="flex flex-wrap items-center gap-2">
                                <div className="relative flex-1 sm:flex-initial">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                                    <input
                                        type="text"
                                        aria-label="Search invoices by number, client, email, phone, GSTIN, or booking ID"
                                        placeholder="Invoice no, client, phone, GSTIN, booking…"
                                        value={searchInput}
                                        onChange={e => setSearchInput(e.target.value)}
                                        className="pl-9 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/50 text-xs sm:text-sm focus:ring-2 focus:ring-orange-500/50 outline-none w-full sm:w-64"
                                    />
                                    {searchInput && (
                                        <button
                                            type="button"
                                            aria-label="Clear search"
                                            onClick={() => setSearchInput('')}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                        >
                                            <X size={14} />
                                        </button>
                                    )}
                                </div>

                                <BrandSelect
                                    aria-label="Filter by GST classification"
                                    value={filterGstMode}
                                    onChange={e => { setFilterGstMode(e.target.value); setPage(1); }}
                                    className="rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/50 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
                                >
                                    <option value="All">All Tax Types</option>
                                    <option value="B2B">B2B (With GSTIN)</option>
                                    <option value="B2C">B2C (Retail GST)</option>
                                    <option value="NON_GST">Non-GST Only</option>
                                </BrandSelect>

                                <div className="flex items-center gap-1.5">
                                    <BrandDatePicker
                                        type="date"
                                        aria-label="Filter start issue date"
                                        labelText="Filter from date"
                                        placeholder="From date"
                                        max={dateTo || undefined}
                                        value={dateFrom}
                                        onChange={e => {
                                            const nextFrom = e.target.value;
                                            setDateFrom(nextFrom);
                                            if (nextFrom && dateTo && nextFrom > dateTo) setDateTo(nextFrom);
                                            setPage(1);
                                        }}
                                        className="min-w-[132px] rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/50 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none hover:border-amber-400 focus:ring-2 focus:ring-amber-500/30 transition-all"
                                    />
                                    <span className="text-slate-300 dark:text-slate-600 text-xs font-bold" aria-hidden="true">–</span>
                                    <BrandDatePicker
                                        type="date"
                                        aria-label="Filter end issue date"
                                        labelText="Filter to date"
                                        placeholder="To date"
                                        min={dateFrom || undefined}
                                        value={dateTo}
                                        onChange={e => {
                                            const nextTo = e.target.value;
                                            setDateTo(nextTo);
                                            if (nextTo && dateFrom && nextTo < dateFrom) setDateFrom(nextTo);
                                            setPage(1);
                                        }}
                                        className="min-w-[132px] rounded-xl border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/50 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none hover:border-amber-400 focus:ring-2 focus:ring-amber-500/30 transition-all"
                                    />
                                </div>

                                {hasActiveFilters && (
                                    <button
                                        type="button"
                                        onClick={handleClearAllFilters}
                                        className="flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                                    >
                                        <RotateCcw size={13} /> Reset
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Active Context Filter Chips (KPI or ?booking_id=) */}
                        {(bookingIdParam || quickKpiFilter) && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                {bookingIdParam && (
                                    <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 text-xs font-bold text-blue-700 dark:text-blue-300">
                                        <span>Filtered by Booking: #{bookingIdParam.substring(0, 8).toUpperCase()}</span>
                                        <button
                                            type="button"
                                            aria-label="Clear booking filter"
                                            onClick={() => {
                                                const next = new URLSearchParams(searchParams);
                                                next.delete('booking_id');
                                                setSearchParams(next);
                                                setPage(1);
                                            }}
                                            className="hover:text-blue-900 dark:hover:text-white"
                                        >
                                            <X size={13} />
                                        </button>
                                    </span>
                                )}
                                {quickKpiFilter && (
                                    <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs font-bold text-amber-800 dark:text-amber-300">
                                        <span>
                                            Quick View: {quickKpiFilter === 'pending' ? 'Awaiting Balance Invoices' : quickKpiFilter === 'overdue' ? 'Overdue Tax Invoices' : quickKpiFilter === 'paid_this_month' ? 'Settled This Month' : 'Active Tax Invoices'}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label="Clear KPI quick filter"
                                            onClick={() => { setQuickKpiFilter(null); setFilterStatus('All'); setPage(1); }}
                                            className="hover:text-amber-950 dark:hover:text-white"
                                        >
                                            <X size={13} />
                                        </button>
                                    </span>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Bulk Selection Action Bar */}
                    {selectedIds.size > 0 && (
                        <div className="px-6 py-3 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/20 dark:to-orange-950/20 border-b border-amber-200 dark:border-amber-900/40 flex flex-wrap items-center justify-between gap-3 animate-in fade-in duration-200">
                            <div className="flex items-center gap-3">
                                <span className="text-xs font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2">
                                    <CheckSquare size={16} className="text-amber-600 dark:text-amber-400" />
                                    <span className="font-extrabold">{selectedIds.size}</span> {selectedIds.size === 1 ? 'document' : 'documents'} selected
                                </span>
                                <span className="text-slate-300 dark:text-slate-600">•</span>
                                <button
                                    type="button"
                                    onClick={() => setSelectedIds(new Set())}
                                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors underline cursor-pointer"
                                >
                                    Deselect all
                                </button>
                                {invoices.some(inv => !selectedIds.has(inv.id)) && (
                                    <button
                                        type="button"
                                        onClick={() => handleSelectAllVisible(true)}
                                        className="text-xs font-semibold text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300 transition-colors underline cursor-pointer"
                                    >
                                        Select all {invoices.length} on this page
                                    </button>
                                )}
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider hidden sm:inline-block">Download ZIP:</span>
                                <button
                                    type="button"
                                    disabled={isBatchDownloading}
                                    onClick={() => executeBatchDownload('ORIGINAL')}
                                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#F59E0B] hover:bg-[#D97706] text-white shadow-sm transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                                >
                                    <Archive size={14} />
                                    <span>Original Copy (ZIP)</span>
                                </button>
                                <button
                                    type="button"
                                    disabled={isBatchDownloading}
                                    onClick={() => executeBatchDownload('DUPLICATE')}
                                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-sm transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                                >
                                    <Download size={14} className="text-slate-400" />
                                    <span>Duplicate Copy (ZIP)</span>
                                </button>
                                <button
                                    type="button"
                                    disabled={isBatchDownloading}
                                    onClick={() => executeBatchDownload('BOTH')}
                                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-black text-amber-400 border border-slate-800 shadow-sm transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                                >
                                    <FolderArchive size={14} />
                                    <span>Both Copies (ZIP)</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowBatchModal(true)}
                                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100/60 dark:hover:bg-amber-950/40 border border-amber-300 dark:border-amber-800/60 transition-colors cursor-pointer"
                                >
                                    <CalendarRange size={13} />
                                    <span>By Month / Range…</span>
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Single Live Status Announcer for Sort & Filter Changes */}
                    <div className="sr-only" role="status" aria-live="polite">
                        {liveAnnouncement}
                    </div>

                    {/* Accessible & Container-Responsive Sortable Table Region */}
                    <h2 id="invoices-table-heading" className="sr-only">Invoices and Billing Documents</h2>
                    <div
                        className="invoices-table-wrapper"
                        role="region"
                        aria-labelledby="invoices-table-heading"
                        tabIndex={0}
                    >
                        <table className="w-full text-left border-collapse invoices-responsive-table">
                            <thead>
                                <tr className="border-b border-slate-100 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60">
                                    <th scope="col" className="py-4 px-4 w-12 text-center">
                                        <input
                                            type="checkbox"
                                            aria-label="Select all visible documents on this page"
                                            checked={invoices.length > 0 && invoices.every(inv => selectedIds.has(inv.id))}
                                            onChange={e => handleSelectAllVisible(e.target.checked)}
                                            className="rounded border-slate-300 dark:border-slate-600 text-amber-500 focus:ring-amber-500/20 cursor-pointer size-4"
                                        />
                                    </th>
                                    <th scope="col" aria-sort={sortBy === 'invoice_no' ? (sortAsc ? 'ascending' : 'descending') : undefined} className="py-4 px-5 text-xs font-bold text-slate-500 uppercase tracking-wider">
                                        <button
                                            type="button"
                                            aria-description="Sortable"
                                            onClick={() => handleSort('invoice_no')}
                                            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
                                        >
                                            <span>Document #</span>
                                            <span aria-hidden="true">{renderSortIcon('invoice_no')}</span>
                                        </button>
                                    </th>
                                    <th scope="col" aria-sort={sortBy === 'client_name' ? (sortAsc ? 'ascending' : 'descending') : undefined} className="py-4 px-5 text-xs font-bold text-slate-500 uppercase tracking-wider">
                                        <button
                                            type="button"
                                            aria-description="Sortable"
                                            onClick={() => handleSort('client_name')}
                                            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
                                        >
                                            <span>Client</span>
                                            <span aria-hidden="true">{renderSortIcon('client_name')}</span>
                                        </button>
                                    </th>
                                    <th scope="col" className="py-4 px-5 text-xs font-bold text-slate-500 uppercase tracking-wider">Type</th>
                                    <th scope="col" aria-sort={sortBy === 'issue_date' ? (sortAsc ? 'ascending' : 'descending') : undefined} className="py-4 px-5 text-xs font-bold text-slate-500 uppercase tracking-wider">
                                        <button
                                            type="button"
                                            aria-description="Sortable"
                                            onClick={() => handleSort('issue_date')}
                                            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
                                        >
                                            <span>Issue Date</span>
                                            <span aria-hidden="true">{renderSortIcon('issue_date')}</span>
                                        </button>
                                    </th>
                                    <th scope="col" aria-sort={sortBy === 'due_date' ? (sortAsc ? 'ascending' : 'descending') : undefined} className="py-4 px-5 text-xs font-bold text-slate-500 uppercase tracking-wider">
                                        <button
                                            type="button"
                                            aria-description="Sortable"
                                            onClick={() => handleSort('due_date')}
                                            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
                                        >
                                            <span>Due Date</span>
                                            <span aria-hidden="true">{renderSortIcon('due_date')}</span>
                                        </button>
                                    </th>
                                    <th scope="col" aria-sort={sortBy === 'total_amount' ? (sortAsc ? 'ascending' : 'descending') : undefined} className="py-4 px-5 text-xs font-bold text-slate-500 uppercase tracking-wider">
                                        <button
                                            type="button"
                                            aria-description="Sortable"
                                            onClick={() => handleSort('total_amount')}
                                            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
                                        >
                                            <span>Amount</span>
                                            <span aria-hidden="true">{renderSortIcon('total_amount')}</span>
                                        </button>
                                    </th>
                                    <th scope="col" aria-sort={sortBy === 'status' ? (sortAsc ? 'ascending' : 'descending') : undefined} className="py-4 px-5 text-xs font-bold text-slate-500 uppercase tracking-wider">
                                        <button
                                            type="button"
                                            aria-description="Sortable"
                                            onClick={() => handleSort('status')}
                                            className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
                                        >
                                            <span>Status</span>
                                            <span aria-hidden="true">{renderSortIcon('status')}</span>
                                        </button>
                                    </th>
                                    <th scope="col" className="py-4 px-5 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50 dark:divide-slate-700/50">
                                {loading ? Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />) :
                                invoices.length === 0 ? (
                                    <tr>
                                        <td colSpan={9} className="py-16 text-center">
                                            <div className="flex flex-col items-center gap-3 text-slate-400">
                                                <FileText size={36} strokeWidth={1.5} />
                                                <p className="font-semibold text-sm">No matching documents found</p>
                                                {hasActiveFilters && (
                                                    <button
                                                        type="button"
                                                        onClick={handleClearAllFilters}
                                                        className="text-xs font-bold text-amber-600 hover:text-amber-700 underline"
                                                    >
                                                        Clear all active filters
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ) : invoices.map(inv => {
                                    const docType = inv.document_type || 'Invoice';
                                    const financials = getInvoiceFinancials(inv);
                                    const overdue = isInvoiceOverdue(inv, todayYMD);
                                    const gstClass = getGstClassification(inv);
                                    const isLocked = Boolean(Number(inv.is_locked) === 1 || inv.invoice_no || inv.status === 'Void' || inv.payment_status === 'Paid');

                                    const displayStatus =
                                        inv.status === 'Void'
                                            ? 'Void'
                                            : financials.isFullyPaid
                                            ? 'Paid'
                                            : financials.collected > 0 && docType !== 'CreditNote'
                                            ? 'Partially Paid'
                                            : overdue
                                            ? 'Overdue'
                                            : inv.status || 'Draft';

                                    return (
                                        <tr
                                            key={inv.id}
                                            onClick={() => setQuickViewInvoice(inv)}
                                            className={`hover:bg-slate-50/90 dark:hover:bg-slate-700/30 transition-colors cursor-pointer group ${
                                                selectedIds.has(inv.id) ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
                                            }`}
                                        >
                                            <td data-cell="select" className="py-4 px-4 text-center" onClick={e => e.stopPropagation()}>
                                                <input
                                                    type="checkbox"
                                                    aria-label={`Select ${getDocumentDisplayNo(inv)}`}
                                                    checked={selectedIds.has(inv.id)}
                                                    onChange={() => handleToggleSelect(inv.id)}
                                                    className="rounded border-slate-300 dark:border-slate-600 text-amber-500 focus:ring-amber-500/20 cursor-pointer size-4"
                                                />
                                            </td>

                                            <td data-label="Document #" className="py-4 px-5 font-mono text-xs font-bold">
                                                {inv.invoice_no ? (
                                                    <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                                                        <button
                                                            type="button"
                                                            onClick={() => setQuickViewInvoice(inv)}
                                                            className="text-slate-900 dark:text-white hover:text-amber-600 dark:hover:text-amber-400 transition-colors"
                                                        >
                                                            {inv.invoice_no}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label={`Copy ${inv.invoice_no}`}
                                                            onClick={() => copyToClipboard(inv.invoice_no, inv.id)}
                                                            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                                            title="Copy Document No"
                                                        >
                                                            {copiedId === inv.id ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-400 italic">{getDocumentDisplayNo(inv)}</span>
                                                )}
                                                {inv.booking_id && (
                                                    <button
                                                        type="button"
                                                        onClick={e => {
                                                            e.stopPropagation();
                                                            navigate(`/admin/bookings?search=${encodeURIComponent(inv.booking_id)}`);
                                                        }}
                                                        className="mt-0.5 block text-[10px] font-sans font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                                                    >
                                                        Booking #{String(inv.booking_id).substring(0, 8).toUpperCase()}
                                                    </button>
                                                )}
                                            </td>

                                            <td data-label="Client" className="py-4 px-5">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-bold flex items-center justify-center text-xs flex-shrink-0">
                                                        {(inv.client_name || 'NA').substring(0, 2).toUpperCase()}
                                                    </div>
                                                    <div className="min-w-0 text-left">
                                                        <span className="font-medium text-slate-800 dark:text-slate-200 block truncate max-w-[200px]">
                                                            {inv.client_name || 'Unnamed Client'}
                                                        </span>
                                                        <div className="flex items-center gap-1.5 mt-0.5">
                                                            {inv.client_gst ? (
                                                                <span className="text-[10px] text-slate-400 font-mono">GST: {inv.client_gst}</span>
                                                            ) : (
                                                                <span className={`text-[10px] font-bold uppercase ${
                                                                    gstClass === 'NON_GST' ? 'text-slate-400' : 'text-amber-600/80 dark:text-amber-400/80'
                                                                }`}>
                                                                    {gstClass === 'NON_GST' ? 'Non-GST' : 'B2C'}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>

                                            <td data-label="Type" className="py-4 px-5 text-slate-500 text-xs">
                                                <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${DOC_TYPE_BADGE_CLASSES[docType] || DOC_TYPE_BADGE_CLASSES.Invoice}`}>
                                                    {docType === 'CreditNote' ? 'Credit Note' : docType}
                                                </span>
                                            </td>

                                            <td data-label="Issue Date" className="py-4 px-5 text-slate-500 dark:text-slate-400 text-xs font-medium whitespace-nowrap">
                                                {formatDisplayDate(inv.issue_date || inv.created_at)}
                                            </td>

                                            <td data-label="Due Date" className="py-4 px-5 text-xs whitespace-nowrap">
                                                {inv.due_date ? (
                                                    <span className={overdue ? 'text-red-600 dark:text-red-400 font-bold' : 'text-slate-500 dark:text-slate-400'}>
                                                        {formatDisplayDate(inv.due_date)}
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-400 italic">—</span>
                                                )}
                                            </td>

                                            <td data-label="Amount" className="py-4 px-5 whitespace-nowrap">
                                                <span className="font-bold text-sm text-slate-900 dark:text-white block">
                                                    ₹{Math.round(financials.total).toLocaleString('en-IN')}
                                                </span>
                                                {docType === 'CreditNote' ? (
                                                    <span className="text-[10px] font-semibold text-rose-500">Credit Adjustment</span>
                                                ) : inv.status === 'Void' ? (
                                                    <span className="text-[10px] font-semibold text-purple-500">Cancelled</span>
                                                ) : financials.isFullyPaid ? (
                                                    <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">Settled</span>
                                                ) : financials.collected > 0 ? (
                                                    <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                                        Paid ₹{Math.round(financials.collected).toLocaleString('en-IN')} · Due ₹{Math.round(financials.balanceDue).toLocaleString('en-IN')}
                                                    </span>
                                                ) : docType === 'Invoice' && inv.status !== 'Draft' && financials.balanceDue > 0 ? (
                                                    <span className="text-[10px] font-medium text-slate-400">
                                                        Due ₹{Math.round(financials.balanceDue).toLocaleString('en-IN')}
                                                    </span>
                                                ) : null}
                                            </td>

                                            <td data-label="Status" className="py-4 px-5" onClick={e => e.stopPropagation()}>
                                                <div className="flex items-center gap-1.5">
                                                    <span className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-md whitespace-nowrap ${STATUS_BADGE_CLASSES[displayStatus] || STATUS_BADGE_CLASSES.Draft}`}>
                                                        {isLocked && (displayStatus === 'Paid' || displayStatus === 'Void') && <Lock size={10} />}
                                                        <span>{displayStatus}</span>
                                                    </span>
                                                    {!financials.isFullyPaid && inv.status !== 'Void' && inv.status !== 'Draft' && docType !== 'CreditNote' && financials.balanceDue > 0 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setPaymentTarget(inv)}
                                                            title="Record payment for this invoice"
                                                            className="px-2 py-1 rounded-md text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50 hover:bg-emerald-100 transition-colors"
                                                        >
                                                            Pay
                                                        </button>
                                                    )}
                                                    {inv.status === 'Draft' && !inv.invoice_no && (
                                                        <button
                                                            type="button"
                                                            onClick={() => navigate(`/admin/invoices/edit/${encodeURIComponent(inv.id)}`)}
                                                            title="Open editor to review and Issue & Lock"
                                                            className="px-2 py-1 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50 hover:bg-amber-100 transition-colors"
                                                        >
                                                            Issue
                                                        </button>
                                                    )}
                                                </div>
                                            </td>

                                            <td data-cell="actions" className="py-4 px-5 text-right" onClick={e => e.stopPropagation()}>
                                                <div className="flex justify-end">
                                                    <ActionMenu>
                                                        <button
                                                            type="button"
                                                            onClick={() => setQuickViewInvoice(inv)}
                                                            className="w-full text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center gap-2 transition-colors font-semibold"
                                                        >
                                                            <Eye size={14} className="text-amber-500" />
                                                            <span>Quick View Details</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={downloadingId === inv.id}
                                                            onClick={() => handleDownloadPDF(inv, 'ORIGINAL FOR RECIPIENT')}
                                                            className="w-full text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center gap-2 transition-colors disabled:opacity-50"
                                                        >
                                                            <Download size={14} className="text-slate-400" />
                                                            <span>Download Original PDF</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={downloadingId === inv.id}
                                                            onClick={() => handleDownloadPDF(inv, 'DUPLICATE FOR SUPPLIER')}
                                                            className="w-full text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center gap-2 transition-colors disabled:opacity-50"
                                                        >
                                                            <Download size={14} className="text-slate-400" />
                                                            <span>Download Duplicate Copy</span>
                                                        </button>

                                                        {!financials.isFullyPaid && inv.status !== 'Void' && docType !== 'CreditNote' && financials.balanceDue > 0 && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setPaymentTarget(inv)}
                                                                className="w-full text-left px-4 py-2 text-xs text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 flex items-center gap-2 transition-colors font-semibold"
                                                            >
                                                                <CreditCard size={14} className="text-emerald-500" />
                                                                <span>Record Payment</span>
                                                            </button>
                                                        )}

                                                        {(docType === 'Quotation' || docType === 'Proforma') && inv.status !== 'Void' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleConvertToInvoice(inv)}
                                                                className="w-full text-left px-4 py-2 text-xs text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 flex items-center gap-2 transition-colors font-semibold"
                                                            >
                                                                <ArrowRight size={14} className="text-emerald-500" />
                                                                <span>Convert to Tax Invoice</span>
                                                            </button>
                                                        )}

                                                        {docType === 'Invoice' && inv.invoice_no && inv.status !== 'Void' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => navigate(`/admin/invoices/new?type=CreditNote&original_id=${encodeURIComponent(inv.id)}&original_no=${encodeURIComponent(inv.invoice_no)}`)}
                                                                className="w-full text-left px-4 py-2 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/20 flex items-center gap-2 transition-colors font-semibold"
                                                            >
                                                                <FileText size={14} className="text-rose-500" />
                                                                <span>Create Credit Note</span>
                                                            </button>
                                                        )}

                                                        <button
                                                            type="button"
                                                            onClick={() => handleDuplicateAsDraft(inv)}
                                                            className="w-full text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center gap-2 transition-colors"
                                                        >
                                                            <Copy size={14} className="text-slate-400" />
                                                            <span>Duplicate as Draft</span>
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={() => setEmailModalInvoice(inv)}
                                                            className="w-full text-left px-4 py-2 text-xs text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 flex items-center gap-2 transition-colors"
                                                        >
                                                            <Mail size={14} className="text-indigo-500" />
                                                            <span>Email Document</span>
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={() => handleWhatsAppShare(inv)}
                                                            className="w-full text-left px-4 py-2 text-xs text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 flex items-center gap-2 transition-colors"
                                                        >
                                                            <MessageCircle size={14} className="text-emerald-500" />
                                                            <span>Share via WhatsApp</span>
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={() => navigate(`/admin/invoices/edit/${encodeURIComponent(inv.id)}`)}
                                                            className="w-full text-left px-4 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center gap-2 transition-colors"
                                                        >
                                                            {isLocked ? (
                                                                <>
                                                                    <Lock size={14} className="text-amber-500" />
                                                                    <span>View Full Document</span>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <Edit size={14} className="text-slate-400" />
                                                                    <span>Edit / Issue & Lock</span>
                                                                </>
                                                            )}
                                                        </button>

                                                        {isLocked && inv.status !== 'Void' && !(financials.isFullyPaid && docType === 'Invoice' && inv.invoice_no) && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setVoidTarget(inv)}
                                                                className="w-full text-left px-4 py-2 text-xs text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20 flex items-center gap-2 transition-colors border-t border-slate-100 dark:border-slate-800"
                                                            >
                                                                <Ban size={14} className="text-purple-500" />
                                                                <span>Void Document</span>
                                                            </button>
                                                        )}

                                                        {!isLocked && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setDeleteTarget(inv.id)}
                                                                className="w-full text-left px-4 py-2 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 flex items-center gap-2 transition-colors border-t border-slate-100 dark:border-slate-800"
                                                            >
                                                                <Trash2 size={14} className="text-red-400" />
                                                                <span>Delete Draft</span>
                                                            </button>
                                                        )}
                                                    </ActionMenu>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination */}
                    <div className="p-4 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between text-xs sm:text-sm text-slate-500">
                        <span>
                            Page {page} of {totalPages} · Showing {invoices.length} of {totalRows} entries
                        </span>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                aria-label="Previous page"
                                onClick={() => setPage(p => Math.max(1, p - 1))}
                                disabled={page === 1}
                                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-all"
                            >
                                <ChevronLeft size={16} />
                            </button>
                            <button
                                type="button"
                                aria-label="Next page"
                                onClick={() => setPage(p => p + 1)}
                                disabled={!hasMore}
                                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 transition-all"
                            >
                                <ChevronRight size={16} />
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* GSTR-1 CA Summary <dialog> */}
            <Gstr1SummaryDialog
                open={showGstr1Modal}
                gstr1Fy={gstr1Fy}
                gstr1Loading={gstr1Loading}
                gstr1Data={gstr1Data}
                onChangeFy={fy => {
                    setGstr1Fy(fy);
                    fetchGstr1Summary(fy);
                }}
                onClose={() => setShowGstr1Modal(false)}
            />

            {emailModalInvoice && (
                <SendEmailModal
                    isOpen={!!emailModalInvoice}
                    onClose={() => setEmailModalInvoice(null)}
                    defaultEmail={emailModalInvoice.email || emailModalInvoice.client_email || ''}
                    refId={emailModalInvoice.id}
                    templateType="invoice"
                    title={`Email Document: ${getDocumentDisplayNo(emailModalInvoice)}`}
                    details={{
                        clientName: emailModalInvoice.client_name,
                        documentNo: getDocumentDisplayNo(emailModalInvoice),
                        documentType: emailModalInvoice.document_type || 'Invoice',
                        travelDates: emailModalInvoice.travel_dates || (emailModalInvoice.travel_date_from ? formatDisplayDate(emailModalInvoice.travel_date_from) : undefined),
                        totalAmount: emailModalInvoice.total_amount,
                        amountPaid: emailModalInvoice.amount_paid,
                        balanceDue: getInvoiceFinancials(emailModalInvoice).balanceDue,
                        paymentStatus: emailModalInvoice.payment_status || emailModalInvoice.status || 'Unpaid'
                    }}
                />
            )}

            <GstExportModal
                isOpen={showExportModal}
                onClose={() => setShowExportModal(false)}
            />

            <BatchInvoicesDownloadModal
                isOpen={showBatchModal}
                onClose={() => setShowBatchModal(false)}
                selectedInvoices={invoices.filter(inv => selectedIds.has(inv.id))}
                selectedIds={Array.from(selectedIds)}
                onClearSelection={() => setSelectedIds(new Set())}
                companySettings={settings.company}
                financeSettings={settings.finance}
                getToken={getToken}
                onStartDownload={prog => {
                    setIsBatchDownloading(true);
                    setBatchProgress(prog);
                }}
                onFinishDownload={() => {
                    setIsBatchDownloading(false);
                    setBatchProgress(null);
                }}
            />

            <BatchProgressDialog progress={batchProgress} />
        </div>
    );
};
