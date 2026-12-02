import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { CUSTOMER_JWT_KEY, useCustomerAuth } from '../../context/CustomerAuthContext';
import { CustomerPortalShell } from '../../components/customer/CustomerPortalShell';
import { PortalDialog } from '../../components/customer/PortalDialog';
import {
  API_BASE,
  computeNetPaid,
  CoTraveler,
  CustomerRequestItem,
  CustomerTransaction,
  ensureRazorpaySdkLoaded,
  openAuthenticatedPrintView,
} from '../../components/customer/customerPortalTypes';
import { BrandDatePicker } from '../../components/ui/BrandDatePicker';
import { BrandSelect } from '../../components/ui/BrandSelect';
import { formatPrice } from '../../utils/packageUtils';

declare const L: any;

interface MapMarker {
  latitude: number;
  longitude: number;
  label: string;
  marker_type?: string;
  description?: string;
}

const LeafletMap: React.FC<{
  center: [number, number];
  zoom: number;
  markers: MapMarker[];
  route?: [number, number][];
}> = ({ center, zoom, markers, route }) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const markersGroupRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);

  useEffect(() => {
    if (!mapContainerRef.current || typeof L === 'undefined') return;

    if (!mapInstanceRef.current) {
      mapInstanceRef.current = L.map(mapContainerRef.current).setView(center, zoom);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(mapInstanceRef.current);
      markersGroupRef.current = L.featureGroup().addTo(mapInstanceRef.current);
    } else {
      mapInstanceRef.current.setView(center, zoom);
    }

    const map = mapInstanceRef.current;
    const markersGroup = markersGroupRef.current;
    markersGroup.clearLayers();
    if (polylineRef.current) {
      map.removeLayer(polylineRef.current);
      polylineRef.current = null;
    }

    markers.forEach(m => {
      if (m.latitude === undefined || m.longitude === undefined) return;
      const type = (m.marker_type || '').toLowerCase();
      const emoji =
        type === 'driver'
          ? '🚘'
          : type === 'hotel'
          ? '🏨'
          : type === 'airport'
          ? '✈️'
          : type === 'food'
          ? '🍽️'
          : '📍';

      const customIcon = L.divIcon({
        html: `<div style="font-size:22px;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.35));">${emoji}</div>`,
        className: 'custom-div-icon',
        iconSize: [28, 28],
        iconAnchor: [14, 28],
      });

      const popupContainer = document.createElement('div');
      const strongEl = document.createElement('strong');
      strongEl.textContent = m.label || 'Stop';
      popupContainer.appendChild(strongEl);
      if (m.description) {
        popupContainer.appendChild(document.createElement('br'));
        const spanEl = document.createElement('span');
        spanEl.style.fontSize = '11px';
        spanEl.style.color = '#64748b';
        spanEl.textContent = m.description;
        popupContainer.appendChild(spanEl);
      }

      const marker = L.marker([Number(m.latitude), Number(m.longitude)], { icon: customIcon }).bindPopup(
        popupContainer
      );
      markersGroup.addLayer(marker);
    });

    if (route && route.length > 0) {
      polylineRef.current = L.polyline(route, { color: '#C9732A', weight: 4, opacity: 0.85 }).addTo(map);
    }

    if (markers.length > 0) {
      try {
        const bounds = markersGroup.getBounds();
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [40, 40] });
        }
      } catch {
        // ignore invalid bounds
      }
    }
  }, [center, zoom, markers, route]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  if (typeof L === 'undefined') {
    return (
      <div className="w-full h-64 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] flex items-center justify-center text-xs text-slate-400">
        Interactive map library unavailable offline.
      </div>
    );
  }

  return <div ref={mapContainerRef} className="w-full h-64 sm:h-72 rounded-2xl border border-[#EDE8DF] z-0" />;
};

interface SupplierBooking {
  id?: string;
  service_type: string;
  supplier_name: string;
  start_date?: string;
  end_date?: string;
  notes?: string;
  driver_name?: string;
  driver_phone?: string;
  vehicle_number?: string;
  booking_status?: string;
}

const parseJsonList = <T = any>(raw: unknown): T[] => {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};

const getStatusBadgeClasses = (status?: string) => {
  const s = (status || '').toLowerCase();
  if (s === 'confirmed' || s === 'approved' || s === 'completed' || s === 'verified') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (s === 'cancelled' || s === 'rejected') {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  return 'bg-amber-50 text-amber-800 border-amber-200';
};

export const BookingDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { customer, refreshCustomer } = useCustomerAuth();

  const [booking, setBooking] = useState<any>(null);
  const [suppliers, setSuppliers] = useState<SupplierBooking[]>([]);
  const [transactions, setTransactions] = useState<CustomerTransaction[]>([]);
  const [requests, setRequests] = useState<{
    cancellations: CustomerRequestItem[];
    reschedules: CustomerRequestItem[];
  }>({ cancellations: [], reschedules: [] });
  const [myMembership, setMyMembership] = useState<any>(null);
  const [coTravelers, setCoTravelers] = useState<CoTraveler[]>([]);
  const [loyaltyPoints, setLoyaltyPoints] = useState<number>(0);

  const [itinerary, setItinerary] = useState<any[]>([]);
  const [selectedItineraryDay, setSelectedItineraryDay] = useState<number>(1);
  const [visaStatus, setVisaStatus] = useState<any>(null);
  const [visaUploadLoading, setVisaUploadLoading] = useState<string | null>(null);

  const [driverAllocations, setDriverAllocations] = useState<any[]>([]);
  const [driverAllocation, setDriverAllocation] = useState<any>(null);
  const [purchasedAddons, setPurchasedAddons] = useState<any[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Coupons & Loyalty redemption
  const [couponInput, setCouponInput] = useState('');
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [pointsInput, setPointsInput] = useState('');
  const [redeemingPoints, setRedeemingPoints] = useState(false);
  const [purchasingAddonId, setPurchasingAddonId] = useState<string | null>(null);

  // Payment modals
  const [showPayModal, setShowPayModal] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('UPI / GPay / PhonePe');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payFile, setPayFile] = useState<File | null>(null);
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState('');
  const [onlinePayLoading, setOnlinePayLoading] = useState(false);

  // Cancellation / Reschedule / Tracking modals
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  const [showRescheduleModal, setShowRescheduleModal] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [rescheduleSubmitting, setRescheduleSubmitting] = useState(false);

  const [showDriverTrackingModal, setShowDriverTrackingModal] = useState(false);
  const [printingDoc, setPrintingDoc] = useState<string | null>(null);

  // Post-Trip Review state
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);

  const fetchAllData = useCallback(async () => {
    if (!id) return;
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) {
      setError('Authentication token missing. Please log in again.');
      setLoading(false);
      return;
    }

    const headers = { Authorization: `Bearer ${token}` };

    try {
      const res = await fetch(`${API_BASE}/api/customer/bookings/${id}`, { headers });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Booking not found');
      }
      const data = await res.json();
      setBooking(data.booking);
      setSuppliers(Array.isArray(data.suppliers) ? data.suppliers : []);
      setRequests({
        cancellations: Array.isArray(data.requests?.cancellations) ? data.requests.cancellations : [],
        reschedules: Array.isArray(data.requests?.reschedules) ? data.requests.reschedules : [],
      });

      const [txRes, itinRes, visaRes, driverRes, addonsRes, loyaltyRes, membershipRes, cotravRes] =
        await Promise.all([
          fetch(`${API_BASE}/api/customer/bookings/${id}/transactions`, { headers }),
          fetch(`${API_BASE}/api/customer/bookings/${id}/itinerary`, { headers }),
          fetch(`${API_BASE}/api/customer/visa-status?bookingId=${encodeURIComponent(id)}`, { headers }),
          fetch(`${API_BASE}/api/customer/driver-location?bookingId=${encodeURIComponent(id)}`, { headers }),
          fetch(`${API_BASE}/api/customer/bookings/${id}/purchased-addons`, { headers }),
          fetch(`${API_BASE}/api/customer/loyalty`, { headers }),
          fetch(`${API_BASE}/api/customer/membership`, { headers }),
          fetch(`${API_BASE}/api/customer/co-travelers`, { headers }),
        ]);

      if (txRes.ok) {
        const txData = await txRes.json();
        setTransactions(Array.isArray(txData) ? txData : []);
      }

      if (itinRes.ok) {
        const itinData = await itinRes.json();
        const normalizedItin = Array.isArray(itinData) ? itinData : [];
        setItinerary(normalizedItin);
        if (normalizedItin.length > 0) {
          setSelectedItineraryDay(Number(normalizedItin[0].day_number || normalizedItin[0].day || 1));
        }
      }

      if (visaRes.ok) setVisaStatus(await visaRes.json());
      if (driverRes.ok) {
        const driverData = await driverRes.json();
        setDriverAllocations(Array.isArray(driverData.allocations) ? driverData.allocations : []);
        setDriverAllocation(driverData.activeAllocation || null);
      }
      if (addonsRes.ok) {
        const aData = await addonsRes.json();
        setPurchasedAddons(Array.isArray(aData) ? aData : []);
      }
      if (loyaltyRes.ok) {
        const lData = await loyaltyRes.json();
        setLoyaltyPoints(Number(lData.points || 0));
      }
      if (membershipRes.ok) setMyMembership(await membershipRes.json());
      if (cotravRes.ok) {
        const cData = await cotravRes.json();
        setCoTravelers(Array.isArray(cData) ? cData : []);
      }
    } catch (err: any) {
      setError(err.message || 'Could not load booking details');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // Live driver GPS poll (stable primitive dependencies)
  const driverAllocId = driverAllocation?.id;
  const driverLiveEnabled = Number(driverAllocation?.live_tracking_enabled) === 1;

  useEffect(() => {
    if (!id || !driverAllocId || !driverLiveEnabled) return;
    const interval = setInterval(async () => {
      try {
        const token = localStorage.getItem(CUSTOMER_JWT_KEY);
        if (!token) return;
        const res = await fetch(`${API_BASE}/api/customer/driver-location?bookingId=${encodeURIComponent(id)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.allocations)) setDriverAllocations(data.allocations);
          if (data.activeAllocation) {
            setDriverAllocation((prev: any) =>
              prev
                ? data.allocations?.find((a: any) => a.id === prev.id) || data.activeAllocation
                : data.activeAllocation
            );
          }
        }
      } catch {
        // silent poll failure
      }
    }, 15_000);
    return () => clearInterval(interval);
  }, [driverAllocId, driverLiveEnabled, id]);

  const netPaid = computeNetPaid(transactions);
  const totalAmount = Number(booking?.total_price || 0);
  const balanceDue = Math.max(0, totalAmount - netPaid);
  const paidPercent = totalAmount > 0 ? Math.min(100, Math.round((netPaid / totalAmount) * 100)) : 0;

  const handleOpenPrintView = async (docKey: string, endpointPath: string) => {
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;
    setPrintingDoc(docKey);
    try {
      await openAuthenticatedPrintView(endpointPath, token);
    } catch (err: any) {
      toast.error(err.message || 'Unable to generate printable document');
    } finally {
      setPrintingDoc(null);
    }
  };

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponInput.trim() || !id) return;
    setApplyingCoupon(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/bookings/${id}/apply-coupon`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ couponCode: couponInput.trim().toUpperCase() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Invalid coupon code');
      toast.success(data.message || 'Coupon applied!');
      setCouponInput('');
      await fetchAllData();
    } catch (err: any) {
      toast.error(err.message || 'Could not apply coupon');
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handleRedeemPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    const pts = Math.floor(Number(pointsInput));
    if (!id || !pts || pts <= 0) {
      toast.error('Enter the number of points you want to redeem.');
      return;
    }
    setRedeemingPoints(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/bookings/${id}/redeem-points`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ points: pts }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Points redemption failed');
      toast.success(data.message || `Redeemed ${pts} points!`);
      setPointsInput('');
      await Promise.all([fetchAllData(), refreshCustomer()]);
    } catch (err: any) {
      toast.error(err.message || 'Redemption failed');
    } finally {
      setRedeemingPoints(false);
    }
  };

  const handlePurchaseAddon = async (addon: { id: string; label: string; price: number }) => {
    if (!id) return;
    setPurchasingAddonId(addon.id);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/bookings/${id}/addons`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          addonId: addon.id,
          label: addon.label,
          price: Number(addon.price),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not add experience');
      toast.success(`${addon.label} added to your booking!`);
      await fetchAllData();
    } catch (err: any) {
      toast.error(err.message || 'Could not add add-on');
    } finally {
      setPurchasingAddonId(null);
    }
  };

  const handlePayOnline = async () => {
    if (!id || balanceDue <= 0) return;
    const token = localStorage.getItem(CUSTOMER_JWT_KEY);
    if (!token) return;
    setOnlinePayLoading(true);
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
          amount: Math.round(balanceDue * 100),
          currency: 'INR',
          bookingId: id,
        }),
      });
      const orderData = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok) throw new Error(orderData.error || 'Could not start online checkout');

      const rzp = new (window as any).Razorpay({
        key: orderData.key_id || import.meta.env.VITE_RAZORPAY_KEY_ID,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        name: 'Shrawello Travel Hub',
        description: `Balance Payment - ${booking?.package_name || id}`,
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
                bookingId: id,
                amount: orderData.amount,
              }),
            });
            const verifyData = await verifyRes.json().catch(() => ({}));
            if (!verifyRes.ok) throw new Error(verifyData.error || 'Verification failed');
            toast.success('Online payment verified & recorded!');
            await Promise.all([fetchAllData(), refreshCustomer()]);
          } catch (err: any) {
            toast.error(err.message || 'Verification failed');
          } finally {
            setOnlinePayLoading(false);
          }
        },
        modal: { ondismiss: () => setOnlinePayLoading(false) },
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
      setOnlinePayLoading(false);
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setPayError('');
    if (!payAmount || Number(payAmount) <= 0 || !payRef.trim()) {
      setPayError('Amount and Reference / UTR are required.');
      return;
    }

    setPaySubmitting(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const fd = new FormData();
      fd.append('amount', payAmount);
      fd.append('method', payMethod);
      fd.append('reference', payRef.trim());
      if (payNotes.trim()) fd.append('notes', payNotes.trim());
      if (payFile) fd.append('receipt', payFile);

      const res = await fetch(`${API_BASE}/api/customer/bookings/${id}/pay`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Submission failed');
      toast.success('Payment proof uploaded for staff verification!');
      setShowPayModal(false);
      setPayRef('');
      setPayNotes('');
      setPayFile(null);
      await fetchAllData();
    } catch (err: any) {
      setPayError(err.message || 'Could not log payment');
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !cancelReason.trim()) return;
    setCancelSubmitting(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/bookings/${id}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to submit cancellation request');
      toast.success('Cancellation request sent to our operations desk.');
      setShowCancelModal(false);
      setCancelReason('');
      await fetchAllData();
    } catch (err: any) {
      toast.error(err.message || 'Cancellation request failed');
    } finally {
      setCancelSubmitting(false);
    }
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !rescheduleDate || !rescheduleReason.trim()) {
      toast.error('Please select a preferred new date and enter a brief reason.');
      return;
    }
    setRescheduleSubmitting(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/bookings/${id}/reschedule`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          requestedDate: rescheduleDate,
          reason: rescheduleReason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to submit reschedule request');
      toast.success('Reschedule request sent to our operations desk.');
      setShowRescheduleModal(false);
      setRescheduleDate('');
      setRescheduleReason('');
      await fetchAllData();
    } catch (err: any) {
      toast.error(err.message || 'Reschedule request failed');
    } finally {
      setRescheduleSubmitting(false);
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setReviewSubmitting(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/reviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookingId: id,
          rating: reviewRating,
          reviewText: reviewText.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not submit review');
      setReviewSubmitted(true);
      toast.success('Thank you for reviewing your journey!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to save review');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const timelineSteps = [
    { key: 'booked', label: 'Booked', icon: 'check_circle' },
    { key: 'confirmed', label: 'Confirmed', icon: 'verified' },
    { key: 'vouchers', label: 'Vouchers Ready', icon: 'description' },
    { key: 'completed', label: 'Completed', icon: 'celebration' },
  ];

  const getActiveStepIndex = () => {
    const s = (booking?.status || '').toLowerCase();
    if (s === 'completed') return 3;
    if (suppliers.length > 0) return 2;
    if (s === 'confirmed') return 1;
    return 0;
  };

  const packageInclusions = parseJsonList<string>(booking?.package_included);
  const packageExclusions = parseJsonList<string>(booking?.package_not_included);
  const packageAddons = parseJsonList<{ id: string; label: string; price: number }>(booking?.package_addons);

  const combinedRequests = [
    ...requests.cancellations.map(r => ({ ...r, kind: 'Cancellation' as const })),
    ...requests.reschedules.map(r => ({ ...r, kind: 'Reschedule' as const })),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const currentItinDay =
    itinerary.find(it => Number(it.day_number || it.day) === selectedItineraryDay) || itinerary[0] || null;

  const isCompletedBooking = (booking?.status || '').toLowerCase() === 'completed';
  const isCancelledBooking = (booking?.status || '').toLowerCase() === 'cancelled';
  const maxRedeemablePts = Math.min(loyaltyPoints, Math.floor(balanceDue / 10));

  return (
    <CustomerPortalShell
      activeTab="bookings"
      onSelectTab={tab => navigate(`/my-account?tab=${tab}`)}
      myMembership={myMembership}
      bookings={booking ? [booking] : []}
    >
      {loading ? (
        <div className="bg-white rounded-3xl border border-[#EDE8DF] p-12 text-center shadow-sm">
          <div className="w-8 h-8 border-2 border-[#C9732A] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-500">Loading your journey dossier...</p>
        </div>
      ) : error || !booking ? (
        <div className="bg-white rounded-3xl border border-[#EDE8DF] p-10 text-center shadow-sm space-y-4">
          <span className="material-symbols-outlined text-4xl text-rose-500" aria-hidden="true">error_outline</span>
          <h1 className="font-display font-bold text-xl text-slate-900">Booking Not Accessible</h1>
          <p className="text-sm text-slate-500">{error || 'This booking could not be located on your account.'}</p>
          <Link
            to="/my-account"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
          >
            &larr; Back to My Trips
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Top Breadcrumb + Printable Downloads Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Link to="/my-account" className="font-bold text-[#C9732A] hover:underline">
                  &larr; My Trips
                </Link>
                <span>/</span>
                <span className="font-mono font-semibold text-slate-700">{booking.id}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display font-bold text-2xl sm:text-3xl text-slate-900">
                  {booking.package_name || booking.title || 'Holiday Booking'}
                </h1>
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider border ${getStatusBadgeClasses(
                    booking.status
                  )}`}
                >
                  {booking.status || 'Confirmed'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500">
                {booking.destination ? `${booking.destination} • ` : ''}
                {booking.travel_date
                  ? new Date(booking.travel_date).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })
                  : 'Dates TBD'}{' '}
                • {booking.pax_count || booking.pax_adult || 1} Guest(s)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={printingDoc === 'invoice'}
                onClick={() => handleOpenPrintView('invoice', `/api/customer/bookings/${booking.id}/invoice/print`)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-[#FDFBF7] border border-[#EDE8DF] text-slate-800 text-xs font-bold shadow-xs disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px] text-[#C9732A]" aria-hidden="true">receipt_long</span>
                {printingDoc === 'invoice' ? 'Opening...' : 'Tax Invoice'}
              </button>
              <button
                type="button"
                disabled={printingDoc === 'receipt'}
                onClick={() => handleOpenPrintView('receipt', `/api/customer/bookings/${booking.id}/receipt/print`)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-[#FDFBF7] border border-[#EDE8DF] text-slate-800 text-xs font-bold shadow-xs disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px] text-emerald-700" aria-hidden="true">task_alt</span>
                {printingDoc === 'receipt' ? 'Opening...' : 'Payment Receipt'}
              </button>
              <button
                type="button"
                disabled={printingDoc === 'visa'}
                onClick={() => handleOpenPrintView('visa', `/api/customer/bookings/${booking.id}/visa-letter/print`)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">assured_workload</span>
                {printingDoc === 'visa' ? 'Opening...' : 'Visa Support Letter'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT COLUMN (7 cols) */}
            <div className="lg:col-span-7 space-y-6">
              {/* Journey Timeline + Visual Banner */}
              <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-sm space-y-5">
                <div className="grid grid-cols-4 gap-2">
                  {timelineSteps.map((st, idx) => {
                    const active = idx <= getActiveStepIndex() && !isCancelledBooking;
                    return (
                      <div key={st.key} className="text-center space-y-1.5">
                        <div
                          className={`w-9 h-9 mx-auto rounded-xl flex items-center justify-center border ${
                            active
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-[#FDFBF7] text-slate-400 border-[#EDE8DF]'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            {st.icon}
                          </span>
                        </div>
                        <p className={`text-[11px] font-bold ${active ? 'text-slate-900' : 'text-slate-400'}`}>
                          {st.label}
                        </p>
                      </div>
                    );
                  })}
                </div>

                {booking.image && (
                  <div className="relative h-52 rounded-2xl overflow-hidden bg-slate-100">
                    <img
                      src={booking.image}
                      alt={booking.package_name || 'Holiday overview'}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                {booking.overview && (
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{booking.overview}</p>
                )}

                {/* Real Package Inclusions / Exclusions */}
                {(packageInclusions.length > 0 || packageExclusions.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#F4EFE7]">
                    {packageInclusions.length > 0 && (
                      <div>
                        <h3 className="text-xs font-black uppercase tracking-wider text-emerald-700 mb-2">
                          Included in Package
                        </h3>
                        <ul className="space-y-1.5 text-xs text-slate-600">
                          {packageInclusions.map((inc, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <span className="material-symbols-outlined text-[15px] text-emerald-600 shrink-0" aria-hidden="true">
                                check
                              </span>
                              <span>{typeof inc === 'string' ? inc : JSON.stringify(inc)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {packageExclusions.length > 0 && (
                      <div>
                        <h3 className="text-xs font-black uppercase tracking-wider text-rose-700 mb-2">
                          Not Included
                        </h3>
                        <ul className="space-y-1.5 text-xs text-slate-600">
                          {packageExclusions.map((exc, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <span className="material-symbols-outlined text-[15px] text-rose-500 shrink-0" aria-hidden="true">
                                close
                              </span>
                              <span>{typeof exc === 'string' ? exc : JSON.stringify(exc)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Driver & Guide Allocation (Multi-day supported + Live Tracking Modal) */}
              {driverAllocation && (
                <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-display font-bold text-lg text-slate-900 flex items-center gap-2">
                      <span className="material-symbols-outlined text-emerald-700" aria-hidden="true">directions_car</span>
                      Chauffeur &amp; Guide Allocation
                    </h2>
                    <div className="flex items-center gap-2">
                      {driverAllocations.length > 1 && (
                        <div className="flex items-center gap-1">
                          {driverAllocations.map(alloc => (
                            <button
                              key={alloc.id}
                              type="button"
                              onClick={() => setDriverAllocation(alloc)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                                driverAllocation.id === alloc.id
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-[#FDFBF7] text-slate-600 border-[#EDE8DF]'
                              }`}
                            >
                              Day {alloc.day_number}
                            </button>
                          ))}
                        </div>
                      )}
                      {driverLiveEnabled && (
                        <button
                          type="button"
                          onClick={() => setShowDriverTrackingModal(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
                        >
                          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                          Live GPS Map
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF]">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Driver</p>
                      <p className="text-sm font-bold text-slate-900 mt-0.5">
                        {driverAllocation.driver_name || 'Assigned Chauffeur'}
                      </p>
                      {driverAllocation.driver_phone && (
                        <p className="text-xs text-slate-600 mt-0.5">{driverAllocation.driver_phone}</p>
                      )}
                      <p className="text-[11px] text-slate-500 mt-1">
                        {[driverAllocation.vehicle_name || driverAllocation.vehicle_model, driverAllocation.vehicle_number]
                          .filter(Boolean)
                          .join(' • ')}
                      </p>
                    </div>
                    {driverAllocation.guide_name && (
                      <div className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF]">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Tour Guide</p>
                        <p className="text-sm font-bold text-slate-900 mt-0.5">{driverAllocation.guide_name}</p>
                        {driverAllocation.guide_phone && (
                          <p className="text-xs text-slate-600 mt-0.5">{driverAllocation.guide_phone}</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Day-by-Day Itinerary & Map */}
              <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-sm space-y-4">
                <h2 className="font-display font-bold text-lg text-slate-900 flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#C9732A]" aria-hidden="true">map</span>
                  Day-by-Day Itinerary &amp; Route Maps
                </h2>

                {itinerary.length > 0 ? (
                  <>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {itinerary.map((item, idx) => {
                        const dayNum = Number(item.day_number || item.day || idx + 1);
                        const selected = selectedItineraryDay === dayNum;
                        return (
                          <button
                            key={item.id ?? dayNum}
                            type="button"
                            onClick={() => setSelectedItineraryDay(dayNum)}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition-colors ${
                              selected
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-[#FDFBF7] text-slate-700 border-[#EDE8DF] hover:border-slate-300'
                            }`}
                          >
                            Day {dayNum}
                          </button>
                        );
                      })}
                    </div>

                    {currentItinDay && (
                      <div className="space-y-4">
                        <div className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] space-y-1.5">
                          <h3 className="font-display font-bold text-base text-slate-900">
                            Day {currentItinDay.day_number || currentItinDay.day || 1}:{' '}
                            {currentItinDay.title || currentItinDay.subtitle || 'Planned Exploration'}
                          </h3>
                          {(currentItinDay.description || currentItinDay.desc) && (
                            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                              {currentItinDay.description || currentItinDay.desc}
                            </p>
                          )}
                        </div>

                        {(currentItinDay.latitude || (currentItinDay.markers && currentItinDay.markers.length > 0)) && (
                          <LeafletMap
                            center={[
                              Number(currentItinDay.latitude || 20.5937),
                              Number(currentItinDay.longitude || 78.9629),
                            ]}
                            zoom={Number(currentItinDay.zoom_level || 11)}
                            markers={Array.isArray(currentItinDay.markers) ? currentItinDay.markers : []}
                            route={(() => {
                              if (!currentItinDay.route_polyline) return [];
                              try {
                                return typeof currentItinDay.route_polyline === 'string'
                                  ? JSON.parse(currentItinDay.route_polyline)
                                  : currentItinDay.route_polyline;
                              } catch {
                                return [];
                              }
                            })()}
                          />
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-500 py-4">
                    Your day-by-day itinerary schedule will appear here once finalized by your tour manager.
                  </p>
                )}
              </div>

              {/* Confirmed Hotel & Supplier Allocations */}
              <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-sm space-y-4">
                <h2 className="font-display font-bold text-lg text-slate-900 flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#C9732A]" aria-hidden="true">hotel</span>
                  Confirmed Hotels &amp; Supplier Vouchers
                </h2>
                {suppliers.length > 0 ? (
                  <div className="space-y-2.5">
                    {suppliers.map((sup, idx) => (
                      <div
                        key={sup.id ?? idx}
                        className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div>
                          <span className="text-[10px] font-black uppercase tracking-wider text-[#C9732A]">
                            {sup.service_type}
                          </span>
                          <p className="text-sm font-bold text-slate-900">{sup.supplier_name}</p>
                          {sup.notes && <p className="text-xs text-slate-500 mt-0.5">{sup.notes}</p>}
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border self-start sm:self-center ${getStatusBadgeClasses(
                            sup.booking_status || 'Confirmed'
                          )}`}
                        >
                          {sup.booking_status || 'Confirmed'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Hotel check-in vouchers &amp; local supplier confirmations are queued by your operations team.
                  </p>
                )}
              </div>

              {/* Add-On Experiences Marketplace */}
              {(packageAddons.length > 0 || purchasedAddons.length > 0) && (
                <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-sm space-y-4">
                  <h2 className="font-display font-bold text-lg text-slate-900 flex items-center gap-2">
                    <span className="material-symbols-outlined text-[#C9732A]" aria-hidden="true">add_shopping_cart</span>
                    Optional Experiences &amp; Upgrades
                  </h2>
                  <div className="space-y-2.5">
                    {packageAddons.map(addon => {
                      const alreadyPurchased = purchasedAddons.some(
                        p => String(p.addon_id) === String(addon.id)
                      );
                      return (
                        <div
                          key={addon.id}
                          className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] flex items-center justify-between gap-3"
                        >
                          <div>
                            <p className="text-sm font-bold text-slate-900">{addon.label}</p>
                            <p className="text-xs font-semibold text-[#C9732A]">
                              +{formatPrice(addon.price)}
                            </p>
                          </div>
                          {alreadyPurchased ? (
                            <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                              Added
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={purchasingAddonId === addon.id || isCancelledBooking}
                              onClick={() => handlePurchaseAddon(addon)}
                              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
                            >
                              {purchasingAddonId === addon.id ? 'Adding...' : 'Add to Booking'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Post-Trip Review Card (Completed Bookings) */}
              {isCompletedBooking && (
                <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-sm space-y-4">
                  <h2 className="font-display font-bold text-lg text-slate-900 flex items-center gap-2">
                    <span className="material-symbols-outlined text-amber-500" aria-hidden="true">star</span>
                    Rate Your Journey
                  </h2>
                  {reviewSubmitted ? (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                      Thank you! Your review has been published to our traveler desk.
                    </div>
                  ) : (
                    <form onSubmit={handleReviewSubmit} className="space-y-3">
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3, 4, 5].map(star => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setReviewRating(star)}
                            aria-label={`${star} star${star > 1 ? 's' : ''}`}
                            className="p-1"
                          >
                            <span
                              className={`material-symbols-outlined text-2xl ${
                                star <= reviewRating ? 'text-amber-500' : 'text-slate-300'
                              }`}
                              style={{ fontVariationSettings: "'FILL' 1" }}
                              aria-hidden="true"
                            >
                              star
                            </span>
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={3}
                        value={reviewText}
                        onChange={e => setReviewText(e.target.value)}
                        placeholder="Share what stood out most on your trip (hotels, chauffeur, sightseeing pace)..."
                        className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-2xl px-4 py-3 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-[#C9732A]"
                      />
                      <button
                        type="submit"
                        disabled={reviewSubmitting}
                        className="px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold disabled:opacity-50"
                      >
                        {reviewSubmitting ? 'Publishing...' : 'Submit Review'}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT COLUMN (5 cols) */}
            <div className="lg:col-span-5 space-y-6">
              {/* Payment Summary, Coupon Box, Loyalty Redemption & Ledger */}
              <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-sm space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display font-bold text-lg text-slate-900">
                    Financial Summary
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${getStatusBadgeClasses(
                      balanceDue <= 0 ? 'Paid' : booking.payment_status || 'Pending'
                    )}`}
                  >
                    {balanceDue <= 0 ? 'Paid in Full' : booking.payment_status || 'Balance Due'}
                  </span>
                </div>

                <div className="space-y-2 text-xs">
                  {Number(booking.original_price || 0) > totalAmount && (
                    <div className="flex justify-between text-slate-500">
                      <span>Base Package Total</span>
                      <span>{formatPrice(booking.original_price)}</span>
                    </div>
                  )}
                  {Number(booking.coupon_discount_amount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Coupon ({booking.applied_coupon_code})</span>
                      <span>-{formatPrice(booking.coupon_discount_amount)}</span>
                    </div>
                  )}
                  {Number(booking.loyalty_discount_amount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>VIP Points ({booking.loyalty_points_redeemed} pts)</span>
                      <span>-{formatPrice(booking.loyalty_discount_amount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-700 font-bold pt-1 border-t border-[#F4EFE7]">
                    <span>Final Booking Total</span>
                    <span>{formatPrice(totalAmount)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-bold">
                    <span>Net Verified Paid</span>
                    <span>{formatPrice(netPaid)}</span>
                  </div>
                  <div className="flex justify-between text-base font-black text-slate-900 pt-1">
                    <span>Balance Due</span>
                    <span className={balanceDue > 0 ? 'text-[#C9732A]' : 'text-emerald-600'}>
                      {formatPrice(balanceDue)}
                    </span>
                  </div>
                </div>

                <div className="h-2 rounded-full bg-[#EFEAE1] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#C9732A] to-emerald-500"
                    style={{ width: `${paidPercent}%` }}
                  />
                </div>

                {/* Apply Coupon Box */}
                {!isCancelledBooking && balanceDue > 0 && !booking.applied_coupon_code && (
                  <form onSubmit={handleApplyCoupon} className="space-y-1.5">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Have a Promo / Birthday Code?
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={e => setCouponInput(e.target.value)}
                        placeholder="e.g. BDAY15"
                        className="flex-1 bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3 py-2 text-xs font-mono uppercase text-slate-900 focus:outline-none focus:border-[#C9732A]"
                      />
                      <button
                        type="submit"
                        disabled={applyingCoupon || !couponInput.trim()}
                        className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
                      >
                        {applyingCoupon ? '...' : 'Apply'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Redeem Loyalty Points Box */}
                {!isCancelledBooking && balanceDue >= 10 && loyaltyPoints > 0 && (
                  <form
                    onSubmit={handleRedeemPoints}
                    className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">
                        Redeem VIP Points ({loyaltyPoints.toLocaleString('en-IN')} avail.)
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700">1 pt = ₹10</span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min={1}
                        max={maxRedeemablePts}
                        value={pointsInput}
                        onChange={e => setPointsInput(e.target.value)}
                        placeholder={`Max ${maxRedeemablePts} pts`}
                        className="flex-1 bg-white border border-[#EDE8DF] rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#C9732A]"
                      />
                      <button
                        type="button"
                        onClick={() => setPointsInput(String(maxRedeemablePts))}
                        className="px-2.5 py-2 rounded-xl bg-amber-50 text-[#A85E1E] border border-amber-200 text-[11px] font-bold"
                      >
                        Max
                      </button>
                      <button
                        type="submit"
                        disabled={redeemingPoints || !pointsInput}
                        className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50"
                      >
                        {redeemingPoints ? '...' : 'Redeem'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Payment Buttons */}
                {balanceDue > 0 && !isCancelledBooking && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={onlinePayLoading}
                      onClick={handlePayOnline}
                      className="w-full py-3 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs sm:text-sm font-bold shadow-sm disabled:opacity-50"
                    >
                      {onlinePayLoading
                        ? 'Starting Checkout...'
                        : `Pay ${formatPrice(balanceDue)} Online (UPI / Card)`}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPayAmount(String(Math.round(balanceDue)));
                        setShowPayModal(true);
                      }}
                      className="w-full py-2.5 rounded-xl bg-[#FDFBF7] hover:bg-[#F4EFE7] border border-[#EDE8DF] text-slate-700 text-xs font-bold"
                    >
                      Or Upload Bank Transfer / UTR Receipt
                    </button>
                  </div>
                )}

                {/* Transaction History */}
                {transactions.length > 0 && (
                  <div className="pt-3 border-t border-[#F4EFE7] space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Payment Ledger
                    </p>
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {transactions.map((tx, idx) => {
                        const isRefund = tx.type?.toLowerCase() === 'refund';
                        return (
                          <div
                            key={tx.id || idx}
                            className="p-2.5 rounded-xl bg-[#FDFBF7] border border-[#EDE8DF] flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-800 truncate">
                                {isRefund ? 'Refund' : tx.method || 'Payment'} • {tx.reference || 'Logged'}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                {tx.date ? new Date(tx.date).toLocaleDateString('en-IN') : ''}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className={`font-bold ${isRefund ? 'text-rose-600' : 'text-slate-900'}`}>
                                {isRefund ? `-${formatPrice(tx.amount)}` : formatPrice(tx.amount)}
                              </p>
                              <span className="text-[10px] font-semibold text-slate-500">{tx.status}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Saved Co-Travelers Quick Panel */}
              <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
                    <span className="material-symbols-outlined text-emerald-700 text-[20px]" aria-hidden="true">group</span>
                    Saved Family &amp; Co-Travelers
                  </h2>
                  <Link
                    to="/my-account?tab=travelers"
                    className="text-xs font-bold text-[#C9732A] hover:underline"
                  >
                    Manage &rarr;
                  </Link>
                </div>
                {coTravelers.length > 0 ? (
                  <div className="space-y-2">
                    {coTravelers.slice(0, 4).map(t => (
                      <div
                        key={t.id}
                        className="px-3.5 py-2.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-bold text-slate-900">{t.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {t.relation || 'Companion'}
                            {t.passport_no ? ` • Passport: ${t.passport_no}` : ''}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    No family co-travelers saved yet. Add companions in Co-Travelers tab for visa/flight readiness.
                  </p>
                )}
              </div>

              {/* Visa Processing Tracker & Uploads */}
              {visaStatus && (
                <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
                      <span className="material-symbols-outlined text-[#C9732A] text-[20px]" aria-hidden="true">verified_user</span>
                      Visa Processing Tracker
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200">
                      {visaStatus.status || 'In Progress'}
                    </span>
                  </div>

                  {Array.isArray(visaStatus.requiredDocumentsList) && visaStatus.requiredDocumentsList.length > 0 && (
                    <div className="space-y-2">
                      {visaStatus.requiredDocumentsList.map((docName: string, idx: number) => {
                        const uploaded = Boolean(visaStatus.uploadedDocuments?.[docName]);
                        return (
                          <div
                            key={docName}
                            className="p-3 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-semibold text-slate-800 truncate">{docName}</span>
                            {uploaded ? (
                              <span className="text-emerald-700 font-bold text-[11px] shrink-0">Uploaded</span>
                            ) : (
                              <div className="flex items-center gap-2 shrink-0">
                                <input
                                  id={`visa-doc-${idx}`}
                                  type="file"
                                  accept=".pdf,image/*"
                                  className="visually-hidden"
                                  onChange={async e => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    setVisaUploadLoading(docName);
                                    try {
                                      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
                                      const fd = new FormData();
                                      fd.append('visaApplicationId', visaStatus.applicationId);
                                      fd.append('documentName', docName);
                                      fd.append('file', file);
                                      const res = await fetch(`${API_BASE}/api/customer/visa-documents`, {
                                        method: 'POST',
                                        headers: { Authorization: `Bearer ${token}` },
                                        body: fd,
                                      });
                                      if (!res.ok) {
                                        const errData = await res.json().catch(() => ({}));
                                        throw new Error(errData.error || 'Upload failed');
                                      }
                                      toast.success(`${docName} uploaded!`);
                                      await fetchAllData();
                                    } catch (err: any) {
                                      toast.error(err.message || 'Visa doc upload failed');
                                    } finally {
                                      setVisaUploadLoading(null);
                                    }
                                  }}
                                />
                                <label
                                  htmlFor={`visa-doc-${idx}`}
                                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  {visaUploadLoading === docName ? 'Uploading...' : 'Upload'}
                                </label>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Booking Operations: Change / Cancel Requests + Statuses */}
              {!isCompletedBooking && !isCancelledBooking && (
                <div className="bg-white rounded-3xl border border-[#EDE8DF] p-6 shadow-sm space-y-4">
                  <h2 className="font-display font-bold text-base text-slate-900">
                    Need Date Changes or Cancellation?
                  </h2>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowRescheduleModal(true)}
                      className="py-2.5 px-3 rounded-xl bg-[#FDFBF7] hover:bg-[#F4EFE7] border border-[#EDE8DF] text-slate-800 text-xs font-bold"
                    >
                      Request Reschedule
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCancelModal(true)}
                      className="py-2.5 px-3 rounded-xl bg-white hover:bg-rose-50 border border-[#EDE8DF] hover:border-rose-200 text-rose-600 text-xs font-bold"
                    >
                      Request Cancel
                    </button>
                  </div>

                  {combinedRequests.length > 0 && (
                    <div className="pt-2 border-t border-[#F4EFE7] space-y-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Your Submitted Requests
                      </p>
                      {combinedRequests.map(req => (
                        <div
                          key={`${req.kind}-${req.id}`}
                          className="p-3 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-900">{req.kind} Request</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${getStatusBadgeClasses(
                                req.status
                              )}`}
                            >
                              {req.status}
                            </span>
                          </div>
                          {req.requested_date && (
                            <p className="text-[11px] text-slate-600">Requested Date: {req.requested_date}</p>
                          )}
                          {req.admin_note && (
                            <p className="text-[11px] text-slate-700 bg-white px-2.5 py-1.5 rounded-lg border border-[#EDE8DF]">
                              Team Note: {req.admin_note}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: BANK UTR PROOF */}
      <PortalDialog
        open={showPayModal}
        onClose={() => !paySubmitting && setShowPayModal(false)}
        title="Submit Bank Transfer / UTR Proof"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handlePaymentSubmit} className="p-5 sm:p-6 space-y-4">
          {payError && (
            <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
              {payError}
            </div>
          )}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Amount Paid (₹) *
            </label>
            <input
              type="number"
              min={1}
              required
              value={payAmount}
              onChange={e => setPayAmount(e.target.value)}
              className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:outline-none focus:border-[#C9732A]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Payment Method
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
              Transaction Ref / UTR *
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
              Notes (Optional)
            </label>
            <input
              type="text"
              value={payNotes}
              onChange={e => setPayNotes(e.target.value)}
              placeholder="Any transfer details..."
              className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#C9732A]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Screenshot / PDF Receipt
            </label>
            <input
              type="file"
              accept="image/*,.pdf,application/pdf"
              onChange={e => setPayFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-slate-600"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowPayModal(false)}
              className="px-4 py-2 rounded-xl border border-[#EDE8DF] text-xs font-bold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={paySubmitting}
              className="px-5 py-2 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold disabled:opacity-50"
            >
              {paySubmitting ? 'Submitting...' : 'Submit Proof'}
            </button>
          </div>
        </form>
      </PortalDialog>

      {/* MODAL: CANCELLATION REQUEST */}
      <PortalDialog
        open={showCancelModal}
        onClose={() => !cancelSubmitting && setShowCancelModal(false)}
        title="Request Booking Cancellation"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCancelSubmit} className="p-6 space-y-4">
          <p className="text-xs text-slate-500">
            Cancellation requests go directly to our Operations Hub for refund assessment under the booking terms.
          </p>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Reason for Cancellation *
            </label>
            <textarea
              rows={3}
              required
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              placeholder="Please share the reason for cancellation..."
              className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-[#C9732A]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCancelModal(false)}
              className="px-4 py-2 rounded-xl border border-[#EDE8DF] text-xs font-bold text-slate-700"
            >
              Keep Booking
            </button>
            <button
              type="submit"
              disabled={cancelSubmitting}
              className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
            >
              {cancelSubmitting ? 'Sending...' : 'Submit Cancel Request'}
            </button>
          </div>
        </form>
      </PortalDialog>

      {/* MODAL: RESCHEDULE REQUEST */}
      <PortalDialog
        open={showRescheduleModal}
        onClose={() => !rescheduleSubmitting && setShowRescheduleModal(false)}
        title="Request Date Reschedule"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleRescheduleSubmit} className="p-5 sm:p-6 space-y-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Preferred New Departure Date *
            </label>
            <BrandDatePicker
              value={rescheduleDate}
              onChange={e => setRescheduleDate(e.target.value)}
              min={new Date().toISOString().split('T')[0]}
              placeholder="Choose new departure date"
              className="w-full px-3.5 py-2.5 text-sm bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Reason / Notes *
            </label>
            <textarea
              rows={3}
              required
              value={rescheduleReason}
              onChange={e => setRescheduleReason(e.target.value)}
              placeholder="Explain why you'd like to shift your departure dates..."
              className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-[#C9732A]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowRescheduleModal(false)}
              className="px-4 py-2 rounded-xl border border-[#EDE8DF] text-xs font-bold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={rescheduleSubmitting}
              className="px-5 py-2 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold shadow-sm transition-colors disabled:opacity-50"
            >
              {rescheduleSubmitting ? 'Sending...' : 'Request Change'}
            </button>
          </div>
        </form>
      </PortalDialog>

      {/* MODAL: LIVE CHAUFFEUR GPS TRACKING */}
      <PortalDialog
        open={Boolean(showDriverTrackingModal && driverAllocation)}
        onClose={() => setShowDriverTrackingModal(false)}
        title={`Live Chauffeur Tracking • Day ${driverAllocation?.day_number || 1}`}
        maxWidthClass="max-w-2xl"
      >
        <div className="p-6 space-y-4">
          {driverAllocation?.location?.latitude && driverAllocation?.location?.longitude ? (
            <LeafletMap
              center={[
                Number(driverAllocation.location.latitude),
                Number(driverAllocation.location.longitude),
              ]}
              zoom={14}
              markers={[
                {
                  latitude: Number(driverAllocation.location.latitude),
                  longitude: Number(driverAllocation.location.longitude),
                  label: `${driverAllocation.driver_name || 'Chauffeur'}`,
                  marker_type: 'driver',
                  description: driverAllocation.vehicle_number
                    ? `Vehicle: ${driverAllocation.vehicle_number}`
                    : 'Active Assigned Vehicle',
                },
              ]}
            />
          ) : (
            <div className="p-8 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] text-center text-xs text-slate-500">
              Waiting for the driver&apos;s next GPS ping (refreshes every 15 seconds).
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 text-xs p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF]">
            <div>
              <span className="text-slate-400 block text-[10px] font-bold uppercase">Driver</span>
              <span className="font-bold text-slate-900">{driverAllocation?.driver_name || 'Assigned'}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] font-bold uppercase">Contact</span>
              <span className="font-bold text-slate-900">{driverAllocation?.driver_phone || 'Available at pickup'}</span>
            </div>
          </div>
        </div>
      </PortalDialog>
    </CustomerPortalShell>
  );
};
