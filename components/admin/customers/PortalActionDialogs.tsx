import React, { useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Customer } from '../../../types';
import { PortalCustomerSummary, portalCustomerApi } from './customerHubTypes';

interface BaseDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}

const NativeModalDialog: React.FC<BaseDialogProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  children,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [isOpen]);

  const isOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return e.target === dialogRef.current;
    return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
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
        pressedOutsideRef.current = isOutside(e);
      }}
      onPointerUp={(e) => {
        const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
        if (pressedOutsideRef.current && isOutside(e) && (!supportsClosedBy || e.target === dialogRef.current)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className={`portal-dialog w-[calc(100%-1.5rem)] ${maxWidthClass} mx-auto`}
    >
      <div
        ref={panelRef}
        className="w-full max-h-[88dvh] bg-white dark:bg-[#111923] rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
      >
        <header className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/50">
          <div className="min-w-0">
            <h1 id={titleId} className="text-base font-black text-slate-900 dark:text-white truncate">
              {title}
            </h1>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="size-8 rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center justify-center shrink-0 transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">{children}</div>
      </div>
    </dialog>
  );
};

// ─── 1. Gift / Adjust Loyalty Points Dialog ──────────────────────────────────
export const LoyaltyAdjustDialog: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  portalId: number;
  customerName: string;
  currentPoints: number;
  onSuccess: (nextPoints: number) => void;
}> = ({ isOpen, onClose, portalId, customerName, currentPoints, onSuccess }) => {
  const [points, setPoints] = useState('250');
  const [reason, setReason] = useState('');
  const [notifyCustomer, setNotifyCustomer] = useState(true);
  const [touched, setTouched] = useState({ points: false, reason: false });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPoints('250');
      setReason('');
      setNotifyCustomer(true);
      setTouched({ points: false, reason: false });
    }
  }, [isOpen]);

  const parsedPts = parseInt(points, 10);
  const pointsInvalid = touched.points && (!Number.isFinite(parsedPts) || parsedPts === 0 || currentPoints + parsedPts < 0);
  const reasonInvalid = touched.reason && !reason.trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched({ points: true, reason: true });
    if (!Number.isFinite(parsedPts) || parsedPts === 0 || currentPoints + parsedPts < 0 || !reason.trim()) {
      return;
    }
    setSubmitting(true);
    try {
      const res = await portalCustomerApi.adjustLoyalty(portalId, {
        points: parsedPts,
        reason: reason.trim(),
        notifyCustomer,
      });
      toast.success(`Loyalty balance updated to ${res.loyaltyPoints.toLocaleString('en-IN')} pts!`);
      onSuccess(res.loyaltyPoints);
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update loyalty points');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <NativeModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Gift / Adjust Loyalty Points"
      subtitle={`${customerName} · Current Wallet: ${currentPoints.toLocaleString('en-IN')} pts`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-2">
            Quick Presets
          </span>
          <div className="flex flex-wrap gap-2">
            {[
              { label: '+100 Welcome', pts: '100', r: 'Welcome goodwill bonus' },
              { label: '+250 Birthday', pts: '250', r: 'Birthday celebration gift' },
              { label: '+500 VIP Care', pts: '500', r: 'VIP customer appreciation bonus' },
              { label: '-100 Correction', pts: '-100', r: 'Manual points correction' },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setPoints(p.pts);
                  if (!reason.trim()) setReason(p.r);
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-primary/10 hover:text-primary text-slate-700 dark:text-slate-300 transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
            Points Delta (positive to add, negative to deduct)
          </label>
          <input
            type="number"
            autoFocus
            value={points}
            onChange={(e) => setPoints(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, points: true }))}
            aria-invalid={pointsInvalid}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-primary"
          />
          {pointsInvalid && (
            <p className="text-xs text-rose-600 mt-1 font-medium">
              Enter a non-zero number (resulting wallet cannot drop below 0).
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
            Reason (shown in customer points ledger)
          </label>
          <input
            type="text"
            placeholder="e.g., Goodwill points for delayed flight transfer"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, reason: true }))}
            aria-invalid={reasonInvalid}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-primary"
          />
          {reasonInvalid && (
            <p className="text-xs text-rose-600 mt-1 font-medium">Please provide a short reason.</p>
          )}
        </div>

        <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={notifyCustomer}
            onChange={(e) => setNotifyCustomer(e.target.checked)}
            className="rounded text-primary focus:ring-primary size-4"
          />
          Also send a portal bell notification to this customer
        </label>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-primary text-white hover:bg-primary-dark disabled:opacity-50 shadow-sm"
          >
            {submitting ? 'Updating...' : 'Apply Points'}
          </button>
        </div>
      </form>
    </NativeModalDialog>
  );
};

// ─── 2. Send Portal Bell Notification (Single or Bulk) ────────────────────────
export const SendPortalNotifyDialog: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  targetUsers: Array<{ id: number; name: string; email?: string }>;
  defaultTitle?: string;
  defaultMessage?: string;
  defaultLink?: string;
  onSuccess: () => void;
}> = ({ isOpen, onClose, targetUsers, defaultTitle = '', defaultMessage = '', defaultLink = '/my-account', onSuccess }) => {
  const [title, setTitle] = useState(defaultTitle);
  const [message, setMessage] = useState(defaultMessage);
  const [link, setLink] = useState(defaultLink);
  const [sendEmailCopy, setSendEmailCopy] = useState(false);
  const [touched, setTouched] = useState({ title: false, message: false });
  const [submitting, setSubmitting] = useState(false);

  const isBulk = targetUsers.length > 1;

  useEffect(() => {
    if (isOpen) {
      setTitle(defaultTitle);
      setMessage(defaultMessage);
      setLink(defaultLink || '/my-account');
      setSendEmailCopy(false);
      setTouched({ title: false, message: false });
    }
  }, [isOpen, defaultTitle, defaultMessage, defaultLink]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched({ title: true, message: true });
    if (!title.trim() || !message.trim() || targetUsers.length === 0) return;

    setSubmitting(true);
    try {
      if (isBulk) {
        const res = await portalCustomerApi.bulkNotify({
          customerIds: targetUsers.map((u) => u.id),
          title: title.trim(),
          message: message.trim(),
          link: link.trim() || '/packages',
        });
        toast.success(`Portal alert sent to ${res.sentCount} website customer(s)!`);
      } else {
        const res = await portalCustomerApi.sendNotification(targetUsers[0].id, {
          title: title.trim(),
          message: message.trim(),
          link: link.trim() || '/my-account',
          sendEmailCopy,
        });
        toast.success(
          res.emailSent
            ? `Portal notification + email sent to ${targetUsers[0].name}!`
            : `Portal notification delivered to ${targetUsers[0].name}'s bell inbox!`
        );
      }
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to send notification');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <NativeModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={isBulk ? `Broadcast Portal Alert (${targetUsers.length} Users)` : 'Send Portal Bell Alert'}
      subtitle={
        isBulk
          ? 'Appears in each selected customer’s /my-account notification bell'
          : `Recipient: ${targetUsers[0]?.name || ''} (${targetUsers[0]?.email || ''})`
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {[
            {
              chip: '🎁 Wishlist Offer',
              t: 'Special Deal on Your Wishlisted Trip!',
              m: 'Great news! We have a limited-time offer on packages in your wishlist. Reply in Support Chat or explore packages to lock in your dates.',
              l: '/my-account?tab=wishlist',
            },
            {
              chip: '📄 Document Reminder',
              t: 'Action Needed: Upload Travel Documents',
              m: 'Please upload your passport/ID copies in your Document Vault so our team can finalize your bookings smoothly.',
              l: '/my-account?tab=documents',
            },
            {
              chip: '👑 VIP Perks',
              t: 'Unlock Exclusive VIP Travel Discounts',
              m: 'Check out our Bronze, Silver & Gold membership tiers for instant discounts on hotels, cabs, and tours!',
              l: '/my-account?tab=membership',
            },
          ].map((tpl) => (
            <button
              key={tpl.chip}
              type="button"
              onClick={() => {
                setTitle(tpl.t);
                setMessage(tpl.m);
                setLink(tpl.l);
              }}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-primary/10 hover:text-primary text-slate-700 dark:text-slate-300 transition-colors"
            >
              {tpl.chip}
            </button>
          ))}
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">Alert Title</label>
          <input
            type="text"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, title: true }))}
            placeholder="e.g., Your Custom Bali Itinerary is Ready!"
            aria-invalid={touched.title && !title.trim()}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-primary"
          />
          {touched.title && !title.trim() && (
            <p className="text-xs text-rose-600 mt-1">Title is required.</p>
          )}
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">Message</label>
          <textarea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, message: true }))}
            placeholder="Write a warm, clear message for their customer portal..."
            aria-invalid={touched.message && !message.trim()}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white outline-none focus:border-primary resize-none"
          />
          {touched.message && !message.trim() && (
            <p className="text-xs text-rose-600 mt-1">Message is required.</p>
          )}
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">Click Destination Inside Portal</label>
          <select
            value={link}
            onChange={(e) => setLink(e.target.value)}
            className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-primary"
          >
            <option value="/my-account">Portal Home (/my-account)</option>
            <option value="/my-account?tab=bookings">My Trips & Bookings</option>
            <option value="/my-account?tab=wishlist">Saved Wishlist</option>
            <option value="/my-account?tab=documents">Document Vault & Visa</option>
            <option value="/my-account?tab=membership">VIP Membership & Loyalty</option>
            <option value="/packages">Browse All Packages</option>
          </select>
        </div>

        {!isBulk && (
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={sendEmailCopy}
              onChange={(e) => setSendEmailCopy(e.target.checked)}
              className="rounded text-primary focus:ring-primary size-4"
            />
            Also send an email copy (if SMTP is configured)
          </label>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-primary text-white hover:bg-primary-dark disabled:opacity-50"
          >
            {submitting ? 'Sending...' : 'Send Alert'}
          </button>
        </div>
      </form>
    </NativeModalDialog>
  );
};

// ─── 3. Link / Create CRM Profile Dialog ─────────────────────────────────────
export const LinkCrmCustomerDialog: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  portalUser: PortalCustomerSummary | null;
  crmCustomers: Customer[];
  onLinked: () => void;
}> = ({ isOpen, onClose, portalUser, crmCustomers, onLinked }) => {
  const [search, setSearch] = useState('');
  const [syncMissingFields, setSyncMissingFields] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen && portalUser) {
      setSearch(portalUser.email || portalUser.phone || portalUser.name || '');
    }
  }, [isOpen, portalUser]);

  if (!portalUser) return null;

  const q = search.trim().toLowerCase();
  const matches = crmCustomers
    .filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.phone || '').includes(q)
    )
    .slice(0, 12);

  const handleLinkExisting = async (crmId: string) => {
    setBusy(true);
    try {
      await portalCustomerApi.linkCrm(portalUser.id, {
        mode: 'link',
        crmCustomerId: crmId,
        syncMissingFields,
      });
      toast.success('Website account linked to CRM customer!');
      onLinked();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to link CRM profile');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateNew = async () => {
    setBusy(true);
    try {
      await portalCustomerApi.linkCrm(portalUser.id, { mode: 'create' });
      toast.success('Created CRM profile and synced website account!');
      onLinked();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to create CRM profile');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async () => {
    setBusy(true);
    try {
      await portalCustomerApi.linkCrm(portalUser.id, { mode: 'unlink' });
      toast.success('CRM link removed.');
      onLinked();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to unlink CRM');
    } finally {
      setBusy(false);
    }
  };

  return (
    <NativeModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Link Website Account to CRM Profile"
      subtitle={`${portalUser.name} (${portalUser.email})`}
    >
      <div className="space-y-4">
        <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/40 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs">
            <p className="font-bold text-indigo-950 dark:text-indigo-200">Not in CRM yet?</p>
            <p className="text-[11px] text-indigo-700 dark:text-indigo-300">
              Promote this website user into your main CRM directory in one click.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleCreateNew}
            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
          >
            + Create &amp; Link CRM Profile
          </button>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
            Or Link to Existing CRM Customer
          </label>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search CRM by name, email, or phone..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold outline-none focus:border-primary"
          />
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={syncMissingFields}
            onChange={(e) => setSyncMissingFields(e.target.checked)}
            className="rounded text-primary focus:ring-primary size-4"
          />
          Copy missing phone, WhatsApp, address &amp; birthday into CRM profile
        </label>

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl max-h-56 overflow-y-auto">
          {matches.length === 0 ? (
            <p className="p-4 text-center text-xs text-slate-400 italic">No matching CRM customers found.</p>
          ) : (
            matches.map((c) => {
              const isCurrent = portalUser.crmCustomerId === c.id;
              return (
                <div key={c.id} className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-900/40">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{c.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {c.email || 'No email'} · {c.phone || 'No phone'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy || isCurrent}
                    onClick={() => handleLinkExisting(c.id)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 ${
                      isCurrent
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                        : 'bg-slate-900 text-white dark:bg-slate-700 hover:bg-primary'
                    }`}
                  >
                    {isCurrent ? 'Linked ✓' : 'Link'}
                  </button>
                </div>
              );
            })
          )}
        </div>

        {portalUser.crmCustomerId && (
          <div className="flex justify-between items-center pt-2">
            <span className="text-[11px] text-slate-400">Currently linked: #{portalUser.crmCustomerId}</span>
            <button
              type="button"
              disabled={busy}
              onClick={handleUnlink}
              className="text-xs font-bold text-rose-600 hover:underline"
            >
              Unlink CRM Profile
            </button>
          </div>
        )}
      </div>
    </NativeModalDialog>
  );
};

// ─── 4. Visa Document Reject Reason Dialog ─────────────────────────────────────
export const VisaDocRejectDialog: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  docId: number | null;
  docName: string;
  onSuccess: () => void;
}> = ({ isOpen, onClose, docId, docName, onSuccess }) => {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setTouched(false);
    }
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!docId || !reason.trim()) return;
    setBusy(true);
    try {
      await portalCustomerApi.reviewVisaDoc(docId, { action: 'reject', reason: reason.trim() });
      toast.success(`Marked "${docName}" as rejected and notified customer.`);
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to reject document');
    } finally {
      setBusy(false);
    }
  };

  return (
    <NativeModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={`Reject Visa Document`}
      subtitle={docName}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {['Image is blurry / unreadable', 'Passport expired or < 6 months validity', 'Wrong document uploaded', 'Missing stamp / signature'].map(
            (chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => setReason(chip)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 hover:text-rose-600 text-slate-700 dark:text-slate-300"
              >
                {chip}
              </button>
            )
          )}
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
            Reason shown to customer
          </label>
          <textarea
            autoFocus
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => setTouched(true)}
            aria-invalid={touched && !reason.trim()}
            placeholder="Explain clearly what needs to be re-uploaded..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold outline-none focus:border-rose-500 resize-none"
          />
          {touched && !reason.trim() && <p className="text-xs text-rose-600 mt-1">Rejection reason is required.</p>}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
          >
            {busy ? 'Saving...' : 'Reject & Notify'}
          </button>
        </div>
      </form>
    </NativeModalDialog>
  );
};

// ─── 5. Secure Document Preview Modal (Blob URL, Zero Token in URL) ───────────
export const DocumentPreviewDialog: React.FC<{
  preview: { kind: 'vault' | 'visa'; id: string | number; title: string } | null;
  onClose: () => void;
}> = ({ preview, onClose }) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!preview) {
      setBlobUrl(null);
      return;
    }
    let activeUrl: string | null = null;
    let cancelled = false;
    setLoading(true);
    setError('');
    portalCustomerApi
      .fetchFileBlobUrl(preview.kind, preview.id)
      .then(({ url, mimeType: mt }) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        activeUrl = url;
        setBlobUrl(url);
        setMimeType(mt);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err.message || 'Unable to preview document.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [preview]);

  return (
    <NativeModalDialog
      isOpen={!!preview}
      onClose={onClose}
      title={preview?.title || 'Document Preview'}
      maxWidthClass="max-w-3xl"
    >
      {loading && (
        <div className="py-16 text-center text-xs font-bold text-slate-400">Loading encrypted document...</div>
      )}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300 text-xs font-semibold">
          {error}
        </div>
      )}
      {!loading && !error && blobUrl && (
        <div className="space-y-3">
          {mimeType.includes('pdf') ? (
            <iframe
              src={blobUrl}
              title={preview?.title || 'PDF Document'}
              className="w-full h-[60dvh] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100"
            />
          ) : (
            <div className="bg-slate-50 dark:bg-slate-900 rounded-2xl p-3 flex items-center justify-center border border-slate-200 dark:border-slate-800">
              <img src={blobUrl} alt={preview?.title || 'Document'} className="max-h-[60dvh] rounded-xl object-contain" />
            </div>
          )}
          <div className="flex justify-end">
            <a
              href={blobUrl}
              download={preview?.title || 'document'}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white dark:bg-slate-700 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-primary transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">download</span>
              Download File
            </a>
          </div>
        </div>
      )}
    </NativeModalDialog>
  );
};
