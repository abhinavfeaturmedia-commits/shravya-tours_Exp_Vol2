import React, { useState, useMemo, useEffect, useCallback, useRef, useId } from 'react';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { Customer, Booking, Lead } from '../../types';
import { toast } from 'sonner';
import { Pagination, usePagination } from '../../components/ui/Pagination';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { exportToExcel, ExportColumn } from '../../src/lib/exportUtils';
import { DataImportModal } from '../../src/components/admin/DataImportModal';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { normalisePhone } from '../../utils/phoneUtils';
import { confirmAction } from '../../components/ui/ConfirmDialog';
import BrandSelect from '../../components/ui/BrandSelect';
import BrandDatePicker from '../../components/ui/BrandDatePicker';
import { CelebrationsCard } from '../../components/admin/CelebrationsCard';
import { buildFromCustomerLeadState } from '../../utils/customerHistoryUtils';
import { CustomerUnifiedTable } from '../../components/admin/customers/CustomerUnifiedTable';
import { Customer360Drawer, DrawerTabId } from '../../components/admin/customers/Customer360Drawer';
import { SendPortalNotifyDialog } from '../../components/admin/customers/PortalActionDialogs';
import {
  PortalCustomerSummary,
  UnifiedCustomerRow,
  portalCustomerApi,
} from '../../components/admin/customers/customerHubTypes';

// ─── Booking Match Helper ─────────────────────────────────────────────────────
const getCustomerBookings = (customer: Customer, bookings: Booking[], includesCancelled = false) => {
  const custNormPhone = normalisePhone(customer.phone);
  const hasCustEmail = !!(customer.email && customer.email.trim() !== '');

  return bookings.filter((b) => {
    if (!includesCancelled && b.status === 'Cancelled') return false;
    if (b.customerId) return b.customerId === customer.id;

    const hasBookingEmail = !!(b.email && b.email.trim() !== '');
    if (hasBookingEmail && hasCustEmail) {
      return b.email!.trim().toLowerCase() === customer.email!.trim().toLowerCase();
    }

    const bNormPhone = normalisePhone(b.phone);
    if (
      bNormPhone &&
      custNormPhone &&
      (bNormPhone === custNormPhone ||
        (custNormPhone.length >= 10 && bNormPhone.length >= 10 && bNormPhone.slice(-10) === custNormPhone.slice(-10)))
    ) {
      if (hasBookingEmail && hasCustEmail && b.email!.trim().toLowerCase() !== customer.email!.trim().toLowerCase()) {
        return false;
      }
      return true;
    }
    return false;
  });
};

// ─── Lead Match Helper ────────────────────────────────────────────────────────
const getCustomerLeads = (customer: Customer, leads: Lead[]) => {
  const custNormPhone = normalisePhone(customer.phone);
  const hasCustEmail = !!(customer.email && customer.email.trim() !== '');

  return leads.filter((l) => {
    if (l.customerId) return l.customerId === customer.id;
    const hasLeadEmail = !!(l.email && l.email.trim() !== '');
    if (hasLeadEmail && hasCustEmail) {
      return l.email!.trim().toLowerCase() === customer.email!.trim().toLowerCase();
    }
    const lNormPhone = normalisePhone(l.phone);
    if (
      lNormPhone &&
      custNormPhone &&
      (lNormPhone === custNormPhone ||
        (custNormPhone.length >= 10 && lNormPhone.length >= 10 && lNormPhone.slice(-10) === custNormPhone.slice(-10)))
    ) {
      if (hasLeadEmail && hasCustEmail && l.email!.trim().toLowerCase() !== customer.email!.trim().toLowerCase()) {
        return false;
      }
      return true;
    }
    return false;
  });
};

const generateCustomerId = () => {
  if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  return `CUST-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
};

type SortField = 'name' | 'totalSpent' | 'bookingsCount' | 'joinedDate' | 'lastActive' | 'loyaltyPoints';
type SortOrder = 'asc' | 'desc';
type ViewMode = 'all' | 'portal' | 'crm' | 'window_shoppers' | 'visa_review';
type SegmentTab = 'All' | 'VIP' | 'Repeat' | 'New' | 'HighValue' | 'Corporate' | 'WebsiteOnly' | 'Suspended';

export const Customers: React.FC<{ defaultView?: ViewMode }> = ({ defaultView = 'all' }) => {
  const {
    customers,
    bookings,
    leads,
    addCustomer,
    updateCustomer,
    deleteCustomer,
    importCustomers,
    getActiveMembershipForCustomer,
    membershipPlans,
  } = useData();
  const { hasPermission, canAccess } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Portal Users State
  const [portalCustomers, setPortalCustomers] = useState<PortalCustomerSummary[]>([]);
  const [loadingPortal, setLoadingPortal] = useState(true);
  const [portalError, setPortalError] = useState<string | null>(null);

  const loadPortalCustomers = useCallback(async () => {
    setLoadingPortal(true);
    setPortalError(null);
    try {
      const list = await portalCustomerApi.list();
      setPortalCustomers(list);
    } catch (err: any) {
      const msg = err?.message || 'Could not load website customers from server.';
      console.warn('[Customers Hub] Could not load portal customers:', msg);
      setPortalError(msg);
    } finally {
      setLoadingPortal(false);
    }
  }, []);

  useEffect(() => {
    loadPortalCustomers();
  }, [loadPortalCustomers]);

  // Filter & Sort State
  const [viewMode, setViewMode] = useState<ViewMode>(defaultView);
  const [search, setSearch] = useState('');
  const [activeSegment, setActiveSegment] = useState<SegmentTab>('All');
  const [locationFilter, setLocationFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');
  const [dateFilter, setDateFilter] = useState<'All' | 'Month' | '90Days' | 'Year'>('All');
  const [sortField, setSortField] = useState<SortField>('lastActive');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  // UI & Modal States
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isBulkTagModalOpen, setIsBulkTagModalOpen] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [isBulkWAModalOpen, setIsBulkWAModalOpen] = useState(false);
  const [isBulkNotifyOpen, setIsBulkNotifyOpen] = useState(false);
  const [bulkWAMessage, setBulkWAMessage] = useState(
    'Greetings from SHRAWELLO Travel Hub! We have exciting new holiday packages crafted just for you.'
  );
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [drawerInitialTab, setDrawerInitialTab] = useState<DrawerTabId>('overview');
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Live Booking Stats per CRM Customer
  const liveBookingStats = useMemo(() => {
    const stats: Record<string, { count: number; spent: number }> = {};
    customers.forEach((c) => {
      const customerBookings = getCustomerBookings(c, bookings);
      const bookingSpent = customerBookings.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
      stats[c.id] = {
        count: Math.max(c.bookingsCount ?? 0, customerBookings.length),
        spent: Math.max(c.totalSpent ?? 0, bookingSpent),
      };
    });
    return stats;
  }, [customers, bookings]);

  // Unified Merged Rows (CRM Customers + Website Portal Users)
  const unifiedRows = useMemo<UnifiedCustomerRow[]>(() => {
    const crmById = new Map<string, Customer>();
    const crmByEmail = new Map<string, Customer>();
    const crmByPhone = new Map<string, Customer>();

    customers.forEach((c) => {
      crmById.set(String(c.id), c);
      if (c.email && c.email.trim()) {
        crmByEmail.set(c.email.trim().toLowerCase(), c);
      }
      for (const rawPh of [c.phone, c.whatsapp, c.altPhone]) {
        const norm = normalisePhone(rawPh);
        if (norm && norm.length >= 10 && !crmByPhone.has(norm)) {
          crmByPhone.set(norm, c);
        }
      }
    });

    const matchedCrmIds = new Set<string>();
    const rows: UnifiedCustomerRow[] = [];

    for (const p of portalCustomers) {
      let matchedCrm: Customer | null = null;
      if (p.crmCustomerId && crmById.has(String(p.crmCustomerId))) {
        matchedCrm = crmById.get(String(p.crmCustomerId))!;
      }
      if (!matchedCrm && p.email && p.email.trim()) {
        matchedCrm = crmByEmail.get(p.email.trim().toLowerCase()) || null;
      }
      if (!matchedCrm) {
        const norm = normalisePhone(p.phone || p.whatsapp);
        if (norm && norm.length >= 10) {
          matchedCrm = crmByPhone.get(norm) || null;
        }
      }

      if (matchedCrm) {
        matchedCrmIds.add(String(matchedCrm.id));
        const crmStats = liveBookingStats[matchedCrm.id] || { count: 0, spent: 0 };
        const lastDates = [matchedCrm.lastActive, matchedCrm.joinedDate, p.lastLoginAt, p.createdAt]
          .filter(Boolean)
          .map((d) => new Date(d!).getTime())
          .filter((t) => !isNaN(t));

        rows.push({
          rowKey: `merged-${matchedCrm.id}-${p.id}`,
          sourceKind: 'merged',
          name: matchedCrm.name || p.name,
          prefix: matchedCrm.prefix,
          email: matchedCrm.email || p.email,
          phone: matchedCrm.phone || p.phone,
          whatsapp: matchedCrm.whatsapp || p.whatsapp || matchedCrm.phone || p.phone,
          location: matchedCrm.location || '',
          crm: matchedCrm,
          portal: p,
          bookingsCount: Math.max(crmStats.count, p.bookingsCount),
          totalSpent: Math.max(crmStats.spent, p.totalSpent),
          lastActive: lastDates.length ? new Date(Math.max(...lastDates)).toISOString() : '',
          joinedDate: matchedCrm.joinedDate || p.createdAt || '',
          isActive: matchedCrm.status !== 'Inactive',
          isPortalActive: p.isActive,
        });
      } else {
        rows.push({
          rowKey: `portal-${p.id}`,
          sourceKind: 'portal_only',
          name: p.name,
          email: p.email,
          phone: p.phone,
          whatsapp: p.whatsapp || p.phone,
          location: '',
          crm: null,
          portal: p,
          bookingsCount: p.bookingsCount,
          totalSpent: p.totalSpent,
          lastActive: p.lastLoginAt || p.createdAt || '',
          joinedDate: p.createdAt || '',
          isActive: p.isActive,
          isPortalActive: p.isActive,
        });
      }
    }

    for (const c of customers) {
      if (matchedCrmIds.has(String(c.id))) continue;
      const stats = liveBookingStats[c.id] || { count: 0, spent: 0 };
      rows.push({
        rowKey: `crm-${c.id}`,
        sourceKind: 'crm_only',
        name: c.name,
        prefix: c.prefix,
        email: c.email || '',
        phone: c.phone || '',
        whatsapp: c.whatsapp || c.phone || '',
        location: c.location || '',
        crm: c,
        portal: null,
        bookingsCount: stats.count,
        totalSpent: stats.spent,
        lastActive: c.lastActive || c.joinedDate || '',
        joinedDate: c.joinedDate || '',
        isActive: c.status !== 'Inactive',
        isPortalActive: null,
      });
    }

    return rows;
  }, [customers, portalCustomers, liveBookingStats]);

  // Deep URL linking & route-mode sync (?view=, ?id=, ?portalId=, ?search=, defaultView)
  useEffect(() => {
    const queryStr =
      location.search ||
      (window.location.hash.includes('?') ? window.location.hash.substring(window.location.hash.indexOf('?')) : '');
    const params = new URLSearchParams(queryStr);

    const viewParam = params.get('view') as ViewMode | null;
    if (viewParam && ['all', 'portal', 'crm', 'window_shoppers', 'visa_review'].includes(viewParam)) {
      setViewMode(viewParam);
    } else {
      setViewMode(defaultView);
    }
    setCurrentPage(1);

    const searchParam = params.get('search');
    if (searchParam !== null) {
      setSearch(searchParam);
    }

    const portalIdParam = params.get('portalId');
    const idParam = params.get('id');

    if (portalIdParam && unifiedRows.length > 0) {
      const target = unifiedRows.find((r) => String(r.portal?.id) === String(portalIdParam));
      if (target) {
        setSelectedRowKey(target.rowKey);
        setDrawerInitialTab('overview');
      }
    } else if (idParam && unifiedRows.length > 0) {
      const target = unifiedRows.find(
        (r) =>
          String(r.crm?.id) === String(idParam) ||
          (r.phone && normalisePhone(r.phone) === normalisePhone(idParam)) ||
          (r.email && r.email.toLowerCase() === idParam.toLowerCase())
      );
      if (target) {
        setSelectedRowKey(target.rowKey);
        setDrawerInitialTab('overview');
      }
    }
  }, [location.pathname, location.search, defaultView, unifiedRows]);

  const selectedRow = useMemo(
    () => unifiedRows.find((r) => r.rowKey === selectedRowKey) || null,
    [unifiedRows, selectedRowKey]
  );

  // Dynamic KPI Metrics
  const metrics = useMemo(() => {
    const total = unifiedRows.length;
    const portalTotal = portalCustomers.length;
    const windowShoppers = portalCustomers.filter((p) => p.wishlistCount > 0 && p.bookingsCount === 0).length;
    const pendingVisaDocs = portalCustomers.reduce((sum, p) => sum + (p.pendingVisaDocsCount || 0), 0);
    const totalLoyaltyPoints = portalCustomers.reduce((sum, p) => sum + (p.loyaltyPoints || 0), 0);

    let totalLTV = 0;
    let repeatCount = 0;
    let vipCount = 0;

    unifiedRows.forEach((r) => {
      totalLTV += r.totalSpent;
      if (r.bookingsCount >= 2) repeatCount++;
      const activeMem = getActiveMembershipForCustomer(r.crm?.id || (r.portal ? String(r.portal.id) : ''), r.email);
      if (r.crm?.type === 'VIP' || r.totalSpent >= 500000 || activeMem || r.portal?.activeMembership) {
        vipCount++;
      }
    });

    const avgSpend = total > 0 ? Math.round(totalLTV / total) : 0;

    return {
      total,
      crmTotal: customers.length,
      portalTotal,
      windowShoppers,
      pendingVisaDocs,
      totalLoyaltyPoints,
      totalLTV,
      avgSpend,
      vipCount,
      repeatCount,
    };
  }, [unifiedRows, customers.length, portalCustomers, getActiveMembershipForCustomer]);

  const uniqueLocations = useMemo(() => {
    const locs = new Set<string>();
    customers.forEach((c) => {
      if (c.location && c.location.trim()) locs.add(c.location.trim());
    });
    return Array.from(locs).sort();
  }, [customers]);

  // Processing, Filtering & Sorting
  const processedRows = useMemo(() => {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);
    const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

    const filtered = unifiedRows.filter((row) => {
      // 1. Primary View Mode
      if (viewMode === 'portal' && !row.portal) return false;
      if (viewMode === 'crm' && !row.crm) return false;
      if (viewMode === 'window_shoppers' && !(row.portal && row.portal.wishlistCount > 0 && row.bookingsCount === 0)) {
        return false;
      }
      if (viewMode === 'visa_review' && !(row.portal && row.portal.pendingVisaDocsCount > 0)) {
        return false;
      }

      // 2. Search
      const q = search.trim().toLowerCase();
      if (q) {
        const match =
          row.name.toLowerCase().includes(q) ||
          row.email.toLowerCase().includes(q) ||
          row.phone.includes(q) ||
          (row.location || '').toLowerCase().includes(q) ||
          (row.crm?.gstin || '').toLowerCase().includes(q) ||
          (row.portal?.referralCode || '').toLowerCase().includes(q) ||
          (Array.isArray(row.crm?.tags) && row.crm!.tags.some((t) => t.toLowerCase().includes(q)));
        if (!match) return false;
      }

      // 3. Location / Status / Date filters
      if (locationFilter !== 'All' && (row.location || '').trim().toLowerCase() !== locationFilter.toLowerCase()) {
        return false;
      }
      if (statusFilter === 'Active' && !row.isActive) return false;
      if (statusFilter === 'Inactive' && row.isActive) return false;
      if (dateFilter !== 'All') {
        const d = row.lastActive ? new Date(row.lastActive) : new Date(row.joinedDate);
        if (dateFilter === 'Month' && d < startOfMonth) return false;
        if (dateFilter === '90Days' && d < ninetyDaysAgo) return false;
        if (dateFilter === 'Year' && d < startOfYear) return false;
      }

      // 4. Segment Tabs
      const activeMem = getActiveMembershipForCustomer(row.crm?.id || (row.portal ? String(row.portal.id) : ''), row.email);
      const isVIP = row.crm?.type === 'VIP' || row.totalSpent >= 500000 || !!activeMem || !!row.portal?.activeMembership;
      const isRepeat = row.bookingsCount >= 2;
      const isNew = row.bookingsCount <= 1;
      const isHighValue = row.totalSpent >= 100000;
      const isCorporate = Boolean(row.crm?.gstin?.trim()) || Boolean(row.crm?.billingAddress?.trim());

      if (activeSegment === 'VIP') return isVIP;
      if (activeSegment === 'Repeat') return isRepeat;
      if (activeSegment === 'New') return isNew;
      if (activeSegment === 'HighValue') return isHighValue;
      if (activeSegment === 'Corporate') return isCorporate;
      if (activeSegment === 'WebsiteOnly') return row.sourceKind === 'portal_only';
      if (activeSegment === 'Suspended') return row.portal ? !row.portal.isActive : !row.isActive;

      return true;
    });

    return filtered.sort((a, b) => {
      let valA: string | number = '';
      let valB: string | number = '';

      if (sortField === 'name') {
        valA = a.name;
        valB = b.name;
      } else if (sortField === 'totalSpent') {
        valA = a.totalSpent;
        valB = b.totalSpent;
      } else if (sortField === 'bookingsCount') {
        valA = a.bookingsCount;
        valB = b.bookingsCount;
      } else if (sortField === 'loyaltyPoints') {
        valA = a.portal?.loyaltyPoints || 0;
        valB = b.portal?.loyaltyPoints || 0;
      } else if (sortField === 'joinedDate') {
        valA = a.joinedDate ? new Date(a.joinedDate).getTime() : 0;
        valB = b.joinedDate ? new Date(b.joinedDate).getTime() : 0;
      } else {
        valA = a.lastActive ? new Date(a.lastActive).getTime() : 0;
        valB = b.lastActive ? new Date(b.lastActive).getTime() : 0;
      }

      if (typeof valA === 'string' && typeof valB === 'string') {
        return sortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      return sortOrder === 'asc' ? Number(valA) - Number(valB) : Number(valB) - Number(valA);
    });
  }, [
    unifiedRows,
    viewMode,
    search,
    locationFilter,
    statusFilter,
    dateFilter,
    activeSegment,
    sortField,
    sortOrder,
    getActiveMembershipForCustomer,
  ]);

  const selectedRowIndex = useMemo(
    () => (selectedRow ? processedRows.findIndex((r) => r.rowKey === selectedRow.rowKey) : -1),
    [processedRows, selectedRow]
  );

  const handleSelectPrevRow = useCallback(() => {
    if (selectedRowIndex > 0) {
      setSelectedRowKey(processedRows[selectedRowIndex - 1].rowKey);
    }
  }, [selectedRowIndex, processedRows]);

  const handleSelectNextRow = useCallback(() => {
    if (selectedRowIndex >= 0 && selectedRowIndex < processedRows.length - 1) {
      setSelectedRowKey(processedRows[selectedRowIndex + 1].rowKey);
    }
  }, [selectedRowIndex, processedRows]);

  const { currentPage, setCurrentPage, itemsPerPage, setItemsPerPage, paginateData } = usePagination(
    processedRows.length,
    12
  );
  const paginatedRows = paginateData<UnifiedCustomerRow>(processedRows);

  const selectedRowsList = useMemo(
    () => processedRows.filter((r) => selectedKeys.has(r.rowKey)),
    [processedRows, selectedKeys]
  );
  const selectedCrmTargets = useMemo(
    () => selectedRowsList.map((r) => r.crm).filter((c): c is Customer => Boolean(c)),
    [selectedRowsList]
  );
  const selectedPortalTargets = useMemo(
    () => selectedRowsList.map((r) => r.portal).filter((p): p is PortalCustomerSummary => Boolean(p)),
    [selectedRowsList]
  );

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
  };

  const handleSelectAll = (checked: boolean) => {
    setSelectedKeys(checked ? new Set(paginatedRows.map((r) => r.rowKey)) : new Set());
  };

  const handleSelectOne = (key: string, checked: boolean) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const handleCopy = (text: string, label: string, id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast.success(`${label} copied to clipboard!`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleOpenWhatsApp = (phone: string, name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const norm = normalisePhone(phone);
    if (!norm) {
      toast.error('No valid phone number for WhatsApp');
      return;
    }
    const text = encodeURIComponent(
      `Hello ${name}, greetings from SHRAWELLO Travel Hub! How may we assist with your travel plans today?`
    );
    window.open(`https://wa.me/${norm}?text=${text}`, '_blank');
  };

  const handleCall = (phone: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (phone) window.location.href = `tel:${phone}`;
  };

  const handleEmail = (email: string, _name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (email) {
      window.location.href = `mailto:${email}?subject=${encodeURIComponent('Special Travel Update - SHRAWELLO Travel Hub')}`;
    }
  };

  const handleQuickLeadFromRow = (row: UnifiedCustomerRow, e: React.MouseEvent) => {
    e.stopPropagation();
    if (row.crm) {
      navigate('/admin/leads', { state: { fromCustomer: buildFromCustomerLeadState(row.crm) } });
    } else {
      navigate('/admin/leads', {
        state: {
          fromCustomer: {
            name: row.name,
            email: row.email,
            phone: row.phone,
            whatsapp: row.whatsapp || row.phone || '',
            isWhatsappSame: true,
            address: row.portal?.address || '',
            source: 'Website Account',
            isReturningCustomer: row.bookingsCount > 0,
          },
        },
      });
    }
  };

  const handleQuickInvoiceFromRow = (row: UnifiedCustomerRow, e: React.MouseEvent) => {
    e.stopPropagation();
    navigate('/admin/invoices/new', {
      state: {
        customer_id: row.crm?.id || (row.portal ? String(row.portal.id) : ''),
        type: 'Invoice',
        customerName: row.name,
        customerEmail: row.email,
        customerPhone: row.phone,
      },
    });
  };

  const handleExport = (onlySelected = false) => {
    if (!hasPermission('customers', 'manage') && !canAccess('customers', 'export_customers')) {
      toast.error('You do not have export permission.');
      return;
    }
    const targetList = onlySelected ? selectedRowsList : processedRows;
    if (targetList.length === 0) {
      toast.error('No customers to export.');
      return;
    }

    const columns: ExportColumn<UnifiedCustomerRow>[] = [
      { header: 'Source', key: (r) => r.sourceKind.toUpperCase(), width: 15 },
      { header: 'Name', key: 'name', width: 28 },
      { header: 'Email', key: 'email', width: 32 },
      { header: 'Phone', key: 'phone', width: 18 },
      { header: 'Location', key: (r) => r.location || '', width: 18 },
      { header: 'CRM ID', key: (r) => r.crm?.id || '', width: 22 },
      { header: 'Portal ID', key: (r) => (r.portal ? String(r.portal.id) : ''), width: 12 },
      { header: 'Loyalty Points', key: (r) => r.portal?.loyaltyPoints ?? 0, width: 14 },
      { header: 'Wishlist Items', key: (r) => r.portal?.wishlistCount ?? 0, width: 14 },
      { header: 'Bookings', key: 'bookingsCount', width: 12 },
      { header: 'Total Spent (INR)', key: 'totalSpent', width: 18 },
      { header: 'GSTIN', key: (r) => r.crm?.gstin || '', width: 20 },
    ];

    exportToExcel(targetList, columns, {
      filename: `Customers_360_Hub_${new Date().toISOString().split('T')[0]}`,
      sheetName: 'Customers360',
      title: 'SHRAWELLO Travel Hub - Unified Customers Directory',
      subtitle: `Generated on: ${new Date().toLocaleDateString('en-IN')} | Records: ${targetList.length}`,
    });
    toast.success(`${targetList.length} customer records exported!`);
  };

  const handleApplyBulkTags = async () => {
    if (!bulkTagInput.trim()) return;
    if (selectedCrmTargets.length === 0) {
      toast.error('Tags apply to CRM-linked profiles. Select or link CRM profiles first.');
      return;
    }
    const newTags = bulkTagInput.split(',').map((t) => t.trim()).filter(Boolean);
    const toastId = toast.loading('Applying tags...');
    try {
      for (const c of selectedCrmTargets) {
        const mergedTags = Array.from(new Set([...(Array.isArray(c.tags) ? c.tags : []), ...newTags]));
        await updateCustomer(c.id, { tags: mergedTags });
      }
      toast.dismiss(toastId);
      toast.success(`Tags applied to ${selectedCrmTargets.length} CRM customer(s)!`);
      setIsBulkTagModalOpen(false);
      setBulkTagInput('');
      setSelectedKeys(new Set());
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error(err?.message || 'Failed to apply tags');
    }
  };

  const handleBulkStatus = async (newStatus: 'Active' | 'Inactive') => {
    if (selectedCrmTargets.length === 0) {
      toast.error('Select at least one CRM customer.');
      return;
    }
    const toastId = toast.loading(`Updating ${selectedCrmTargets.length} customer(s)...`);
    try {
      for (const c of selectedCrmTargets) {
        await updateCustomer(c.id, { status: newStatus });
      }
      toast.dismiss(toastId);
      toast.success(`Updated ${selectedCrmTargets.length} customers to ${newStatus}`);
      setSelectedKeys(new Set());
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error(err?.message || 'Bulk update failed');
    }
  };

  const handleBulkDelete = async () => {
    if (selectedCrmTargets.length === 0) {
      toast.error('Only CRM records can be bulk deleted. Portal accounts can be suspended instead.');
      return;
    }
    const ok = await confirmAction({
      title: 'Delete Selected CRM Customers',
      message: `Permanently delete ${selectedCrmTargets.length} CRM customer record(s)? Portal accounts remain safe unless suspended individually.`,
      confirmLabel: 'Delete CRM Records',
      tone: 'danger',
    });
    if (!ok) return;
    const toastId = toast.loading('Deleting...');
    try {
      for (const c of selectedCrmTargets) {
        await deleteCustomer(c.id);
      }
      toast.dismiss(toastId);
      toast.success(`${selectedCrmTargets.length} CRM customer(s) deleted.`);
      setSelectedKeys(new Set());
      loadPortalCustomers();
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error(err?.message || 'Delete failed');
    }
  };

  const resetAllFilters = () => {
    setLocationFilter('All');
    setStatusFilter('All');
    setDateFilter('All');
    setActiveSegment('All');
    setSearch('');
  };

  const hasFilters =
    locationFilter !== 'All' || statusFilter !== 'All' || dateFilter !== 'All' || activeSegment !== 'All' || Boolean(search);

  const isWebsiteCustomersRoute = location.pathname.startsWith('/admin/website-customers') || viewMode === 'portal';

  const selectViewMode = useCallback(
    (nextView: ViewMode) => {
      setViewMode(nextView);
      setCurrentPage(1);
      setSelectedKeys(new Set());
      const params = new URLSearchParams(location.search);
      if (params.has('view')) {
        if (nextView === defaultView) {
          params.delete('view');
        } else {
          params.set('view', nextView);
        }
        const nextSearch = params.toString();
        navigate(`${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`, { replace: true });
      }
    },
    [location.pathname, location.search, defaultView, navigate]
  );

  return (
    <div className="admin-page-bg min-h-screen">
      <div className="p-5 sm:p-6 md:p-8 pb-32 max-w-[1600px] mx-auto space-y-6">
        {/* ─── Header ─────────────────────────────────────────── */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-3 flex-wrap">
              <span className="font-display text-4xl">
                {isWebsiteCustomersRoute ? 'Website Customers' : 'Customers 360° Hub'}
              </span>
              {isWebsiteCustomersRoute && (
                <Link
                  to="/admin/customers"
                  className="text-[11px] font-bold px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50 hover:bg-indigo-100 transition-colors"
                >
                  View Unified CRM + Portal →
                </Link>
              )}
              {loadingPortal && (
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-300">
                  Syncing portal...
                </span>
              )}
            </h1>
            <p className="text-slate-500 dark:text-slate-400 font-medium mt-1 text-sm">
              {isWebsiteCustomersRoute
                ? 'Live accounts of travelers registered and logged into your website portal — inspect wishlists, passport/visa vault, co-travelers, referrals, and loyalty points.'
                : 'Manage every CRM traveler and logged-in website customer—wishlists, visa vault, co-travelers, loyalty points, and bookings in one place.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={loadPortalCustomers}
              className="px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors flex items-center gap-1.5 shadow-sm text-xs"
              title="Refresh website portal activity"
            >
              <span className="material-symbols-outlined text-[18px]">refresh</span>
              Sync Portal
            </button>
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors flex items-center gap-2 shadow-sm text-xs"
            >
              <span className="material-symbols-outlined text-[18px] text-slate-500">upload_file</span>
              Import
            </button>
            <button
              type="button"
              onClick={() => handleExport(false)}
              className="px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors flex items-center gap-2 shadow-sm text-xs"
            >
              <span className="material-symbols-outlined text-[18px] text-slate-500">download</span>
              Export
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingCustomer(null);
                setIsAddModalOpen(true);
              }}
              className="px-5 py-2.5 bg-primary text-white font-bold rounded-xl shadow-lg shadow-primary/30 hover:bg-primary-dark transition-all flex items-center gap-2 text-xs"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              Add Customer
            </button>
          </div>
        </div>

        {/* ─── Top KPI Cards ───────────────────────────────────── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-[#151d29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Unified Customer Base</p>
                <h3 className="text-2xl font-black text-slate-900 dark:text-white mt-1">{metrics.total.toLocaleString('en-IN')}</h3>
              </div>
              <div className="size-11 rounded-xl bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <span className="material-symbols-outlined text-[22px]">groups</span>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => {
                  selectViewMode('portal');
                  setActiveSegment('All');
                }}
                className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline"
              >
                {metrics.portalTotal} Website Logins
              </button>
              <button
                type="button"
                onClick={() => {
                  selectViewMode('crm');
                  setActiveSegment('All');
                }}
                className="hover:underline"
              >
                · {metrics.crmTotal} CRM
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-[#151d29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Customer Lifetime Value</p>
                <h3 className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                  ₹{metrics.totalLTV.toLocaleString('en-IN')}
                </h3>
              </div>
              <div className="size-11 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <span className="material-symbols-outlined text-[22px]">payments</span>
              </div>
            </div>
            <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Avg Spend: <strong className="text-emerald-600">₹{metrics.avgSpend.toLocaleString('en-IN')}</strong> · {metrics.repeatCount} Repeat
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              selectViewMode('window_shoppers');
              setActiveSegment('All');
            }}
            className="text-left bg-white dark:bg-[#151d29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm hover:border-rose-400 transition-all"
          >
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Window Shoppers (Hot!)</p>
                <h3 className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1">{metrics.windowShoppers}</h3>
              </div>
              <div className="size-11 rounded-xl bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                <span className="material-symbols-outlined text-[22px]">favorite</span>
              </div>
            </div>
            <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Wishlisted packages with 0 bookings yet →
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              if (metrics.pendingVisaDocs > 0) {
                selectViewMode('visa_review');
                setActiveSegment('All');
              }
            }}
            className="text-left bg-white dark:bg-[#151d29] p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm hover:border-amber-400 transition-all"
          >
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Loyalty &amp; Visa Desk</p>
                <h3 className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                  {metrics.totalLoyaltyPoints.toLocaleString('en-IN')} <span className="text-xs font-bold text-slate-400">pts</span>
                </h3>
              </div>
              <div className="size-11 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <span className="material-symbols-outlined text-[22px]">workspace_premium</span>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 text-xs">
              <span className="font-bold text-amber-600">{metrics.vipCount} VIP</span>
              <span className={metrics.pendingVisaDocs > 0 ? 'font-bold text-rose-600' : 'text-slate-400'}>
                · {metrics.pendingVisaDocs} Visa Docs Pending
              </span>
            </div>
          </button>
        </div>

        {/* ─── Celebrate & Re-Book Reminders (CRM + Website Birthdays) ─── */}
        <CelebrationsCard
          customers={customers}
          bookings={bookings}
          portalUsers={portalCustomers.map((p) => ({
            id: p.id,
            name: p.name,
            email: p.email,
            phone: p.phone,
            whatsapp: p.whatsapp,
            dob: p.dob,
            crmCustomerId: p.crmCustomerId,
          }))}
          onQuickInquiry={(cust) => navigate('/admin/leads', { state: { fromCustomer: buildFromCustomerLeadState(cust) } })}
        />

        {/* ─── Main Directory Card ────────────────────────────── */}
        <div className="bg-white dark:bg-[#151d29] rounded-[2rem] shadow-sm border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col min-h-[580px]">
          {/* Primary View Mode Switcher + Search */}
          <div className="p-3 sm:p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/20">
            <div className="flex gap-1.5 p-1 bg-slate-200/60 dark:bg-slate-900/70 rounded-xl overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: 'All Unified', count: unifiedRows.length, icon: 'hub' },
                  { id: 'portal', label: 'Website Logins', count: metrics.portalTotal, icon: 'travel_explore' },
                  { id: 'crm', label: 'CRM Directory', count: metrics.crmTotal, icon: 'contacts' },
                  { id: 'window_shoppers', label: 'Window Shoppers', count: metrics.windowShoppers, icon: 'favorite' },
                  { id: 'visa_review', label: 'Pending Visa Docs', count: metrics.pendingVisaDocs, icon: 'fact_check' },
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => selectViewMode(v.id)}
                  className={`px-3 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
                    viewMode === v.id
                      ? 'bg-white dark:bg-slate-700 shadow-sm text-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">{v.icon}</span>
                  <span>{v.label}</span>
                  <span className="text-[10px] font-black px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {v.count}
                  </span>
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-80">
              <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-[18px] pointer-events-none">
                search
              </span>
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search name, phone, email, ref code, GST..."
                className="w-full pl-10 pr-8 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Compact Segment Pills + Collapsible Extra Filters */}
          <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs bg-white dark:bg-[#151d29]">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {(
                [
                  { id: 'All', label: 'All Segments' },
                  { id: 'VIP', label: 'VIP & Members' },
                  { id: 'Repeat', label: 'Repeat (2+ Trips)' },
                  { id: 'HighValue', label: 'High Value (>₹1L)' },
                  { id: 'Corporate', label: 'Corporate (GST)' },
                  { id: 'WebsiteOnly', label: 'Website Only (Unlinked)' },
                  { id: 'Suspended', label: 'Inactive / Suspended' },
                ] as const
              ).map((seg) => (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => {
                    setActiveSegment(seg.id);
                    setCurrentPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold whitespace-nowrap transition-colors ${
                    activeSegment === seg.id
                      ? 'bg-primary/10 text-primary'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {seg.label}
                </button>
              ))}
            </div>

            <details className="relative">
              <summary className="list-none cursor-pointer px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-bold text-slate-600 dark:text-slate-300 hover:border-primary inline-flex items-center gap-1">
                <span className="material-symbols-outlined text-[15px]">tune</span>
                More Filters
              </summary>
              <div className="absolute right-0 mt-2 w-64 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl z-20 space-y-2.5">
                <BrandSelect
                  value={locationFilter}
                  onChange={(e) => {
                    setLocationFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-semibold text-xs"
                >
                  <option value="All">All Locations</option>
                  {uniqueLocations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </BrandSelect>
                <BrandSelect
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as any);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-semibold text-xs"
                >
                  <option value="All">All Statuses</option>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive / Suspended</option>
                </BrandSelect>
                <BrandSelect
                  value={dateFilter}
                  onChange={(e) => {
                    setDateFilter(e.target.value as any);
                    setCurrentPage(1);
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-semibold text-xs"
                >
                  <option value="All">All Time</option>
                  <option value="Month">This Month</option>
                  <option value="90Days">Last 90 Days</option>
                  <option value="Year">This Year</option>
                </BrandSelect>
                {hasFilters && (
                  <button type="button" onClick={resetAllFilters} className="w-full py-1.5 text-primary font-bold hover:underline">
                    Reset All Filters
                  </button>
                )}
              </div>
            </details>
          </div>

          {/* Bulk Actions Banner */}
          {selectedKeys.size > 0 && (
            <div className="px-5 py-3 bg-primary/10 border-b border-primary/20 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-black text-primary">
                  {selectedKeys.size} selected ({selectedPortalTargets.length} portal · {selectedCrmTargets.length} CRM)
                </span>
                <button type="button" onClick={() => setSelectedKeys(new Set())} className="text-xs text-slate-600 underline font-bold">
                  Clear
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedPortalTargets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsBulkNotifyOpen(true)}
                    className="px-3 py-1.5 bg-indigo-600 text-white text-xs font-bold rounded-lg hover:bg-indigo-700 flex items-center gap-1"
                  >
                    <span className="material-symbols-outlined text-[15px]">notifications_active</span>
                    Portal Bell Broadcast ({selectedPortalTargets.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExport(true)}
                  className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold rounded-lg"
                >
                  Export
                </button>
                {selectedCrmTargets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsBulkTagModalOpen(true)}
                    className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold rounded-lg"
                  >
                    Add Tags
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsBulkWAModalOpen(true)}
                  className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700"
                >
                  WhatsApp
                </button>
                {selectedCrmTargets.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleBulkStatus('Active')}
                      className="px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold rounded-lg"
                    >
                      Mark Active
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBulkStatus('Inactive')}
                      className="px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold rounded-lg"
                    >
                      Mark Inactive
                    </button>
                    {hasPermission('customers', 'manage') && (
                      <button
                        type="button"
                        onClick={handleBulkDelete}
                        className="px-3 py-1.5 bg-rose-50 dark:bg-rose-900/20 text-rose-600 border border-rose-200 text-xs font-bold rounded-lg"
                      >
                        Delete CRM
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {portalError && (
            <div
              role="alert"
              className="mx-4 mt-4 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-900 dark:text-rose-200"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-[20px] text-rose-600 shrink-0">error</span>
                <div>
                  <p className="font-bold">Could not load live Website Customer accounts from server</p>
                  <p className="text-rose-700 dark:text-rose-300 mt-0.5">{portalError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={loadPortalCustomers}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shrink-0"
              >
                Retry Sync
              </button>
            </div>
          )}

          {/* Responsive Unified Table */}
          <CustomerUnifiedTable
            rows={paginatedRows}
            loadingPortal={loadingPortal}
            selectedKeys={selectedKeys}
            onSelectAll={handleSelectAll}
            onSelectOne={handleSelectOne}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            copiedId={copiedId}
            onCopy={handleCopy}
            onOpenRow={(r, tab = 'overview') => {
              setDrawerInitialTab(tab);
              setSelectedRowKey(r.rowKey);
            }}
            onOpenWhatsApp={handleOpenWhatsApp}
            onCall={handleCall}
            onEmail={handleEmail}
            onQuickLead={handleQuickLeadFromRow}
            onQuickInvoice={handleQuickInvoiceFromRow}
            onEditCrm={(crm) => {
              setEditingCustomer(crm);
              setIsAddModalOpen(true);
            }}
            onDeleteCrm={async (crm) => {
              const ok = await confirmAction({
                title: 'Delete CRM Customer',
                message: `Delete ${crm.name} from CRM?`,
                confirmLabel: 'Delete',
                tone: 'danger',
              });
              if (ok) {
                await deleteCustomer(crm.id);
                if (selectedRow?.crm?.id === crm.id) setSelectedRowKey(null);
              }
            }}
            onResetFilters={resetAllFilters}
            hasFilters={hasFilters}
            canDeleteCustomer={hasPermission('customers', 'manage')}
            getActiveMembershipForCustomer={getActiveMembershipForCustomer}
            membershipPlans={membershipPlans}
          />

          <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/20">
            <Pagination
              currentPage={currentPage}
              totalItems={processedRows.length}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              onItemsPerPageChange={setItemsPerPage}
              itemsPerPageOptions={[12, 24, 50, 100]}
            />
          </div>
        </div>

        {/* ─── Unified Customer 360° Pop-Up Window ───────────────── */}
        <Customer360Drawer
          row={selectedRow}
          isOpen={Boolean(selectedRow)}
          initialTab={drawerInitialTab}
          onClose={() => {
            setSelectedRowKey(null);
            if (location.search.includes('id=') || location.search.includes('portalId=')) {
              navigate(location.pathname, { replace: true });
            }
          }}
          bookings={bookings}
          leads={leads}
          crmCustomers={customers}
          getCustomerBookings={getCustomerBookings}
          getCustomerLeads={getCustomerLeads}
          updateCustomer={updateCustomer}
          onEditCrmCustomer={(crm) => {
            setEditingCustomer(crm);
            setIsAddModalOpen(true);
          }}
          onRefreshPortal={loadPortalCustomers}
          hasPrev={selectedRowIndex > 0}
          hasNext={selectedRowIndex >= 0 && selectedRowIndex < processedRows.length - 1}
          onSelectPrev={handleSelectPrevRow}
          onSelectNext={handleSelectNextRow}
          positionLabel={selectedRowIndex >= 0 ? `${selectedRowIndex + 1} of ${processedRows.length}` : undefined}
          hasExternalSubModal={isAddModalOpen}
        />

        {/* ─── Bulk Portal Bell Broadcast Modal ───────────────────── */}
        <SendPortalNotifyDialog
          isOpen={isBulkNotifyOpen}
          onClose={() => setIsBulkNotifyOpen(false)}
          targetUsers={selectedPortalTargets.map((p) => ({ id: p.id, name: p.name, email: p.email }))}
          onSuccess={() => setSelectedKeys(new Set())}
        />

        {/* ─── Add / Edit CRM Modal ──────────────────────────────── */}
        <AddEditCustomerModal
          isOpen={isAddModalOpen}
          onClose={() => {
            setIsAddModalOpen(false);
            setEditingCustomer(null);
          }}
          customer={editingCustomer}
          onSubmit={async (data) => {
            try {
              if (editingCustomer) {
                await updateCustomer(editingCustomer.id, data);
              } else {
                await addCustomer({
                  id: generateCustomerId(),
                  ...data,
                  totalSpent: 0,
                  bookingsCount: 0,
                  joinedDate: new Date().toISOString().split('T')[0],
                  status: 'Active',
                  preferences: { dietary: [], flight: [], accommodation: [] },
                  notes: [],
                });
              }
              setIsAddModalOpen(false);
              setEditingCustomer(null);
              loadPortalCustomers();
            } catch (err: any) {
              console.error('Failed to save customer:', err);
            }
          }}
        />

        {/* ─── Bulk Add Tag Modal ────────────────────────────────── */}
        {isBulkTagModalOpen && (
          <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-white dark:bg-[#1A2633] w-full max-w-md rounded-2xl p-6 shadow-2xl border border-slate-200 dark:border-slate-800">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Bulk Add Tags</h3>
              <p className="text-xs text-slate-500 mb-4">Add tags to {selectedCrmTargets.length} selected CRM customer(s).</p>
              <input
                type="text"
                placeholder="e.g. Summer Campaign 2026, VIP Club, Corporate"
                value={bulkTagInput}
                onChange={(e) => setBulkTagInput(e.target.value)}
                className="w-full p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-semibold outline-none mb-4"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsBulkTagModalOpen(false);
                    setBulkTagInput('');
                  }}
                  className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleApplyBulkTags}
                  disabled={!bulkTagInput.trim()}
                  className="px-5 py-2 bg-primary text-white text-xs font-bold rounded-xl disabled:opacity-50"
                >
                  Apply Tags
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ─── Bulk WhatsApp Broadcast Modal ─────────────────────── */}
        {isBulkWAModalOpen && (
          <div className="fixed inset-0 z-[220] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-white dark:bg-[#1A2633] w-full max-w-lg rounded-2xl p-6 shadow-2xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3 mb-3">
                <div className="size-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 flex items-center justify-center">
                  <span className="material-symbols-outlined text-2xl">chat</span>
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">WhatsApp Broadcast</h3>
                  <p className="text-xs text-slate-500">{selectedRowsList.length} recipient(s) selected</p>
                </div>
              </div>
              <textarea
                value={bulkWAMessage}
                onChange={(e) => setBulkWAMessage(e.target.value)}
                rows={4}
                className="w-full p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none mb-4 resize-none"
              />
              <div className="flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => {
                    const phoneList = selectedRowsList
                      .filter((r) => r.whatsapp || r.phone)
                      .map((r) => normalisePhone(r.whatsapp || r.phone))
                      .join(', ');
                    navigator.clipboard.writeText(phoneList);
                    toast.success('Phone numbers copied!');
                  }}
                  className="text-xs font-bold text-primary hover:underline"
                >
                  Copy Numbers List
                </button>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setIsBulkWAModalOpen(false)} className="px-4 py-2 text-xs font-bold">
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const first = selectedRowsList.find((r) => r.whatsapp || r.phone);
                      if (first) {
                        window.open(
                          `https://wa.me/${normalisePhone(first.whatsapp || first.phone)}?text=${encodeURIComponent(bulkWAMessage)}`,
                          '_blank'
                        );
                      } else {
                        toast.error('No valid phone numbers selected.');
                      }
                    }}
                    className="px-5 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl"
                  >
                    Open Chat
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ─── Import Modal ──────────────────────────────────────── */}
        <DataImportModal<Partial<Customer>>
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          entityName="Customers"
          columns={[
            { header: 'Name', key: 'name', required: true },
            { header: 'Email', key: 'email', required: true },
            { header: 'Phone', key: 'phone', required: true },
            { header: 'Location', key: 'location', required: false },
          ]}
          onImport={(data) => {
            const fullCustomers: Customer[] = data.map((d, index) => ({
              id: `IMP-CUST-${Date.now()}-${index}`,
              name: d.name || 'Unknown',
              email: d.email || '',
              phone: d.phone || '',
              location: d.location || '',
              type: 'New',
              status: 'Active',
              bookingsCount: 0,
              totalSpent: 0,
              joinedDate: new Date().toISOString().split('T')[0],
              tags: [],
              preferences: { dietary: [], flight: [], accommodation: [] },
              notes: [],
            }));
            importCustomers(fullCustomers);
            setIsImportModalOpen(false);
            toast.success(`${data.length} customers imported!`);
          }}
        />
      </div>
    </div>
  );
};

// ─── Add / Edit CRM Customer Modal ──────────────────────────────────────────
const customerSchema = z.object({
  name: z.string().trim().min(2, 'Name is required'),
  email: z.string().trim().email('Invalid email').or(z.literal('')).optional(),
  phone: z.string().trim().min(7, 'Invalid phone number').or(z.literal('')).optional(),
  location: z.string().optional(),
  type: z.enum(['New', 'Returning', 'VIP']),
  status: z.enum(['Active', 'Inactive']).optional(),
  tags: z.string().optional(),
  prefix: z.string().optional(),
  dob: z.string().optional(),
  anniversaryDate: z.string().optional(),
  vacationMonth: z.string().optional(),
  altPhone: z.string().optional(),
  whatsapp: z.string().optional(),
  isWhatsappSame: z.boolean().optional(),
  address: z.string().optional(),
  officeAddress: z.string().optional(),
  billingAddress: z.string().optional(),
  gstin: z.string().optional(),
});

type CustomerFormData = z.infer<typeof customerSchema>;

const AddEditCustomerModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  customer: Customer | null;
  onSubmit: (data: CustomerFormData & { tags: string[] }) => Promise<void> | void;
}> = ({ isOpen, onClose, customer, onSubmit }) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();
  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<CustomerFormData>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      location: '',
      type: 'New',
      status: 'Active',
      tags: '',
      prefix: '',
      dob: '',
      anniversaryDate: '',
      vacationMonth: '',
      altPhone: '',
      whatsapp: '',
      isWhatsappSame: false,
      address: '',
      officeAddress: '',
      billingAddress: '',
      gstin: '',
    },
  });

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [isOpen]);

  const isOutsidePanel = (e: React.PointerEvent<HTMLDialogElement>) => {
    const target = e.target;
    if (target instanceof Element) {
      if (panelRef.current?.contains(target)) return false;
      if (target.closest('[data-portal-popup="true"], [role="listbox"]')) return false;
    }
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return e.target === dialogRef.current;
    return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
  };

  const isWhatsappSame = watch('isWhatsappSame');
  const phone = watch('phone');

  useEffect(() => {
    if (isWhatsappSame) setValue('whatsapp', phone || '');
  }, [isWhatsappSame, phone, setValue]);

  useEffect(() => {
    if (customer) {
      reset({
        name: customer.name || '',
        email: customer.email || '',
        phone: customer.phone || '',
        location: customer.location || '',
        type: customer.type || 'New',
        status: customer.status || 'Active',
        tags: Array.isArray(customer.tags) ? customer.tags.join(', ') : customer.tags || '',
        prefix: customer.prefix || '',
        dob: customer.dob || '',
        anniversaryDate: customer.anniversaryDate || '',
        vacationMonth: customer.vacationMonth || '',
        altPhone: customer.altPhone || '',
        whatsapp: customer.whatsapp || '',
        isWhatsappSame: !!customer.isWhatsappSame,
        address: customer.address || '',
        officeAddress: customer.officeAddress || '',
        billingAddress: customer.billingAddress || '',
        gstin: customer.gstin || '',
      });
    } else {
      reset({
        name: '',
        email: '',
        phone: '',
        location: '',
        type: 'New',
        status: 'Active',
        tags: '',
        prefix: '',
        dob: '',
        altPhone: '',
        whatsapp: '',
        isWhatsappSame: false,
        address: '',
        officeAddress: '',
        billingAddress: '',
        gstin: '',
      });
    }
  }, [customer, reset, isOpen]);

  const handleFormSubmit = async (data: CustomerFormData) => {
    const tagsArray = data.tags ? data.tags.split(',').map((t) => t.trim()).filter(Boolean) : [];
    setIsSubmitting(true);
    try {
      await onSubmit({ ...data, tags: tagsArray });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as any)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        onClose();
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
      className="portal-dialog w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-2xl mx-auto"
    >
      <div
        ref={panelRef}
        className="bg-white dark:bg-[#1A2633] w-full rounded-2xl sm:rounded-[2rem] p-4 sm:p-8 shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92dvh] overflow-y-auto custom-scrollbar"
      >
        <div className="flex justify-between items-center mb-4 sm:mb-6">
          <div>
            <h1 id={titleId} className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
              {customer ? 'Edit Customer Profile' : 'New Customer Profile'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">Manage CRM credentials, addresses, and GST numbers.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer profile form"
            className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full"
          >
            <span className="material-symbols-outlined text-slate-400">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <div className="sm:col-span-1">
              <label className="font-bold uppercase text-slate-500 block mb-1">Prefix</label>
              <BrandSelect {...register('prefix')} className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold">
                <option value="">None</option>
                <option value="Mr.">Mr.</option>
                <option value="Ms.">Ms.</option>
                <option value="Mrs.">Mrs.</option>
                <option value="Dr.">Dr.</option>
                <option value="Prof.">Prof.</option>
              </BrandSelect>
            </div>
            <div className="sm:col-span-3">
              <label className="font-bold uppercase text-slate-500 block mb-1">Full Name *</label>
              <input {...register('name')} placeholder="e.g. Rohit Jadhav" className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold" />
              {errors.name && <p className="text-xs text-red-500 mt-1">{errors.name.message}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Email Address</label>
              <input {...register('email')} placeholder="name@domain.com" className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold" />
              {errors.email && <p className="text-xs text-red-500 mt-1">{errors.email.message}</p>}
            </div>
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Date of Birth</label>
              <BrandDatePicker type="date" {...register('dob')} className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Anniversary Date</label>
              <BrandDatePicker type="date" {...register('anniversaryDate')} className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold" />
            </div>
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Preferred Vacation Month</label>
              <BrandSelect {...register('vacationMonth')} className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold">
                <option value="">Not specified</option>
                {['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </BrandSelect>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Main Phone Number</label>
              <input {...register('phone')} placeholder="e.g. 9876543210" className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold" />
              {errors.phone && <p className="text-xs text-red-500 mt-1">{errors.phone.message}</p>}
            </div>
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Alternate Phone</label>
              <input {...register('altPhone')} placeholder="Alt phone" className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold" />
            </div>
          </div>

          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="font-bold uppercase text-slate-500 block">WhatsApp Number</label>
              <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-primary">
                <input type="checkbox" {...register('isWhatsappSame')} className="rounded text-primary size-3.5" />
                Same as Main Phone
              </label>
            </div>
            <input
              {...register('whatsapp')}
              readOnly={isWhatsappSame}
              placeholder="WhatsApp Number"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 font-bold bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Location / City</label>
              <input {...register('location')} placeholder="e.g. Mumbai" className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold" />
            </div>
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Type</label>
              <BrandSelect {...register('type')} className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold">
                <option value="New">New</option>
                <option value="Returning">Returning</option>
                <option value="VIP">VIP</option>
              </BrandSelect>
            </div>
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Status</label>
              <BrandSelect {...register('status')} className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold">
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </BrandSelect>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Residential Address</label>
              <textarea {...register('address')} className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 resize-none h-16" />
            </div>
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Office Address</label>
              <textarea {...register('officeAddress')} className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 resize-none h-16" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">Billing Address</label>
              <textarea {...register('billingAddress')} className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 resize-none h-16" />
            </div>
            <div>
              <label className="font-bold uppercase text-slate-500 block mb-1">GSTIN Number</label>
              <input {...register('gstin')} placeholder="e.g. 27AAAAA0000A1Z0" className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold" />
            </div>
          </div>

          <div>
            <label className="font-bold uppercase text-slate-500 block mb-1">Tags (comma separated)</label>
            <input {...register('tags')} placeholder="e.g. High Value, Family Traveler, Luxury" className="w-full rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-2.5 font-bold" />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-3 bg-primary text-white font-bold rounded-xl shadow-lg shadow-primary/20 hover:bg-primary-dark disabled:opacity-60 text-sm"
          >
            {isSubmitting ? 'Saving Profile...' : 'Save Customer Profile'}
          </button>
        </form>
      </div>
    </dialog>
  );
};
