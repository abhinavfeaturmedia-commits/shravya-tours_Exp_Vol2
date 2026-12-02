import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useCustomerAuth, CUSTOMER_JWT_KEY } from '../../context/CustomerAuthContext';
import { BrandSelect } from '../ui/BrandSelect';
import { BrandDatePicker } from '../ui/BrandDatePicker';
import { PortalDialog } from './PortalDialog';
import {
  API_BASE,
  ChatMessage,
  CustomerBooking,
  DashboardTabKey,
  DESTINATION_RATES,
  NotificationItem,
  renderChatMessageContent,
} from './customerPortalTypes';

export interface CustomerPortalShellProps {
  activeTab: DashboardTabKey;
  onSelectTab: (tab: DashboardTabKey) => void;
  myMembership?: any;
  bookings?: CustomerBooking[];
  notifications?: NotificationItem[];
  onRefreshNotifications?: () => void;
  onEnquiryCreated?: () => void;
  // External controls so pages can trigger shared modals directly
  externalOpenChat?: boolean;
  onExternalChatHandled?: () => void;
  externalOpenProfile?: boolean;
  onExternalProfileHandled?: () => void;
  quoteModalState?: { open: boolean; destination?: string; packageId?: string };
  onCloseQuoteModal?: () => void;
  children: React.ReactNode;
}

const NAV_TABS: ReadonlyArray<{ key: DashboardTabKey; label: string; mobileLabel: string; icon: string }> = [
  { key: 'bookings', label: 'My Trips', mobileLabel: 'Trips', icon: 'flight_takeoff' },
  { key: 'documents', label: 'Vault', mobileLabel: 'Vault', icon: 'folder_shared' },
  { key: 'wishlist', label: 'Wishlist', mobileLabel: 'Wishlist', icon: 'favorite' },
  { key: 'travelers', label: 'Co-Travelers', mobileLabel: 'Family', icon: 'group' },
  { key: 'membership', label: 'VIP Perks', mobileLabel: 'VIP', icon: 'workspace_premium' },
];

export const CustomerPortalShell: React.FC<CustomerPortalShellProps> = ({
  activeTab,
  onSelectTab,
  myMembership,
  bookings = [],
  notifications: externalNotifications,
  onRefreshNotifications,
  onEnquiryCreated,
  externalOpenChat,
  onExternalChatHandled,
  externalOpenProfile,
  onExternalProfileHandled,
  quoteModalState,
  onCloseQuoteModal,
  children,
}) => {
  const { customer, logout, refreshCustomer } = useCustomerAuth();
  const navigate = useNavigate();

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileTab, setProfileTab] = useState<'personal' | 'preferences' | 'security'>('personal');
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [showToolsModal, setShowToolsModal] = useState(false);
  const [showNotificationDropdown, setShowNotificationDropdown] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');

  // Notifications internal fallback if parent doesn't supply them (e.g., BookingDetail)
  const [internalNotifications, setInternalNotifications] = useState<NotificationItem[]>([]);
  const notifications = externalNotifications ?? internalNotifications;

  const fetchInternalNotifications = useCallback(async () => {
    if (externalNotifications !== undefined) {
      onRefreshNotifications?.();
      return;
    }
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      if (!token) return;
      const res = await fetch(`${API_BASE}/api/customer/notifications`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setInternalNotifications(Array.isArray(data) ? data : []);
      }
    } catch {
      // silent
    }
  }, [externalNotifications, onRefreshNotifications]);

  useEffect(() => {
    if (externalNotifications === undefined) {
      fetchInternalNotifications();
    }
  }, [externalNotifications, fetchInternalNotifications]);

  // Chat State
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Profile & Preferences State
  const [profileForm, setProfileForm] = useState({
    name: '',
    phone: '',
    whatsapp: '',
    address: '',
    dob: '',
  });
  const [preferences, setPreferences] = useState({
    destinations: '',
    dietary: 'None',
    budget: 'Standard',
    hotelType: '4 Star Boutique',
  });
  const [passwordForm, setPasswordForm] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' });
  const [profileSaving, setProfileSaving] = useState(false);
  const [prefSaving, setPrefSaving] = useState(false);
  const [passSaving, setPassSaving] = useState(false);

  // Quote Form State
  const [quoteForm, setQuoteForm] = useState({
    destination: '',
    date: '',
    travelers: '2 Adults',
    budget: 'Standard',
    message: '',
    packageId: '',
  });
  const [quoteLoading, setQuoteLoading] = useState(false);

  // Currency Converter State
  const [inrAmount, setInrAmount] = useState('10000');
  const [targetCurrency, setTargetCurrency] = useState('AED');

  const notifRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (quoteModalState?.open) {
      setQuoteForm(prev => ({
        ...prev,
        destination: quoteModalState.destination || prev.destination,
        packageId: quoteModalState.packageId || '',
      }));
    }
  }, [quoteModalState]);

  useEffect(() => {
    if (customer) {
      setProfileForm({
        name: customer.name || '',
        phone: customer.phone || '',
        whatsapp: customer.whatsapp || '',
        address: customer.address || '',
        dob: customer.dob || '',
      });
      if (customer.travel_preferences) {
        try {
          const parsed =
            typeof customer.travel_preferences === 'string'
              ? JSON.parse(customer.travel_preferences)
              : customer.travel_preferences;
          if (parsed && typeof parsed === 'object') {
            setPreferences(prev => ({ ...prev, ...parsed }));
          }
        } catch {
          // ignore malformed preferences
        }
      }
    }
  }, [customer]);

  const fetchChat = useCallback(async (silent = false) => {
    if (!silent) setLoadingChat(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      if (!token) return;
      const res = await fetch(`${API_BASE}/api/customer/chat`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setChatMessages(Array.isArray(data) ? data : []);
      }
    } catch {
      if (!silent) setChatMessages([]);
    } finally {
      if (!silent) setLoadingChat(false);
    }
  }, []);

  useEffect(() => {
    if (externalOpenChat) {
      setShowSupportModal(true);
      fetchChat();
      onExternalChatHandled?.();
    }
  }, [externalOpenChat, fetchChat, onExternalChatHandled]);

  useEffect(() => {
    if (externalOpenProfile) {
      setProfileTab('personal');
      setShowProfileModal(true);
      onExternalProfileHandled?.();
    }
  }, [externalOpenProfile, onExternalProfileHandled]);

  // Poll chat every 5s while Concierge modal is open so agent replies appear immediately
  useEffect(() => {
    if (!showSupportModal) return;
    const timer = setInterval(() => fetchChat(true), 5000);
    return () => clearInterval(timer);
  }, [showSupportModal, fetchChat]);

  useEffect(() => {
    if (showSupportModal && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, showSupportModal]);

  // Global keyboard (Cmd/Ctrl+K) and notification dropdown outside click
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette(prev => !prev);
      } else if (e.key === 'Escape') {
        setShowNotificationDropdown(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setShowNotificationDropdown(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleMarkNotificationsRead = async () => {
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      if (!token) return;
      await fetch(`${API_BASE}/api/customer/notifications/mark-read`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      });
      setInternalNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      onRefreshNotifications?.();
    } catch {
      // silent
    }
  };

  const syncTypingIndicator = useCallback((isTyping: boolean) => {
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;
    fetch(`${API_BASE}/api/customer/chat/typing`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isTyping }),
    }).catch(() => {});
  }, []);

  const handleChatInputChange = (val: string) => {
    setChatInput(val);
    syncTypingIndicator(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => syncTypingIndicator(false), 2000);
  };

  const handleSendChatMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || chatSending) return;
    const msg = chatInput.trim();
    setChatInput('');
    setChatSending(true);
    syncTypingIndicator(false);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/chat`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg }),
      });
      if (!res.ok) throw new Error('Failed to send message');
      await fetchChat(true);
    } catch (err: any) {
      toast.error(err.message || 'Could not send message.');
    } finally {
      setChatSending(false);
    }
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/profile`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(profileForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update profile');
      await refreshCustomer();
      toast.success('Profile details saved!');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setProfileSaving(false);
    }
  };

  const handlePreferencesSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrefSaving(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/preferences`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ travel_preferences: preferences }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update preferences');
      await refreshCustomer();
      toast.success('Travel preferences updated!');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setPrefSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordForm.newPassword.length < 6) {
      toast.error('New password must be at least 6 characters.');
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }
    setPassSaving(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/change-password`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          oldPassword: passwordForm.oldPassword,
          newPassword: passwordForm.newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Password update failed');
      toast.success('Password updated successfully!');
      setPasswordForm({ oldPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setPassSaving(false);
    }
  };

  const handleQuoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quoteForm.destination.trim()) {
      toast.error('Please enter a destination.');
      return;
    }
    setQuoteLoading(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const paxNum = parseInt(quoteForm.travelers, 10) || 2;
      const res = await fetch(`${API_BASE}/api/customer/enquiries`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: customer?.name || 'Customer',
          email: customer?.email,
          phone: customer?.phone,
          destination: quoteForm.destination.trim(),
          travel_date: quoteForm.date || null,
          pax: paxNum,
          budget: quoteForm.budget,
          packageId: quoteForm.packageId || null,
          message: quoteForm.message.trim() || `Portal quote request: ${quoteForm.travelers}, ${quoteForm.budget}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to submit quote request');
      toast.success('Trip quote request sent! Track its status in My Trips.');
      setQuoteForm({ destination: '', date: '', travelers: '2 Adults', budget: 'Standard', message: '', packageId: '' });
      onCloseQuoteModal?.();
      onEnquiryCreated?.();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setQuoteLoading(false);
    }
  };

  const handleLogout = () => {
    setShowProfileModal(false);
    logout();
    navigate('/customer/login', { replace: true });
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % NAV_TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + NAV_TABS.length) % NAV_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = NAV_TABS.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      onSelectTab(NAV_TABS[nextIdx].key);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const unreadCount = notifications.filter(n => !n.is_read).length;
  const initials = customer?.name?.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'TR';
  const selectedCurrencyObj = DESTINATION_RATES[targetCurrency] || DESTINATION_RATES.AED;
  const convertedValue = (Number(inrAmount || 0) / selectedCurrencyObj.rate).toFixed(2);
  const todayIso = new Date().toISOString().split('T')[0];

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-slate-800 font-sans flex flex-col pb-28 md:pb-24">
      {/* ── 1. UNIFIED LUXURY FLOATING HEADER ── */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#EDE8DF] h-20 shadow-xs no-print flex items-center">
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-8 flex items-center justify-between gap-3">
        {/* Brand Logo & Active Paid Membership Pill */}
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/" className="flex items-center gap-2 group shrink-0">
            <span className="font-display font-black text-xl sm:text-2xl tracking-tight text-[#2D6A4F] group-hover:text-[#1e4835] transition-colors">
              Shrawello
            </span>
            <span className="text-[11px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-full bg-[#C9732A]/10 text-[#C9732A] hidden sm:inline-block">
              Travel Hub
            </span>
          </Link>
          {myMembership && myMembership.status === 'Active' && (
            <span className="hidden xl:inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full border border-amber-300 bg-amber-50 text-amber-900 truncate">
              <span className="material-symbols-outlined text-[12px] text-amber-600" aria-hidden="true">workspace_premium</span>
              {myMembership.planName || `${myMembership.tier} Member`}
            </span>
          )}
        </div>

        {/* Desktop Center Navigation Pills (Accessible Tablist with non-color underline indicator) */}
        <nav
          role="tablist"
          aria-label="Customer account sections"
          className="hidden md:flex items-center bg-[#F4EFEA] p-1 rounded-full border border-[#EDE8DF] shadow-inner overflow-x-auto no-scrollbar"
        >
          {NAV_TABS.map((item, idx) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                ref={el => { tabRefs.current[idx] = el; }}
                type="button"
                role="tab"
                id={`portal-tab-${item.key}`}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => onSelectTab(item.key)}
                onKeyDown={e => handleTabKeyDown(e, idx)}
                className={`relative flex items-center gap-2 px-4 py-2 rounded-full font-bold text-xs whitespace-nowrap transition-colors duration-200 border-b-2 ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm border-[#C9732A]'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-white/50'
                }`}
              >
                <span className="material-symbols-outlined text-[17px]" style={{ color: active ? '#C9732A' : undefined }} aria-hidden="true">
                  {item.icon}
                </span>
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right Utility Controls */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowCommandPalette(true)}
            className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-[#F9F7F2] hover:bg-white border border-[#EDE8DF] rounded-xl text-xs text-slate-600 font-medium transition-colors"
            title="Search (⌘K / Ctrl+K)"
            aria-label="Open quick search"
          >
            <span className="material-symbols-outlined text-[17px] text-[#C9732A]" aria-hidden="true">search</span>
            <span className="hidden lg:inline">Search</span>
            <kbd className="bg-white border border-[#EDE8DF] px-1.5 rounded text-[10px] text-slate-400">⌘K</kbd>
          </button>

          <button
            type="button"
            onClick={() => setShowToolsModal(true)}
            className="p-2.5 text-slate-600 hover:text-slate-900 bg-[#F9F7F2] hover:bg-white rounded-xl border border-[#EDE8DF] transition-colors flex items-center justify-center"
            title="Currency Converter & Emergency SOS"
            aria-label="Open travel tools and emergency SOS"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">currency_exchange</span>
          </button>

          <button
            type="button"
            onClick={() => { setShowSupportModal(true); fetchChat(); }}
            className="relative p-2.5 text-slate-600 hover:text-slate-900 bg-[#F9F7F2] hover:bg-white rounded-xl border border-[#EDE8DF] transition-colors flex items-center justify-center"
            title="Travel Concierge Chat"
            aria-label="Open travel concierge chat"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">support_agent</span>
          </button>

          {/* Notifications Bell */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => {
                const next = !showNotificationDropdown;
                setShowNotificationDropdown(next);
                if (next && unreadCount > 0) handleMarkNotificationsRead();
              }}
              aria-expanded={showNotificationDropdown}
              aria-label="Notifications"
              className="relative p-2.5 text-slate-600 hover:text-slate-900 bg-[#F9F7F2] hover:bg-white rounded-xl border border-[#EDE8DF] transition-colors flex items-center justify-center"
              title="Notifications"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">notifications</span>
              {unreadCount > 0 && (
                <span className="absolute top-2 right-2 size-2 bg-orange-600 rounded-full animate-pulse" />
              )}
            </button>

            {showNotificationDropdown && (
              <div
                role="region"
                aria-label="Inbox Notifications"
                className="absolute right-0 mt-3 w-80 max-w-[calc(100vw-2rem)] bg-white border border-[#EDE8DF] rounded-2xl shadow-2xl overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-200"
              >
                <div className="p-4 border-b border-[#EDE8DF] flex justify-between items-center bg-[#FDFBF7]">
                  <h3 className="font-bold text-slate-800 text-xs uppercase tracking-wider">Inbox Notifications</h3>
                  {unreadCount > 0 && (
                    <span className="text-[10px] font-bold bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">
                      {unreadCount} New
                    </span>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#EDE8DF]">
                  {notifications.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-8">No alerts received yet.</p>
                  ) : (
                    notifications.map(n => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setShowNotificationDropdown(false);
                          if (n.link) {
                            if (n.link.includes('tab=')) {
                              const tabParam = new URLSearchParams(n.link.split('?')[1]).get('tab') as DashboardTabKey;
                              if (tabParam) onSelectTab(tabParam);
                            } else {
                              navigate(n.link);
                            }
                          }
                        }}
                        className="w-full text-left p-3.5 text-xs hover:bg-slate-50 transition-colors block"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="font-bold text-slate-800">{n.title}</h4>
                          {!n.is_read && <span className="size-2 rounded-full bg-orange-500 shrink-0 mt-1" />}
                        </div>
                        <p className="text-slate-600 mt-0.5 leading-relaxed">{n.message}</p>
                        <span className="text-[10px] text-slate-400 block mt-1">
                          {new Date(n.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Profile Avatar / Trigger */}
          <button
            type="button"
            onClick={() => {
              setProfileTab('personal');
              setShowProfileModal(true);
            }}
            className="flex items-center gap-2 p-1.5 sm:px-3 sm:py-1.5 rounded-xl border border-[#EDE8DF] bg-[#F9F7F2] hover:bg-white transition-colors"
            title="Account & Profile Settings"
            aria-label="Open account and profile settings"
          >
            <div className="size-8 rounded-lg bg-gradient-to-tr from-[#2D6A4F] to-[#40916C] text-white flex items-center justify-center font-bold text-xs shadow-xs">
              {initials}
            </div>
            <span className="text-xs font-bold text-slate-800 hidden sm:inline-block max-w-[90px] truncate">
              {customer?.name?.split(' ')[0] || 'Account'}
            </span>
            <span className="material-symbols-outlined text-[16px] text-slate-400 hidden sm:inline-block" aria-hidden="true">settings</span>
          </button>
        </div>
        </div>
      </header>

      {/* Page Body */}
      <main id="portal-main-content" className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8">
        {children}
      </main>

      {/* ── STICKY MOBILE BOTTOM NAVIGATION BAR ── */}
      <nav
        aria-label="Mobile account navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#EDE8DF] px-2 py-2 flex items-center justify-around shadow-lg no-print"
      >
        {NAV_TABS.map(item => {
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelectTab(item.key)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center py-1 px-3 rounded-xl transition-colors border-t-2 ${
                active ? 'text-[#C9732A] border-[#C9732A]' : 'text-slate-500 border-transparent hover:text-slate-800'
              }`}
            >
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                {item.icon}
              </span>
              <span className={`text-[10px] tracking-tight mt-0.5 ${active ? 'font-black' : 'font-medium'}`}>
                {item.mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>

      {/* ── FLOATING CONCIERGE CHAT BUTTON ── */}
      <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-30 no-print">
        <button
          type="button"
          onClick={() => { setShowSupportModal(true); fetchChat(); }}
          className="flex items-center gap-2 px-4 py-3 bg-gradient-to-r from-[#2D6A4F] to-[#40916C] text-white rounded-full shadow-xl hover:scale-105 active:scale-95 transition-transform text-xs font-bold"
          aria-label="Open Concierge Desk chat"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">support_agent</span>
          <span className="hidden sm:inline">Concierge Desk</span>
        </button>
      </div>

      {/* ── NATIVE DIALOGS ── */}

      {/* 1. Concierge Support Chat Modal */}
      <PortalDialog
        open={showSupportModal}
        onClose={() => setShowSupportModal(false)}
        hideHeader
        ariaLabel="Shrawello Concierge Chat"
        maxWidthClass="max-w-lg"
      >
        <div className="flex flex-col h-[540px] max-h-[85dvh]">
          <div className="p-4 border-b border-[#EDE8DF] bg-[#FDFBF7] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="size-9 rounded-full bg-[#2D6A4F] text-white flex items-center justify-center font-bold text-xs">
                SH
              </div>
              <div>
                <h1 className="font-bold text-sm text-slate-900">Shrawello Concierge</h1>
                <span className="text-[11px] text-emerald-700 font-semibold block">
                  AI + Live Travel Desk • Type "talk to human" anytime
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close concierge chat"
              onClick={() => setShowSupportModal(false)}
              className="text-slate-400 hover:text-slate-700 p-1.5 rounded-xl hover:bg-slate-100"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
            </button>
          </div>

          <div ref={chatScrollRef} className="flex-1 p-4 overflow-y-auto overscroll-contain space-y-3 bg-[#F9F7F2]/50">
            {loadingChat && chatMessages.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs">Loading conversation...</div>
            ) : chatMessages.length === 0 ? (
              <div className="text-center py-12 text-slate-500 text-xs max-w-xs mx-auto space-y-2">
                <span className="material-symbols-outlined text-[32px] text-[#2D6A4F]" aria-hidden="true">forum</span>
                <p>Say hello! Ask about your upcoming booking, package suggestions, visas, or request a human travel advisor.</p>
              </div>
            ) : (
              chatMessages.map(m => {
                const isMe = m.sender_type === 'customer';
                return (
                  <div key={m.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[82%] p-3 rounded-2xl text-xs leading-relaxed whitespace-pre-line ${
                        isMe
                          ? 'bg-[#2D6A4F] text-white rounded-br-sm'
                          : 'bg-white text-slate-800 border border-[#EDE8DF] rounded-bl-sm shadow-xs'
                      }`}
                    >
                      {isMe ? m.message : renderChatMessageContent(m.message)}
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1 px-1">
                      {m.created_at
                        ? new Date(m.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
                        : ''}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <form onSubmit={handleSendChatMessage} className="p-3 border-t border-[#EDE8DF] flex gap-2 bg-white shrink-0">
            <input
              type="text"
              autoFocus
              aria-label="Message Shrawello concierge"
              placeholder="Ask about trips, bookings, or type 'talk to human'..."
              value={chatInput}
              onChange={e => handleChatInputChange(e.target.value)}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing) return;
              }}
              className="flex-1 px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:border-[#2D6A4F]"
            />
            <button
              type="submit"
              disabled={chatSending || !chatInput.trim()}
              className="px-4 py-2.5 bg-[#2D6A4F] text-white rounded-xl text-xs font-bold hover:bg-[#1e4835] transition-colors disabled:opacity-50"
            >
              {chatSending ? 'Sending...' : 'Send'}
            </button>
          </form>
        </div>
      </PortalDialog>

      {/* 2. Account & Profile Settings Modal (Clean Internal Tabs — No Long Scroll Wall) */}
      <PortalDialog
        open={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        title="Account & Profile Settings"
        maxWidthClass="max-w-lg"
      >
        <div className="p-5 sm:p-6 space-y-5">
          {/* Modal Sub-Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#F4EFEA] border border-[#EDE8DF]">
            {[
              { key: 'personal', label: 'Personal Info', icon: 'person' },
              { key: 'preferences', label: 'Preferences', icon: 'tune' },
              { key: 'security', label: 'Security', icon: 'shield' },
            ].map(t => {
              const active = profileTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setProfileTab(t.key as 'personal' | 'preferences' | 'security')}
                  className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-bold transition-all ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span
                    className="material-symbols-outlined text-[16px]"
                    style={{ color: active ? '#C9732A' : undefined }}
                    aria-hidden="true"
                  >
                    {t.icon}
                  </span>
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>

          {profileTab === 'personal' && (
            <form onSubmit={handleProfileSubmit} className="space-y-4">
              <div>
                <label htmlFor="prof-email" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Registered Email
                </label>
                <input
                  id="prof-email"
                  type="email"
                  readOnly
                  value={customer?.email || ''}
                  className="w-full px-3.5 py-2.5 text-xs bg-slate-100 border border-[#EDE8DF] text-slate-500 rounded-xl cursor-not-allowed"
                />
              </div>

              <div>
                <label htmlFor="prof-name" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Full Name *
                </label>
                <input
                  id="prof-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  required
                  value={profileForm.name}
                  onChange={e => setProfileForm({ ...profileForm, name: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:bg-white focus:border-[#C9732A]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="prof-phone" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Phone
                  </label>
                  <input
                    id="prof-phone"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    value={profileForm.phone}
                    onChange={e => setProfileForm({ ...profileForm, phone: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:bg-white focus:border-[#C9732A]"
                  />
                </div>
                <div>
                  <label htmlFor="prof-whatsapp" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    WhatsApp
                  </label>
                  <input
                    id="prof-whatsapp"
                    name="whatsapp"
                    type="tel"
                    value={profileForm.whatsapp}
                    onChange={e => setProfileForm({ ...profileForm, whatsapp: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:bg-white focus:border-[#C9732A]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="prof-dob" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Date of Birth (Unlocks 15% Birthday Discount)
                </label>
                <BrandDatePicker
                  id="prof-dob"
                  labelText="Date of Birth"
                  max={todayIso}
                  value={profileForm.dob}
                  onChange={e => setProfileForm({ ...profileForm, dob: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none font-medium"
                />
              </div>

              <div>
                <label htmlFor="prof-address" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Residential Address
                </label>
                <textarea
                  id="prof-address"
                  name="address"
                  rows={2}
                  autoComplete="street-address"
                  placeholder="Street, City, PIN Code"
                  value={profileForm.address}
                  onChange={e => setProfileForm({ ...profileForm, address: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:bg-white focus:border-[#C9732A] resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={profileSaving}
                className="w-full py-2.5 bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold rounded-xl shadow-xs transition-colors disabled:opacity-50"
              >
                {profileSaving ? 'Saving...' : 'Save Personal Details'}
              </button>
            </form>
          )}

          {profileTab === 'preferences' && (
            <form onSubmit={handlePreferencesSubmit} className="space-y-4">
              <div>
                <label htmlFor="pref-dest" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Dream Destinations
                </label>
                <input
                  id="pref-dest"
                  type="text"
                  placeholder="e.g. Switzerland, Bali, Kerala Backwaters"
                  value={preferences.destinations}
                  onChange={e => setPreferences({ ...preferences, destinations: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:bg-white focus:border-[#C9732A]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="pref-diet" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Dietary</label>
                  <BrandSelect
                    id="pref-diet"
                    labelText="Dietary"
                    value={preferences.dietary}
                    onChange={e => setPreferences({ ...preferences, dietary: e.target.value })}
                    className="w-full px-3 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
                  >
                    <option value="None">No Preference</option>
                    <option value="Vegetarian">Vegetarian</option>
                    <option value="Jain">Jain Meals</option>
                    <option value="Vegan">Vegan</option>
                    <option value="Halal">Halal</option>
                  </BrandSelect>
                </div>
                <div>
                  <label htmlFor="pref-budget" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Style</label>
                  <BrandSelect
                    id="pref-budget"
                    labelText="Style"
                    value={preferences.budget}
                    onChange={e => setPreferences({ ...preferences, budget: e.target.value })}
                    className="w-full px-3 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
                  >
                    <option value="Standard">Value / Standard</option>
                    <option value="Premium">Premium Comfort</option>
                    <option value="Luxury">Ultra Luxury</option>
                  </BrandSelect>
                </div>
                <div>
                  <label htmlFor="pref-hotel" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Stay</label>
                  <BrandSelect
                    id="pref-hotel"
                    labelText="Stay"
                    value={preferences.hotelType}
                    onChange={e => setPreferences({ ...preferences, hotelType: e.target.value })}
                    className="w-full px-3 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
                  >
                    <option value="3 Star Standard">3 Star Standard</option>
                    <option value="4 Star Boutique">4 Star Boutique</option>
                    <option value="5 Star Luxury">5 Star Luxury</option>
                    <option value="Heritage / Villa">Heritage / Villa</option>
                  </BrandSelect>
                </div>
              </div>
              <button
                type="submit"
                disabled={prefSaving}
                className="w-full py-2.5 bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold rounded-xl shadow-xs transition-colors disabled:opacity-50"
              >
                {prefSaving ? 'Saving...' : 'Save Travel Preferences'}
              </button>
            </form>
          )}

          {profileTab === 'security' && (
            <div className="space-y-5">
              <form onSubmit={handleChangePassword} className="space-y-4">
                <div>
                  <label htmlFor="prof-old-pass" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Current Password
                  </label>
                  <input
                    id="prof-old-pass"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={passwordForm.oldPassword}
                    onChange={e => setPasswordForm({ ...passwordForm, oldPassword: e.target.value })}
                    className="w-full px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:bg-white focus:border-[#C9732A]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="prof-new-pass" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                      New Password (min 6 chars)
                    </label>
                    <input
                      id="prof-new-pass"
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      required
                      value={passwordForm.newPassword}
                      onChange={e => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:bg-white focus:border-[#C9732A]"
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-confirm-pass" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                      Confirm New Password
                    </label>
                    <input
                      id="prof-confirm-pass"
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      required
                      value={passwordForm.confirmPassword}
                      onChange={e => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:bg-white focus:border-[#C9732A]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={passSaving}
                  className="w-full py-2.5 bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold rounded-xl shadow-xs transition-colors disabled:opacity-50"
                >
                  {passSaving ? 'Updating...' : 'Update Password'}
                </button>
              </form>

              <div className="pt-4 border-t border-[#EDE8DF]">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">logout</span>
                  Sign Out of Account
                </button>
              </div>
            </div>
          )}
        </div>
      </PortalDialog>

      {/* 3. Custom Trip Quote Request Modal */}
      <PortalDialog
        open={Boolean(quoteModalState?.open)}
        onClose={() => onCloseQuoteModal?.()}
        title="Request Personalized Trip Quote"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleQuoteSubmit} className="p-6 space-y-4">
          <p className="text-xs text-slate-500">
            Share your preferred dates and group size. Our specialists will send a custom itinerary and pricing right to your portal.
          </p>
          <div>
            <label htmlFor="quote-dest" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
              Destination or Package *
            </label>
            <input
              id="quote-dest"
              type="text"
              required
              autoFocus
              placeholder="e.g. Bali Luxury Escape, Kashmir"
              value={quoteForm.destination}
              onChange={e => setQuoteForm({ ...quoteForm, destination: e.target.value })}
              className="w-full px-3.5 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:border-[#C9732A]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="quote-date" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                Preferred Date
              </label>
              <BrandDatePicker
                id="quote-date"
                labelText="Preferred Date"
                min={todayIso}
                value={quoteForm.date}
                onChange={e => setQuoteForm({ ...quoteForm, date: e.target.value })}
                className="w-full px-3 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
              />
            </div>
            <div>
              <label htmlFor="quote-pax" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                Travelers
              </label>
              <BrandSelect
                id="quote-pax"
                labelText="Travelers"
                value={quoteForm.travelers}
                onChange={e => setQuoteForm({ ...quoteForm, travelers: e.target.value })}
                className="w-full px-3 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
              >
                <option value="1 Adult">1 Adult</option>
                <option value="2 Adults">2 Adults</option>
                <option value="4 Adults">4 Adults</option>
                <option value="Family (2A + 2C)">Family (4 Pax)</option>
                <option value="Group (6+ Pax)">Group (6+ Pax)</option>
              </BrandSelect>
            </div>
          </div>

          <div>
            <label htmlFor="quote-budget" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
              Comfort Tier
            </label>
            <BrandSelect
              id="quote-budget"
              labelText="Comfort Tier"
              value={quoteForm.budget}
              onChange={e => setQuoteForm({ ...quoteForm, budget: e.target.value })}
              className="w-full px-3 py-2.5 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
            >
              <option value="Standard">Value / 3-Star Standard</option>
              <option value="Premium">Premium / 4-Star Boutique</option>
              <option value="Luxury">Ultra Luxury / 5-Star</option>
            </BrandSelect>
          </div>

          <div>
            <label htmlFor="quote-msg" className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
              Special Notes (Optional)
            </label>
            <textarea
              id="quote-msg"
              rows={2}
              placeholder="Departure city, honeymoon surprises, wheelchair access, etc."
              value={quoteForm.message}
              onChange={e => setQuoteForm({ ...quoteForm, message: e.target.value })}
              className="w-full px-3.5 py-2 text-xs bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl outline-none focus:border-[#C9732A]"
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => onCloseQuoteModal?.()}
              className="flex-1 py-2.5 border border-[#EDE8DF] text-xs font-bold text-slate-600 rounded-xl hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={quoteLoading}
              className="flex-1 py-2.5 bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold rounded-xl shadow-xs disabled:opacity-50"
            >
              {quoteLoading ? 'Submitting...' : 'Send Quote Request'}
            </button>
          </div>
        </form>
      </PortalDialog>

      {/* 4. Travel Tools & 24/7 Emergency SOS Modal */}
      <PortalDialog
        open={showToolsModal}
        onClose={() => setShowToolsModal(false)}
        title="Travel Tools & Emergency SOS"
        maxWidthClass="max-w-md"
      >
        <div className="p-6 space-y-6">
          {/* Quick Currency Converter */}
          <div className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] space-y-3">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-[#C9732A]" aria-hidden="true">currency_exchange</span>
              Quick Forex Estimator (INR)
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="tool-inr" className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Amount (₹ INR)
                </label>
                <input
                  id="tool-inr"
                  type="number"
                  min={0}
                  value={inrAmount}
                  onChange={e => setInrAmount(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#EDE8DF] rounded-xl outline-none focus:border-[#C9732A] font-bold"
                />
              </div>
              <div>
                <label htmlFor="tool-curr" className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Target Currency
                </label>
                <BrandSelect
                  id="tool-curr"
                  labelText="Target Currency"
                  value={targetCurrency}
                  onChange={e => setTargetCurrency(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#EDE8DF] rounded-xl font-bold"
                >
                  {Object.values(DESTINATION_RATES).map(c => (
                    <option key={c.currency} value={c.currency}>
                      {c.currency} — {c.label}
                    </option>
                  ))}
                </BrandSelect>
              </div>
            </div>
            <div className="p-3 bg-white rounded-xl border border-[#EDE8DF] flex items-center justify-between">
              <span className="text-xs text-slate-500">Estimated Value</span>
              <span className="text-base font-black text-[#2D6A4F]">
                {selectedCurrencyObj.symbol}{Number(convertedValue).toLocaleString('en-IN')} {selectedCurrencyObj.currency}
              </span>
            </div>
          </div>

          {/* 24/7 Emergency SOS */}
          <div className="p-4 rounded-2xl bg-red-50/70 border border-red-200 space-y-3">
            <div className="flex items-center gap-2 text-red-700">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">emergency</span>
              <h2 className="text-xs font-black uppercase tracking-wider">24/7 On-Trip Emergency Assistance</h2>
            </div>
            <p className="text-xs text-red-900/80 leading-relaxed">
              Stranded at an airport, missed a transfer, or need urgent medical or hotel assistance while traveling? Reach our duty manager immediately:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <a
                href="tel:+912249008800"
                className="py-2.5 px-3 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">call</span>
                Call Duty Desk
              </a>
              <button
                type="button"
                onClick={() => {
                  setShowToolsModal(false);
                  setShowSupportModal(true);
                  fetchChat();
                }}
                className="py-2.5 px-3 bg-white hover:bg-red-50 text-red-700 border border-red-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">support_agent</span>
                Urgent Live Chat
              </button>
            </div>
          </div>
        </div>
      </PortalDialog>

      {/* 5. Command Palette Modal (⌘K) */}
      <PortalDialog
        open={showCommandPalette}
        onClose={() => setShowCommandPalette(false)}
        hideHeader
        ariaLabel="Quick navigation search"
        maxWidthClass="max-w-lg"
      >
        <div>
          <div className="p-4 border-b border-[#EDE8DF] flex items-center gap-3">
            <span className="material-symbols-outlined text-[20px] text-slate-400" aria-hidden="true">search</span>
            <input
              type="search"
              autoFocus
              aria-label="Search portal sections and bookings"
              placeholder="Jump to My Trips, Vault, Wishlist, Co-Travelers, VIP Perks, or a Booking..."
              value={commandQuery}
              onChange={e => setCommandQuery(e.target.value)}
              className="flex-1 text-xs outline-none bg-transparent"
            />
            <button
              type="button"
              aria-label="Close quick search"
              onClick={() => setShowCommandPalette(false)}
              className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
            </button>
          </div>

          <div className="p-2 max-h-72 overflow-y-auto space-y-1">
            {[
              { title: 'My Trips & Bookings', action: () => onSelectTab('bookings'), icon: 'flight_takeoff' },
              { title: 'Secure Document Vault', action: () => onSelectTab('documents'), icon: 'folder_shared' },
              { title: 'Saved Wishlist Packages', action: () => onSelectTab('wishlist'), icon: 'favorite' },
              { title: 'Co-Travelers & Family Members', action: () => onSelectTab('travelers'), icon: 'group' },
              { title: 'VIP Club & Loyalty Rewards', action: () => onSelectTab('membership'), icon: 'workspace_premium' },
              { title: 'Open Concierge Chat', action: () => { setShowSupportModal(true); fetchChat(); }, icon: 'support_agent' },
              { title: 'Travel Tools & Emergency SOS', action: () => setShowToolsModal(true), icon: 'currency_exchange' },
              { title: 'Account & Profile Settings', action: () => setShowProfileModal(true), icon: 'settings' },
              ...bookings.map(b => ({
                title: `Booking #${b.id.slice(-6).toUpperCase()} — ${b.package_name || b.destination || 'Trip'}`,
                action: () => navigate(`/my-account/booking/${b.id}`),
                icon: 'confirmation_number',
              })),
            ]
              .filter(c => c.title.toLowerCase().includes(commandQuery.toLowerCase()))
              .map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    item.action();
                    setShowCommandPalette(false);
                    setCommandQuery('');
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-[#FDFBF7] text-left text-xs font-bold text-slate-700 transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px] text-[#C9732A]" aria-hidden="true">{item.icon}</span>
                  <span className="truncate">{item.title}</span>
                </button>
              ))}
          </div>
        </div>
      </PortalDialog>
    </div>
  );
};
