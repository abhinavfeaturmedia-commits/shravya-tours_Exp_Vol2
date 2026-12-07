import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { CUSTOMER_JWT_KEY } from '../../../context/CustomerAuthContext';
import { MasterLocation, Package } from '../../../types';
import { calculateTripDuration, formatPrice, formatTripDuration } from '../../../utils/packageUtils';
import { InteractiveIndiaExplorer } from '../InteractiveIndiaExplorer';
import {
  API_BASE,
  computeNetPaid,
  CustomerBooking,
  CustomerEnquiry,
  CustomerRequestItem,
  CustomerTransaction,
  formatPackageDisplayTitle,
  resolvePackageLocationLabel,
} from '../customerPortalTypes';

export interface MyTripsTabProps {
  bookings: CustomerBooking[];
  selectedBookingId: string;
  onSelectBookingId: (id: string) => void;
  activeBookingTxns: CustomerTransaction[];
  activeItinerary: Array<{
    id?: string | number;
    day_number?: number;
    day?: number;
    title?: string;
    subtitle?: string;
    description?: string;
    desc?: string;
    location?: string;
    time?: string;
  }>;
  activeDriverLocation: { activeAllocation?: any; allocations?: any[] } | null;
  loadingBookingExtras?: boolean;
  customerEnquiries: CustomerEnquiry[];
  customerRequests: {
    cancellations: CustomerRequestItem[];
    reschedules: CustomerRequestItem[];
  };
  specialPromo: { title: string; code: string; description: string } | null;
  packages: Package[];
  masterLocations?: MasterLocation[];
  wishlistPackageIds: string[];
  onToggleWishlist: (pkgId: string) => Promise<void> | void;
  onOpenPayModal: (booking: CustomerBooking, remainingBalance: number) => void;
  onOpenPackingModal: (booking: CustomerBooking) => void;
  onOpenQuoteModal: (destination?: string, packageId?: string) => void;
  onOpenChatModal: () => void;
  onReviewSubmitted?: () => void;
}

const getStatusBadgeClasses = (status?: string) => {
  const s = (status || '').toLowerCase();
  if (s === 'confirmed' || s === 'approved' || s === 'completed') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (s === 'cancelled' || s === 'rejected') {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  return 'bg-amber-50 text-amber-800 border-amber-200';
};

const getCountdownText = (travelDate?: string): string | null => {
  if (!travelDate) return null;
  const start = new Date(travelDate);
  if (isNaN(start.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  start.setHours(0, 0, 0, 0);
  const diffDays = Math.round((start.getTime() - now.getTime()) / 86_400_000);
  if (diffDays > 1) return `Departing in ${diffDays} days`;
  if (diffDays === 1) return 'Departs tomorrow';
  if (diffDays === 0) return 'Departs today';
  return 'In progress / Departed';
};

export const MyTripsTab: React.FC<MyTripsTabProps> = ({
  bookings,
  selectedBookingId,
  onSelectBookingId,
  activeBookingTxns,
  activeItinerary,
  activeDriverLocation,
  loadingBookingExtras = false,
  customerEnquiries,
  customerRequests,
  specialPromo,
  packages,
  masterLocations = [],
  wishlistPackageIds,
  onToggleWishlist,
  onOpenPayModal,
  onOpenPackingModal,
  onOpenQuoteModal,
  onOpenChatModal,
  onReviewSubmitted,
}) => {
  // Inline review composer state for completed journeys
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, { rating: number; comment: string }>>({});
  const [submittingReviewId, setSubmittingReviewId] = useState<string | null>(null);
  const [submittedReviews, setSubmittedReviews] = useState<Record<string, boolean>>({});
  const [showCancelled, setShowCancelled] = useState(false);

  const activeBookings = bookings.filter(
    b => !['cancelled', 'completed'].includes((b.status || '').toLowerCase())
  );
  const completedBookings = bookings.filter(b => (b.status || '').toLowerCase() === 'completed');
  const cancelledBookings = bookings.filter(b => (b.status || '').toLowerCase() === 'cancelled');

  const activeBooking =
    activeBookings.find(b => b.id === selectedBookingId) || activeBookings[0] || null;

  const netPaid = computeNetPaid(activeBookingTxns);
  const totalAmount = Number(activeBooking?.total_price || 0);
  const remainingBalance = Math.max(0, totalAmount - netPaid);
  const paidPercent = totalAmount > 0 ? Math.min(100, Math.round((netPaid / totalAmount) * 100)) : 0;

  const handleCopyPromo = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success(`Promo code ${code} copied!`);
    } catch {
      toast.info(`Use code: ${code}`);
    }
  };

  const handleReviewSubmit = async (bookingId: string) => {
    const draft = reviewDrafts[bookingId] || { rating: 5, comment: '' };
    if (!draft.rating) {
      toast.error('Please pick a star rating first.');
      return;
    }
    setSubmittingReviewId(bookingId);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/reviews`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bookingId,
          rating: draft.rating,
          reviewText: draft.comment.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not submit review');
      setSubmittedReviews(prev => ({ ...prev, [bookingId]: true }));
      toast.success('Thank you! Your trip review has been saved.');
      onReviewSubmitted?.();
    } catch (err: any) {
      toast.error(err.message || 'Failed to submit review');
    } finally {
      setSubmittingReviewId(null);
    }
  };

  const curatedPackages = packages
    .filter(p => p.status !== 'Inactive')
    .slice(0, 8);

  const allCombinedRequests = [
    ...customerRequests.cancellations.map(r => ({ ...r, kind: 'Cancellation' as const })),
    ...customerRequests.reschedules.map(r => ({ ...r, kind: 'Reschedule' as const })),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return (
    <div className="space-y-8">
      {/* Birthday / Special Offer Banner */}
      {specialPromo && (
        <div className="bg-gradient-to-r from-[#FDF3E7] via-amber-50 to-[#F9EFE3] border border-[#E8CAA4] rounded-3xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#C9732A] text-white flex items-center justify-center shrink-0 shadow-sm">
              <span className="material-symbols-outlined text-2xl" aria-hidden="true">cake</span>
            </div>
            <div>
              <p className="text-[11px] font-black uppercase tracking-widest text-[#A85E1E]">
                Exclusive Personal Offer
              </p>
              <h2 className="font-display font-bold text-base sm:text-lg text-slate-900 mt-0.5">
                {specialPromo.title}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">{specialPromo.description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCopyPromo(specialPromo.code)}
            className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#D8B486] text-slate-900 font-mono text-sm font-bold hover:bg-[#FDFBF7] transition-colors shadow-xs"
          >
            <span>{specialPromo.code}</span>
            <span className="material-symbols-outlined text-[18px] text-[#C9732A]" aria-hidden="true">content_copy</span>
          </button>
        </div>
      )}

      {/* Active / Upcoming Bookings */}
      {activeBooking ? (
        <section aria-labelledby="active-trips-heading" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 id="active-trips-heading" className="font-display font-bold text-xl text-slate-900">
                Active &amp; Upcoming Journeys
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Track payments, daily itineraries, live chauffeur details, and trip prep in one place.
              </p>
            </div>
            {activeBookings.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {activeBookings.map(b => {
                  const selected = b.id === activeBooking.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onSelectBookingId(b.id)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition-all ${
                        selected
                          ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                          : 'bg-white text-slate-700 border-[#EDE8DF] hover:border-slate-300'
                      }`}
                    >
                      {b.package_name || 'Trip'}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white rounded-3xl border border-[#EDE8DF] shadow-sm overflow-hidden">
            <div className="grid grid-cols-1 lg:grid-cols-12">
              {/* Visual Cover + Key Dates */}
              <div className="lg:col-span-4 relative min-h-[220px] bg-slate-900 text-white flex flex-col justify-end p-6 overflow-hidden">
                {activeBooking.image ? (
                  <img
                    src={activeBooking.image}
                    alt={activeBooking.package_name || 'Upcoming trip'}
                    className="absolute inset-0 w-full h-full object-cover opacity-65"
                  />
                ) : null}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-slate-900/20" />

                <div className="relative z-10 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${getStatusBadgeClasses(
                        activeBooking.status
                      )}`}
                    >
                      {activeBooking.status || 'Confirmed'}
                    </span>
                    {getCountdownText(activeBooking.travel_date) && (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-white/15 backdrop-blur-sm text-white border border-white/20">
                        {getCountdownText(activeBooking.travel_date)}
                      </span>
                    )}
                  </div>
                  <h3 className="font-display font-bold text-xl leading-snug text-white">
                    {activeBooking.package_name || 'Custom Holiday Package'}
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-200">
                    {activeBooking.destination && (
                      <span className="inline-flex items-center gap-1">
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">location_on</span>
                        {activeBooking.destination}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">schedule</span>
                      {formatTripDuration(
                        calculateTripDuration(
                          activeBooking.travel_date,
                          activeBooking.end_date,
                          activeBooking.package_days || activeBooking.duration_days
                        )
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {/* Payment & Actions Panel */}
              <div className="lg:col-span-8 p-6 sm:p-7 flex flex-col justify-between gap-6">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF]">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Travel Date
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-1">
                      {activeBooking.travel_date
                        ? new Date(activeBooking.travel_date).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })
                        : 'To be scheduled'}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF]">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Travelers
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-1">
                      {activeBooking.pax_count || activeBooking.pax_adult || 1} Guest(s)
                    </p>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF]">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Booking Ref
                    </p>
                    <p className="text-xs font-mono font-bold text-slate-900 mt-1.5 truncate">
                      {activeBooking.id}
                    </p>
                  </div>
                </div>

                {/* Payment Progress */}
                <div className="p-4 rounded-2xl bg-[#FAF6F0] border border-[#EDE8DF] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-700">
                        Payment Progress ({paidPercent}%)
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Verified Paid: <strong className="text-emerald-700">{formatPrice(netPaid)}</strong> of{' '}
                        <strong className="text-slate-900">{formatPrice(totalAmount)}</strong>
                        {Number(activeBooking.coupon_discount_amount || 0) > 0 && (
                          <span className="ml-2 text-[#C9732A] font-semibold">
                            (Saved {formatPrice(activeBooking.coupon_discount_amount)} via {activeBooking.applied_coupon_code})
                          </span>
                        )}
                        {Number(activeBooking.loyalty_discount_amount || 0) > 0 && (
                          <span className="ml-2 text-emerald-700 font-semibold">
                            (-{formatPrice(activeBooking.loyalty_discount_amount)} VIP points)
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Balance Due
                      </p>
                      <p className={`text-base font-black ${remainingBalance > 0 ? 'text-[#C9732A]' : 'text-emerald-600'}`}>
                        {remainingBalance > 0 ? formatPrice(remainingBalance) : 'Paid in Full'}
                      </p>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-[#EAE2D6] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#C9732A] to-emerald-500 transition-all duration-500"
                      style={{ width: `${paidPercent}%` }}
                    />
                  </div>
                </div>

                {/* Live Chauffeur Banner if assigned */}
                {activeDriverLocation?.activeAllocation && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-emerald-50/70 border border-emerald-200">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-emerald-700" aria-hidden="true">directions_car</span>
                      <div>
                        <p className="text-xs font-bold text-emerald-900">
                          Assigned Driver: {activeDriverLocation.activeAllocation.driver_name || 'Confirmed Chauffeur'}
                        </p>
                        <p className="text-[11px] text-emerald-700">
                          {activeDriverLocation.activeAllocation.vehicle_model || 'Luxury Cab'}{' '}
                          {activeDriverLocation.activeAllocation.vehicle_number
                            ? `• ${activeDriverLocation.activeAllocation.vehicle_number}`
                            : ''}
                          {activeDriverLocation.activeAllocation.driver_phone
                            ? ` • ${activeDriverLocation.activeAllocation.driver_phone}`
                            : ''}
                        </p>
                      </div>
                    </div>
                    <Link
                      to={`/my-account/booking/${activeBooking.id}`}
                      className="text-xs font-bold text-emerald-800 hover:underline whitespace-nowrap"
                    >
                      Open Live Map &rarr;
                    </Link>
                  </div>
                )}

                {/* Itinerary Quick Peek */}
                {!loadingBookingExtras && activeItinerary.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Upcoming Day Highlights
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {activeItinerary.slice(0, 3).map((item, idx) => (
                        <div
                          key={item.id ?? idx}
                          className="p-3 rounded-xl bg-[#FDFBF7] border border-[#EDE8DF] text-xs"
                        >
                          <p className="font-bold text-[#C9732A]">
                            Day {item.day_number || item.day || idx + 1}
                          </p>
                          <p className="font-semibold text-slate-900 truncate mt-0.5">
                            {item.title || item.subtitle || 'Scheduled Activity'}
                          </p>
                          {(item.location || item.time) && (
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">
                              {[item.time, item.location].filter(Boolean).join(' • ')}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Primary Booking Actions */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Link
                    to={`/my-account/booking/${activeBooking.id}`}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">luggage</span>
                    Manage Trip, Visa &amp; Vouchers
                  </Link>
                  {remainingBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenPayModal(activeBooking, remainingBalance)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold transition-colors shadow-sm"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">payments</span>
                      Pay {formatPrice(remainingBalance)}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenPackingModal(activeBooking)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-[#FDFBF7] text-slate-700 border border-[#EDE8DF] text-xs font-bold transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px] text-[#C9732A]" aria-hidden="true">checklist</span>
                    AI Packing List
                  </button>
                  {activeBooking.whatsapp_group_url && /^https?:\/\//i.test(activeBooking.whatsapp_group_url) && (
                    <a
                      href={activeBooking.whatsapp_group_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition-colors"
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">forum</span>
                      Tour WhatsApp Group
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="bg-white rounded-3xl border border-[#EDE8DF] p-8 sm:p-10 text-center shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FDF3E7] text-[#C9732A] flex items-center justify-center mb-4">
            <span className="material-symbols-outlined text-3xl" aria-hidden="true">flight_takeoff</span>
          </div>
          <h2 className="font-display font-bold text-xl text-slate-900">Your Next Journey Awaits</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto mt-1.5">
            You do not have any active bookings scheduled right now. Explore curated holidays or ask our team for a custom itinerary.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
            <Link
              to="/packages"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs sm:text-sm font-bold shadow-sm transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">explore</span>
              Browse Tour Packages
            </Link>
            <button
              type="button"
              onClick={() => onOpenQuoteModal()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#FDFBF7] hover:bg-[#F5EFE6] text-slate-800 border border-[#EDE8DF] text-xs sm:text-sm font-bold transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">edit_calendar</span>
              Plan Custom Trip
            </button>
          </div>
        </section>
      )}

      {/* Custom Enquiries & Booking Requests Status */}
      {(customerEnquiries.length > 0 || allCombinedRequests.length > 0) && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {customerEnquiries.length > 0 && (
            <div className="bg-white rounded-3xl border border-[#EDE8DF] p-5 sm:p-6 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#C9732A] text-[20px]" aria-hidden="true">request_quote</span>
                  My Custom Quote Enquiries
                </h3>
                <button
                  type="button"
                  onClick={() => onOpenQuoteModal()}
                  className="text-xs font-bold text-[#C9732A] hover:underline"
                >
                  + New Quote
                </button>
              </div>
              <div className="space-y-2.5">
                {customerEnquiries.slice(0, 4).map(enq => (
                  <div
                    key={enq.id}
                    className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{enq.destination}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {enq.travel_date ? `Preferred: ${enq.travel_date}` : 'Flexible dates'} • {enq.pax || 2} pax
                        {enq.budget ? ` • ${enq.budget}` : ''}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border shrink-0 ${getStatusBadgeClasses(
                        enq.status
                      )}`}
                    >
                      {enq.status || 'New'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {allCombinedRequests.length > 0 && (
            <div className="bg-white rounded-3xl border border-[#EDE8DF] p-5 sm:p-6 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
                  <span className="material-symbols-outlined text-[#C9732A] text-[20px]" aria-hidden="true">event_repeat</span>
                  Change &amp; Cancellation Requests
                </h3>
                <button
                  type="button"
                  onClick={onOpenChatModal}
                  className="text-xs font-bold text-slate-600 hover:text-slate-900"
                >
                  Ask Concierge
                </button>
              </div>
              <div className="space-y-2.5">
                {allCombinedRequests.slice(0, 4).map(req => (
                  <div
                    key={`${req.kind}-${req.id}`}
                    className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {req.kind}: {req.booking_title || req.booking_id}
                      </p>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border shrink-0 ${getStatusBadgeClasses(
                          req.status
                        )}`}
                      >
                        {req.status}
                      </span>
                    </div>
                    {req.requested_date && (
                      <p className="text-[11px] text-slate-600">
                        Requested new date: <strong>{req.requested_date}</strong>
                      </p>
                    )}
                    {req.admin_note && (
                      <p className="text-[11px] text-slate-700 bg-white px-2.5 py-1.5 rounded-lg border border-[#EDE8DF]">
                        Team note: {req.admin_note}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Completed Trips + Inline Star Review */}
      {completedBookings.length > 0 && (
        <section aria-labelledby="completed-trips-heading" className="space-y-4">
          <h2 id="completed-trips-heading" className="font-display font-bold text-xl text-slate-900">
            Completed Journeys
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {completedBookings.map(b => {
              const draft = reviewDrafts[b.id] || { rating: 5, comment: '' };
              const isDone = submittedReviews[b.id];
              return (
                <div
                  key={b.id}
                  className="bg-white rounded-3xl border border-[#EDE8DF] p-5 shadow-sm flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Completed
                      </span>
                      <h3 className="font-display font-bold text-base text-slate-900 mt-1.5">
                        {b.package_name || 'Holiday Trip'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {b.destination ? `${b.destination} • ` : ''}
                        {b.travel_date ? new Date(b.travel_date).toLocaleDateString('en-IN') : ''}
                      </p>
                    </div>
                    <Link
                      to={`/my-account/booking/${b.id}`}
                      className="text-xs font-bold text-[#C9732A] hover:underline shrink-0"
                    >
                      Receipt &amp; Details
                    </Link>
                  </div>

                  {!isDone ? (
                    <div className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-700">Rate this trip</span>
                        <div className="flex items-center gap-1" role="radiogroup" aria-label="Star rating">
                          {[1, 2, 3, 4, 5].map(star => (
                            <button
                              key={star}
                              type="button"
                              onClick={() =>
                                setReviewDrafts(prev => ({
                                  ...prev,
                                  [b.id]: { ...draft, rating: star },
                                }))
                              }
                              aria-label={`${star} star${star > 1 ? 's' : ''}`}
                              className="p-0.5"
                            >
                              <span
                                className={`material-symbols-outlined text-[20px] ${
                                  star <= draft.rating ? 'text-amber-500' : 'text-slate-300'
                                }`}
                                style={{ fontVariationSettings: "'FILL' 1" }}
                                aria-hidden="true"
                              >
                                star
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={draft.comment}
                          onChange={e =>
                            setReviewDrafts(prev => ({
                              ...prev,
                              [b.id]: { ...draft, comment: e.target.value },
                            }))
                          }
                          placeholder="Share a quick highlight about hotels, driver, or itinerary..."
                          className="flex-1 bg-white border border-[#EDE8DF] rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-[#C9732A]"
                        />
                        <button
                          type="button"
                          disabled={submittingReviewId === b.id}
                          onClick={() => handleReviewSubmit(b.id)}
                          className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold disabled:opacity-50"
                        >
                          {submittingReviewId === b.id ? 'Saving...' : 'Submit'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">verified</span>
                      Review submitted — thank you for sharing!
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Cancelled Trips Toggle Section */}
      {cancelledBookings.length > 0 && (
        <div className="bg-white rounded-3xl border border-[#EDE8DF] p-5 shadow-sm">
          <button
            type="button"
            onClick={() => setShowCancelled(prev => !prev)}
            className="w-full flex items-center justify-between text-left"
          >
            <span className="text-sm font-bold text-slate-700">
              Cancelled Bookings ({cancelledBookings.length})
            </span>
            <span className="material-symbols-outlined text-slate-400" aria-hidden="true">
              {showCancelled ? 'expand_less' : 'expand_more'}
            </span>
          </button>
          {showCancelled && (
            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
              {cancelledBookings.map(b => (
                <Link
                  key={b.id}
                  to={`/my-account/booking/${b.id}`}
                  className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] hover:border-slate-300 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">{b.package_name || 'Cancelled Trip'}</p>
                    <p className="text-[11px] text-slate-500">
                      {b.travel_date ? new Date(b.travel_date).toLocaleDateString('en-IN') : ''} • {formatPrice(b.total_price || 0)}
                    </p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-rose-50 text-rose-700 border border-rose-200">
                    Cancelled
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Interactive India Circuit Explorer */}
      <InteractiveIndiaExplorer
        packages={packages}
        wishlistedIds={wishlistPackageIds}
        onToggleWishlist={onToggleWishlist}
        onRequestQuote={(dest, pkgId) => onOpenQuoteModal(dest, pkgId)}
        onOpenConcierge={onOpenChatModal}
      />

      {/* Curated Escapes from Live Packages */}
      {curatedPackages.length > 0 && (
        <section aria-labelledby="curated-escapes-heading" className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 id="curated-escapes-heading" className="font-display font-bold text-xl text-slate-900">
                Curated International &amp; Regional Escapes
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live handpicked packages ready to customize or shortlist into your Wishlist.
              </p>
            </div>
            <Link
              to="/packages"
              className="text-xs font-bold text-[#C9732A] hover:underline inline-flex items-center gap-1"
            >
              View All Packages &rarr;
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {curatedPackages.map(pkg => {
              const saved = wishlistPackageIds.includes(pkg.id);
              return (
                <div
                  key={pkg.id}
                  className="bg-white rounded-3xl border border-[#EDE8DF] overflow-hidden shadow-sm hover:shadow-md transition-shadow flex flex-col"
                >
                  <div className="relative h-40 bg-slate-100">
                    {pkg.image ? (
                      <img
                        src={pkg.image}
                        alt={pkg.title}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : null}
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-slate-900/75 backdrop-blur-sm text-white text-[10px] font-bold">
                      {pkg.days}D / {Math.max(0, pkg.days - 1)}N
                    </span>
                    <button
                      type="button"
                      aria-label={saved ? `Remove ${pkg.title} from wishlist` : `Save ${pkg.title} to wishlist`}
                      onClick={() => onToggleWishlist(pkg.id)}
                      className={`absolute top-3 right-3 w-8 h-8 rounded-full flex items-center justify-center border shadow-sm transition-colors ${
                        saved
                          ? 'bg-rose-500 text-white border-rose-500'
                          : 'bg-white/90 text-slate-700 border-white hover:text-rose-500'
                      }`}
                    >
                      <span
                        className="material-symbols-outlined text-[18px]"
                        style={saved ? { fontVariationSettings: "'FILL' 1" } : undefined}
                        aria-hidden="true"
                      >
                        favorite
                      </span>
                    </button>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#C9732A] truncate">
                        {resolvePackageLocationLabel(pkg, masterLocations)}
                      </p>
                      <h3 className="font-display font-bold text-sm text-slate-900 line-clamp-2 mt-0.5">
                        {formatPackageDisplayTitle(pkg.title)}
                      </h3>
                    </div>

                    <div className="space-y-3">
                      <div className="flex items-baseline justify-between">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Starting from</span>
                          <span className="text-base font-black text-slate-900">{formatPrice(pkg.price)}</span>
                          {pkg.originalPrice && pkg.originalPrice > pkg.price && (
                            <span className="ml-1.5 text-[11px] text-slate-400 line-through">
                              {formatPrice(pkg.originalPrice)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Link
                          to={`/packages/${pkg.id}`}
                          className="flex-1 text-center py-2 rounded-xl bg-[#FDFBF7] hover:bg-[#F4EEE4] border border-[#EDE8DF] text-slate-800 text-xs font-bold transition-colors"
                        >
                          View Details
                        </Link>
                        <button
                          type="button"
                          onClick={() => onOpenQuoteModal(formatPackageDisplayTitle(pkg.title), pkg.id)}
                          className="px-3 py-2 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold shadow-xs transition-colors"
                        >
                          Inquire
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
