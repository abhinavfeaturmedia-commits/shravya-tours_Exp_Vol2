import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Booking, Customer, CustomerNote, Lead } from '../../../types';
import { useData } from '../../../context/DataContext';
import { useAuth } from '../../../context/AuthContext';
import { normalisePhone } from '../../../utils/phoneUtils';
import { confirmAction } from '../../ui/ConfirmDialog';
import { GuestPreferencesDisplay } from '../GuestPreferencesDisplay';
import { parseGuestPreferences } from '../../../utils/preferencesFormatter';
import {
  PortalCustomerDetails,
  PortalVisaDocumentItem,
  PortalWishlistItem,
  UnifiedCustomerRow,
  portalCustomerApi,
} from './customerHubTypes';
import { PortalCustomerTabs } from './PortalCustomerTabs';
import {
  DocumentPreviewDialog,
  LinkCrmCustomerDialog,
  LoyaltyAdjustDialog,
  SendPortalNotifyDialog,
  VisaDocRejectDialog,
} from './PortalActionDialogs';

export type DrawerTabId =
  | 'overview'
  | 'preferences'
  | 'purchases'
  | 'wishlist'
  | 'documents'
  | 'loyalty'
  | 'timeline'
  | 'notes';

export interface Customer360DrawerProps {
  row: UnifiedCustomerRow | null;
  isOpen: boolean;
  onClose: () => void;
  initialTab?: DrawerTabId;
  bookings: Booking[];
  leads: Lead[];
  crmCustomers: Customer[];
  getCustomerBookings: (customer: Customer, bookings: Booking[], includesCancelled?: boolean) => Booking[];
  getCustomerLeads: (customer: Customer, leads: Lead[]) => Lead[];
  updateCustomer: (id: string, data: Partial<Customer>) => void;
  onEditCrmCustomer: (customer: Customer) => void;
  onRefreshPortal: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onSelectPrev?: () => void;
  onSelectNext?: () => void;
  positionLabel?: string;
  hasExternalSubModal?: boolean;
}

export const Customer360Drawer: React.FC<Customer360DrawerProps> = ({
  row,
  isOpen,
  onClose,
  initialTab = 'overview',
  bookings,
  leads,
  crmCustomers,
  getCustomerBookings,
  getCustomerLeads,
  updateCustomer,
  onEditCrmCustomer,
  onRefreshPortal,
  hasPrev = false,
  hasNext = false,
  onSelectPrev,
  onSelectNext,
  positionLabel,
  hasExternalSubModal = false,
}) => {
  const { getActiveMembershipForCustomer, membershipPlans } = useData();
  const { currentUser, hasPermission, canAccess } = useAuth();
  const navigate = useNavigate();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const pressedOutsideRef = useRef(false);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const titleId = useId();
  const portalSwitchId = useId();

  const [drawerTab, setDrawerTab] = useState<DrawerTabId>(initialTab);
  const [portalDetails, setPortalDetails] = useState<PortalCustomerDetails | null>(null);
  const [loadingPortalDetails, setLoadingPortalDetails] = useState(false);

  // CRM Notes & Invoices
  const [note, setNote] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteText, setEditNoteText] = useState('');
  const [customerInvoices, setCustomerInvoices] = useState<any[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);

  // Action Dialog States
  const [showLoyaltyModal, setShowLoyaltyModal] = useState(false);
  const [notifyPreset, setNotifyPreset] = useState<{ title?: string; message?: string; link?: string } | null>(null);
  const [showLinkCrmModal, setShowLinkCrmModal] = useState(false);
  const [rejectVisaDoc, setRejectVisaDoc] = useState<PortalVisaDocumentItem | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ kind: 'vault' | 'visa'; id: string | number; title: string } | null>(null);
  const [togglingPortalStatus, setTogglingPortalStatus] = useState(false);
  const [sendingResetOtp, setSendingResetOtp] = useState(false);

  const hasSubDialog = Boolean(
    showLoyaltyModal || notifyPreset || showLinkCrmModal || rejectVisaDoc || previewDoc || hasExternalSubModal
  );
  const canEditCustomer = hasPermission('customers', 'manage') && canAccess('customers', 'edit_customer');

  useEffect(() => {
    if (isOpen) setDrawerTab(initialTab);
  }, [isOpen, row?.rowKey, initialTab]);

  // Reset scroll to top when switching customer or tab
  useEffect(() => {
    if (isOpen && bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0;
    }
  }, [isOpen, row?.rowKey, drawerTab]);

  // Native <dialog> open/close sync
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen && row) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [isOpen, row]);

  // Load portal deep details whenever a row with a portal account is opened
  const fetchPortalDetails = async (portalId: number) => {
    setLoadingPortalDetails(true);
    try {
      const data = await portalCustomerApi.getDetails(portalId);
      setPortalDetails(data);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load website customer details');
    } finally {
      setLoadingPortalDetails(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !row?.portal?.id) {
      setPortalDetails(null);
      return;
    }
    fetchPortalDetails(row.portal.id);
  }, [isOpen, row?.portal?.id]);

  // Load invoices for CRM or portal contact
  useEffect(() => {
    if (!isOpen || !row) {
      setCustomerInvoices([]);
      return;
    }
    const searchParam = encodeURIComponent(row.email || row.phone || row.name);
    if (!searchParam) return;
    let cancelled = false;
    setLoadingInvoices(true);
    const token = localStorage.getItem('shravya_jwt');
    fetch(`/api/crud/invoices?search=${searchParam}&limit=50`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((d) => {
        if (!cancelled) setCustomerInvoices(d.data || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingInvoices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, row?.rowKey, row?.email, row?.phone, row?.name]);

  const crmCustomer = row?.crm || null;
  const portalUser = row?.portal || null;

  const customerBookings = useMemo(() => {
    if (!row) return [];
    if (crmCustomer) return getCustomerBookings(crmCustomer, bookings, true);
    const emailLower = (row.email || '').trim().toLowerCase();
    const normPh = normalisePhone(row.phone);
    return bookings.filter((b) => {
      if (emailLower && b.email?.trim().toLowerCase() === emailLower) return true;
      const bPh = normalisePhone(b.phone);
      return Boolean(normPh && bPh && normPh.length >= 10 && bPh === normPh);
    });
  }, [row, crmCustomer, bookings, getCustomerBookings]);

  const outstandingBalance = useMemo(
    () =>
      customerInvoices
        .filter((inv) => inv.status !== 'Paid' && inv.status !== 'Void')
        .reduce((sum, inv) => sum + (Number(inv.total_amount) || 0), 0),
    [customerInvoices]
  );

  const activeMembership = useMemo(() => {
    if (!row) return undefined;
    return (
      getActiveMembershipForCustomer(crmCustomer?.id || (portalUser ? String(portalUser.id) : ''), row.email) ||
      undefined
    );
  }, [row, crmCustomer, portalUser, getActiveMembershipForCustomer]);

  const planDef = activeMembership ? membershipPlans.find((p) => p.id === activeMembership.planId) : null;

  if (!row || !isOpen) return null;

  const selectTab = (tabId: DrawerTabId) => {
    setDrawerTab(tabId);
    const btn = tabRefs.current[tabId];
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const copyToClipboard = (text: string, label: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied!`);
  };

  const handleCreateLead = (opts?: { destination?: string; packageId?: string; preferences?: string; source?: string }) => {
    navigate('/admin/leads', {
      state: {
        fromCustomer: {
          id: crmCustomer?.id || undefined,
          name: row.name,
          email: row.email,
          phone: row.phone,
          altPhone: crmCustomer?.altPhone || '',
          whatsapp: row.whatsapp || row.phone || '',
          isWhatsappSame: crmCustomer?.isWhatsappSame ?? true,
          location: row.location || '',
          address: crmCustomer?.address || portalUser?.address || '',
          officeAddress: crmCustomer?.officeAddress || '',
          type: crmCustomer?.type || 'New',
          bookingsCount: row.bookingsCount,
          isReturningCustomer: Boolean(crmCustomer || row.bookingsCount > 0),
          destination: opts?.destination || '',
          packageId: opts?.packageId || undefined,
          preferences: opts?.preferences || '',
          source: opts?.source || (portalUser && !crmCustomer ? 'Website Account' : 'Existing Customer'),
        },
      },
    });
    onClose();
  };

  const handleCreateInvoice = () => {
    navigate('/admin/invoices/new', {
      state: {
        customer_id: crmCustomer?.id || (portalUser ? String(portalUser.id) : ''),
        type: 'Invoice',
        customerName: row.name,
        customerEmail: row.email,
        customerPhone: row.phone,
      },
    });
    onClose();
  };

  const handleTogglePortalActive = async () => {
    if (!portalUser || togglingPortalStatus) return;
    const nextState = !(portalDetails?.profile?.isActive ?? portalUser.isActive);
    const ok = await confirmAction({
      title: nextState ? 'Activate Website Login?' : 'Suspend Website Login?',
      message: nextState
        ? `${row.name} will be able to sign in to the customer portal again.`
        : `${row.name} will be blocked from logging into the website portal until reactivated.`,
      confirmLabel: nextState ? 'Activate' : 'Suspend',
      tone: nextState ? 'primary' : 'danger',
    });
    if (!ok) return;

    setTogglingPortalStatus(true);
    try {
      await portalCustomerApi.setStatus(portalUser.id, nextState);
      toast.success(nextState ? 'Website account activated!' : 'Website account suspended.');
      fetchPortalDetails(portalUser.id);
      onRefreshPortal();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update status');
    } finally {
      setTogglingPortalStatus(false);
    }
  };

  const handleSendResetOtp = async () => {
    if (!portalUser || sendingResetOtp) return;
    setSendingResetOtp(true);
    try {
      const res = await portalCustomerApi.sendResetOtp(portalUser.id);
      toast.success(res.message || 'Password reset OTP email sent!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to send reset OTP');
    } finally {
      setSendingResetOtp(false);
    }
  };

  const handleQuickPromoteToCrm = async () => {
    if (!portalUser) return;
    try {
      await portalCustomerApi.linkCrm(portalUser.id, { mode: 'create' });
      toast.success('CRM profile created and linked!');
      window.dispatchEvent(new CustomEvent('customers-changed'));
      fetchPortalDetails(portalUser.id);
      onRefreshPortal();
    } catch (err: any) {
      toast.error(err.message || 'Failed to create CRM profile');
    }
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!crmCustomer || !note.trim()) return;
    const newNote: CustomerNote = {
      id: `NOTE-${Date.now()}`,
      text: note,
      author: currentUser?.name || 'Admin',
      date: new Date().toISOString(),
    };
    updateCustomer(crmCustomer.id, { notes: [newNote, ...(crmCustomer.notes || [])] });
    setNote('');
    toast.success('Note added');
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!crmCustomer) return;
    const ok = await confirmAction({ title: 'Delete Note', message: 'Delete this note?', confirmLabel: 'Delete', tone: 'danger' });
    if (!ok) return;
    updateCustomer(crmCustomer.id, { notes: (crmCustomer.notes || []).filter((n) => n.id !== noteId) });
    toast.success('Note deleted');
  };

  const handleUpdateNote = (noteId: string) => {
    if (!crmCustomer || !editNoteText.trim()) return;
    updateCustomer(crmCustomer.id, {
      notes: (crmCustomer.notes || []).map((n) => (n.id === noteId ? { ...n, text: editNoteText } : n)),
    });
    setEditingNoteId(null);
    setEditNoteText('');
    toast.success('Note updated');
  };

  const isOutsidePanel = (e: React.PointerEvent<HTMLDialogElement>) => {
    if (hasSubDialog) return false;
    const target = e.target;
    if (target instanceof Element) {
      if (panelRef.current?.contains(target)) return false;
      if (target.closest('[data-portal-popup="true"], [role="listbox"], [data-child-modal-root="true"]')) {
        return false;
      }
    }
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return e.target === dialogRef.current;
    return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
  };

  const currentPortalIsActive = portalDetails?.profile?.isActive ?? portalUser?.isActive ?? true;
  const tabs: Array<{ id: DrawerTabId; label: string; icon: string; badge?: number | string }> = [
    { id: 'overview', label: 'Overview', icon: 'person' },
    { id: 'wishlist', label: 'Wishlist & Activity', icon: 'favorite', badge: portalUser?.wishlistCount || undefined },
    {
      id: 'documents',
      label: 'Vault, Visa & Family',
      icon: 'folder_shared',
      badge:
        (portalUser?.pendingVisaDocsCount || 0) > 0
          ? `${portalUser!.pendingVisaDocsCount}!`
          : portalUser?.documentsCount || undefined,
    },
    { id: 'loyalty', label: 'Loyalty & Alerts', icon: 'toll', badge: portalUser ? portalUser.loyaltyPoints : undefined },
    { id: 'purchases', label: 'Bookings & GST', icon: 'receipt_long', badge: customerBookings.length || undefined },
    { id: 'preferences', label: 'Preferences', icon: 'flight' },
    { id: 'timeline', label: 'Timeline', icon: 'history' },
    { id: 'notes', label: 'Notes', icon: 'note_alt', badge: crmCustomer?.notes?.length || undefined },
  ];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: hasSubDialog ? 'none' : 'any' } as any)}
      onCancel={(e) => {
        if (hasSubDialog) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        if (!hasSubDialog) onClose();
      }}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isOutsidePanel(e);
      }}
      onPointerUp={(e) => {
        const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
        if (pressedOutsideRef.current && isOutsidePanel(e) && (!supportsClosedBy || e.target === dialogRef.current)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className="portal-dialog w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-5xl mx-auto"
    >
      <div
        ref={panelRef}
        className="w-full max-h-[92dvh] sm:max-h-[90dvh] bg-white dark:bg-[#0F1722] rounded-3xl shadow-2xl flex flex-col border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        {/* ─── Centered Pop-Up Header ────────────────────────────── */}
        <header className="px-4 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between bg-white dark:bg-[#0F1722] shrink-0 gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`size-12 sm:size-14 rounded-2xl flex items-center justify-center font-black text-lg sm:text-2xl text-white shadow-md shrink-0 ${
                crmCustomer?.type === 'VIP'
                  ? 'bg-gradient-to-br from-amber-400 to-orange-600'
                  : portalUser
                    ? 'bg-gradient-to-br from-indigo-500 to-violet-600'
                    : 'bg-gradient-to-br from-slate-500 to-slate-700'
              }`}
            >
              {(row.name || '?').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h1 id={titleId} className="text-base sm:text-xl font-black text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                <span className="truncate">{row.prefix ? `${row.prefix} ` : ''}{row.name}</span>
                {row.sourceKind === 'merged' && (
                  <span className="text-[10px] uppercase bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 px-2 py-0.5 rounded-full font-bold">
                    CRM + Portal
                  </span>
                )}
                {row.sourceKind === 'portal_only' && (
                  <span className="text-[10px] uppercase bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 px-2 py-0.5 rounded-full font-bold">
                    Website User
                  </span>
                )}
                {crmCustomer?.type === 'VIP' && (
                  <span className="text-[10px] uppercase bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 px-2 py-0.5 rounded-full font-bold">
                    VIP
                  </span>
                )}
                {portalUser && !currentPortalIsActive && (
                  <span className="text-[10px] uppercase bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 px-2 py-0.5 rounded-full font-bold">
                    Login Suspended
                  </span>
                )}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {crmCustomer ? `CRM #${crmCustomer.id.slice(-6)}` : 'No CRM record'}
                {portalUser ? ` · Portal #${portalUser.id}` : ''}
                {row.location ? ` · ${row.location}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            {(hasPrev || hasNext) && (onSelectPrev || onSelectNext) && (
              <div className="inline-flex items-center gap-1 px-1.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80 mr-1">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={onSelectPrev}
                  aria-label="Previous customer"
                  title="Previous customer"
                  className="size-7 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">chevron_left</span>
                </button>
                {positionLabel && (
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 px-1 tabular-nums">
                    {positionLabel}
                  </span>
                )}
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={onSelectNext}
                  aria-label="Next customer"
                  title="Next customer"
                  className="size-7 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 disabled:opacity-35 disabled:pointer-events-none transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                </button>
              </div>
            )}

            {row.phone && (
              <>
                <button
                  type="button"
                  onClick={() => window.open(`https://wa.me/${normalisePhone(row.whatsapp || row.phone)}`, '_blank')}
                  className="size-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center hover:bg-emerald-600 hover:text-white transition-colors"
                  title="Chat on WhatsApp"
                  aria-label="Chat on WhatsApp"
                >
                  <span className="material-symbols-outlined text-[18px]">chat</span>
                </button>
                <a
                  href={`tel:${row.phone}`}
                  className="size-9 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center hover:bg-blue-600 hover:text-white transition-colors"
                  title="Call Customer"
                  aria-label="Call Customer"
                >
                  <span className="material-symbols-outlined text-[18px]">call</span>
                </a>
              </>
            )}
            {row.email && (
              <a
                href={`mailto:${row.email}`}
                className="hidden sm:flex size-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 items-center justify-center hover:bg-primary hover:text-white transition-colors"
                title="Send Email"
                aria-label="Send Email"
              >
                <span className="material-symbols-outlined text-[18px]">mail</span>
              </a>
            )}
            {portalUser && (
              <button
                type="button"
                onClick={() => {
                  navigate(`/admin/support-inbox?customerId=${portalUser.id}`);
                  onClose();
                }}
                className="relative size-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 flex items-center justify-center hover:bg-indigo-600 hover:text-white transition-colors"
                title="Open Support Chat"
                aria-label="Open Support Chat"
              >
                <span className="material-symbols-outlined text-[18px]">forum</span>
                {portalUser.unreadChatCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center">
                    {portalUser.unreadChatCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close customer profile"
              className="size-9 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center justify-center"
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>
        </header>

        {/* ─── Accessible Horizontal Scrollable Tablist ──────────── */}
        <div
          role="tablist"
          aria-label="Customer 360 sections"
          className="customer-tablist border-b border-slate-100 dark:border-slate-800 px-4 sm:px-6 bg-slate-50/80 dark:bg-slate-900/50 text-xs font-bold shrink-0"
        >
          {tabs.map((tab, idx) => {
            const selected = drawerTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                id={`cust-tab-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                aria-selected={selected}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(e) => {
                  let targetIdx: number | null = null;
                  if (e.key === 'ArrowRight') targetIdx = (idx + 1) % tabs.length;
                  else if (e.key === 'ArrowLeft') targetIdx = (idx - 1 + tabs.length) % tabs.length;
                  else if (e.key === 'Home') targetIdx = 0;
                  else if (e.key === 'End') targetIdx = tabs.length - 1;
                  if (targetIdx !== null) {
                    e.preventDefault();
                    const nextTab = tabs[targetIdx];
                    const nextEl = tabRefs.current[nextTab.id];
                    nextEl?.focus();
                    nextEl?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  }
                }}
                className={`px-3.5 py-3 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  selected ? 'text-primary' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  {tab.icon}
                </span>
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                      String(tab.badge).includes('!')
                        ? 'bg-amber-500 text-white'
                        : selected
                          ? 'bg-primary/15 text-primary'
                          : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ─── Pop-Up Scrollable Body (Role Tabpanel) ───────────── */}
        <div
          ref={bodyScrollRef}
          role="tabpanel"
          aria-labelledby={`cust-tab-${drawerTab}`}
          tabIndex={0}
          className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-slate-50/50 dark:bg-black/25 custom-scrollbar outline-none"
        >
          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-slate-800/90 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/50 shadow-sm">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Membership</div>
              <div className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5" style={{ color: planDef?.color }}>
                <span className="material-symbols-outlined text-[16px]">workspace_premium</span>
                {activeMembership ? activeMembership.tier : portalUser?.activeMembership?.tier || 'Standard'}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-800/90 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/50 shadow-sm">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Total Spent</div>
              <div className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                ₹{row.totalSpent.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-800/90 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/50 shadow-sm">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Loyalty Wallet</div>
              <div className="text-sm font-black text-amber-600 dark:text-amber-400">
                {portalUser ? `${(portalDetails?.profile?.loyaltyPoints ?? portalUser.loyaltyPoints).toLocaleString('en-IN')} pts` : 'No Portal'}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-800/90 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/50 shadow-sm">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Outstanding</div>
              <div className={`text-sm font-black ${outstandingBalance > 0 ? 'text-rose-600' : 'text-slate-900 dark:text-white'}`}>
                ₹{outstandingBalance.toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {/* TAB: OVERVIEW (Spacious Two-Column Grid on Desktop) */}
          {drawerTab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-in fade-in items-start">
              {/* Website Portal Account Management Card */}
              <div className="bg-white dark:bg-slate-800/90 p-5 rounded-2xl border border-indigo-200/70 dark:border-indigo-900/40 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-indigo-500">travel_explore</span>
                    <h2 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                      Website Portal Account
                    </h2>
                  </div>

                  {portalUser ? (
                    <div className="flex items-center gap-2.5">
                      <label htmlFor={portalSwitchId} className="text-xs font-bold cursor-pointer select-none">
                        <span className={currentPortalIsActive ? 'text-emerald-600' : 'text-rose-600'}>
                          {currentPortalIsActive ? 'Login Active' : 'Suspended'}
                        </span>
                      </label>
                      <input
                        id={portalSwitchId}
                        type="checkbox"
                        {...({ switch: '' } as any)}
                        className="customer-native-switch"
                        checked={currentPortalIsActive}
                        disabled={!canEditCustomer || togglingPortalStatus}
                        onChange={handleTogglePortalActive}
                      />
                    </div>
                  ) : (
                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500">
                      Not Registered Online
                    </span>
                  )}
                </div>

                {portalUser ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-slate-900/50 p-3.5 rounded-xl">
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Portal ID &amp; Joined</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          #{portalUser.id} · {portalUser.createdAt ? new Date(portalUser.createdAt).toLocaleDateString('en-IN') : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">Last Login</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {portalUser.lastLoginAt ? new Date(portalUser.lastLoginAt).toLocaleString('en-IN') : 'Before tracking'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase block">CRM Link Status</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {crmCustomer ? `Linked (${portalUser.crmLinkMethod || 'matched'})` : 'Website Only'}
                        </span>
                      </div>
                    </div>

                    {/* Quick Jump Portal Signals Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                      <button
                        type="button"
                        onClick={() => selectTab('wishlist')}
                        className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-100 dark:border-rose-900/30 hover:border-rose-300 transition-colors"
                      >
                        <div className="text-sm font-black text-rose-600 dark:text-rose-400">{portalUser.wishlistCount}</div>
                        <div className="text-[10px] font-bold text-slate-500 uppercase">Wishlist</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => selectTab('documents')}
                        className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-100 dark:border-amber-900/30 hover:border-amber-300 transition-colors"
                      >
                        <div className="text-sm font-black text-amber-600 dark:text-amber-400">{portalUser.pendingVisaDocsCount}</div>
                        <div className="text-[10px] font-bold text-slate-500 uppercase">Visa Pending</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => selectTab('documents')}
                        className="p-2.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-100 dark:border-sky-900/30 hover:border-sky-300 transition-colors"
                      >
                        <div className="text-sm font-black text-sky-600 dark:text-sky-400">{portalUser.coTravelersCount}</div>
                        <div className="text-[10px] font-bold text-slate-500 uppercase">Co-Travelers</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => selectTab('loyalty')}
                        className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/25 border border-indigo-100 dark:border-indigo-900/30 hover:border-indigo-300 transition-colors"
                      >
                        <div className="text-sm font-black text-indigo-600 dark:text-indigo-400">{portalUser.referralsCount}</div>
                        <div className="text-[10px] font-bold text-slate-500 uppercase">Referrals</div>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {canEditCustomer && (
                        <button
                          type="button"
                          onClick={() => setShowLinkCrmModal(true)}
                          className="px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-100 transition-colors inline-flex items-center gap-1.5"
                        >
                          <span className="material-symbols-outlined text-[15px]">link</span>
                          {crmCustomer ? 'Change CRM Link' : 'Link / Create CRM Profile'}
                        </button>
                      )}
                      {canEditCustomer && (
                        <button
                          type="button"
                          disabled={sendingResetOtp}
                          onClick={handleSendResetOtp}
                          className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[15px]">lock_reset</span>
                          {sendingResetOtp ? 'Sending OTP...' : 'Send Password Reset OTP'}
                        </button>
                      )}
                      {canEditCustomer && (
                        <button
                          type="button"
                          onClick={() => setShowLoyaltyModal(true)}
                          className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-xs font-bold hover:bg-amber-100 transition-colors inline-flex items-center gap-1.5"
                        >
                          <span className="material-symbols-outlined text-[15px]">toll</span>
                          Gift / Adjust Points
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifyPreset({})}
                        className="px-3 py-2 rounded-xl bg-primary/10 text-primary text-xs font-bold hover:bg-primary/20 transition-colors inline-flex items-center gap-1.5"
                      >
                        <span className="material-symbols-outlined text-[15px]">notifications</span>
                        Send Portal Bell Alert
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    This traveler was added directly in CRM. Once they register on the website using{' '}
                    <strong>{row.email || row.phone || 'their contact info'}</strong>, their online activity will link here automatically.
                  </p>
                )}
              </div>

              {/* Contact & Addresses Card */}
              <div className="bg-white dark:bg-slate-800/90 p-5 rounded-2xl border border-slate-200/70 dark:border-slate-700/60 shadow-sm">
                <h2 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-4 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px] text-primary">contacts</span>
                  Contact &amp; Identity
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Primary Email</span>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{row.email || '—'}</span>
                      {row.email && (
                        <button
                          type="button"
                          onClick={() => copyToClipboard(row.email, 'Email')}
                          aria-label="Copy email"
                          className="text-slate-400 hover:text-primary shrink-0"
                        >
                          <span className="material-symbols-outlined text-[14px]">content_copy</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Primary Phone</span>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{row.phone || '—'}</span>
                      {row.phone && (
                        <button
                          type="button"
                          onClick={() => copyToClipboard(row.phone, 'Phone')}
                          aria-label="Copy phone"
                          className="text-slate-400 hover:text-primary shrink-0"
                        >
                          <span className="material-symbols-outlined text-[14px]">content_copy</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">WhatsApp</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{row.whatsapp || row.phone || 'Not set'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Date of Birth</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {(crmCustomer?.dob || portalUser?.dob)
                        ? new Date(crmCustomer?.dob || portalUser!.dob).toLocaleDateString('en-IN')
                        : 'Not set'}
                    </span>
                  </div>
                  {(crmCustomer?.anniversaryDate || crmCustomer?.vacationMonth) && (
                    <>
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Anniversary</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {crmCustomer.anniversaryDate ? new Date(crmCustomer.anniversaryDate).toLocaleDateString('en-IN') : 'Not set'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Vacation Month</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {crmCustomer.vacationMonth || 'Anytime'}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="sm:col-span-2">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Address</span>
                    <p className="font-medium text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
                      {crmCustomer?.address || portalUser?.address || <span className="text-slate-400 italic">No address stored.</span>}
                    </p>
                  </div>
                  {crmCustomer?.gstin && (
                    <div className="sm:col-span-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">GSTIN</span>
                      <p className="font-bold text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-900/50 p-2.5 rounded-xl">
                        {crmCustomer.gstin}
                      </p>
                    </div>
                  )}
                  {crmCustomer?.tags && crmCustomer.tags.length > 0 && (
                    <div className="sm:col-span-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1.5">CRM Tags</span>
                      <div className="flex flex-wrap gap-1.5">
                        {crmCustomer.tags.map((tag) => (
                          <span
                            key={tag}
                            className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: WISHLIST & ONLINE ACTIVITY */}
          {drawerTab === 'wishlist' && (
            <PortalCustomerTabs
              activeTab="wishlist"
              details={portalDetails}
              loading={loadingPortalDetails}
              canEdit={canEditCustomer}
              onCreateLeadFromWishlist={(item?: PortalWishlistItem) =>
                handleCreateLead({
                  destination: item?.location || item?.title || '',
                  packageId: item?.package_id,
                  source: 'Website Wishlist',
                })
              }
              onCreateLeadFromEnquiry={(dest, message) =>
                handleCreateLead({
                  destination: dest,
                  preferences: message || '',
                  source: 'Customer Portal Enquiry',
                })
              }
              onOpenPreview={setPreviewDoc}
              onOpenRejectVisa={setRejectVisaDoc}
              onOpenLoyaltyAdjust={() => setShowLoyaltyModal(true)}
              onOpenNotify={(preset) => setNotifyPreset(preset || {})}
              onOpenSupportChat={() => {
                if (portalUser) {
                  navigate(`/admin/support-inbox?customerId=${portalUser.id}`);
                  onClose();
                }
              }}
              onRefreshDetails={() => portalUser && fetchPortalDetails(portalUser.id)}
            />
          )}

          {/* TAB: DOCUMENTS, VISA & FAMILY */}
          {drawerTab === 'documents' && (
            <PortalCustomerTabs
              activeTab="documents"
              details={portalDetails}
              loading={loadingPortalDetails}
              canEdit={canEditCustomer}
              onCreateLeadFromWishlist={() => handleCreateLead()}
              onCreateLeadFromEnquiry={(dest, msg) => handleCreateLead({ destination: dest, preferences: msg })}
              onOpenPreview={setPreviewDoc}
              onOpenRejectVisa={setRejectVisaDoc}
              onOpenLoyaltyAdjust={() => setShowLoyaltyModal(true)}
              onOpenNotify={(preset) => setNotifyPreset(preset || {})}
              onOpenSupportChat={() => {
                if (portalUser) {
                  navigate(`/admin/support-inbox?customerId=${portalUser.id}`);
                  onClose();
                }
              }}
              onRefreshDetails={() => {
                if (portalUser) fetchPortalDetails(portalUser.id);
                onRefreshPortal();
              }}
            />
          )}

          {/* TAB: LOYALTY, REFERRALS & ALERTS */}
          {drawerTab === 'loyalty' && (
            <PortalCustomerTabs
              activeTab="loyalty"
              details={portalDetails}
              loading={loadingPortalDetails}
              canEdit={canEditCustomer}
              onCreateLeadFromWishlist={() => handleCreateLead()}
              onCreateLeadFromEnquiry={(dest, msg) => handleCreateLead({ destination: dest, preferences: msg })}
              onOpenPreview={setPreviewDoc}
              onOpenRejectVisa={setRejectVisaDoc}
              onOpenLoyaltyAdjust={() => setShowLoyaltyModal(true)}
              onOpenNotify={(preset) => setNotifyPreset(preset || {})}
              onOpenSupportChat={() => {
                if (portalUser) {
                  navigate(`/admin/support-inbox?customerId=${portalUser.id}`);
                  onClose();
                }
              }}
              onRefreshDetails={() => portalUser && fetchPortalDetails(portalUser.id)}
            />
          )}

          {/* TAB: BOOKINGS & GST INVOICES */}
          {drawerTab === 'purchases' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-in fade-in items-start">
              <div className="bg-white dark:bg-slate-800/90 p-5 rounded-2xl border border-slate-200/70 dark:border-slate-700/60 shadow-sm">
                <div className="flex justify-between items-center mb-3">
                  <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                    Tour Bookings ({customerBookings.length})
                  </h3>
                  <div className="flex items-center gap-3">
                    <Link
                      to="/admin/memberships"
                      onClick={onClose}
                      className="text-xs font-bold text-amber-600 hover:underline"
                    >
                      Memberships Hub →
                    </Link>
                    <button type="button" onClick={() => handleCreateLead()} className="text-xs font-bold text-primary hover:underline">
                      + New Booking Lead
                    </button>
                  </div>
                </div>
                {customerBookings.length === 0 ? (
                  <p className="text-xs text-slate-400 italic py-4 text-center">No bookings recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-700 text-xs">
                    {customerBookings.map((b) => (
                      <div key={b.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 dark:text-white truncate">{b.title || 'Custom Holiday'}</p>
                          <p className="text-[11px] text-slate-500">
                            {b.bookingNumber ? `BK-${String(b.bookingNumber).padStart(4, '0')}` : b.id} ·{' '}
                            {b.date ? new Date(b.date).toLocaleDateString('en-IN') : 'TBD'}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-black text-slate-900 dark:text-white">₹{Number(b.amount || 0).toLocaleString('en-IN')}</p>
                          <Link
                            to={`/admin/bookings?search=${encodeURIComponent(b.bookingNumber ? String(b.bookingNumber) : b.customer)}`}
                            onClick={onClose}
                            className="text-[11px] font-bold text-primary hover:underline"
                          >
                            {b.status} · Open →
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
                <div className="flex justify-between items-center mb-3">
                  <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                    GST Invoices ({customerInvoices.length})
                  </h3>
                  <button type="button" onClick={handleCreateInvoice} className="text-xs font-bold text-primary hover:underline">
                    + Create Invoice
                  </button>
                </div>
                {loadingInvoices ? (
                  <p className="text-xs text-slate-400 py-4 text-center">Loading invoices...</p>
                ) : customerInvoices.length === 0 ? (
                  <p className="text-xs text-slate-400 italic py-4 text-center">No invoices linked.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-700 text-xs">
                    {customerInvoices.map((inv: any) => (
                      <div key={inv.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-900 dark:text-white">{inv.invoice_number || inv.id}</p>
                          <p className="text-[11px] text-slate-500">
                            {new Date(inv.invoice_date || inv.created_at).toLocaleDateString('en-IN')}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-slate-900 dark:text-white">₹{Number(inv.total_amount || 0).toLocaleString('en-IN')}</p>
                          <Link to="/admin/invoices" onClick={onClose} className="text-[11px] font-bold text-primary hover:underline">
                            {inv.status || 'Draft'} →
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: PREFERENCES */}
          {drawerTab === 'preferences' && (
            <div className="space-y-4 animate-in fade-in">
              {crmCustomer && (
                <>
                  <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
                    <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3">
                      CRM Travel Preferences
                    </h3>
                    <div className="flex flex-wrap gap-2 text-xs">
                      {(crmCustomer.preferences?.dietary || []).map((t) => (
                        <span key={t} className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold">
                          {t}
                        </span>
                      ))}
                      {(crmCustomer.preferences?.flight || []).map((t) => (
                        <span key={t} className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold">
                          {t}
                        </span>
                      ))}
                      {(crmCustomer.preferences?.accommodation || []).map((t) => (
                        <span key={t} className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 font-bold">
                          {t}
                        </span>
                      ))}
                    </div>
                    {(() => {
                      const parsed = parseGuestPreferences(crmCustomer.preferences);
                      if (parsed.entries.length === 0 && parsed.notes.length === 0) return null;
                      return (
                        <div className="mt-4">
                          <GuestPreferencesDisplay value={crmCustomer.preferences} title="Trip Form & Travel Preferences" />
                        </div>
                      );
                    })()}
                  </div>
                </>
              )}

              {(portalDetails?.profile?.travelPreferences || portalUser?.travelPreferences) && (
                <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
                  <GuestPreferencesDisplay
                    value={portalDetails?.profile?.travelPreferences || portalUser?.travelPreferences}
                    title="Website Portal Self-Selected Preferences"
                  />
                </div>
              )}

              {!crmCustomer && !portalUser?.travelPreferences && (
                <p className="text-xs text-slate-400 italic text-center py-8">No travel preferences saved yet.</p>
              )}
            </div>
          )}

          {/* TAB: TIMELINE */}
          {drawerTab === 'timeline' && (
            <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm animate-in fade-in">
              <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-5">
                Unified Activity Timeline
              </h3>
              <div className="space-y-5 pl-4 border-l border-slate-200 dark:border-slate-700">
                {(() => {
                  const relatedLeads = crmCustomer ? getCustomerLeads(crmCustomer, leads) : [];
                  const items = [
                    ...customerBookings.map((b) => ({
                      id: `b-${b.id}`,
                      type: 'Booking',
                      date: b.date,
                      title: b.title || 'Trip booked',
                      status: b.status,
                      meta: `₹${Number(b.amount || 0).toLocaleString('en-IN')}`,
                    })),
                    ...relatedLeads.map((l) => ({
                      id: `l-${l.id}`,
                      type: 'CRM Lead',
                      date: l.addedOn,
                      title: `Lead: ${l.destination || 'Custom Tour'}`,
                      status: l.status,
                      meta: l.source || '',
                    })),
                    ...(portalDetails?.enquiries || []).map((e) => ({
                      id: `e-${e.id}`,
                      type: 'Portal Enquiry',
                      date: e.created_at,
                      title: `Website inquiry: ${e.destination}`,
                      status: e.status || 'Pending',
                      meta: e.budget || '',
                    })),
                    ...(portalUser?.createdAt
                      ? [
                          {
                            id: `reg-${portalUser.id}`,
                            type: 'Website Signup',
                            date: portalUser.createdAt,
                            title: 'Created website portal account',
                            status: 'Registered',
                            meta: portalUser.email,
                          },
                        ]
                      : []),
                  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

                  if (items.length === 0) return <p className="text-xs text-slate-400 italic">No activity recorded.</p>;
                  return items.map((item) => (
                    <div key={item.id} className="relative">
                      <div className="absolute -left-[21px] top-1 size-2.5 rounded-full bg-primary border-2 border-white dark:border-slate-800" />
                      <div className="flex justify-between items-center gap-2 text-xs">
                        <span className="font-bold text-slate-900 dark:text-white">{item.type}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                          {item.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        {item.title} {item.meta ? `· ${item.meta}` : ''}
                      </p>
                      <span className="text-[10px] text-slate-400">
                        {item.date ? new Date(item.date).toLocaleDateString('en-IN') : ''}
                      </span>
                    </div>
                  ));
                })()}
              </div>
            </div>
          )}

          {/* TAB: NOTES */}
          {drawerTab === 'notes' && (
            <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm animate-in fade-in">
              {!crmCustomer ? (
                <div className="text-center py-8 space-y-3">
                  <p className="text-xs text-slate-500">
                    Internal CRM notes are stored on CRM Customer profiles. Promote this website user to CRM to keep staff notes.
                  </p>
                  <button
                    type="button"
                    onClick={handleQuickPromoteToCrm}
                    className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold"
                  >
                    + Create &amp; Link CRM Profile
                  </button>
                </div>
              ) : (
                <>
                  <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3">
                    Internal CRM Notes
                  </h3>
                  <form onSubmit={handleAddNote} className="mb-5">
                    <textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Add internal staff notes..."
                      className="w-full p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs outline-none focus:border-primary resize-none h-20 mb-2"
                    />
                    <button
                      type="submit"
                      disabled={!note.trim()}
                      className="bg-primary text-white text-xs font-bold px-4 py-2 rounded-xl disabled:opacity-50"
                    >
                      Add Note
                    </button>
                  </form>
                  <div className="space-y-3">
                    {(crmCustomer.notes || []).length === 0 ? (
                      <p className="text-xs text-slate-400 italic">No notes yet.</p>
                    ) : (
                      (crmCustomer.notes || []).map((n) => (
                        <div key={n.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 text-xs space-y-1">
                          <div className="flex justify-between items-center">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {n.author} · {new Date(n.date).toLocaleDateString('en-IN')}
                            </span>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNoteId(n.id);
                                  setEditNoteText(n.text);
                                }}
                                className="text-primary font-bold"
                              >
                                Edit
                              </button>
                              <button type="button" onClick={() => handleDeleteNote(n.id)} className="text-rose-600 font-bold">
                                Delete
                              </button>
                            </div>
                          </div>
                          {editingNoteId === n.id ? (
                            <div className="space-y-2 pt-1">
                              <textarea
                                value={editNoteText}
                                onChange={(e) => setEditNoteText(e.target.value)}
                                className="w-full p-2 rounded-lg border border-primary bg-white dark:bg-slate-800 text-xs"
                              />
                              <div className="flex gap-2 justify-end">
                                <button type="button" onClick={() => setEditingNoteId(null)} className="text-slate-500">
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleUpdateNote(n.id)}
                                  className="px-3 py-1 rounded-lg bg-primary text-white font-bold"
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{n.text}</p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* ─── Centered Pop-Up Footer ────────────────────────────── */}
        <footer className="px-4 sm:px-6 py-3.5 bg-white dark:bg-[#0F1722] border-t border-slate-100 dark:border-slate-800 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {crmCustomer ? (
              <button
                type="button"
                onClick={() => onEditCrmCustomer(crmCustomer)}
                className="px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Edit CRM Profile
              </button>
            ) : (
              <button
                type="button"
                onClick={handleQuickPromoteToCrm}
                className="px-4 py-2 border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 rounded-xl text-indigo-700 dark:text-indigo-300 font-bold text-xs hover:bg-indigo-100 transition-colors"
              >
                + Promote to CRM
              </button>
            )}
            <button
              type="button"
              onClick={handleCreateInvoice}
              className="px-4 py-2 bg-slate-900 text-white dark:bg-slate-800 rounded-xl font-bold text-xs hover:bg-slate-800 transition-colors"
            >
              Create Invoice
            </button>
            <Link
              to="/admin/memberships"
              onClick={onClose}
              className="px-3.5 py-2 border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/30 rounded-xl text-amber-700 dark:text-amber-300 font-bold text-xs hover:bg-amber-100 transition-colors"
            >
              Memberships →
            </Link>
          </div>
          <div className="flex items-center gap-2 sm:ml-auto">
            <button
              type="button"
              onClick={() => handleCreateLead()}
              className="flex-1 sm:flex-initial px-5 py-2.5 bg-primary text-white rounded-xl font-bold text-xs hover:bg-primary-dark transition-all shadow-md shadow-primary/20 flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">add_circle</span>
              Create New Lead / Inquiry for {row.name.split(' ')[0]}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="hidden sm:inline-flex px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Close
            </button>
          </div>
        </footer>
      </div>

      {/* Nested Action Dialogs */}
      {portalUser && (
        <>
          <LoyaltyAdjustDialog
            isOpen={showLoyaltyModal}
            onClose={() => setShowLoyaltyModal(false)}
            portalId={portalUser.id}
            customerName={row.name}
            currentPoints={portalDetails?.profile?.loyaltyPoints ?? portalUser.loyaltyPoints}
            onSuccess={() => {
              fetchPortalDetails(portalUser.id);
              onRefreshPortal();
            }}
          />
          <SendPortalNotifyDialog
            isOpen={Boolean(notifyPreset)}
            onClose={() => setNotifyPreset(null)}
            targetUsers={[{ id: portalUser.id, name: row.name, email: row.email }]}
            defaultTitle={notifyPreset?.title}
            defaultMessage={notifyPreset?.message}
            defaultLink={notifyPreset?.link}
            onSuccess={() => fetchPortalDetails(portalUser.id)}
          />
          <LinkCrmCustomerDialog
            isOpen={showLinkCrmModal}
            onClose={() => setShowLinkCrmModal(false)}
            portalUser={portalUser}
            crmCustomers={crmCustomers}
            onLinked={() => {
              window.dispatchEvent(new CustomEvent('customers-changed'));
              fetchPortalDetails(portalUser.id);
              onRefreshPortal();
            }}
          />
          <VisaDocRejectDialog
            isOpen={Boolean(rejectVisaDoc)}
            onClose={() => setRejectVisaDoc(null)}
            docId={rejectVisaDoc?.id || null}
            docName={rejectVisaDoc?.document_name || ''}
            onSuccess={() => {
              fetchPortalDetails(portalUser.id);
              onRefreshPortal();
            }}
          />
          <DocumentPreviewDialog preview={previewDoc} onClose={() => setPreviewDoc(null)} />
        </>
      )}
    </dialog>
  );
};
