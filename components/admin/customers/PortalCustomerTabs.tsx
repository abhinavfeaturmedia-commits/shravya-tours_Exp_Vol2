import React from 'react';
import { toast } from 'sonner';
import {
  PortalCustomerDetails,
  PortalVisaDocumentItem,
  PortalWishlistItem,
  portalCustomerApi,
} from './customerHubTypes';

const formatShortDate = (d?: string | null) => {
  if (!d) return '—';
  const parsed = new Date(d);
  if (isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const getPassportExpiryBadge = (expiry?: string | null) => {
  if (!expiry) return null;
  const exp = new Date(expiry);
  if (isNaN(exp.getTime())) return null;
  const days = Math.ceil((exp.getTime() - Date.now()) / 86_400_000);
  if (days < 0) {
    return { label: 'Expired', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300' };
  }
  if (days <= 180) {
    return { label: `Expires in ${days}d (<6m)`, cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' };
  }
  return { label: `Valid (${formatShortDate(expiry)})`, cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' };
};

export interface PortalCustomerTabsProps {
  activeTab: 'wishlist' | 'documents' | 'loyalty';
  details: PortalCustomerDetails | null;
  loading: boolean;
  canEdit: boolean;
  onCreateLeadFromWishlist: (item?: PortalWishlistItem) => void;
  onCreateLeadFromEnquiry: (dest: string, message?: string) => void;
  onOpenPreview: (preview: { kind: 'vault' | 'visa'; id: string | number; title: string }) => void;
  onOpenRejectVisa: (doc: PortalVisaDocumentItem) => void;
  onOpenLoyaltyAdjust: () => void;
  onOpenNotify: (preset?: { title?: string; message?: string; link?: string }) => void;
  onOpenSupportChat: () => void;
  onRefreshDetails: () => void;
}

export const PortalCustomerTabs: React.FC<PortalCustomerTabsProps> = ({
  activeTab,
  details,
  loading,
  canEdit,
  onCreateLeadFromWishlist,
  onCreateLeadFromEnquiry,
  onOpenPreview,
  onOpenRejectVisa,
  onOpenLoyaltyAdjust,
  onOpenNotify,
  onOpenSupportChat,
  onRefreshDetails,
}) => {
  if (loading && !details) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-2xl bg-white dark:bg-slate-800 animate-pulse border border-slate-100 dark:border-slate-800" />
        ))}
      </div>
    );
  }

  if (!details) {
    return (
      <div className="bg-white dark:bg-slate-800 p-8 rounded-2xl border border-slate-200 dark:border-slate-700 text-center space-y-2">
        <span className="material-symbols-outlined text-4xl text-slate-300">cloud_off</span>
        <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No Website Account Linked</p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          This customer hasn&apos;t registered on the website portal yet, or their website account isn&apos;t linked to this CRM profile.
        </p>
      </div>
    );
  }

  const handleApproveVisaDoc = async (doc: PortalVisaDocumentItem) => {
    try {
      await portalCustomerApi.reviewVisaDoc(doc.id, { action: 'approve' });
      toast.success(`Approved "${doc.document_name}" and notified customer.`);
      onRefreshDetails();
    } catch (err: any) {
      toast.error(err.message || 'Failed to approve visa document');
    }
  };

  // ── TAB 6: WISHLIST & ONLINE ACTIVITY ──────────────────────────────────────
  if (activeTab === 'wishlist') {
    return (
      <div className="space-y-5 animate-in fade-in">
        {/* Wishlisted Packages */}
        <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-rose-500">favorite</span>
              Saved Wishlist ({details.wishlist.length})
            </h3>
            {details.wishlist.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onOpenNotify({
                    title: 'Special Offer on Your Wishlisted Trip!',
                    message: `Hi ${details.profile.name.split(' ')[0]}, we have an exclusive deal ready for the trips in your wishlist!`,
                    link: '/my-account?tab=wishlist',
                  })
                }
                className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-[14px]">notifications_active</span>
                Send Wishlist Offer
              </button>
            )}
          </div>

          {details.wishlist.length === 0 ? (
            <p className="text-xs text-slate-400 italic">No packages wishlisted yet.</p>
          ) : (
            <div className="space-y-3">
              {details.wishlist.map((w) => (
                <div
                  key={w.package_id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {w.image ? (
                      <img
                        src={w.image}
                        alt={w.title || 'Package'}
                        className="size-12 rounded-xl object-cover shrink-0 bg-slate-200"
                      />
                    ) : (
                      <div className="size-12 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-500 flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined">luggage</span>
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-black text-slate-900 dark:text-white customer-single-line">
                        {w.title || w.package_id}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {w.location || 'Tour'} · {w.days ? `${w.days}D` : ''} ·{' '}
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          {w.price ? `₹${Number(w.price).toLocaleString('en-IN')}` : 'Custom'}
                        </span>
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">Saved {formatShortDate(w.wishlisted_at)}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCreateLeadFromWishlist(w)}
                    className="px-3 py-1.5 rounded-xl bg-primary text-white hover:bg-primary-dark text-[11px] font-bold shrink-0 inline-flex items-center gap-1 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[14px]">add_circle</span>
                    Create Lead
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Portal Custom Enquiries */}
        <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
          <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px] text-amber-500">live_help</span>
            Portal Enquiries ({details.enquiries.length})
          </h3>
          {details.enquiries.length === 0 ? (
            <p className="text-xs text-slate-400 italic">No enquiries submitted from portal.</p>
          ) : (
            <div className="space-y-2.5">
              {details.enquiries.map((enq) => (
                <div key={enq.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900 dark:text-white">{enq.destination}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                        {enq.status || 'Pending'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onCreateLeadFromEnquiry(enq.destination, enq.message)}
                        className="text-[11px] font-bold text-primary hover:underline"
                      >
                        Follow Up in Leads →
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {enq.pax ? `${enq.pax} pax · ` : ''}
                    {enq.travel_date ? `Target: ${formatShortDate(enq.travel_date)} · ` : ''}
                    {enq.budget ? `Budget: ${enq.budget}` : ''}
                  </p>
                  {enq.message && <p className="text-xs text-slate-700 dark:text-slate-300 mt-1.5">{enq.message}</p>}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Packing Checklists & Reviews */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
            <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-emerald-500">checklist</span>
              Packing Progress ({details.packingChecklists.length})
            </h3>
            {details.packingChecklists.length === 0 ? (
              <p className="text-xs text-slate-400 italic">No packing checklists created.</p>
            ) : (
              <div className="space-y-2.5">
                {details.packingChecklists.map((pc) => {
                  let items: Array<{ checked?: boolean }> = [];
                  try {
                    items = JSON.parse(pc.items || '[]');
                  } catch {
                    items = [];
                  }
                  const checkedCount = items.filter((i) => i.checked).length;
                  const pct = items.length > 0 ? Math.round((checkedCount / items.length) * 100) : 0;
                  return (
                    <div key={pc.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 text-xs">
                      <div className="flex justify-between font-bold text-slate-800 dark:text-slate-200">
                        <span className="truncate">{pc.booking_title || pc.booking_id}</span>
                        <span>{checkedCount}/{items.length}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
            <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-amber-500">star</span>
              Submitted Reviews ({details.reviews.length})
            </h3>
            {details.reviews.length === 0 ? (
              <p className="text-xs text-slate-400 italic">No reviews submitted yet.</p>
            ) : (
              <div className="space-y-2.5">
                {details.reviews.map((r) => (
                  <div key={r.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="font-bold text-slate-800 dark:text-white truncate">{r.booking_title || 'Trip Review'}</span>
                      <span className="text-amber-500 font-black">{'★'.repeat(Math.max(1, Math.min(5, Number(r.rating || 5))))}</span>
                    </div>
                    {r.review_text && <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">{r.review_text}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  // ── TAB 7: DOCUMENT VAULT, VISA DESK & CO-TRAVELERS ────────────────────────
  if (activeTab === 'documents') {
    return (
      <div className="space-y-5 animate-in fade-in">
        {!details.canViewIdDocs && (
          <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 flex items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <span className="material-symbols-outlined text-[18px]">lock</span>
            <span>
              Passport numbers, Aadhaar numbers, and uploaded ID files are hidden because your role lacks{' '}
              <strong>View Passports &amp; ID Documents</strong> permission.
            </span>
          </div>
        )}

        {/* Visa Desk Document Review */}
        <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
          <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-4 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px] text-indigo-500">fact_check</span>
            Visa Desk &amp; Checklist Review ({details.visaApplications.length})
          </h3>
          {details.visaApplications.length === 0 ? (
            <p className="text-xs text-slate-400 italic">No active visa applications for this customer.</p>
          ) : (
            <div className="space-y-4">
              {details.visaApplications.map((va) => (
                <div key={va.id} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700/60 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-black text-slate-900 dark:text-white">
                        {va.country} Visa · {va.booking_title || va.booking_id}
                      </p>
                      {va.remarks && <p className="text-[11px] text-slate-500 mt-0.5">{va.remarks}</p>}
                    </div>
                    <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">
                      {va.status}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {va.documents.map((vd) => (
                      <div key={vd.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 dark:text-slate-200">{vd.document_name}</p>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                                vd.status === 'Approved'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : vd.status === 'Rejected'
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                              }`}
                            >
                              {vd.status}
                            </span>
                            {vd.rejection_reason && (
                              <span className="text-[11px] text-rose-600 dark:text-rose-400">{vd.rejection_reason}</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {vd.hasFile && vd.canView && (
                            <button
                              type="button"
                              onClick={() => onOpenPreview({ kind: 'visa', id: vd.id, title: `${va.country} - ${vd.document_name}` })}
                              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold hover:border-primary hover:text-primary"
                            >
                              Preview
                            </button>
                          )}
                          {canEdit && vd.hasFile && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApproveVisaDoc(vd)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenRejectVisa(vd)}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Private Document Vault */}
        <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
          <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px] text-primary">folder_shared</span>
            Customer Document Vault ({details.documents.length})
          </h3>
          {details.documents.length === 0 ? (
            <p className="text-xs text-slate-400 italic">No documents uploaded in their vault.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {details.documents.map((doc) => (
                <div
                  key={doc.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="text-[10px] font-black uppercase text-primary block">{doc.doc_type}</span>
                    <p className="text-xs font-bold text-slate-800 dark:text-white customer-single-line">{doc.filename}</p>
                    <span className="text-[10px] text-slate-400">{formatShortDate(doc.created_at)}</span>
                  </div>
                  {doc.canView ? (
                    <button
                      type="button"
                      onClick={() => onOpenPreview({ kind: 'vault', id: doc.id, title: doc.filename })}
                      className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold hover:border-primary hover:text-primary shrink-0"
                    >
                      View
                    </button>
                  ) : (
                    <span className="material-symbols-outlined text-[16px] text-slate-400 shrink-0" title="Permission required">
                      lock
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Saved Co-Travelers & Passport Alerts */}
        <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
          <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px] text-sky-500">diversity_3</span>
            Saved Family &amp; Co-Travelers ({details.coTravelers.length})
          </h3>
          {details.coTravelers.length === 0 ? (
            <p className="text-xs text-slate-400 italic">No co-travelers saved yet.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {details.coTravelers.map((ct) => {
                const expBadge = getPassportExpiryBadge(ct.passport_expiry);
                return (
                  <div
                    key={ct.id}
                    className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-black text-slate-900 dark:text-white truncate">{ct.name}</p>
                      {ct.relation && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 shrink-0">
                          {ct.relation}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {[ct.gender, ct.age ? `${ct.age} yrs` : null, ct.nationality].filter(Boolean).join(' · ') || 'No demographics'}
                    </p>
                    {ct.passport_no && (
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Passport: <span className="font-mono">{ct.passport_no}</span>
                      </p>
                    )}
                    {ct.aadhar_no && (
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        Aadhaar: <span className="font-mono">{ct.aadhar_no}</span>
                      </p>
                    )}
                    {expBadge && (
                      <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${expBadge.cls}`}>
                        {expBadge.label}
                      </span>
                    )}
                    {ct.meal_preference && (
                      <p className="text-[10px] text-slate-500">Meal: {ct.meal_preference}</p>
                    )}
                    {ct.emergency_contact && (
                      <p className="text-[10px] text-slate-500">Emergency: {ct.emergency_contact}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Self-Service Trip Detail Forms */}
        {details.tripForms.length > 0 && (
          <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
            <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-teal-500">assignment</span>
              Submitted Trip Detail Forms ({details.tripForms.length})
            </h3>
            <div className="space-y-2">
              {details.tripForms.map((tf) => (
                <div key={tf.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-slate-800 dark:text-white">
                      {tf.destination || 'Trip Form'} {tf.trip_occasion ? `· ${tf.trip_occasion}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {tf.pax_adult || 1}A {tf.pax_child ? `+ ${tf.pax_child}C` : ''} · {tf.status}
                    </p>
                  </div>
                  <a
                    href={`/trip-details/${tf.token}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-bold text-primary hover:underline shrink-0"
                  >
                    Open Form →
                  </a>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  // ── TAB 8: LOYALTY, REFERRALS & PORTAL ALERTS ──────────────────────────────
  return (
    <div className="space-y-5 animate-in fade-in">
      {/* Loyalty Wallet Header Card */}
      <section className="bg-gradient-to-br from-amber-500/10 via-orange-500/5 to-transparent p-5 rounded-2xl border border-amber-300/40 dark:border-amber-800/40 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-300 block">
            Travel Wallet Balance
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-3xl font-black text-slate-900 dark:text-white">
              {details.profile.loyaltyPoints.toLocaleString('en-IN')}
            </span>
            <span className="text-xs font-bold text-slate-500">pts</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] text-slate-600 dark:text-slate-300">
            <span>
              Referral Code: <strong className="font-mono text-primary">{details.profile.referralCode || '—'}</strong>
            </span>
            {details.profile.referredBy && (
              <span className="px-2 py-0.5 rounded-full bg-white/80 dark:bg-slate-800 text-[10px] font-bold">
                Referred by {details.profile.referredBy.name}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={onOpenLoyaltyAdjust}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-sm inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px]">toll</span>
              Gift / Adjust Points
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenNotify()}
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-primary text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]">notifications</span>
            Send Bell Alert
          </button>
          <button
            type="button"
            onClick={onOpenSupportChat}
            className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-primary hover:text-primary text-xs font-bold inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]">forum</span>
            Support Chat
            {details.chatSummary && details.chatSummary.unread_count > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px]">
                {details.chatSummary.unread_count}
              </span>
            )}
          </button>
        </div>
      </section>

      {/* Points Ledger & Referrals */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
          <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3">
            Points Ledger ({details.loyaltyHistory.length})
          </h3>
          {details.loyaltyHistory.length === 0 ? (
            <p className="text-xs text-slate-400 italic">No loyalty transactions yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar pr-1">
              {details.loyaltyHistory.map((h) => {
                const isCredit = Number(h.points) > 0 && h.transaction_type !== 'Redeemed';
                return (
                  <div key={h.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 text-xs flex justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 dark:text-slate-200">{h.transaction_type}</p>
                      <p className="text-[11px] text-slate-500">{h.description}</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">{formatShortDate(h.created_at)}</p>
                    </div>
                    <span className={`font-black shrink-0 ${isCredit ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {isCredit ? `+${h.points}` : h.points}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
          <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3">
            Friends Referred ({details.referrals.length})
          </h3>
          {details.referrals.length === 0 ? (
            <p className="text-xs text-slate-400 italic">No referral invites sent yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar pr-1">
              {details.referrals.map((ref) => (
                <div key={ref.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 text-xs flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 dark:text-white truncate">{ref.referred_email}</p>
                    <p className="text-[10px] text-slate-400">{formatShortDate(ref.created_at)}</p>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                      ref.status === 'Rewarded'
                        ? 'bg-emerald-100 text-emerald-700'
                        : ref.status === 'Registered'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {ref.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Portal Bell Notifications */}
      <section className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
        <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider mb-3">
          Recent Portal Bell Alerts ({details.notifications.length})
        </h3>
        {details.notifications.length === 0 ? (
          <p className="text-xs text-slate-400 italic">No portal notifications sent to this user yet.</p>
        ) : (
          <div className="space-y-2 max-h-56 overflow-y-auto custom-scrollbar pr-1">
            {details.notifications.map((n) => (
              <div key={n.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 text-xs flex justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 dark:text-white">{n.title}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{n.message}</p>
                </div>
                <div className="text-right shrink-0">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${n.is_read ? 'bg-slate-200 text-slate-600' : 'bg-primary/15 text-primary'}`}>
                    {n.is_read ? 'Read' : 'Unread'}
                  </span>
                  <p className="text-[10px] text-slate-400 mt-1">{formatShortDate(n.created_at)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
