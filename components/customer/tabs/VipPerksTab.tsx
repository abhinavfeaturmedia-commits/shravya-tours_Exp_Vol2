import React, { useState } from 'react';
import { toast } from 'sonner';
import { formatPrice } from '../../../utils/packageUtils';
import { confirmAction } from '../../ui/ConfirmDialog';
import { LoyaltyPointsLog, ReferralRecord } from '../customerPortalTypes';

export type MembershipBillingCycle = 'Monthly' | 'Quarterly' | '6 Months' | 'Yearly';

export interface VipPerksTabProps {
  customerId?: string | number;
  customerName: string;
  loyaltyPoints: number;
  loyaltyHistory: LoyaltyPointsLog[];
  referralCode: string;
  referrals: ReferralRecord[];
  totalSpend: number;
  myMembership: any;
  publicPlans: any[];
  razorpayLoading: boolean;
  onJoinMembershipRazorpay: (plan: any, billingCycle: MembershipBillingCycle) => Promise<void> | void;
  onCancelMembership: (membershipId: string) => Promise<void> | void;
  onSendReferral: (email: string) => Promise<boolean>;
}

const BILLING_CYCLES: ReadonlyArray<{ key: MembershipBillingCycle; label: string; suffix: string }> = [
  { key: 'Monthly', label: 'Monthly', suffix: '/ mo' },
  { key: 'Quarterly', label: 'Quarterly', suffix: '/ qtr' },
  { key: '6 Months', label: '6 Months', suffix: '/ 6 mo' },
  { key: 'Yearly', label: 'Yearly (Best Value)', suffix: '/ year' },
];

const getPlanPriceForCycle = (plan: any, cycle: MembershipBillingCycle): number => {
  if (!plan) return 0;
  if (cycle === 'Monthly') return Number(plan.pricePerMonth || 0);
  if (cycle === 'Quarterly') return Number(plan.pricePerQuarter || 0);
  if (cycle === '6 Months') return Number(plan.pricePerHalfYear || 0);
  return Number(plan.pricePerYear || 0);
};

const getLoyaltyTierInfo = (spend: number) => {
  if (spend >= 1_200_000) {
    return {
      current: 'Platinum Concierge',
      next: 'Apex Ambassador',
      nextThreshold: 1_200_000,
      progress: 100,
      cardGradient: 'from-slate-900 via-slate-800 to-zinc-700',
    };
  }
  if (spend >= 500_000) {
    return {
      current: 'Gold Elite',
      next: 'Platinum Concierge',
      nextThreshold: 1_200_000,
      progress: Math.min(100, Math.round(((spend - 500_000) / 700_000) * 100)),
      cardGradient: 'from-amber-700 via-amber-600 to-yellow-600',
    };
  }
  if (spend >= 150_000) {
    return {
      current: 'Silver VIP',
      next: 'Gold Elite',
      nextThreshold: 500_000,
      progress: Math.min(100, Math.round(((spend - 150_000) / 350_000) * 100)),
      cardGradient: 'from-slate-600 via-slate-500 to-slate-400',
    };
  }
  return {
    current: 'Bronze Member',
    next: 'Silver VIP',
    nextThreshold: 150_000,
    progress: Math.min(100, Math.round((spend / 150_000) * 100)),
    cardGradient: 'from-[#9A4E15] via-[#C9732A] to-[#87400D]',
  };
};

export const VipPerksTab: React.FC<VipPerksTabProps> = ({
  customerId,
  customerName,
  loyaltyPoints,
  loyaltyHistory,
  referralCode,
  referrals,
  totalSpend,
  myMembership,
  publicPlans,
  razorpayLoading,
  onJoinMembershipRazorpay,
  onCancelMembership,
  onSendReferral,
}) => {
  const [selectedCycle, setSelectedCycle] = useState<MembershipBillingCycle>('Yearly');
  const [inviteEmail, setInviteEmail] = useState('');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [cancellingMembership, setCancellingMembership] = useState(false);

  const tierInfo = getLoyaltyTierInfo(totalSpend);
  const hasActiveClub = myMembership && myMembership.status === 'Active';
  const cardBadgeTitle = hasActiveClub
    ? `${myMembership.planName || myMembership.tier} Club`
    : tierInfo.current;

  const formattedMemberCode = customerId
    ? `SHR-${String(customerId).padStart(6, '0')}`
    : 'SHR-VIP';

  const referralShareUrl =
    typeof window !== 'undefined' && referralCode
      ? `${window.location.origin}/customer/register?ref=${encodeURIComponent(referralCode)}`
      : '';

  const handleCopyReferral = async () => {
    if (!referralShareUrl) return;
    try {
      await navigator.clipboard.writeText(referralShareUrl);
      toast.success('Personal referral signup link copied!');
    } catch {
      toast.info(`Share code: ${referralCode}`);
    }
  };

  const handleNativeShare = async () => {
    if (!referralShareUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Join Shrawello Travel Hub & Earn 500 Bonus Points',
          text: `Use my Shrawello referral code (${referralCode}) when creating your account. We both earn 500 bonus points when you book your first trip!`,
          url: referralShareUrl,
        });
        return;
      } catch {
        // User dismissed native share; fall back silently
      }
    }
    await handleCopyReferral();
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteEmail.trim();
    if (!cleaned || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      toast.error('Please enter a valid friend email address.');
      return;
    }
    setSendingInvite(true);
    try {
      const ok = await onSendReferral(cleaned);
      if (ok) setInviteEmail('');
    } finally {
      setSendingInvite(false);
    }
  };

  const handleWithdrawOrCancel = async () => {
    if (!myMembership?.id) return;
    const isPending = myMembership.status === 'Pending';
    const confirmed = await confirmAction(
      isPending
        ? 'Withdraw your pending club membership request?'
        : 'Cancel your active club membership? Existing perks will no longer renew.'
    );
    if (!confirmed) return;

    setCancellingMembership(true);
    try {
      await onCancelMembership(myMembership.id);
    } finally {
      setCancellingMembership(false);
    }
  };

  const activeCycleSuffix = BILLING_CYCLES.find(c => c.key === selectedCycle)?.suffix || '/ year';

  return (
    <div className="space-y-7">
      {/* Row 1: Digital Membership Card + Loyalty Balance Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Digital Luxury Card */}
        <div
          className={`lg:col-span-5 rounded-3xl p-6 sm:p-7 text-white bg-gradient-to-br ${
            hasActiveClub ? 'from-slate-900 via-[#1E293B] to-[#9A4E15]' : tierInfo.cardGradient
          } shadow-md flex flex-col justify-between min-h-[215px] relative overflow-hidden`}
        >
          <div className="absolute -right-8 -top-8 w-36 h-36 rounded-full bg-white/10 blur-xl pointer-events-none" />
          <div className="flex items-start justify-between gap-3 relative z-10">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/75">
                {hasActiveClub ? 'Shrawello Priority Club' : 'Shrawello Luxury Circle'}
              </p>
              <h2 className="font-display font-bold text-2xl text-white mt-1">
                {cardBadgeTitle}
              </h2>
              {hasActiveClub && myMembership.expiresOn && (
                <p className="text-[11px] text-amber-200 mt-0.5">
                  Active until {new Date(myMembership.expiresOn).toLocaleDateString('en-IN')}
                </p>
              )}
            </div>
            <div className="w-10 h-10 rounded-2xl bg-white/15 backdrop-blur-sm border border-white/20 flex items-center justify-center">
              <span className="material-symbols-outlined text-white text-xl" aria-hidden="true">
                workspace_premium
              </span>
            </div>
          </div>

          <div className="relative z-10 space-y-2 mt-6">
            {hasActiveClub && (
              <div className="flex flex-wrap gap-1.5">
                {Number(myMembership.tourDiscount || 0) > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-white/15 text-[10px] font-bold">
                    Tours -{myMembership.tourDiscount}%
                  </span>
                )}
                {Number(myMembership.hotelDiscount || 0) > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-white/15 text-[10px] font-bold">
                    Hotels -{myMembership.hotelDiscount}%
                  </span>
                )}
                {Number(myMembership.flightDiscount || 0) > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-white/15 text-[10px] font-bold">
                    Flights -{myMembership.flightDiscount}%
                  </span>
                )}
                {Number(myMembership.cabDiscount || 0) > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-white/15 text-[10px] font-bold">
                    Cabs -{myMembership.cabDiscount}%
                  </span>
                )}
              </div>
            )}
            <p className="text-xs font-mono tracking-wider text-white/80">
              ID: {formattedMemberCode}
            </p>
            <p className="text-sm font-bold tracking-wide uppercase text-white">
              {customerName || 'Valued Traveler'}
            </p>
          </div>
        </div>

        {/* Loyalty Points Balance Card */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-[#EDE8DF] p-6 sm:p-7 shadow-sm flex flex-col justify-between gap-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Loyalty Points Balance
            </p>
            <div className="flex flex-wrap items-center gap-3 mt-1.5">
              <span className="font-display font-black text-3xl sm:text-4xl text-slate-900">
                {loyaltyPoints.toLocaleString('en-IN')}
              </span>
              <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                Worth {formatPrice(loyaltyPoints * 10)} on Bookings
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-2.5 leading-relaxed">
              Earn <strong>10 points</strong> for every <strong>₹1,000</strong> in verified trip payments plus{' '}
              <strong>500 bonus points</strong> per referred friend booking. Redeem points directly on any booking invoice (1 pt = ₹10).
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-700">
                Tier Progress: <span className="text-[#C9732A]">{tierInfo.current}</span>
              </span>
              <span className="font-semibold text-slate-500">
                {formatPrice(totalSpend)} / {formatPrice(tierInfo.nextThreshold)} ({tierInfo.next})
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-[#F1ECE3] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#C9732A] to-emerald-500 transition-all duration-500"
                style={{ width: `${tierInfo.progress}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Active / Pending Paid Club Membership Status */}
      {myMembership && (
        <div className="bg-white rounded-3xl border border-[#EDE8DF] p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display font-bold text-lg text-slate-900">
                  {myMembership.planName || 'Your Club Membership'}
                </h3>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                    myMembership.status === 'Active'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : myMembership.status === 'Pending'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {myMembership.status}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Billing: <strong>{myMembership.billingCycle || 'Yearly'}</strong> • Amount Paid:{' '}
                <strong>{formatPrice(myMembership.pricePaid || 0)}</strong>
                {myMembership.expiresOn
                  ? ` • Valid until ${new Date(myMembership.expiresOn).toLocaleDateString('en-IN')}`
                  : ''}
              </p>
            </div>

            {['Active', 'Pending'].includes(myMembership.status) && (
              <button
                type="button"
                disabled={cancellingMembership}
                onClick={handleWithdrawOrCancel}
                className="px-4 py-2 rounded-xl bg-white hover:bg-rose-50 border border-[#EDE8DF] hover:border-rose-200 text-rose-600 text-xs font-bold transition-colors disabled:opacity-50"
              >
                {cancellingMembership
                  ? 'Updating...'
                  : myMembership.status === 'Pending'
                  ? 'Withdraw Request'
                  : 'Cancel Membership'}
              </button>
            )}
          </div>

          {myMembership.pendingUpgrade && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Upgrade request to <strong>{myMembership.pendingUpgrade.planName}</strong> is pending verification.
            </div>
          )}
        </div>
      )}

      {/* Invite Friends & Earn Points */}
      <div className="bg-white rounded-3xl border border-[#EDE8DF] p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FDF3E7] text-[#C9732A] flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-xl" aria-hidden="true">card_giftcard</span>
            </div>
            <div>
              <h3 className="font-display font-bold text-base sm:text-lg text-slate-900">
                Invite Friends &amp; Earn Points
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Share your personal signup link. When your friend registers with it and completes their first trip payment, you both receive{' '}
                <strong>500 bonus loyalty points</strong> (worth ₹5,000)!
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-[#FDFBF7] border border-[#EDE8DF] rounded-2xl p-1.5 pl-3.5 self-start lg:self-auto shrink-0">
            <span className="text-xs font-mono font-bold text-slate-900">
              {referralCode || 'LOADING...'}
            </span>
            <button
              type="button"
              onClick={handleCopyReferral}
              className="px-3.5 py-2 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold transition-colors"
            >
              Copy Link
            </button>
            <button
              type="button"
              onClick={handleNativeShare}
              aria-label="Share referral link"
              className="p-2 rounded-xl bg-white hover:bg-[#FDFBF7] border border-[#EDE8DF] text-slate-700 transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">share</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleInviteSubmit} className="flex flex-col sm:flex-row gap-2.5 max-w-xl">
          <input
            type="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            value={inviteEmail}
            onChange={e => setInviteEmail(e.target.value)}
            placeholder="friend@example.com"
            className="flex-1 bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-4 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-[#C9732A]"
          />
          <button
            type="submit"
            disabled={sendingInvite}
            className="px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs sm:text-sm font-bold shadow-sm transition-colors disabled:opacity-50"
          >
            {sendingInvite ? 'Sending Email...' : 'Send Invite Email'}
          </button>
        </form>
      </div>

      {/* Explore Premium Club Memberships */}
      <section aria-labelledby="club-plans-heading" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 id="club-plans-heading" className="font-display font-bold text-xl text-slate-900">
              Explore Premium Club Memberships
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Unlock priority hotel upgrades, VIP lounge passes, and member-only discounts across bookings.
            </p>
          </div>

          <div className="inline-flex flex-wrap bg-[#F3EEE5] p-1 rounded-2xl border border-[#EDE8DF] self-start">
            {BILLING_CYCLES.map(c => {
              const active = selectedCycle === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setSelectedCycle(c.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {c.key}
                </button>
              );
            })}
          </div>
        </div>

        {publicPlans.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {publicPlans.map(plan => {
              const cyclePrice = getPlanPriceForCycle(plan, selectedCycle);
              const perksList: string[] = Array.isArray(plan.perks)
                ? plan.perks.map((p: any) => (typeof p === 'string' ? p : p?.text || p?.label || '')).filter(Boolean)
                : [];
              const isCurrentPlan =
                myMembership &&
                myMembership.status === 'Active' &&
                String(myMembership.planId) === String(plan.id);

              return (
                <div
                  key={plan.id}
                  className={`bg-white rounded-3xl border p-6 shadow-sm flex flex-col justify-between gap-5 ${
                    isCurrentPlan ? 'border-emerald-400 ring-2 ring-emerald-100' : 'border-[#EDE8DF]'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display font-bold text-base text-slate-900">
                          {plan.name}
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {[
                            Number(plan.tourDiscount || 0) > 0 && `Tours -${plan.tourDiscount}%`,
                            Number(plan.hotelDiscount || 0) > 0 && `Hotels -${plan.hotelDiscount}%`,
                            Number(plan.flightDiscount || 0) > 0 && `Flights -${plan.flightDiscount}%`,
                            Number(plan.cabDiscount || 0) > 0 && `Cabs -${plan.cabDiscount}%`,
                          ]
                            .filter(Boolean)
                            .join(' • ') || 'Priority Concierge Tier'}
                        </p>
                      </div>
                      <span
                        className="px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider border border-amber-200 bg-amber-50 text-amber-800 shrink-0"
                      >
                        {plan.tier || 'VIP'}
                      </span>
                    </div>

                    <div>
                      {cyclePrice > 0 ? (
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-display font-black text-2xl sm:text-3xl text-slate-900">
                            {formatPrice(cyclePrice)}
                          </span>
                          <span className="text-xs font-semibold text-slate-500">
                            {activeCycleSuffix}
                          </span>
                        </div>
                      ) : (
                        <p className="text-sm font-bold text-slate-400">
                          Not offered on {selectedCycle} cycle
                        </p>
                      )}
                    </div>

                    <ul className="space-y-2 text-xs text-slate-600">
                      {perksList.length > 0 ? (
                        perksList.map((perk, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span
                              className="material-symbols-outlined text-[16px] text-emerald-600 shrink-0 mt-0.2"
                              aria-hidden="true"
                            >
                              check_circle
                            </span>
                            <span>{perk}</span>
                          </li>
                        ))
                      ) : (
                        <li className="text-slate-400 italic">Dedicated VIP Priority Support</li>
                      )}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={razorpayLoading || cyclePrice <= 0 || isCurrentPlan}
                    onClick={() => onJoinMembershipRazorpay(plan, selectedCycle)}
                    className={`w-full py-3 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
                      isCurrentPlan
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                        : cyclePrice <= 0
                        ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                        : 'bg-[#C9732A] hover:bg-[#A85E1E] text-white shadow-sm'
                    }`}
                  >
                    {isCurrentPlan
                      ? 'Current Active Plan'
                      : razorpayLoading
                      ? 'Processing Checkout...'
                      : hasActiveClub
                      ? 'Upgrade with Razorpay'
                      : 'Join with Razorpay'}
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white rounded-3xl border border-[#EDE8DF] p-8 text-center text-sm text-slate-500">
            Membership plans are currently being refreshed. Check back shortly!
          </div>
        )}
      </section>

      {/* Row 4: Points Ledger & Referral Activity Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Points History */}
        <div className="bg-white rounded-3xl border border-[#EDE8DF] p-5 sm:p-6 shadow-sm space-y-3">
          <h3 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
            <span className="material-symbols-outlined text-[#C9732A] text-[20px]" aria-hidden="true">history</span>
            Points Ledger
          </h3>
          {loyaltyHistory.length > 0 ? (
            <div className="divide-y divide-[#F4EFE7] max-h-72 overflow-y-auto pr-1">
              {loyaltyHistory.map(item => {
                const isEarned = Number(item.points) >= 0;
                return (
                  <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {item.description || item.transaction_type}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {item.created_at
                          ? new Date(item.created_at).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })
                          : ''}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                        isEarned
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {isEarned ? `+${item.points}` : item.points} pts
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-6 text-center">
              No points activity yet. Verified payments earn 10 pts per ₹1,000!
            </p>
          )}
        </div>

        {/* Referral Tracker */}
        <div className="bg-white rounded-3xl border border-[#EDE8DF] p-5 sm:p-6 shadow-sm space-y-3">
          <h3 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
            <span className="material-symbols-outlined text-emerald-700 text-[20px]" aria-hidden="true">group_add</span>
            Referral Activity ({referrals.length})
          </h3>
          {referrals.length > 0 ? (
            <div className="divide-y divide-[#F4EFE7] max-h-72 overflow-y-auto pr-1">
              {referrals.map(ref => (
                <div key={ref.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {ref.referred_email}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Invited{' '}
                      {ref.created_at
                        ? new Date(ref.created_at).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })
                        : ''}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border shrink-0 ${
                      (ref.status || '').toLowerCase() === 'rewarded'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : (ref.status || '').toLowerCase() === 'registered'
                        ? 'bg-sky-50 text-sky-700 border-sky-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {ref.status || 'Invited'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-6 text-center">
              No friends invited yet. Send an invite above to start earning 500 pts!
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
