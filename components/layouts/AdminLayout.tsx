import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useSettings } from '../../context/SettingsContext';
import { toast } from 'sonner';
import { SuggestPopup, isDismissed, isSnoozed } from '../../components/ui/SuggestPopup';
import { getPaymentDueBookings } from '../../src/hooks/useSuggestions';
import { api } from '../../src/lib/api';
import { InAppNotification } from '../../types';
import { AttendanceTopWidget } from '../attendance/AttendanceTopWidget';
import { AdminLiquidFab } from '../../src/components/ui/AdminLiquidFab';
import { computeInitials } from '../../utils/nameUtils';
import { Moon, Sun } from 'lucide-react';
import { DailyBriefingModal } from '../admin/DailyBriefingModal';
import { BriefingMode, isEveningTimeWindow, useDailyBriefing } from '../../src/hooks/useDailyBriefing';
import { activityTracker } from '../../src/lib/activityTracker';

interface NavItem {
  name: string;
  path: string;
  icon: string;
  module: string;
  desc?: string;
  tag?: string;
}

interface NavCategory {
  key: string;
  title: string;
  icon: string;
  altShortcut: string;
  colorTheme: 'indigo' | 'blue' | 'purple' | 'emerald' | 'amber';
  quickAction: { label: string; icon: string; path: string; module: string };
  items: NavItem[];
}

const TOP_NAV_CATEGORIES: NavCategory[] = [
  {
    key: 'overview',
    title: 'Overview',
    icon: 'dashboard',
    altShortcut: 'Alt+1',
    colorTheme: 'indigo',
    quickAction: { label: 'Go to Analytics', icon: 'bar_chart', path: '/admin/analytics', module: 'analytics' },
    items: [
      { name: 'Dashboard', path: '/admin', icon: 'dashboard', module: 'dashboard', desc: 'Real-time metrics, revenue KPIs & quick ops', tag: '#Realtime' },
      { name: 'Inbox & Approvals', path: '/admin/inbox', icon: 'all_inbox', module: 'inbox', desc: 'Central governance queue: Payments, Leaves, Ops, KYC', tag: '#Approvals' },
      { name: 'Analytics', path: '/admin/analytics', icon: 'bar_chart', module: 'analytics', desc: 'Revenue breakdown, growth & sales insights', tag: '#Reports' },
      { name: 'Reports Extractor', path: '/admin/reports', icon: 'file_download', module: 'reports', desc: 'Data extractor, aggregated CSV/Excel reports & history', tag: '#Exports' },
    ]
  },
  {
    key: 'crm',
    title: 'CRM & Growth',
    icon: 'rocket_launch',
    altShortcut: 'Alt+2',
    colorTheme: 'purple',
    quickAction: { label: '+ Add Lead', icon: 'person_add', path: '/admin/leads', module: 'leads' },
    items: [
      { name: 'Leads CRM', path: '/admin/leads', icon: 'groups', module: 'leads', desc: 'Sales funnel, inquiries & follow-up reminders', tag: '#Pipeline' },
      { name: 'Customers 360°', path: '/admin/customers', icon: 'face', module: 'customers', desc: 'Unified CRM & Website Portal directory, wishlists & docs', tag: '#360Hub' },
      { name: 'Website Customers', path: '/admin/website-customers', icon: 'travel_explore', module: 'customers', desc: 'Logged-in portal accounts, wishlists, visa vault & loyalty', tag: '#Portal' },
      { name: 'Memberships', path: '/admin/memberships', icon: 'card_membership', module: 'memberships', desc: 'VIP membership & loyalty privileges', tag: '#VIP' },
      { name: 'Support Inbox', path: '/admin/support-inbox', icon: 'forum', module: 'support_inbox', desc: 'Customer support tickets & messaging', tag: '#Tickets' },
      { name: 'WhatsApp CRM', path: '/admin/whatsapp-inbox', icon: 'chat', module: 'whatsapp_inbox', desc: 'Official WhatsApp inbox, flows, broadcasts & AI concierge', tag: '#WhatsApp' },
      { name: 'Associates / Partners', path: '/admin/partners', icon: 'handshake', module: 'partners', desc: 'B2B agent network & partner directory', tag: '#B2B' },
      { name: 'KYC Management', path: '/admin/kyc', icon: 'verified_user', module: 'kyc', desc: 'Document verification for partners & drivers', tag: '#Verification' },
      { name: 'Coupons', path: '/admin/coupons', icon: 'local_offer', module: 'coupons', desc: 'Discount vouchers, promo codes & deals', tag: '#Discounts' },
      { name: 'Marketing Logs', path: '/admin/marketing-logs', icon: 'edit_note', module: 'marketing_logs', desc: 'Campaign broadcasting & email/SMS logs', tag: '#Campaigns' },
    ]
  },
  {
    key: 'operations',
    title: 'Operations',
    icon: 'grid_view',
    altShortcut: 'Alt+3',
    colorTheme: 'blue',
    quickAction: { label: '+ New Booking', icon: 'add_circle', path: '/admin/bookings', module: 'bookings' },
    items: [
      { name: 'Bookings', path: '/admin/bookings', icon: 'airplane_ticket', module: 'bookings', desc: 'Trip reservations, ticketing & customer bookings', tag: '#Trips' },
      { name: 'Inventory', path: '/admin/inventory', icon: 'calendar_month', module: 'inventory', desc: 'Hotel room & vehicle allotment schedule', tag: '#Rooms' },
      { name: 'Vendors', path: '/admin/vendors', icon: 'storefront', module: 'vendors', desc: 'Suppliers, hotel contracts & vendor profiles', tag: '#Hotels' },
      { name: 'Itinerary Builder', path: '/admin/itinerary-builder', icon: 'map', module: 'itinerary', desc: 'Interactive day-by-day tour planner', tag: '#Builder' },
      { name: 'Live Operations', path: '/admin/operations', icon: 'traffic', module: 'operations', desc: 'Real-time driver, vehicle & trip tracking', tag: '#LiveOps' },
      { name: 'Car Rentals', path: '/admin/car-rental', icon: 'directions_car', module: 'car_rental', desc: 'Vehicle rentals, fleet schedule & driver roster', tag: '#Cars' },
      { name: 'Masters Catalog', path: '/admin/masters', icon: 'dataset', module: 'masters', desc: 'Destinations, hotels, activities & pricing catalogs', tag: '#Catalog' },
    ]
  },
  {
    key: 'finance',
    title: 'Finance & Billing',
    icon: 'account_balance_wallet',
    altShortcut: 'Alt+4',
    colorTheme: 'emerald',
    quickAction: { label: '+ Create Invoice', icon: 'receipt', path: '/admin/invoices', module: 'invoices' },
    items: [
      { name: 'Bank Accounts', path: '/admin/accounts', icon: 'account_balance', module: 'accounts', desc: 'Bank accounts, ledgers & cash balances', tag: '#Banks' },
      { name: 'Expenses', path: '/admin/expenses', icon: 'receipt_long', module: 'expenses', desc: 'Vendor payouts, operational costs & vouchers', tag: '#Payouts' },
      { name: 'Incentives', path: '/admin/incentives', icon: 'monetization_on', module: 'incentives', desc: 'Employee commissions, monthly runs & payouts', tag: '#Incentives' },
      { name: 'Payment Approvals', path: '/admin/finance-verification', icon: 'fact_check', module: 'finance_verification', desc: 'Bank transaction matching & payment verification', tag: '#Audit' },
      { name: 'Proposals', path: '/admin/proposals', icon: 'description', module: 'proposals', desc: 'Client travel quotes & proposal drafts', tag: '#Quotes' },
      { name: 'Invoices', path: '/admin/invoices', icon: 'receipt', module: 'invoices', desc: 'GST invoices, billing & payment receipts', tag: '#GST' },
    ]
  },
  {
    key: 'system',
    title: 'Team & System',
    icon: 'tune',
    altShortcut: 'Alt+5',
    colorTheme: 'amber',
    quickAction: { label: '+ Add Master Data', icon: 'dataset', path: '/admin/masters', module: 'masters' },
    items: [
      { name: 'Staff Members', path: '/admin/staff', icon: 'badge', module: 'staff', desc: 'Employee accounts, roles & access permissions', tag: '#Roles' },
      { name: 'Staff Attendance', path: '/admin/attendance', icon: 'fingerprint', module: 'attendance', desc: 'Live presence, shifts, leaves & roster', tag: '#Attendance' },
      { name: 'Team Performance', path: '/admin/team-performance', icon: 'monitoring', module: 'team_performance', desc: 'Sales targets, agent KPIs & productivity', tag: '#KPIs' },
      { name: 'Staff Productivity', path: '/admin/productivity', icon: 'speed', module: 'productivity', desc: 'Active workload, task tracking & velocity metrics', tag: '#Workload' },
      { name: 'Tour Packages', path: '/admin/packages', icon: 'inventory_2', module: 'packages', desc: 'Tour package catalog & holiday offerings', tag: '#Tours' },
      { name: 'Testimonials', path: '/admin/testimonials', icon: 'rate_review', module: 'testimonials', desc: 'Client reviews & website testimonials', tag: '#Reviews' },
      { name: 'Trending Spots', path: '/admin/trending', icon: 'trending_up', module: 'trending', desc: 'Homepage featured destinations & spots', tag: '#Spots' },
      { name: 'Offer Banners', path: '/admin/offer-banners', icon: 'local_offer', module: 'offer_banners', desc: 'Homepage promotional banners', tag: '#Banners' },
      { name: 'Video Training', path: '/admin/training', icon: 'video_library', module: 'training', desc: 'Video training content & tutorials', tag: '#Videos' },
      { name: 'Staff Training Hub', path: '/admin/staff-training', icon: 'school', module: 'training', desc: 'Employee onboarding & learning center', tag: '#Hub' },
      { name: 'Activity Feed', path: '/admin/activity', icon: 'pending_actions', module: 'audit', desc: 'Live system user activity stream', tag: '#Feed' },
      { name: 'Audit Logs', path: '/admin/audit', icon: 'history', module: 'audit', desc: 'Security logs, system changes & history', tag: '#Audit' },
      { name: 'System Settings', path: '/admin/settings', icon: 'settings', module: 'settings', desc: 'Global settings, branding & preferences', tag: '#Config' },
    ]
  }
];

const getCategoryThemeStyles = (theme?: string) => {
  switch (theme) {
    case 'blue':
      return {
        bg: 'from-blue-500/10 via-sky-500/5 to-transparent',
        border: 'border-blue-100 dark:border-blue-900/30',
        iconBg: 'from-blue-500 to-indigo-600',
        statColor: 'text-blue-600 dark:text-blue-400',
        btn: 'from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-blue-500/20'
      };
    case 'purple':
      return {
        bg: 'from-purple-500/10 via-indigo-500/5 to-transparent',
        border: 'border-purple-100 dark:border-purple-900/30',
        iconBg: 'from-purple-500 to-indigo-600',
        statColor: 'text-purple-600 dark:text-purple-400',
        btn: 'from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 shadow-purple-500/20'
      };
    case 'emerald':
      return {
        bg: 'from-emerald-500/10 via-teal-500/5 to-transparent',
        border: 'border-emerald-100 dark:border-emerald-900/30',
        iconBg: 'from-emerald-500 to-teal-600',
        statColor: 'text-emerald-600 dark:text-emerald-400',
        btn: 'from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 shadow-emerald-500/20'
      };
    case 'amber':
      return {
        bg: 'from-amber-500/10 via-orange-500/5 to-transparent',
        border: 'border-amber-100 dark:border-amber-900/30',
        iconBg: 'from-amber-500 to-orange-600',
        statColor: 'text-amber-600 dark:text-amber-400',
        btn: 'from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 shadow-amber-500/20'
      };
    default:
      return {
        bg: 'from-indigo-500/10 via-purple-500/5 to-transparent',
        border: 'border-indigo-100 dark:border-indigo-900/30',
        iconBg: 'from-indigo-500 to-purple-600',
        statColor: 'text-indigo-600 dark:text-indigo-400',
        btn: 'from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 shadow-indigo-500/20'
      };
  }
};

export const AdminLayout: React.FC = () => {
  const { currentUser, logout, isAuthenticated, isLoading, isMasquerading, stopMasquerading, hasPermission } = useAuth();
  const { bookings, leads, followUps, isDataLoading = false } = useData() as any;
  const { settings } = useSettings();
  
  const [activeMegaCategory, setActiveMegaCategory] = useState<string | null>(null);
  const [isMegaMenuPinned, setIsMegaMenuPinned] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [mobileExpandedCat, setMobileExpandedCat] = useState<string | null>(null);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isFabOpen, setIsFabOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [commandSearch, setCommandSearch] = useState('');
  
  const [notifiedIds, setNotifiedIds] = useState<Set<string>>(new Set());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());

  const briefing = useDailyBriefing(isAuthenticated);
  const recommendedBriefingMode: BriefingMode = isEveningTimeWindow(briefing.shiftEndTime) ? 'evening' : 'morning';
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [briefingMode, setBriefingMode] = useState<BriefingMode>(() => (isEveningTimeWindow() ? 'evening' : 'morning'));
  const [briefingFromClockOut, setBriefingFromClockOut] = useState(false);
  const [vendorAlertIdx, setVendorAlertIdx] = useState(0);
  const [isUserIdle, setIsUserIdle] = useState(false);
  const [sessionBookingsProcessed, setSessionBookingsProcessed] = useState(0);
  const [showPositiveReinforcement, setShowPositiveReinforcement] = useState(false);
  const [inAppNotifications, setInAppNotifications] = useState<InAppNotification[]>([]);
  
  const location = useLocation();
  const navigate = useNavigate();
  const megaMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [dropdownPos, setDropdownPos] = useState<{ left: number; arrowLeft: number } | null>(null);

  const closeMegaMenu = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setActiveMegaCategory(null);
    setIsMegaMenuPinned(false);
  }, []);

  const handleTabClick = (categoryKey: string) => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (activeMegaCategory === categoryKey && isMegaMenuPinned) {
      closeMegaMenu();
    } else {
      setActiveMegaCategory(categoryKey);
      setIsMegaMenuPinned(true);
    }
  };

  const handleTabMouseEnter = (categoryKey: string) => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setActiveMegaCategory(categoryKey);
  };

  const handleNavMouseLeave = () => {
    if (isMegaMenuPinned) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = setTimeout(() => {
      setActiveMegaCategory(null);
      setIsMegaMenuPinned(false);
    }, 250);
  };

  const handleDropdownMouseEnter = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleDropdownMouseLeave = () => {
    if (isMegaMenuPinned) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = setTimeout(() => {
      setActiveMegaCategory(null);
      setIsMegaMenuPinned(false);
    }, 250);
  };

  useEffect(() => {
    if (!activeMegaCategory) {
      setDropdownPos(null);
      return;
    }
    const updatePosition = () => {
      const btn = tabRefs.current[activeMegaCategory];
      if (btn && megaMenuRef.current) {
        const navRect = megaMenuRef.current.getBoundingClientRect();
        const tabRect = btn.getBoundingClientRect();
        const tabCenterInNav = (tabRect.left + tabRect.width / 2) - navRect.left;
        
        const menuWidth = 740;
        const idealLeft = tabCenterInNav - menuWidth / 2;
        
        // Boundaries: ensure menu never clips the left of the viewport or nav
        const minLeft = Math.max(0, 16 - navRect.left);
        // Ensure menu never clips the right of the viewport
        const maxLeft = Math.max(minLeft, window.innerWidth - 16 - navRect.left - menuWidth);
        
        const clampedLeft = Math.max(minLeft, Math.min(idealLeft, maxLeft));
        const arrowPos = tabCenterInNav - clampedLeft;
        
        setDropdownPos({
          left: clampedLeft,
          arrowLeft: Math.max(28, Math.min(arrowPos, menuWidth - 28))
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [activeMegaCategory]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (megaMenuRef.current && !megaMenuRef.current.contains(event.target as Node)) {
        closeMegaMenu();
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setIsProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMegaMenu();
        setIsProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeMegaMenu]);

  useEffect(() => {
    closeMegaMenu();
    setIsMobileDrawerOpen(false);
    setIsProfileMenuOpen(false);
    setIsNotificationsOpen(false);
  }, [location.pathname, location.search, closeMegaMenu]);

  const fetchNotifications = useCallback(async () => {
    if (!currentUser?.staffId) return;
    try {
      const data = await api.getInAppNotifications();
      const myNotifs = data.filter(n => n.staffId === currentUser.staffId);
      setInAppNotifications(myNotifs);

      const unread = myNotifs.filter(n => !n.isRead && !notifiedIds.has(n.id));
      unread.forEach(n => {
        toast.info(n.title, {
          description: n.message,
          duration: 8000
        });
        setNotifiedIds(prev => new Set(prev).add(n.id));
      });
    } catch (e) {
      console.error("Failed to load in-app notifications:", e);
    }
  }, [currentUser, notifiedIds]);

  useEffect(() => {
    if (!isAuthenticated) return;
    fetchNotifications();

    const interval = setInterval(() => {
      if (document.hidden) return;
      fetchNotifications();
    }, 30000);

    const onVisible = () => {
      if (!document.hidden) {
        fetchNotifications();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isAuthenticated, fetchNotifications]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const checkFollowUps = () => {
      const now = new Date();
      const pendingFollowUps = followUps.filter(f =>
        f.status === 'Pending' &&
        f.reminderEnabled &&
        f.scheduledAt &&
        new Date(f.scheduledAt) <= now &&
        !notifiedIds.has(f.id)
      );

      pendingFollowUps.forEach(f => {
        toast.info(`Follow-up Due: ${f.leadName || 'Unknown Lead'}`, {
          description: f.description || f.notes || 'No notes provided',
          action: { label: 'View', onClick: () => navigate('/admin/leads') },
          duration: 10000,
        });
        setNotifiedIds(prev => new Set(prev).add(f.id));
      });
    };

    const timer = setInterval(checkFollowUps, 30000);
    checkFollowUps();
    return () => clearInterval(timer);
  }, [isAuthenticated, followUps, notifiedIds, navigate]);

  const getBriefingShownKey = useCallback(
    (m: BriefingMode) => `shrawello_briefing_${currentUser?.id || 'staff'}_${briefing.today}_${m}`,
    [currentUser?.id, briefing.today]
  );

  const getBriefingSnoozeKey = useCallback(
    (m: BriefingMode) => `shrawello_briefing_snooze_${currentUser?.id || 'staff'}_${m}`,
    [currentUser?.id]
  );

  const isBriefingAutoBlocked = useCallback(
    (m: BriefingMode) => {
      try {
        if (localStorage.getItem(getBriefingShownKey(m))) return true;
        const snoozeUntil = Number(localStorage.getItem(getBriefingSnoozeKey(m)) || 0);
        return snoozeUntil > Date.now();
      } catch {
        return false;
      }
    },
    [getBriefingShownKey, getBriefingSnoozeKey]
  );

  const markBriefingSeen = useCallback(
    (m: BriefingMode, value: 'shown' | 'silenced' = 'shown') => {
      try {
        localStorage.setItem(getBriefingShownKey(m), value);
        localStorage.removeItem(getBriefingSnoozeKey(m));
      } catch {
        // ignore storage quota errors
      }
    },
    [getBriefingShownKey, getBriefingSnoozeKey]
  );

  const openBriefingModal = useCallback(
    (requestedMode?: BriefingMode, fromClockOut = false) => {
      const targetMode = requestedMode || recommendedBriefingMode;
      setBriefingMode(targetMode);
      setBriefingFromClockOut(fromClockOut);
      setBriefingOpen(true);
    },
    [recommendedBriefingMode]
  );

  const handleSnoozeBriefing = useCallback(
    (m: BriefingMode) => {
      try {
        localStorage.removeItem(getBriefingShownKey(m));
        localStorage.setItem(getBriefingSnoozeKey(m), String(Date.now() + 60 * 60 * 1000));
      } catch {
        // ignore
      }
      setBriefingOpen(false);
      setBriefingFromClockOut(false);
      toast.info(`${m === 'morning' ? 'Morning' : 'Evening'} briefing snoozed for 1 hour`);
    },
    [getBriefingShownKey, getBriefingSnoozeKey]
  );

  const handleSilenceBriefingToday = useCallback(
    (m: BriefingMode) => {
      markBriefingSeen(m, 'silenced');
      setBriefingOpen(false);
      setBriefingFromClockOut(false);
      toast.info(`${m === 'morning' ? 'Morning' : 'Evening'} auto-popup silenced for today`);
    },
    [markBriefingSeen]
  );

  const handleBriefingClockOut = useCallback(async () => {
    const staffId = briefing.currentAttendance?.staffId || currentUser?.id;
    await api.clockOut({ staffId });
    await activityTracker.endSession('manual_punch_out', true);
    markBriefingSeen('evening', 'shown');
    window.dispatchEvent(new CustomEvent('shrawello:attendance-updated'));
    toast.success('Clocked out cleanly! Have a great evening.');
  }, [briefing.currentAttendance?.staffId, currentUser?.id, markBriefingSeen]);

  // Smart auto-trigger: once in Morning window, once in Evening window (near shift_end)
  useEffect(() => {
    if (!isAuthenticated || isDataLoading) return;

    const maybeAutoOpen = () => {
      if (briefingOpen) return;
      const windowMode: BriefingMode = isEveningTimeWindow(briefing.shiftEndTime) ? 'evening' : 'morning';
      if (isBriefingAutoBlocked(windowMode)) return;
      const countForMode = windowMode === 'morning' ? briefing.morningTotalCount : briefing.eveningTotalCount;
      if (countForMode <= 0) return;

      markBriefingSeen(windowMode, 'shown');
      openBriefingModal(windowMode, false);
    };

    const initialTimer = setTimeout(maybeAutoOpen, 1500);
    const interval = setInterval(maybeAutoOpen, 60000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [
    isAuthenticated,
    isDataLoading,
    briefingOpen,
    briefing.shiftEndTime,
    briefing.morningTotalCount,
    briefing.eveningTotalCount,
    isBriefingAutoBlocked,
    markBriefingSeen,
    openBriefingModal,
  ]);

  // Listen for dashboard launcher & pre-clock-out evening briefing checks
  useEffect(() => {
    const handleOpenEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ mode?: BriefingMode; fromClockOut?: boolean }>).detail;
      openBriefingModal(detail?.mode, Boolean(detail?.fromClockOut));
    };

    const handleClockOutCheck = (e: Event) => {
      if (!isBriefingAutoBlocked('evening') && briefing.eveningTotalCount > 0) {
        e.preventDefault();
        markBriefingSeen('evening', 'shown');
        openBriefingModal('evening', true);
      }
    };

    window.addEventListener('shrawello:open-briefing', handleOpenEvent);
    window.addEventListener('shrawello:request-clockout-briefing', handleClockOutCheck);
    return () => {
      window.removeEventListener('shrawello:open-briefing', handleOpenEvent);
      window.removeEventListener('shrawello:request-clockout-briefing', handleClockOutCheck);
    };
  }, [openBriefingModal, isBriefingAutoBlocked, briefing.eveningTotalCount, markBriefingSeen]);

  useEffect(() => {
    const interval = setInterval(() => setVendorAlertIdx(i => i + 1), 15000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    let idleTimer: ReturnType<typeof setTimeout>;
    const resetIdle = () => {
      setIsUserIdle(false);
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => setIsUserIdle(true), (settings.staffRoles.idleTimeoutMinutes || 20) * 60 * 1000);
    };
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    events.forEach(e => window.addEventListener(e, resetIdle, { passive: true }));
    resetIdle();
    return () => {
      events.forEach(e => window.removeEventListener(e, resetIdle));
      clearTimeout(idleTimer);
    };
  }, [isAuthenticated, settings.staffRoles.idleTimeoutMinutes]);

  useEffect(() => {
    const key = 'session_bookings_count';
    const stored = parseInt(sessionStorage.getItem(key) || '0');
    setSessionBookingsProcessed(stored);
  }, [bookings.length]);

  useEffect(() => {
    const key = 'session_bookings_count';
    const prev = parseInt(sessionStorage.getItem(key) || '0');
    if (bookings.length > prev) {
      const newCount = prev + (bookings.length - prev);
      sessionStorage.setItem(key, String(newCount));
      setSessionBookingsProcessed(newCount);
      if (newCount > 0 && newCount % 5 === 0) {
        setShowPositiveReinforcement(true);
        setTimeout(() => setShowPositiveReinforcement(false), 8000);
      }
    }
  }, [bookings.length]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      navigate('/login', { replace: true, state: { from: location } });
    }
  }, [isLoading, isAuthenticated, navigate, location]);

  const handleLogout = () => {
    toast.dismiss();
    logout();
    navigate('/', { replace: true });
  };

  const handleMarkNotificationRead = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      await api.markNotificationRead(id);
      fetchNotifications();
    } catch (err) {
      console.error("Failed to mark notification as read:", err);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      const unread = inAppNotifications.filter(n => !n.isRead);
      await Promise.all(unread.map(n => api.markNotificationRead(n.id)));
      fetchNotifications();
    } catch (err) {
      console.error("Failed to mark all notifications as read:", err);
    }
  };

  const visibleCategories = useMemo(() => {
    return TOP_NAV_CATEGORIES.map(category => ({
      ...category,
      items: category.items.filter(item => hasPermission(item.module as any, 'view'))
    })).filter(category => category.items.length > 0);
  }, [hasPermission]);

  const allNavItems = useMemo(() => visibleCategories.flatMap(c => c.items), [visibleCategories]);
  const ALL_POSSIBLE_NAV_ITEMS = useMemo(() => TOP_NAV_CATEGORIES.flatMap(c => c.items), []);

  const isNavItemActive = useCallback((itemPath: string) => {
    if (itemPath.includes('?')) {
      return `${location.pathname}${location.search}` === itemPath;
    }
    if (itemPath === '/admin') {
      return location.pathname === '/admin';
    }
    return location.pathname === itemPath || location.pathname.startsWith(itemPath + '/');
  }, [location.pathname, location.search]);

  const activeCategoryInfo = useMemo(() => {
    const currentFull = `${location.pathname}${location.search}`;
    for (const cat of visibleCategories) {
      for (const item of cat.items) {
        if (item.path.includes('?') && currentFull === item.path) {
          return { activeCat: cat, activeItem: item };
        }
      }
    }
    for (const cat of visibleCategories) {
      for (const item of cat.items) {
        if (item.path.includes('?')) continue;
        if (isNavItemActive(item.path)) return { activeCat: cat, activeItem: item };
      }
    }
    return { activeCat: visibleCategories[0] || TOP_NAV_CATEGORIES[0], activeItem: (visibleCategories[0] || TOP_NAV_CATEGORIES[0]).items[0] };
  }, [visibleCategories, location.pathname, location.search, isNavItemActive]);

  useEffect(() => {
    if (!currentUser) return;
    const sortedRoutes = [...ALL_POSSIBLE_NAV_ITEMS].sort((a, b) => b.path.length - a.path.length);
    const matchedRoute = sortedRoutes.find(route => {
      const basePath = route.path.split('?')[0];
      return basePath !== '/admin' && (location.pathname === basePath || location.pathname.startsWith(basePath + '/'));
    });
    if (matchedRoute && !hasPermission(matchedRoute.module as any, 'view')) {
      toast.error(`Access Denied: You do not have permission to view ${matchedRoute.name}.`);
      navigate('/admin', { replace: true });
    }
  }, [location.pathname, currentUser, hasPermission, navigate, ALL_POSSIBLE_NAV_ITEMS]);

  useEffect(() => {
    const handleAltNav = (e: KeyboardEvent) => {
      if (e.altKey && ['1', '2', '3', '4', '5'].includes(e.key)) {
        e.preventDefault();
        const idx = parseInt(e.key) - 1;
        if (visibleCategories[idx] && visibleCategories[idx].items.length > 0) {
          navigate(visibleCategories[idx].items[0].path);
          toast.info(`Switched to ${visibleCategories[idx].title}`, { duration: 2000 });
        }
      }
    };
    window.addEventListener('keydown', handleAltNav);
    return () => window.removeEventListener('keydown', handleAltNav);
  }, [visibleCategories, navigate]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen(prev => !prev);
        setCommandSearch('');
      }
      if (e.key === 'Escape') {
        setIsCommandPaletteOpen(false);
        setIsFabOpen(false);
        setIsNotificationsOpen(false);
        setActiveMegaCategory(null);
        setIsProfileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const getCategoryStatBadge = useCallback((categoryKey: string) => {
    switch (categoryKey) {
      case 'operations': return `${bookings.length} Bookings`;
      case 'crm': return `${leads.length} Leads`;
      case 'finance': return `₹45.8k Due`;
      case 'system': return `${TOP_NAV_CATEGORIES.find(c => c.key === 'system')?.items.length || 13} Modules`;
      default: return `2 Reports`;
    }
  }, [bookings.length, leads.length]);

  const quickActions = useMemo(() => [
    { name: 'New Booking', icon: 'calendar_add_on', path: '/admin/bookings', color: 'from-blue-500 to-indigo-600', bg: '#2563EB', module: 'bookings' },
    { name: 'Add Lead', icon: 'person_add', path: '/admin/leads', color: 'from-purple-500 to-pink-600', bg: '#7C3AED', module: 'leads' },
    { name: 'Create Package', icon: 'travel_explore', path: '/admin/itinerary-builder', color: 'from-emerald-500 to-teal-600', bg: '#059669', module: 'itinerary' },
    { name: 'Add Master Data', icon: 'dataset', path: '/admin/masters', color: 'from-orange-500 to-rose-500', bg: '#D97706', module: 'masters' },
  ].filter(action => hasPermission(action.module as any, 'manage')), [hasPermission]);

  const unifiedItems = useMemo(() => {
    const list: any[] = [];
    const pendingFollowUps = followUps.filter(f =>
      f.status === 'Pending' &&
      f.reminderEnabled &&
      f.scheduledAt &&
      new Date(f.scheduledAt) <= new Date() &&
      !dismissedIds.has(f.id)
    );
    pendingFollowUps.forEach(f => {
      list.push({
        id: f.id,
        title: `Follow-up: ${f.leadName || 'Unknown Lead'}`,
        message: f.description || f.notes || 'No notes provided.',
        date: f.scheduledAt || '',
        type: 'followup',
        isRead: false,
        rawItem: f
      });
    });
    inAppNotifications.forEach(n => {
      list.push({
        id: n.id,
        title: n.title,
        message: n.message,
        date: n.createdAt || '',
        type: n.type || 'info',
        isRead: n.isRead,
        rawItem: n
      });
    });
    return list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [followUps, dismissedIds, inAppNotifications]);

  const filteredNavItems = commandSearch
    ? allNavItems.filter(item => item.name.toLowerCase().includes(commandSearch.toLowerCase()))
    : allNavItems;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-slate-50 dark:bg-[#0B1116]">
        <div className="flex flex-col items-center gap-4">
          <div className="size-12 rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/30 animate-pulse">
            <span className="material-symbols-outlined text-[24px]">travel_explore</span>
          </div>
          <p className="text-sm font-semibold text-slate-400">Loading SHRAWELLO Admin...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !currentUser) return null;

  return (
    <div className="bg-slate-50 dark:bg-[#0B1116] text-slate-900 dark:text-slate-100 flex flex-col min-h-screen print:h-auto font-sans relative">
      
      {isMasquerading && (
        <div className="fixed top-0 left-0 right-0 h-8 bg-amber-400 text-amber-900 z-[200] flex items-center justify-center text-xs font-bold gap-4 shadow-sm animate-in slide-in-from-top">
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-[16px]">visibility</span>
            Viewing system as {currentUser?.name}
          </span>
          <button onClick={stopMasquerading} className="bg-amber-900 text-white px-3 h-6 rounded-full hover:bg-black transition-colors flex items-center gap-1">
            Exit View
          </button>
        </div>
      )}

      <header className={`print:hidden sticky ${isMasquerading ? 'top-8' : 'top-0'} z-[110] bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800/80 shadow-sm transition-all`}>
        <div className="max-w-[1750px] mx-auto h-14 sm:h-16 px-2.5 sm:px-4 lg:px-6 flex items-center justify-between gap-1.5 sm:gap-2 xl:gap-3">
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 pr-1.5 sm:pr-2.5 xl:pr-4 border-r border-slate-200/60 dark:border-slate-800/60">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              aria-label="Open Navigation Menu"
              className="lg:hidden p-1.5 sm:p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center"
              title="Open Navigation Menu"
            >
              <span className="material-symbols-outlined text-[22px] sm:text-2xl">menu</span>
            </button>

            <Link to="/admin" className="flex items-center gap-1.5 sm:gap-2 group">
              <div className="h-7 sm:h-8 xl:h-9 w-auto flex items-center justify-center transition-transform group-hover:scale-105">
                <img src="/logo.png" alt="SHRAWELLO Logo" className="h-full object-contain drop-shadow-sm" />
              </div>
              <div className="flex flex-col">
                <span className="font-black text-xs sm:text-sm xl:text-base tracking-tight leading-none text-slate-900 dark:text-white">SHRAWELLO</span>
                <span className="hidden xs:inline-block text-[8px] xl:text-[9px] font-bold text-transparent bg-clip-text bg-gradient-to-r from-indigo-500 to-purple-500 uppercase tracking-[0.18em] mt-0.5">Admin Hub</span>
              </div>
            </Link>
          </div>          {/* Desktop Top Primary Categories Navigation Tabs */}
          <nav 
            ref={megaMenuRef} 
            className="hidden lg:flex items-center gap-1 xl:gap-1.5 relative h-full shrink-0"
            onMouseLeave={handleNavMouseLeave}
          >
            {visibleCategories.map((category) => {
              const isCategoryActive = category.items.some(item => isNavItemActive(item.path));
              const isOpen = activeMegaCategory === category.key;
              const liveStatBadge = getCategoryStatBadge(category.key);

              return (
                <div
                  key={category.key}
                  className="h-full flex items-center shrink-0"
                  onMouseEnter={() => handleTabMouseEnter(category.key)}
                >
                  <button
                    ref={el => { tabRefs.current[category.key] = el; }}
                    onClick={() => handleTabClick(category.key)}
                    className={`group flex items-center gap-1.5 xl:gap-2 px-2.5 xl:px-3.5 py-1.5 xl:py-2 rounded-xl xl:rounded-2xl text-xs font-bold transition-all duration-200 cursor-pointer ${
                      isCategoryActive || isOpen
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-md ring-2 ring-indigo-500/30 scale-[1.02]'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className={`material-symbols-outlined text-[18px] transition-transform duration-200 group-hover:scale-110 ${
                      isCategoryActive || isOpen ? 'text-indigo-400 dark:text-indigo-600' : 'text-slate-400 dark:text-slate-500'
                    }`}>
                      {category.icon}
                    </span>
                    <span className="whitespace-nowrap tracking-tight">{category.title}</span>
                    
                    {/* Live Stat Badge Pill */}
                    <span className={`hidden 2xl:inline-flex text-[10px] font-extrabold px-2 py-0.5 rounded-full transition-all ${
                      isCategoryActive || isOpen
                        ? 'bg-indigo-500/30 text-indigo-200 dark:bg-indigo-100 dark:text-indigo-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/50 dark:border-slate-700/50'
                    }`}>
                      {liveStatBadge}
                    </span>

                    <span className={`material-symbols-outlined text-[16px] transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-indigo-400' : 'text-slate-400'
                    }`}>
                      expand_more
                    </span>
                  </button>
                </div>
              );
            })}

            {/* Anchored Pro Max Mega-Menu Dropdown Popover with Smart Clamped Alignment */}
            {(() => {
              const activeCategory = visibleCategories.find(c => c.key === activeMegaCategory);
              if (!activeCategory) return null;

              const liveStatBadge = getCategoryStatBadge(activeCategory.key);
              const themeStyles = getCategoryThemeStyles(activeCategory.colorTheme);

              return (
                <div
                  onMouseEnter={handleDropdownMouseEnter}
                  onMouseLeave={handleDropdownMouseLeave}
                  className="absolute top-full mt-2 w-[740px] max-w-[calc(100vw-2rem)] bg-white dark:bg-[#0F172A] rounded-3xl shadow-2xl shadow-slate-950/20 dark:shadow-black/70 border border-slate-200/90 dark:border-slate-800 z-[150] animate-in fade-in-0 zoom-in-95 duration-150 overflow-hidden flex transition-[left] duration-150 ease-out before:absolute before:-top-4 before:left-0 before:right-0 before:h-5 before:content-['']"
                  style={{
                    left: `${dropdownPos?.left ?? 0}px`
                  }}
                >
                  {/* Arrow notch indicator pointing directly to the active tab */}
                  <div
                    className="absolute -top-1.5 w-3.5 h-3.5 bg-white dark:bg-[#0F172A] border-t border-l border-slate-200/90 dark:border-slate-800 rotate-45 z-20 transition-all duration-150 shadow-[-2px_-2px_4px_rgba(0,0,0,0.03)]"
                    style={{
                      left: `${dropdownPos?.arrowLeft ?? 60}px`,
                      transform: 'translateX(-50%) rotate(45deg)'
                    }}
                  />

                  {/* Left Column: Category Summary & Quick Action Card */}
                  <div className={`w-60 bg-gradient-to-b ${themeStyles.bg} bg-slate-50/70 dark:bg-slate-900/70 p-5 border-r border-slate-100 dark:border-slate-800 flex flex-col justify-between shrink-0 relative z-10`}>
                    <div>
                      <div className="flex items-center gap-3 mb-4">
                        <div className={`size-10 rounded-2xl bg-gradient-to-br ${themeStyles.iconBg} text-white flex items-center justify-center shadow-md`}>
                          <span className="material-symbols-outlined text-[20px]">{activeCategory.icon}</span>
                        </div>
                        <div>
                          <p className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">{activeCategory.title}</p>
                          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{activeCategory.items.length} Modules Available</p>
                        </div>
                      </div>

                      <div className="p-3.5 bg-white dark:bg-slate-850 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 shadow-sm space-y-1.5 mb-4">
                        <div className="flex items-center justify-between">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">Live Status</p>
                          <span className="flex h-2 w-2 relative">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                          </span>
                        </div>
                        <p className={`text-sm font-black ${themeStyles.statColor}`}>{liveStatBadge}</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">Real-time Cloud Sync</p>
                      </div>
                    </div>

                    <div className="space-y-3 pt-2">
                      {/* Quick Action Trigger */}
                      {hasPermission(activeCategory.quickAction.module as any, 'manage') && (
                        <button
                          onClick={() => {
                            navigate(activeCategory.quickAction.path);
                            closeMegaMenu();
                          }}
                          className={`w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-gradient-to-r ${themeStyles.btn} text-white text-xs font-bold rounded-xl shadow-md hover:opacity-95 active:scale-95 transition-all cursor-pointer`}
                        >
                          <span className="material-symbols-outlined text-[16px]">{activeCategory.quickAction.icon}</span>
                          <span className="truncate">{activeCategory.quickAction.label}</span>
                        </button>
                      )}

                      <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400 px-1">
                        <span>Quick Switch</span>
                        <span className="bg-slate-200/80 dark:bg-slate-700/80 px-2 py-0.5 rounded-md text-slate-700 dark:text-slate-300 font-mono text-[11px]">{activeCategory.altShortcut}</span>
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Subcategories Grid */}
                  <div className="flex-1 p-4 bg-white dark:bg-[#0F172A] flex flex-col justify-between relative z-10">
                    <div>
                      <div className="flex items-center justify-between mb-3 px-1">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          {activeCategory.title} Modules
                        </span>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                          Click to open
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 max-h-[420px] overflow-y-auto overscroll-contain pr-1">
                        {activeCategory.items.map((item) => {
                          const isItemActive = isNavItemActive(item.path);

                          return (
                            <Link
                              key={item.path}
                              to={item.path}
                              onClick={closeMegaMenu}
                              className={`flex items-start gap-3 p-2.5 rounded-2xl transition-all duration-150 group text-left ${
                                isItemActive
                                  ? 'bg-indigo-50/90 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/80 shadow-sm'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-850 border border-transparent'
                              }`}
                            >
                              <div className={`size-8 rounded-xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-110 ${
                                isItemActive 
                                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/20' 
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-indigo-600 group-hover:text-white group-hover:shadow-md'
                              }`}>
                                <span className="material-symbols-outlined text-[16px]">{item.icon}</span>
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-1">
                                  <p className={`text-xs font-bold truncate ${
                                    isItemActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400'
                                  }`}>
                                    {item.name}
                                  </p>
                                  {item.tag && (
                                    <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded shrink-0">
                                      {item.tag}
                                    </span>
                                  )}
                                </div>
                                {item.desc && (
                                  <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                                    {item.desc}
                                  </p>
                                )}
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </nav>

          {/* Right Section Header Controls (Anchored & Shrink-0) */}
          <div className="flex items-center gap-1.5 lg:gap-2 xl:gap-2.5 shrink-0 ml-auto">
            
            {/* Search Bar Input Trigger */}
            <button
              type="button"
              onClick={() => setIsCommandPaletteOpen(true)}
              aria-label="Search System (Cmd or Ctrl + K)"
              className="flex items-center justify-center gap-1.5 h-8 sm:h-9 lg:h-10 px-2 sm:px-2.5 xl:px-3 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors text-xs font-medium border border-transparent min-w-[34px]"
              title="Search System (Cmd/Ctrl + K)"
            >
              <span className="material-symbols-outlined text-[17px] sm:text-[18px]">search</span>
              <span className="hidden 2xl:inline text-slate-400">Search...</span>
              <span className="hidden 2xl:inline-flex text-[9px] font-bold text-slate-400 bg-white dark:bg-slate-700 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-600">
                ⌘K
              </span>
            </button>

            {/* Quick KPI Stats Pills (Shown on 2xl+ monitors) */}
            <div className="hidden 2xl:flex items-center gap-2">
              <div className="bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border border-emerald-200/50 dark:border-emerald-800/30">
                <span className="material-symbols-outlined text-[14px]">confirmation_number</span>
                <span>{bookings.length} Bookings</span>
              </div>
              <div className="bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border border-amber-200/50 dark:border-amber-800/30">
                <span className="material-symbols-outlined text-[14px]">groups</span>
                <span>{leads.length} Leads</span>
              </div>
            </div>

            {/* 60-Second Morning & Evening Briefing Trigger Pill */}
            <button
              type="button"
              onClick={() => openBriefingModal(recommendedBriefingMode, false)}
              aria-label={`Open 60-Second ${recommendedBriefingMode === 'morning' ? 'Morning' : 'Evening'} Briefing`}
              title={`Open 60-Second ${recommendedBriefingMode === 'morning' ? 'Morning' : 'Evening'} Briefing`}
              className={`flex items-center gap-1.5 h-8 sm:h-9 px-2.5 sm:px-3 rounded-full text-xs font-bold border transition-all duration-200 shadow-xs hover:scale-[1.02] cursor-pointer shrink-0 ${
                recommendedBriefingMode === 'morning'
                  ? 'bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-200 border-amber-200/80 dark:border-amber-800/50'
                  : 'bg-indigo-50 dark:bg-indigo-950/35 text-indigo-800 dark:text-indigo-200 border-indigo-200/80 dark:border-indigo-800/50'
              }`}
            >
              {recommendedBriefingMode === 'morning' ? (
                <Sun size={15} className="text-amber-500 shrink-0" aria-hidden="true" />
              ) : (
                <Moon size={15} className="text-indigo-500 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden md:inline whitespace-nowrap">
                {recommendedBriefingMode === 'morning' ? 'Morning' : 'Evening'}
              </span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  (recommendedBriefingMode === 'morning' ? briefing.morningTotalCount : briefing.eveningTotalCount) > 0
                    ? recommendedBriefingMode === 'morning'
                      ? 'bg-amber-500 text-white'
                      : 'bg-indigo-600 text-white'
                    : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {recommendedBriefingMode === 'morning' ? briefing.morningTotalCount : briefing.eveningTotalCount}
              </span>
            </button>

            {/* Attendance Live Status Pill & Dropdown */}
            <AttendanceTopWidget />

            {/* Public Website Button (2xl+) */}
            <Link
              to="/"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden 2xl:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold border border-slate-200/60 dark:border-slate-700/60 transition-colors shrink-0"
              title="Open Public Website"
            >
              <span className="material-symbols-outlined text-[16px] text-slate-500">home</span>
              <span>Website</span>
            </Link>

            {/* Inbox & Approvals Hub Quick Button (Hidden on xs mobile to prevent header blowout) */}
            <Link
              to="/admin/inbox"
              aria-label="Inbox & Approvals Hub"
              className="hidden sm:flex relative size-8 sm:size-9 lg:size-10 rounded-full text-slate-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-600 dark:hover:text-emerald-400 items-center justify-center transition-colors border border-transparent"
              title="Inbox & Approvals Hub"
            >
              <span className="material-symbols-outlined text-[18px] sm:text-[20px] lg:text-[22px]">all_inbox</span>
            </Link>

            {/* Notification Bell Dropdown */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                aria-label="Notifications"
                aria-expanded={isNotificationsOpen}
                className="relative size-8 sm:size-9 lg:size-10 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors border border-transparent"
                title="Notifications"
              >
                <span className="material-symbols-outlined text-[18px] sm:text-[20px] lg:text-[22px]">notifications</span>
                {(followUps.some(f => f.status === 'Pending' && f.reminderEnabled && f.scheduledAt && new Date(f.scheduledAt) <= new Date() && !dismissedIds.has(f.id)) ||
                  inAppNotifications.some(n => !n.isRead)) && (
                  <span className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 size-2 bg-red-500 rounded-full border-2 border-white dark:border-[#0F172A] animate-pulse" />
                )}
              </button>

              {/* Notifications Popover */}
              {isNotificationsOpen && (
                <>
                  <div className="fixed inset-0 z-[140]" onClick={() => setIsNotificationsOpen(false)} />
                  <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden z-[150] animate-in slide-in-from-top-2">
                    <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-indigo-900/20 dark:to-purple-900/20">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[18px] text-indigo-500">notifications_active</span>
                        <h3 className="font-bold text-slate-900 dark:text-white text-sm">Notifications</h3>
                      </div>
                      {unifiedItems.length > 0 && (
                        <span className="text-xs font-bold px-2 py-0.5 bg-red-500 text-white rounded-full">
                          {unifiedItems.length} active
                        </span>
                      )}
                    </div>

                    <div className="max-h-[60vh] overflow-y-auto overscroll-contain divide-y divide-slate-50 dark:divide-slate-800/50">
                      {unifiedItems.length === 0 ? (
                        <div className="py-10 text-center flex flex-col items-center justify-center gap-2">
                          <div className="size-14 rounded-2xl bg-gradient-to-br from-emerald-100 to-teal-100 dark:from-emerald-900/20 dark:to-teal-900/20 flex items-center justify-center">
                            <span className="material-symbols-outlined text-3xl text-emerald-500">check_circle</span>
                          </div>
                          <p className="text-sm font-bold text-slate-700 dark:text-slate-200 mt-1">All caught up!</p>
                          <p className="text-xs text-slate-400 dark:text-slate-500">No pending notifications</p>
                        </div>
                      ) : (
                        unifiedItems.map((item) => (
                          <div
                            key={item.id}
                            onClick={() => {
                              if (item.type === 'followup') {
                                navigate('/admin/leads');
                                setIsNotificationsOpen(false);
                              } else {
                                handleMarkNotificationRead(item.id);
                              }
                            }}
                            className="p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                          >
                            <div className="flex gap-3">
                              <div className="size-9 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white shrink-0 shadow-sm">
                                <span className="material-symbols-outlined text-[16px]">
                                  {item.type === 'followup' ? 'alarm' : 'notifications'}
                                </span>
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold text-slate-900 dark:text-white line-clamp-1">{item.title}</p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{item.message}</p>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="p-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-center gap-2">
                      <button
                        onClick={handleMarkAllNotificationsRead}
                        className="flex-1 py-2 text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 rounded-xl transition-all border border-emerald-200"
                      >
                        ✓ Mark All Read
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

              {/* User Profile Avatar & Dropdown (Always Anchored & Visible) */}
            <div ref={profileMenuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
                aria-label="Account Menu"
                aria-expanded={isProfileMenuOpen}
                className="flex items-center gap-1.5 p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title={`${currentUser.name} (${currentUser.role})`}
              >
                <div className="size-8 sm:size-9 lg:size-10 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold flex items-center justify-center text-xs lg:text-sm shadow-md ring-2 ring-indigo-500/20 shrink-0">
                  {currentUser.initials || computeInitials(currentUser.name, currentUser.email)}
                </div>
                <div className="hidden 2xl:flex flex-col text-left leading-tight pr-1">
                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[120px]">{currentUser.name}</span>
                  <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{currentUser.role}</span>
                </div>
                <span className="hidden 2xl:inline material-symbols-outlined text-[18px] text-slate-400">expand_more</span>
              </button>

              {/* Profile Menu Popover */}
              {isProfileMenuOpen && (
                <>
                  <div className="fixed inset-0 z-[140]" onClick={() => setIsProfileMenuOpen(false)} />
                  <div className="absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl shadow-slate-900/20 border border-slate-200 dark:border-slate-700 overflow-hidden z-[150] animate-in slide-in-from-top-2 p-2 space-y-1">
                    <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{currentUser.name}</p>
                      <p className="text-xs text-slate-500">{currentUser.email || currentUser.role}</p>
                    </div>
                    <Link
                      to="/"
                      target="_blank"
                      className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <span className="material-symbols-outlined text-[18px] text-indigo-500">open_in_new</span>
                      <span>View Live Website</span>
                    </Link>
                    <Link
                      to="/admin/settings"
                      className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <span className="material-symbols-outlined text-[18px] text-purple-500">settings</span>
                      <span>Account Settings</span>
                    </Link>
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-1">
                      <button
                        onClick={handleLogout}
                        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                      >
                        <span className="material-symbols-outlined text-[18px]">logout</span>
                        <span>Log Out</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>
      {/* Secondary Horizontal Sub-Navigation Bar */}
      <div className="print:hidden bg-slate-100/90 dark:bg-[#0B1116] border-b border-slate-200/80 dark:border-slate-800/80 px-2 sm:px-4 lg:px-8 py-1.5 sm:py-2 transition-all">
        <div className="max-w-[1700px] mx-auto flex items-center justify-between gap-2 sm:gap-3 text-xs">
          
          {/* Breadcrumb Context Path (Hidden on mobile to eliminate vertical screen cannibalization) */}
          <div className="hidden md:flex items-center gap-2 shrink-0 overflow-x-auto text-slate-500 font-medium py-0.5 scrollbar-none">
            <Link to="/admin" className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-400">
              <span className="material-symbols-outlined text-[16px] text-slate-400">home</span>
              <span>Admin</span>
            </Link>
            <span className="text-slate-300 dark:text-slate-700">/</span>
            <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200 bg-slate-200/60 dark:bg-slate-800/60 px-2.5 py-1 rounded-lg border border-slate-200/70 dark:border-slate-700/60">
              <span className="material-symbols-outlined text-[15px] text-indigo-500">{activeCategoryInfo.activeCat.icon}</span>
              <span>{activeCategoryInfo.activeCat.title}</span>
            </div>
            
            {/* Vertical Separator */}
            <div className="hidden sm:block h-4 w-px bg-slate-300 dark:bg-slate-700/70 mx-0.5" />

            {/* Active Page Indicator */}
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-slate-400 dark:text-slate-500">
              <span>{activeCategoryInfo.activeCat.items.length} Modules</span>
            </span>
          </div>

          {/* Floating Segmented Control Track for Sub-Navigation Tabs */}
          {activeCategoryInfo.activeCat.items.length > 1 && (
            <div className="relative flex-1 md:flex-initial min-w-0 max-w-full">
              <div 
                data-no-scrollbar="true"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                className="flex items-center gap-1 p-0.5 sm:p-1 bg-slate-200/70 dark:bg-slate-800/80 rounded-xl sm:rounded-2xl border border-slate-200/80 dark:border-slate-700/60 overflow-x-auto no-scrollbar scrollbar-none shadow-inner"
              >
                {activeCategoryInfo.activeCat.items.map((subItem) => {
                  const isSubActive = isNavItemActive(subItem.path);
                  return (
                    <Link
                      key={subItem.path}
                      to={subItem.path}
                      className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold transition-all duration-200 flex items-center gap-1 sm:gap-1.5 shrink-0 select-none ${
                        isSubActive
                          ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm ring-1 ring-slate-200 dark:ring-slate-700 transform scale-[1.01]'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/50 dark:hover:bg-slate-700/50'
                      }`}
                    >
                      <span className={`material-symbols-outlined text-[14px] sm:text-[15px] transition-colors ${
                        isSubActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400 dark:text-slate-500'
                      }`}>
                        {subItem.icon}
                      </span>
                      <span className="whitespace-nowrap">{subItem.name}</span>
                      
                      {isSubActive && (
                        <span className="size-1 sm:size-1.5 rounded-full bg-indigo-500 animate-pulse ml-0.5" />
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {isMobileDrawerOpen && (
        <div role="dialog" aria-modal="true" aria-label="Admin Navigation Menu" className="fixed inset-0 z-[200] lg:hidden">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setIsMobileDrawerOpen(false)} />
          <div className="fixed inset-y-0 left-0 w-[300px] bg-white dark:bg-[#0F172A] shadow-2xl flex flex-col z-[210] animate-in slide-in-from-left">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <img src="/logo.png" alt="Logo" className="h-8 w-auto" />
                <span className="font-black text-base tracking-tight text-slate-900 dark:text-white">SHRAWELLO</span>
              </div>
              <button type="button" onClick={() => setIsMobileDrawerOpen(false)} aria-label="Close navigation menu" className="p-2 text-slate-400 hover:text-slate-600">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-thin">
              {visibleCategories.map((category) => {
                const isExpanded = mobileExpandedCat === category.key;
                return (
                  <div key={category.key} className="border border-slate-100 dark:border-slate-800 rounded-2xl overflow-hidden">
                    <button
                      onClick={() => setMobileExpandedCat(isExpanded ? null : category.key)}
                      className="w-full flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 font-bold text-xs text-slate-900 dark:text-white"
                    >
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-indigo-500 text-[18px]">{category.icon}</span>
                        <span>{category.title}</span>
                      </div>
                      <span className={`material-symbols-outlined text-[18px] transition-transform ${isExpanded ? 'rotate-180' : ''}`}>
                        expand_more
                      </span>
                    </button>
                    {isExpanded && (
                      <div className="p-2 space-y-1 bg-white dark:bg-[#0F172A]">
                        {category.items.map((item) => (
                          <Link
                            key={item.path}
                            to={item.path}
                            onClick={() => setIsMobileDrawerOpen(false)}
                            className="flex items-center gap-3 p-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-600"
                          >
                            <span className="material-symbols-outlined text-[18px] text-slate-400">{item.icon}</span>
                            <span>{item.name}</span>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 p-3 bg-red-50 text-red-600 font-bold text-xs rounded-xl"
              >
                <span className="material-symbols-outlined text-[18px]">logout</span>
                Log Out
              </button>
            </div>
          </div>
        </div>
      )}

      {(() => {
        const dueBookings = getPaymentDueBookings(bookings, 15);
        const nudgeId = 'payment-nudge-global';
        if (dueBookings.length === 0 || isDismissed(nudgeId) || isSnoozed(nudgeId)) return null;
        const first = dueBookings[0];
        const daysLeft = Math.ceil((new Date(first.date).getTime() - Date.now()) / 86_400_000);
        return (
          <div className="max-w-[1700px] mx-auto w-full px-4 lg:px-8 pt-3">
            <SuggestPopup
              id={nudgeId}
              variant="banner"
              icon="payments"
              color="red"
              title={`${dueBookings.length} booking${dueBookings.length > 1 ? 's' : ''} with unpaid balance before departure!`}
              description={`${first.customer}'s trip departs in ${daysLeft} day${daysLeft !== 1 ? 's' : ''} — collect ₹${(first.amount - (first.payment === 'Deposit' ? Math.round(first.amount * 0.3) : 0)).toLocaleString()} now.`}
              primaryAction={{ label: 'View Bookings', icon: 'open_in_new', onClick: () => navigate('/admin/bookings?filter=unpaid') }}
              snoozeMinutes={60 * 4}
            />
          </div>
        );
      })()}

      {location.pathname === '/admin' && (() => {
        const now = new Date();
        const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
        const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().split('T')[0];
        const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0).toISOString().split('T')[0];
        const thisMonthRevenue = bookings.filter(b => b.date >= thisMonthStart && b.payment !== 'Refunded').reduce((s, b) => s + (b.amount || 0), 0);
        const lastMonthRevenue = bookings.filter(b => b.date >= lastMonthStart && b.date <= lastMonthEnd && b.payment !== 'Refunded').reduce((s, b) => s + (b.amount || 0), 0);
        const revenueDrop = lastMonthRevenue > 0 ? Math.round(((lastMonthRevenue - thisMonthRevenue) / lastMonthRevenue) * 100) : 0;
        const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().split('T')[0];
        const newLeadsThisWeek = leads.filter(l => (l.createdAt || '').split('T')[0] >= weekAgo).length;
        const totalLeads = leads.length;
        const convertedLeads = leads.filter(l => l.status === 'Converted').length;
        const conversionRate = totalLeads > 0 ? Math.round((convertedLeads / totalLeads) * 100) : 0;
        return (
          <div className="max-w-[1700px] mx-auto w-full px-4 lg:px-8 pt-2 space-y-2">
            {revenueDrop >= 15 && !isSnoozed('dashboard-revenue-drop') && !isDismissed('dashboard-revenue-drop') && (
              <SuggestPopup
                id="dashboard-revenue-drop"
                variant="banner"
                icon="trending_down"
                color="red"
                title={`Revenue is ${revenueDrop}% below last month`}
                description="Consider launching a promotional offer or following up with warm leads to boost this month's numbers."
                primaryAction={{ label: 'View Analytics', icon: 'bar_chart', onClick: () => navigate('/admin/analytics') }}
                snoozeMinutes={60 * 24}
              />
            )}
            {newLeadsThisWeek === 0 && totalLeads > 0 && !isSnoozed('dashboard-no-leads-week') && !isDismissed('dashboard-no-leads-week') && (
              <SuggestPopup
                id="dashboard-no-leads-week"
                variant="banner"
                icon="person_search"
                color="amber"
                title="No new leads this week!"
                description="Your pipeline is dry. Consider running a WhatsApp campaign or promoting a new package to generate inquiries."
                primaryAction={{ label: 'Go to Marketing', icon: 'campaign', onClick: () => navigate('/admin/marketing') }}
                snoozeMinutes={60 * 24 * 3}
              />
            )}
            {totalLeads >= 10 && conversionRate < 10 && !isSnoozed('dashboard-low-conversion') && !isDismissed('dashboard-low-conversion') && (
              <SuggestPopup
                id="dashboard-low-conversion"
                variant="banner"
                icon="funnel"
                color="purple"
                title={`Only ${conversionRate}% of leads are converting`}
                description="Review your proposal quality and follow-up frequency. Hot leads older than 3 days with no contact are likely going cold."
                primaryAction={{ label: 'View Leads', icon: 'groups', onClick: () => navigate('/admin/leads') }}
                snoozeMinutes={60 * 24 * 7}
              />
            )}
          </div>
        );
      })()}

      <main
        className={
          location.pathname.startsWith('/admin/itinerary-builder')
            ? 'flex-1 w-full min-w-0 p-0 overflow-hidden print:p-0'
            : 'flex-1 max-w-[1700px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 lg:pb-8 print:p-0 scroll-smooth overflow-x-hidden min-w-0'
        }
      >
        <ErrorBoundary fallbackTitle="Page failed to load">
          <Outlet
            context={{
              briefingSummary: {
                morningCount: briefing.morningTotalCount,
                eveningCount: briefing.eveningTotalCount,
                dueTasksCount: briefing.dueTasksAndFollowUps.length,
                departuresCount: briefing.departures48h.length,
                salesCount: briefing.salesAndQuotesMorning.length,
                moneyCount: briefing.moneyAndApprovals.length,
                recommendedMode: recommendedBriefingMode,
                openBriefing: (mode: BriefingMode) => openBriefingModal(mode, false),
              },
            }}
          />
        </ErrorBoundary>
      </main>

      {(() => {
        const vendorDue: Array<{ name: string; amount: number; daysLeft: number }> = [];
        bookings.forEach(b => {
          (b as any).supplierBookings?.forEach((sb: any) => {
            if (sb.paymentStatus === 'Unpaid' && sb.paymentDueDate) {
              const d = Math.ceil((new Date(sb.paymentDueDate).getTime() - Date.now()) / 86_400_000);
              if (d >= 0 && d <= 7) vendorDue.push({ name: sb.vendorName || 'Vendor', amount: sb.totalCost || 0, daysLeft: d });
            }
          });
        });
        if (vendorDue.length === 0) return null;
        const v = vendorDue[vendorAlertIdx % vendorDue.length];
        const nudgeId = `vendor-due-${v.name}-${v.daysLeft}`;
        if (isDismissed(nudgeId)) return null;
        return (
          <div className="fixed bottom-20 lg:bottom-6 left-4 right-20 sm:right-auto md:left-6 z-[49]">
            <SuggestPopup
              id={nudgeId}
              variant="float"
              icon="storefront"
              color="amber"
              title={`Vendor payment due in ${v.daysLeft} day${v.daysLeft !== 1 ? 's' : ''}!`}
              description={`₹${v.amount.toLocaleString()} owed to ${v.name}. Pay before the deadline to avoid issues.`}
              primaryAction={{ label: 'View Vendors', icon: 'open_in_new', onClick: () => navigate('/admin/vendors') }}
              snoozeMinutes={60 * 24}
              autoDismissMs={15000}
            />
          </div>
        );
      })()}

      {(() => {
        if (!currentUser) return null;
        const myOverdue = followUps.filter(f =>
          f.status === 'Pending' &&
          f.scheduledAt &&
          new Date(f.scheduledAt) <= new Date()
        ).length;
        const nudgeId = `overdue-backlog-${currentUser.id}`;
        if (myOverdue < 10 || isDismissed(nudgeId) || isSnoozed(nudgeId)) return null;
        return (
          <div className="fixed bottom-36 lg:bottom-24 right-4 lg:right-6 z-[48]">
            <SuggestPopup
              id={nudgeId}
              variant="float"
              icon="warning"
              color="red"
              title={`${myOverdue} overdue follow-ups!`}
              description="Your backlog is growing. Clear overdue items before adding new leads to maintain quality."
              primaryAction={{ label: 'View Follow-ups', icon: 'alarm', onClick: () => navigate('/admin/leads?filter=overdue') }}
              snoozeMinutes={60 * 4}
            />
          </div>
        );
      })()}

      {isUserIdle && !isSnoozed('idle-session-warning') && !isDismissed('idle-session-warning') && (
        <div className="fixed bottom-20 lg:bottom-6 left-4 right-20 sm:right-auto md:left-6 z-[47]">
          <SuggestPopup
            id="idle-session-warning"
            variant="float"
            icon="timer"
            color="amber"
            title="Still working?"
            description="You've been inactive for 20 minutes. Save any unsaved changes — your session may expire soon."
            primaryAction={{ label: "I'm still here", icon: 'check', onClick: () => setIsUserIdle(false) }}
            snoozeMinutes={30}
            autoDismissMs={60000}
          />
        </div>
      )}

      {showPositiveReinforcement && (
        <div className="fixed bottom-20 lg:bottom-6 left-4 right-20 sm:right-auto md:left-6 z-[46]">
          <SuggestPopup
            id={`positive-reinforcement-${sessionBookingsProcessed}`}
            variant="float"
            icon="celebration"
            color="emerald"
            title={`${sessionBookingsProcessed} bookings processed today! 🔥`}
            description="You're on a roll! Great work keeping the pipeline moving. Keep it up!"
            autoDismissMs={8000}
          />
        </div>
      )}

      {!location.pathname.startsWith('/admin/inbox') && !location.pathname.startsWith('/admin/attendance') && (
        <AdminLiquidFab actions={quickActions} />
      )}

      <DailyBriefingModal
        isOpen={briefingOpen}
        mode={briefingMode}
        onModeChange={setBriefingMode}
        onClose={() => {
          setBriefingOpen(false);
          setBriefingFromClockOut(false);
        }}
        onSnooze={handleSnoozeBriefing}
        onSilenceToday={handleSilenceBriefingToday}
        onClockOut={handleBriefingClockOut}
        briefing={briefing}
        userName={currentUser.name}
        userEmail={currentUser.email}
        isClockOutFlow={briefingFromClockOut}
      />

      {isCommandPaletteOpen && (
        <div role="dialog" aria-modal="true" aria-label="Quick System Search" className="fixed inset-0 z-[200] flex items-start justify-center pt-[15vh]">
          <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm animate-fade-in" onClick={() => setIsCommandPaletteOpen(false)} />
          <div className="relative w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden animate-scale-in">
            <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-100 dark:border-slate-800">
              <span className="material-symbols-outlined text-slate-400">search</span>
              <input
                type="text"
                value={commandSearch}
                onChange={(e) => setCommandSearch(e.target.value)}
                placeholder="Search modules, pages or actions..."
                className="flex-1 bg-transparent border-none outline-none text-lg font-medium placeholder:text-slate-400 text-slate-900 dark:text-white"
                autoFocus
              />
              <span className="text-[10px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded">ESC</span>
            </div>
            <div className="max-h-80 overflow-y-auto p-2">
              <div className="px-3 py-2">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Modules & Pages</p>
                <div className="space-y-1">
                  {filteredNavItems.map((item, idx) => (
                    <button
                      key={idx}
                      onClick={() => { navigate(item.path); setIsCommandPaletteOpen(false); }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors group text-left"
                    >
                      <span className="material-symbols-outlined text-slate-400 group-hover:text-indigo-500 transition-colors text-[20px]">{item.icon}</span>
                      <span className="font-medium text-slate-700 dark:text-slate-200 text-sm">{item.name}</span>
                      <span className="ml-auto text-xs text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity">Go →</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar (Sticky Thumb-Zone) */}
      <nav 
        aria-label="Mobile Bottom Navigation Bar"
        className="print:hidden fixed bottom-0 left-0 right-0 z-[100] lg:hidden bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xl border-t border-slate-200/90 dark:border-slate-800/90 shadow-[0_-4px_25px_rgba(0,0,0,0.08)] px-2 py-1 flex items-center justify-around"
        style={{ paddingBottom: 'max(0.25rem, env(safe-area-inset-bottom))' }}
      >
        {/* 1. Dashboard */}
        <Link
          to="/admin"
          className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-all select-none min-w-[56px] min-h-[44px] ${
            location.pathname === '/admin'
              ? 'text-indigo-600 dark:text-indigo-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <span className={`material-symbols-outlined text-[22px] transition-transform ${
            location.pathname === '/admin' ? 'scale-110' : ''
          }`}>
            dashboard
          </span>
          <span className="text-[10px] tracking-tight mt-0.5 font-medium">Home</span>
        </Link>

        {/* 2. Leads */}
        <Link
          to="/admin/leads"
          className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-all select-none min-w-[56px] min-h-[44px] relative ${
            location.pathname.startsWith('/admin/leads')
              ? 'text-indigo-600 dark:text-indigo-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <span className={`material-symbols-outlined text-[22px] transition-transform ${
            location.pathname.startsWith('/admin/leads') ? 'scale-110' : ''
          }`}>
            groups
          </span>
          <span className="text-[10px] tracking-tight mt-0.5 font-medium">Leads</span>
          {leads.filter(l => l.status === 'New').length > 0 && (
            <span className="absolute top-1 right-2.5 size-2 bg-indigo-500 rounded-full" />
          )}
        </Link>

        {/* 3. Bookings */}
        <Link
          to="/admin/bookings"
          className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-all select-none min-w-[56px] min-h-[44px] ${
            location.pathname.startsWith('/admin/bookings')
              ? 'text-indigo-600 dark:text-indigo-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <span className={`material-symbols-outlined text-[22px] transition-transform ${
            location.pathname.startsWith('/admin/bookings') ? 'scale-110' : ''
          }`}>
            airplane_ticket
          </span>
          <span className="text-[10px] tracking-tight mt-0.5 font-medium">Bookings</span>
        </Link>

        {/* 4. Attendance */}
        <Link
          to="/admin/attendance"
          className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-all select-none min-w-[56px] min-h-[44px] ${
            location.pathname.startsWith('/admin/attendance')
              ? 'text-indigo-600 dark:text-indigo-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <span className={`material-symbols-outlined text-[22px] transition-transform ${
            location.pathname.startsWith('/admin/attendance') ? 'scale-110' : ''
          }`}>
            fingerprint
          </span>
          <span className="text-[10px] tracking-tight mt-0.5 font-medium">Roster</span>
        </Link>

        {/* 5. Menu Drawer Trigger */}
        <button
          onClick={() => setIsMobileDrawerOpen(true)}
          className="flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-all select-none min-w-[56px] min-h-[44px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
        >
          <span className="material-symbols-outlined text-[22px]">
            menu_open
          </span>
          <span className="text-[10px] tracking-tight mt-0.5 font-medium">Menu</span>
        </button>
      </nav>
    </div>
  );
};
