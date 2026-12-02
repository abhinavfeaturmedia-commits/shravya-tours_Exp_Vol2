import React from 'react';
import { Link } from 'react-router-dom';
import { MasterLocation } from '../../types';
import { getLocationName, getPackageRoute } from '../../utils/packageUtils';

export const API_BASE = import.meta.env.VITE_API_URL || '';

export interface CustomerBooking {
  id: string;
  package_id?: string | null;
  package_name?: string;
  destination?: string;
  travel_date?: string;
  end_date?: string;
  total_price?: number;
  original_price?: number;
  applied_coupon_code?: string;
  coupon_discount_amount?: number;
  loyalty_points_redeemed?: number;
  loyalty_discount_amount?: number;
  payment_status?: string;
  status?: string;
  pax_count?: number;
  pax_adult?: number;
  pax_child?: number;
  pax_infant?: number;
  duration_days?: number;
  package_days?: number;
  created_at?: string;
  whatsapp_group_url?: string;
  image?: string;
}

export interface CoTraveler {
  id: number;
  name: string;
  relation?: string;
  phone?: string;
  passport_no?: string;
  passport_expiry?: string;
  nationality?: string;
  gender?: string;
  dob?: string;
  meal_preference?: string;
  emergency_contact?: string;
}

export interface DocVaultItem {
  id: string;
  doc_type: string;
  filename: string;
  file_url: string;
  created_at: string;
}

export interface LoyaltyPointsLog {
  id: number;
  points: number;
  transaction_type: string;
  description: string;
  created_at: string;
}

export interface ReferralRecord {
  id: number;
  referral_code?: string;
  referred_email: string;
  status: string;
  created_at: string;
}

export interface ChatMessage {
  id: number;
  sender_type: 'customer' | 'staff' | 'admin';
  message: string;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  is_read: boolean | number;
  link?: string | null;
  created_at: string;
}

export interface CustomerTransaction {
  id: string;
  date: string;
  amount: number;
  type: string;
  method: string;
  reference: string;
  notes?: string;
  status: string;
  receipt_url?: string;
}

export interface CustomerEnquiry {
  id: string;
  destination: string;
  travel_date?: string;
  pax?: number | string;
  budget?: string;
  message?: string;
  status?: string;
  created_at: string;
}

export interface CustomerRequestItem {
  id: string;
  booking_id: string;
  booking_title?: string;
  current_travel_date?: string;
  requested_date?: string;
  reason?: string;
  status: string;
  admin_note?: string;
  created_at: string;
  resolved_at?: string;
}

export type DashboardTabKey = 'bookings' | 'documents' | 'wishlist' | 'travelers' | 'membership';

export const DESTINATION_RATES: Record<string, { currency: string; rate: number; symbol: string; label: string }> = {
  AED: { currency: 'AED', rate: 22.7, symbol: 'د.إ', label: 'UAE Dirham (Dubai)' },
  USD: { currency: 'USD', rate: 84.0, symbol: '$', label: 'US Dollar' },
  EUR: { currency: 'EUR', rate: 90.5, symbol: '€', label: 'Euro (Europe)' },
  THB: { currency: 'THB', rate: 2.45, symbol: '฿', label: 'Thai Baht (Thailand)' },
  SGD: { currency: 'SGD', rate: 62.5, symbol: 'S$', label: 'Singapore Dollar' },
  IDR: { currency: 'IDR', rate: 0.0054, symbol: 'Rp', label: 'Indonesian Rupiah (Bali)' },
  CHF: { currency: 'CHF', rate: 95.5, symbol: 'CHF ', label: 'Swiss Franc' },
};

/**
 * Computes net verified amount paid, properly subtracting Refund transactions.
 */
export function computeNetPaid(transactions: CustomerTransaction[]): number {
  return transactions
    .filter(t => t.status?.toLowerCase() === 'verified')
    .reduce((sum, t) => {
      const amt = Number(t.amount || 0);
      if (t.type?.toLowerCase() === 'refund') return sum - amt;
      return sum + amt;
    }, 0);
}

/**
 * Safely parses markdown links `[Label](/path)` or `[Label](#/path)` in chat messages
 * into clickable React Router links without dangerouslySetInnerHTML.
 */
export function renderChatMessageContent(text: string): React.ReactNode {
  if (!text) return null;
  const linkRegex = /\[([^\]]+)\]\(([^)]+)\)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = linkRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const label = match[1];
    let href = match[2].trim();
    if (href.startsWith('#/')) href = href.slice(1);
    if (href.startsWith('/')) {
      nodes.push(
        React.createElement(
          Link,
          {
            key: `lnk-${keyIdx++}`,
            to: href,
            className: 'underline font-bold text-[#C9732A] hover:text-[#A85E1E]',
          },
          label
        )
      );
    } else if (/^https?:\/\//i.test(href)) {
      nodes.push(
        React.createElement(
          'a',
          {
            key: `ext-${keyIdx++}`,
            href,
            target: '_blank',
            rel: 'noopener noreferrer',
            className: 'underline font-bold text-[#C9732A]',
          },
          label
        )
      );
    } else {
      nodes.push(label);
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

/**
 * Fetches an authenticated file URL (e.g. /api/customer/documents/:id/file) as a Blob URL.
 */
export async function fetchAuthenticatedFileBlobUrl(endpointPath: string, token: string): Promise<{ url: string; mimeType: string }> {
  const res = await fetch(`${API_BASE}${endpointPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to load file securely.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  return { url, mimeType: blob.type };
}

/**
 * Fetches printable HTML from an authenticated endpoint with Bearer auth (no JWT in URL)
 * and opens it cleanly in a new window/tab for printing or saving as PDF.
 */
export async function openAuthenticatedPrintView(endpointPath: string, token: string): Promise<void> {
  const res = await fetch(`${API_BASE}${endpointPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    const cleanMsg = txt.replace(/<[^>]+>/g, '').trim() || `Request failed (${res.status})`;
    throw new Error(cleanMsg);
  }
  const html = await res.text();
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
  if (!win) {
    // Fallback if popup blocker prevents window.open
    const a = document.createElement('a');
    a.href = blobUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  }
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

/**
 * Ensures Razorpay Checkout JS SDK is loaded before instantiating window.Razorpay.
 */
export function ensureRazorpaySdkLoaded(): Promise<boolean> {
  return new Promise(resolve => {
    if (typeof window === 'undefined') return resolve(false);
    if ((window as any).Razorpay) return resolve(true);
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean((window as any).Razorpay)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean((window as any).Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

const RAW_ID_PATTERN = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i;

/**
 * Resolves a package's location ID (UUID/integer) into a clean human-readable destination label.
 */
export function resolvePackageLocationLabel(
  pkg: { location?: string | number | null; title?: string; theme?: string } | null | undefined,
  masterLocations: MasterLocation[] = []
): string {
  if (!pkg) return 'Curated Destination';

  const resolved = getLocationName(pkg.location, masterLocations).trim();
  if (resolved && !RAW_ID_PATTERN.test(resolved)) {
    return resolved;
  }

  const titleLower = (pkg.title || '').toLowerCase();
  const matchedLoc = masterLocations.find(
    loc => loc.name && loc.name.length >= 3 && titleLower.includes(loc.name.toLowerCase())
  );
  if (matchedLoc?.name) return matchedLoc.name;

  const route = getPackageRoute(pkg, masterLocations);
  if (route && route !== 'Round Trip' && route !== 'All India' && !RAW_ID_PATTERN.test(route)) {
    return route;
  }

  return pkg.theme || 'Featured Escape';
}

/**
 * Cleans internal admin template tokens/underscores from package titles on customer cards.
 */
export function formatPackageDisplayTitle(title?: string): string {
  if (!title) return 'Curated Holiday';
  return title
    .replace(/\s*_Global\b/gi, '')
    .replace(/\s*\(STP-[^)]+\)/gi, '')
    .replace(/\s*_\s*/g, ' · ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
