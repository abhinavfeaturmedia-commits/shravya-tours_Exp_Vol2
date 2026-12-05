import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useCustomerAuth, CUSTOMER_JWT_KEY } from '../../context/CustomerAuthContext';
import { useData } from '../../context/DataContext';
import { generatePackingChecklist, OPENROUTER_FREE_MODELS } from '../../src/lib/gemini';
import { formatPrice } from '../../utils/packageUtils';
import { extractFirstName } from '../../utils/nameUtils';
import { BrandSelect } from '../../components/ui/BrandSelect';
import { CustomerPortalShell } from '../../components/customer/CustomerPortalShell';
import { PortalDialog } from '../../components/customer/PortalDialog';
import {
  API_BASE,
  computeNetPaid,
  CoTraveler,
  CustomerBooking,
  CustomerEnquiry,
  CustomerRequestItem,
  CustomerTransaction,
  DashboardTabKey,
  DocVaultItem,
  ensureRazorpaySdkLoaded,
  LoyaltyPointsLog,
  NotificationItem,
  ReferralRecord,
} from '../../components/customer/customerPortalTypes';
import { MyTripsTab } from '../../components/customer/tabs/MyTripsTab';
import { VaultTab } from '../../components/customer/tabs/VaultTab';
import { WishlistRow, WishlistTab } from '../../components/customer/tabs/WishlistTab';
import { CoTravelersTab } from '../../components/customer/tabs/CoTravelersTab';
import { MembershipBillingCycle, VipPerksTab } from '../../components/customer/tabs/VipPerksTab';

const VALID_TABS: DashboardTabKey[] = ['bookings', 'documents', 'wishlist', 'travelers', 'membership'];

interface PackingItem {
  name: string;
  qty?: number;
  checked: boolean;
}

const getTimeGreeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

export const CustomerDashboard: React.FC = () => {
  const { customer, refreshCustomer } = useCustomerAuth();
  const { packages, masterLocations } = useData();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get('tab') as DashboardTabKey | null;
  const activeTab: DashboardTabKey =
    tabParam && VALID_TABS.includes(tabParam) ? tabParam : 'bookings';

  const handleSelectTab = (tab: DashboardTabKey) => {
    setSearchParams({ tab }, { replace: true });
  };

  // Portal primary datasets (all preloaded so header KPI counters & tabs are never stale/empty)
  const [bookings, setBookings] = useState<CustomerBooking[]>([]);
  const [selectedBookingId, setSelectedBookingId] = useState<string>('');
  const [activeBookingTxns, setActiveBookingTxns] = useState<CustomerTransaction[]>([]);
  const [activeItinerary, setActiveItinerary] = useState<any[]>([]);
  const [activeDriverLocation, setActiveDriverLocation] = useState<{
    activeAllocation?: any;
    allocations?: any[];
  } | null>(null);
  const [loadingBookingExtras, setLoadingBookingExtras] = useState(false);

  const [documents, setDocuments] = useState<DocVaultItem[]>([]);
  const [wishlistRows, setWishlistRows] = useState<WishlistRow[]>([]);
  const [coTravelers, setCoTravelers] = useState<CoTraveler[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [loyaltyPoints, setLoyaltyPoints] = useState<number>(0);
  const [loyaltyHistory, setLoyaltyHistory] = useState<LoyaltyPointsLog[]>([]);
  const [referralCode, setReferralCode] = useState<string>('');
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);

  const [myMembership, setMyMembership] = useState<any>(null);
  const [publicPlans, setPublicPlans] = useState<any[]>([]);
  const [razorpayLoading, setRazorpayLoading] = useState(false);

  const [customerEnquiries, setCustomerEnquiries] = useState<CustomerEnquiry[]>([]);
  const [customerRequests, setCustomerRequests] = useState<{
    cancellations: CustomerRequestItem[];
    reschedules: CustomerRequestItem[];
  }>({ cancellations: [], reschedules: [] });
  const [specialPromo, setSpecialPromo] = useState<{
    title: string;
    code: string;
    description: string;
  } | null>(null);

  // Shell external modal triggers
  const [externalOpenChat, setExternalOpenChat] = useState(false);
  const [quoteModalState, setQuoteModalState] = useState<{
    open: boolean;
    destination?: string;
    packageId?: string;
  }>({ open: false });

  // Pay Balance Modal state
  const [payModalState, setPayModalState] = useState<{
    open: boolean;
    booking: CustomerBooking | null;
    remainingBalance: number;
  }>({ open: false, booking: null, remainingBalance: 0 });
  const [payMode, setPayMode] = useState<'online' | 'manual'>('online');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('UPI / GPay / PhonePe');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payReceiptFile, setPayReceiptFile] = useState<File | null>(null);
  const [paySubmitting, setPaySubmitting] = useState(false);

  // AI Packing Checklist Modal state
  const [packingBooking, setPackingBooking] = useState<CustomerBooking | null>(null);
  const [packingItems, setPackingItems] = useState<PackingItem[]>([]);
  const [packingReasoning, setPackingReasoning] = useState('');
  const [packingModelUsed, setPackingModelUsed] = useState('');
  const [packingWeather, setPackingWeather] = useState('Mild / Mixed');
  const [packingActivity, setPackingActivity] = useState('Moderate Sightseeing');
  const [packingCategory, setPackingCategory] = useState('Holiday');
  const [packingModel, setPackingModel] = useState(OPENROUTER_FREE_MODELS[0]?.id || 'openrouter/free');
  const [newCustomItem, setNewCustomItem] = useState('');
  const [generatingChecklist, setGeneratingChecklist] = useState(false);

  const fetchJsonAuth = useCallback(async (path: string) => {
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return null;
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return res.json();
  }, []);

  const refreshBookings = useCallback(async () => {
    const data = await fetchJsonAuth('/api/customer/bookings');
    if (Array.isArray(data)) {
      setBookings(data);
      setSelectedBookingId(prev => {
        if (prev && data.some((b: CustomerBooking) => b.id === prev)) return prev;
        const firstActive = data.find(
          (b: CustomerBooking) => !['cancelled', 'completed'].includes((b.status || '').toLowerCase())
        );
        return (firstActive || data[0])?.id || '';
      });
    }
  }, [fetchJsonAuth]);

  const refreshDocuments = useCallback(async () => {
    const data = await fetchJsonAuth('/api/customer/documents');
    if (Array.isArray(data)) setDocuments(data);
  }, [fetchJsonAuth]);

  const refreshWishlist = useCallback(async () => {
    const data = await fetchJsonAuth('/api/customer/wishlist');
    if (Array.isArray(data)) setWishlistRows(data);
  }, [fetchJsonAuth]);

  const refreshCoTravelers = useCallback(async () => {
    const data = await fetchJsonAuth('/api/customer/co-travelers');
    if (Array.isArray(data)) setCoTravelers(data);
  }, [fetchJsonAuth]);

  const refreshNotifications = useCallback(async () => {
    const data = await fetchJsonAuth('/api/customer/notifications');
    if (Array.isArray(data)) setNotifications(data);
  }, [fetchJsonAuth]);

  const refreshLoyalty = useCallback(async () => {
    const data = await fetchJsonAuth('/api/customer/loyalty');
    if (data) {
      setLoyaltyPoints(Number(data.points || 0));
      setReferralCode(data.referral_code || '');
      setLoyaltyHistory(Array.isArray(data.history) ? data.history : Array.isArray(data.logs) ? data.logs : []);
      setReferrals(Array.isArray(data.referrals) ? data.referrals : []);
    }
  }, [fetchJsonAuth]);

  const refreshMembership = useCallback(async () => {
    const data = await fetchJsonAuth('/api/customer/membership');
    setMyMembership(data || null);
  }, [fetchJsonAuth]);

  const refreshEnquiries = useCallback(async () => {
    const data = await fetchJsonAuth('/api/customer/enquiries');
    if (Array.isArray(data)) setCustomerEnquiries(data);
  }, [fetchJsonAuth]);

  const refreshRequests = useCallback(async () => {
    const data = await fetchJsonAuth('/api/customer/requests');
    if (data) {
      setCustomerRequests({
        cancellations: Array.isArray(data.cancellations) ? data.cancellations : [],
        reschedules: Array.isArray(data.reschedules) ? data.reschedules : [],
      });
    }
  }, [fetchJsonAuth]);

  // Initial parallel preload of all portal datasets
  useEffect(() => {
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;

    Promise.allSettled([
      refreshBookings(),
      refreshDocuments(),
      refreshWishlist(),
      refreshCoTravelers(),
      refreshNotifications(),
      refreshLoyalty(),
      refreshMembership(),
      refreshEnquiries(),
      refreshRequests(),
      fetch(`${API_BASE}/api/public/membership-plans`)
        .then(r => (r.ok ? r.json() : []))
        .then(data => {
          if (Array.isArray(data)) setPublicPlans(data);
        }),
      fetchJsonAuth('/api/customer/special-offers').then(data => {
        if (data?.promo) setSpecialPromo(data.promo);
      }),
    ]);
  }, [
    refreshBookings,
    refreshDocuments,
    refreshWishlist,
    refreshCoTravelers,
    refreshNotifications,
    refreshLoyalty,
    refreshMembership,
    refreshEnquiries,
    refreshRequests,
    fetchJsonAuth,
  ]);

  // Load selected booking transactions, itinerary & live chauffeur allocation
  const loadBookingExtras = useCallback(
    async (bookingId: string) => {
      if (!bookingId) {
        setActiveBookingTxns([]);
        setActiveItinerary([]);
        setActiveDriverLocation(null);
        return;
      }
      setLoadingBookingExtras(true);
      try {
        const [txns, itin, driver] = await Promise.all([
          fetchJsonAuth(`/api/customer/bookings/${bookingId}/transactions`),
          fetchJsonAuth(`/api/customer/bookings/${bookingId}/itinerary`),
          fetchJsonAuth(`/api/customer/driver-location?bookingId=${encodeURIComponent(bookingId)}`),
        ]);
        setActiveBookingTxns(Array.isArray(txns) ? txns : []);
        setActiveItinerary(Array.isArray(itin) ? itin : []);
        setActiveDriverLocation(driver || null);
      } finally {
        setLoadingBookingExtras(false);
      }
    },
    [fetchJsonAuth]
  );

  useEffect(() => {
    loadBookingExtras(selectedBookingId);
  }, [selectedBookingId, loadBookingExtras]);

  // Wishlist helpers
  const wishlistPackageIds = wishlistRows.map(r => String(r.package_id || r.id || '')).filter(Boolean);

  const handleToggleWishlist = async (packageId: string) => {
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/api/customer/wishlist/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ packageId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not update wishlist');
      toast.success(data.added ? 'Saved to your Wishlist!' : 'Removed from your Wishlist.');
      await refreshWishlist();
    } catch (err: any) {
      toast.error(err.message || 'Wishlist update failed');
    }
  };

  const handleRemoveWishlist = async (packageId: string) => {
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE}/api/customer/wishlist/${encodeURIComponent(packageId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Could not remove package');
      }
      toast.success('Removed from your Wishlist.');
      await refreshWishlist();
    } catch (err: any) {
      toast.error(err.message || 'Remove failed');
    }
  };

  // Referral & Membership handlers
  const handleSendReferral = async (email: string): Promise<boolean> => {
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return false;
    try {
      const res = await fetch(`${API_BASE}/api/customer/referral`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to send invite');
      toast.success(data.message || 'Invitation email sent!');
      await refreshLoyalty();
      return true;
    } catch (err: any) {
      toast.error(err.message || 'Could not send referral');
      return false;
    }
  };

  const handleJoinMembershipRazorpay = async (
    plan: any,
    billingCycle: MembershipBillingCycle
  ) => {
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;
    setRazorpayLoading(true);
    try {
      const sdkOk = await ensureRazorpaySdkLoaded();
      if (!sdkOk) throw new Error('Razorpay payment gateway failed to load.');

      const orderRes = await fetch(`${API_BASE}/api/customer/membership/razorpay/create-order`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ planId: plan.id, billingCycle }),
      });
      const orderData = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok) throw new Error(orderData.error || 'Failed to initiate payment order');

      const rzp = new (window as any).Razorpay({
        key: orderData.key_id || import.meta.env.VITE_RAZORPAY_KEY_ID,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        name: 'Shrawello Travel Hub',
        description: `${plan.name} - ${billingCycle} Membership`,
        order_id: orderData.order_id,
        handler: async (response: any) => {
          try {
            const verifyRes = await fetch(
              `${API_BASE}/api/customer/membership/razorpay/verify-payment`,
              {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_signature: response.razorpay_signature,
                  planId: plan.id,
                  billingCycle,
                  amount: orderData.amount,
                }),
              }
            );
            const verifyData = await verifyRes.json().catch(() => ({}));
            if (!verifyRes.ok) throw new Error(verifyData.error || 'Payment verification failed');
            toast.success(`Welcome to ${plan.name}! Your VIP benefits are now active.`);
            await Promise.all([refreshMembership(), refreshNotifications()]);
          } catch (err: any) {
            toast.error(err.message || 'Verification failed');
          } finally {
            setRazorpayLoading(false);
          }
        },
        modal: {
          ondismiss: () => setRazorpayLoading(false),
        },
        prefill: {
          name: customer?.name || '',
          email: customer?.email || '',
          contact: customer?.phone || '',
        },
        theme: { color: '#C9732A' },
      });
      rzp.open();
    } catch (err: any) {
      toast.error(err.message || 'Membership checkout failed');
      setRazorpayLoading(false);
    }
  };

  const handleCancelMembership = async (membershipId: string) => {
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;
    try {
      const res = await fetch(
        `${API_BASE}/api/customer/membership?id=${encodeURIComponent(membershipId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update membership');
      toast.success(data.message || 'Membership updated.');
      await refreshMembership();
    } catch (err: any) {
      toast.error(err.message || 'Operation failed');
    }
  };

  // Pay Balance modal handlers
  const openPayModal = (booking: CustomerBooking, remainingBalance: number) => {
    setPayModalState({ open: true, booking, remainingBalance });
    setPayMode('online');
    setPayAmount(remainingBalance > 0 ? String(Math.round(remainingBalance)) : '');
    setPayMethod('UPI / GPay / PhonePe');
    setPayRef('');
    setPayNotes('');
    setPayReceiptFile(null);
  };

  const handleOnlineBookingPay = async () => {
    const booking = payModalState.booking;
    if (!booking) return;
    const rupeeAmount = Number(payAmount);
    if (!rupeeAmount || rupeeAmount < 1) {
      toast.error('Please enter a valid payment amount (minimum ₹1).');
      return;
    }

    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;
    setPaySubmitting(true);
    try {
      const sdkOk = await ensureRazorpaySdkLoaded();
      if (!sdkOk) throw new Error('Razorpay payment gateway failed to load.');

      const orderRes = await fetch(`${API_BASE}/api/customer/razorpay/create-order`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.round(rupeeAmount * 100),
          currency: 'INR',
          bookingId: booking.id,
        }),
      });
      const orderData = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok) throw new Error(orderData.error || 'Could not create order');

      const rzp = new (window as any).Razorpay({
        key: orderData.key_id || import.meta.env.VITE_RAZORPAY_KEY_ID,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        name: 'Shrawello Travel Hub',
        description: `Booking Payment - ${booking.package_name || booking.id}`,
        order_id: orderData.order_id,
        handler: async (response: any) => {
          try {
            const verifyRes = await fetch(`${API_BASE}/api/customer/razorpay/verify-payment`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_signature: response.razorpay_signature,
                bookingId: booking.id,
                amount: orderData.amount,
              }),
            });
            const verifyData = await verifyRes.json().catch(() => ({}));
            if (!verifyRes.ok) throw new Error(verifyData.error || 'Payment verification failed');
            toast.success('Payment verified! Thank you.');
            setPayModalState({ open: false, booking: null, remainingBalance: 0 });
            await Promise.all([
              refreshBookings(),
              refreshLoyalty(),
              refreshCustomer(),
              refreshNotifications(),
              loadBookingExtras(booking.id),
            ]);
          } catch (err: any) {
            toast.error(err.message || 'Verification failed');
          } finally {
            setPaySubmitting(false);
          }
        },
        modal: {
          ondismiss: () => setPaySubmitting(false),
        },
        prefill: {
          name: customer?.name || '',
          email: customer?.email || '',
          contact: customer?.phone || '',
        },
        theme: { color: '#C9732A' },
      });
      rzp.open();
    } catch (err: any) {
      toast.error(err.message || 'Online checkout failed');
      setPaySubmitting(false);
    }
  };

  const handleManualPaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const booking = payModalState.booking;
    if (!booking) return;
    if (!payAmount || Number(payAmount) <= 0 || !payRef.trim()) {
      toast.error('Please enter both amount and your UTR / Transaction Reference.');
      return;
    }
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;

    setPaySubmitting(true);
    try {
      const fd = new FormData();
      fd.append('amount', payAmount);
      fd.append('method', payMethod);
      fd.append('reference', payRef.trim());
      if (payNotes.trim()) fd.append('notes', payNotes.trim());
      if (payReceiptFile) fd.append('receipt', payReceiptFile);

      const res = await fetch(`${API_BASE}/api/customer/bookings/${booking.id}/pay`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not log payment proof');
      toast.success('Payment proof submitted for staff verification.');
      setPayModalState({ open: false, booking: null, remainingBalance: 0 });
      await loadBookingExtras(booking.id);
    } catch (err: any) {
      toast.error(err.message || 'Submission failed');
    } finally {
      setPaySubmitting(false);
    }
  };

  // AI Packing Checklist handlers
  const persistChecklistItems = async (bookingId: string, items: PackingItem[]) => {
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;
    try {
      await fetch(`${API_BASE}/api/customer/bookings/${bookingId}/packing-checklist`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ items }),
      });
    } catch {
      // silent background save
    }
  };

  const openPackingModal = async (booking: CustomerBooking) => {
    setPackingBooking(booking);
    setPackingItems([]);
    setPackingReasoning('');
    setPackingModelUsed('');
    const saved = await fetchJsonAuth(`/api/customer/bookings/${booking.id}/packing-checklist`);
    if (Array.isArray(saved?.items)) {
      setPackingItems(saved.items);
    }
  };

  const handleGenerateChecklist = async () => {
    if (!packingBooking) return;
    setGeneratingChecklist(true);
    try {
      const dest = packingBooking.destination || packingBooking.package_name || 'Holiday';
      const days = Number(packingBooking.package_days || packingBooking.duration_days || 5);
      const res = await generatePackingChecklist(
        dest,
        days,
        packingWeather,
        packingActivity,
        packingCategory,
        packingModel
      );
      const nextItems: PackingItem[] = Array.isArray(res?.items) ? res.items : [];
      setPackingItems(nextItems);
      setPackingReasoning(res?.reasoning || '');
      setPackingModelUsed(res?.modelUsed || '');
      if (nextItems.length > 0) {
        await persistChecklistItems(packingBooking.id, nextItems);
        toast.success(`Generated & saved ${nextItems.length} packing items!`);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate packing checklist');
    } finally {
      setGeneratingChecklist(false);
    }
  };

  const togglePackingItem = async (idx: number) => {
    if (!packingBooking) return;
    const next = packingItems.map((item, i) =>
      i === idx ? { ...item, checked: !item.checked } : item
    );
    setPackingItems(next);
    await persistChecklistItems(packingBooking.id, next);
  };

  const handleAddCustomPackingItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!packingBooking || !newCustomItem.trim()) return;
    const next: PackingItem[] = [
      ...packingItems,
      { name: newCustomItem.trim(), qty: 1, checked: false },
    ];
    setPackingItems(next);
    setNewCustomItem('');
    await persistChecklistItems(packingBooking.id, next);
  };

  const handleRemovePackingItem = async (idx: number) => {
    if (!packingBooking) return;
    const next = packingItems.filter((_, i) => i !== idx);
    setPackingItems(next);
    await persistChecklistItems(packingBooking.id, next);
  };

  // Compute total confirmed spend across non-cancelled bookings for Loyalty Tier progress
  const totalSpend = bookings
    .filter(b => (b.status || '').toLowerCase() !== 'cancelled')
    .reduce((sum, b) => {
      if (b.id === selectedBookingId && activeBookingTxns.length > 0) {
        return sum + Math.max(0, computeNetPaid(activeBookingTxns));
      }
      if ((b.payment_status || '').toLowerCase() === 'paid') {
        return sum + Number(b.total_price || 0);
      }
      return sum;
    }, 0);

  const firstName = extractFirstName(customer?.name, customer?.email, 'Traveler');
  const heroBadgeText =
    myMembership?.status === 'Active'
      ? `${myMembership.planName || myMembership.tier} VIP`
      : totalSpend >= 500_000
      ? 'GOLD ELITE'
      : totalSpend >= 150_000
      ? 'SILVER VIP'
      : 'BRONZE MEMBER';

  const isBookingsTab = activeTab === 'bookings';

  return (
    <CustomerPortalShell
      activeTab={activeTab}
      onSelectTab={handleSelectTab}
      myMembership={myMembership}
      bookings={bookings}
      notifications={notifications}
      onRefreshNotifications={refreshNotifications}
      onEnquiryCreated={refreshEnquiries}
      externalOpenChat={externalOpenChat}
      onExternalChatHandled={() => setExternalOpenChat(false)}
      quoteModalState={quoteModalState}
      onCloseQuoteModal={() => setQuoteModalState({ open: false })}
    >
      <div className="space-y-7">
        {/* Welcome Banner (Full luxury hero on My Trips, compact summary bar on other tabs) */}
        <section
          className={`relative rounded-3xl border border-[#EDE8DF] bg-gradient-to-r from-[#F9F4EB] via-[#FDFBF7] to-[#F3ECE0] overflow-hidden shadow-xs ${
            isBookingsTab ? 'px-6 sm:px-8 py-6 sm:py-7' : 'px-5 sm:px-7 py-4 sm:py-5'
          }`}
        >
          {isBookingsTab && (
            <span
              aria-hidden="true"
              className="pointer-events-none select-none absolute right-6 -bottom-3 font-display font-black text-5xl sm:text-7xl tracking-widest text-[#E9DFD0]/70"
            >
              SHRAWELLO
            </span>
          )}

          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F5E6D3] text-[#A85E1E] text-[10px] font-black uppercase tracking-wider">
                <span className="material-symbols-outlined text-[13px]" aria-hidden="true">stars</span>
                {heroBadgeText}
              </span>
              <h1
                className={`font-display font-bold text-slate-900 mt-2 ${
                  isBookingsTab ? 'text-2xl sm:text-3xl' : 'text-xl sm:text-2xl'
                }`}
              >
                {getTimeGreeting()}, {firstName}
              </h1>
              {isBookingsTab && (
                <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-xl">
                  Welcome to your private travel suite. Track bookings, manage family documents, and reach your concierge anytime.
                </p>
              )}
            </div>

            <div className="bg-white/90 backdrop-blur-sm border border-[#EDE8DF] rounded-2xl p-3 sm:px-5 sm:py-3.5 grid grid-cols-3 gap-4 sm:gap-6 shrink-0 shadow-xs">
              <button
                type="button"
                onClick={() => handleSelectTab('membership')}
                className="text-left group"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Loyalty
                </span>
                <span className="font-display font-bold text-sm sm:text-base text-slate-900 group-hover:text-[#C9732A] transition-colors">
                  {loyaltyPoints.toLocaleString('en-IN')} Pts
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectTab('documents')}
                className="text-left group border-l border-[#EDE8DF] pl-4"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Vault
                </span>
                <span className="font-display font-bold text-sm sm:text-base text-slate-900 group-hover:text-[#C9732A] transition-colors">
                  {documents.length} Docs
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectTab('wishlist')}
                className="text-left group border-l border-[#EDE8DF] pl-4"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  Wishlist
                </span>
                <span className="font-display font-bold text-sm sm:text-base text-slate-900 group-hover:text-[#C9732A] transition-colors">
                  {wishlistRows.length} Trips
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Active Tab Workspace */}
        <div role="tabpanel" aria-label={`${activeTab} workspace`}>
          {activeTab === 'bookings' && (
            <MyTripsTab
              bookings={bookings}
              selectedBookingId={selectedBookingId}
              onSelectBookingId={setSelectedBookingId}
              activeBookingTxns={activeBookingTxns}
              activeItinerary={activeItinerary}
              activeDriverLocation={activeDriverLocation}
              loadingBookingExtras={loadingBookingExtras}
              customerEnquiries={customerEnquiries}
              customerRequests={customerRequests}
              specialPromo={specialPromo}
              packages={packages}
              masterLocations={masterLocations}
              wishlistPackageIds={wishlistPackageIds}
              onToggleWishlist={handleToggleWishlist}
              onOpenPayModal={openPayModal}
              onOpenPackingModal={openPackingModal}
              onOpenQuoteModal={(dest, pkgId) =>
                setQuoteModalState({ open: true, destination: dest, packageId: pkgId })
              }
              onOpenChatModal={() => setExternalOpenChat(true)}
              onReviewSubmitted={refreshBookings}
            />
          )}

          {activeTab === 'documents' && (
            <VaultTab
              documents={documents}
              coTravelers={coTravelers}
              onRefreshDocuments={refreshDocuments}
              onNavigateToTravelers={() => handleSelectTab('travelers')}
            />
          )}

          {activeTab === 'wishlist' && (
            <WishlistTab
              wishlistRows={wishlistRows}
              packages={packages}
              onRemoveWishlist={handleRemoveWishlist}
              onOpenQuoteModal={(dest, pkgId) =>
                setQuoteModalState({ open: true, destination: dest, packageId: pkgId })
              }
            />
          )}

          {activeTab === 'travelers' && (
            <CoTravelersTab
              coTravelers={coTravelers}
              onRefreshCoTravelers={refreshCoTravelers}
            />
          )}

          {activeTab === 'membership' && (
            <VipPerksTab
              customerId={customer?.id}
              customerName={customer?.name || 'Traveler'}
              loyaltyPoints={loyaltyPoints}
              loyaltyHistory={loyaltyHistory}
              referralCode={referralCode}
              referrals={referrals}
              totalSpend={totalSpend}
              myMembership={myMembership}
              publicPlans={publicPlans}
              razorpayLoading={razorpayLoading}
              onJoinMembershipRazorpay={handleJoinMembershipRazorpay}
              onCancelMembership={handleCancelMembership}
              onSendReferral={handleSendReferral}
            />
          )}
        </div>
      </div>

      {/* ── MODAL: AI PACKING CHECKLIST ── */}
      <PortalDialog
        open={Boolean(packingBooking)}
        onClose={() => !generatingChecklist && setPackingBooking(null)}
        title={`Smart Packing List${packingBooking?.destination ? ` • ${packingBooking.destination}` : ''}`}
        maxWidthClass="max-w-2xl"
      >
        <div className="p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF]">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Expected Weather
              </label>
              <BrandSelect
                value={packingWeather}
                onChange={e => setPackingWeather(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EDE8DF] rounded-xl font-medium"
                options={[
                  { value: 'Mild / Mixed', label: 'Mild / Mixed' },
                  { value: 'Hot & Tropical', label: 'Hot & Tropical' },
                  { value: 'Cold & Snowy', label: 'Cold & Snowy' },
                  { value: 'Monsoon / Rainy', label: 'Monsoon / Rainy' },
                ]}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Activity Pace
              </label>
              <BrandSelect
                value={packingActivity}
                onChange={e => setPackingActivity(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EDE8DF] rounded-xl font-medium"
                options={[
                  { value: 'Relaxed Resort', label: 'Relaxed Resort & Spa' },
                  { value: 'Moderate Sightseeing', label: 'Moderate Sightseeing' },
                  { value: 'Adventure & Trekking', label: 'Adventure & Trekking' },
                  { value: 'Luxury / Fine Dining', label: 'Luxury & Fine Dining' },
                ]}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Trip Category
              </label>
              <BrandSelect
                value={packingCategory}
                onChange={e => setPackingCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EDE8DF] rounded-xl font-medium"
                options={[
                  { value: 'Holiday', label: 'Holiday / Leisure' },
                  { value: 'Family', label: 'Family Vacation' },
                  { value: 'Honeymoon', label: 'Honeymoon' },
                  { value: 'Pilgrimage', label: 'Pilgrimage / Temple Tour' },
                ]}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                AI Engine
              </label>
              <BrandSelect
                value={packingModel}
                onChange={e => setPackingModel(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#EDE8DF] rounded-xl font-medium"
                options={OPENROUTER_FREE_MODELS.map(m => ({ value: m.id, label: m.name }))}
              />
            </div>

            <div className="sm:col-span-2 flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={generatingChecklist}
                onClick={handleGenerateChecklist}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold shadow-xs disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">auto_awesome</span>
                {generatingChecklist
                  ? 'Building Custom List...'
                  : packingItems.length > 0
                  ? 'Regenerate AI List'
                  : 'Generate Smart List'}
              </button>
            </div>
          </div>

          {packingReasoning && (
            <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 text-xs text-slate-700">
              <span className="font-bold text-[#A85E1E]">Assistant Note:</span> {packingReasoning}
              {packingModelUsed && (
                <span className="block text-[10px] text-slate-400 mt-1">Model: {packingModelUsed}</span>
              )}
            </div>
          )}

          {/* Add Custom Item */}
          <form onSubmit={handleAddCustomPackingItem} className="flex gap-2">
            <input
              type="text"
              value={newCustomItem}
              onChange={e => setNewCustomItem(e.target.value)}
              placeholder="Add custom item (e.g. Universal power adapter)..."
              className="flex-1 bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#C9732A]"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#FDF3E7] hover:bg-[#F5E6D3] border border-[#F2DFC6] text-[#A85E1E] text-xs font-bold transition-colors"
            >
              Add Item
            </button>
          </form>

          {/* Checklist Items */}
          {packingItems.length > 0 ? (
            <div className="divide-y divide-[#F4EFE7] border border-[#EDE8DF] rounded-2xl overflow-hidden">
              {packingItems.map((item, idx) => (
                <div
                  key={`${item.name}-${idx}`}
                  className="px-4 py-2.5 bg-white hover:bg-[#FDFBF7] flex items-center justify-between gap-3"
                >
                  <label className="flex items-center gap-3 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(item.checked)}
                      onChange={() => togglePackingItem(idx)}
                      className="w-4 h-4 accent-[#C9732A] rounded"
                    />
                    <span
                      className={`text-xs font-semibold ${
                        item.checked ? 'line-through text-slate-400' : 'text-slate-800'
                      }`}
                    >
                      {item.name}
                      {item.qty && item.qty > 1 ? ` × ${item.qty}` : ''}
                    </span>
                  </label>
                  <button
                    type="button"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => handleRemovePackingItem(idx)}
                    className="p-1 text-slate-300 hover:text-rose-500"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">close</span>
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 text-center py-6">
              Click <strong>Generate Smart List</strong> above or add your own custom items!
            </p>
          )}
        </div>
      </PortalDialog>

      {/* ── MODAL: PAY BOOKING BALANCE (ONLINE RAZORPAY + BANK UTR) ── */}
      <PortalDialog
        open={payModalState.open}
        onClose={() => !paySubmitting && setPayModalState({ open: false, booking: null, remainingBalance: 0 })}
        title={`Pay Balance • ${payModalState.booking?.package_name || ''}`}
        maxWidthClass="max-w-md"
      >
        <div className="p-5 sm:p-6 space-y-5">
          <div className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Outstanding Balance</span>
            <span className="text-lg font-black text-[#C9732A]">
              {formatPrice(payModalState.remainingBalance)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#F4EFE7] border border-[#EDE8DF]">
            <button
              type="button"
              onClick={() => setPayMode('online')}
              className={`py-2 rounded-xl text-xs font-bold transition-all ${
                payMode === 'online' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Instant Pay (UPI / Card)
            </button>
            <button
              type="button"
              onClick={() => setPayMode('manual')}
              className={`py-2 rounded-xl text-xs font-bold transition-all ${
                payMode === 'manual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Upload Bank UTR
            </button>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Amount to Pay (₹) *
            </label>
            <input
              type="number"
              min={1}
              required
              value={payAmount}
              onChange={e => setPayAmount(e.target.value)}
              className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-4 py-2.5 text-sm font-bold text-slate-900 focus:outline-none focus:border-[#C9732A]"
            />
          </div>

          {payMode === 'online' ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-500 leading-relaxed">
                Pay securely via UPI, Credit/Debit Cards, or Netbanking through Razorpay. Receipts and loyalty points update immediately after verification.
              </p>
              <button
                type="button"
                disabled={paySubmitting}
                onClick={handleOnlineBookingPay}
                className="w-full py-3 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs sm:text-sm font-bold shadow-sm disabled:opacity-50"
              >
                {paySubmitting ? 'Opening Checkout...' : `Pay ${formatPrice(Number(payAmount || 0))} Online`}
              </button>
            </div>
          ) : (
            <form onSubmit={handleManualPaySubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Transfer Method
                </label>
                <BrandSelect
                  value={payMethod}
                  onChange={e => setPayMethod(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
                  options={[
                    { value: 'UPI / GPay / PhonePe', label: 'UPI (GPay / PhonePe / Paytm)' },
                    { value: 'Bank NEFT / RTGS', label: 'Bank NEFT / RTGS / IMPS' },
                    { value: 'Credit / Debit Card', label: 'Card Swipe / POS' },
                    { value: 'Cash Deposit', label: 'Cash Deposit' },
                  ]}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  UTR / Transaction Reference *
                </label>
                <input
                  type="text"
                  required
                  value={payRef}
                  onChange={e => setPayRef(e.target.value)}
                  placeholder="e.g. 429812345678"
                  className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#C9732A]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Payment Notes (Optional)
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={e => setPayNotes(e.target.value)}
                  placeholder="e.g. Second installment for flights"
                  className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#C9732A]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Screenshot / PDF Receipt (Optional)
                </label>
                <input
                  type="file"
                  accept="image/*,.pdf,application/pdf"
                  onChange={e => setPayReceiptFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#EDE8DF] file:bg-[#FDFBF7] file:text-xs file:font-bold"
                />
              </div>

              <button
                type="submit"
                disabled={paySubmitting}
                className="w-full py-3 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs sm:text-sm font-bold shadow-sm transition-colors disabled:opacity-50"
              >
                {paySubmitting ? 'Submitting...' : 'Submit UTR Proof'}
              </button>
            </form>
          )}
        </div>
      </PortalDialog>
    </CustomerPortalShell>
  );
};
