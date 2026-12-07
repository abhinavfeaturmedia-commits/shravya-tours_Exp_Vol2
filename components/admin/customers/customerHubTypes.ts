import { Customer } from '../../../types';

const API_BASE = import.meta.env.VITE_API_URL || '';

export interface PortalMembershipSummary {
  id: string;
  planId: string;
  planName: string;
  tier: string;
  status: string;
  expiresOn?: string;
}

export interface PortalCustomerSummary {
  id: number;
  name: string;
  email: string;
  phone: string;
  whatsapp: string;
  address: string;
  dob: string;
  isActive: boolean;
  travelPreferences: any;
  referralCode: string;
  loyaltyPoints: number;
  referredByCustomerId: number | null;
  crmCustomerId: string | null;
  crmLinkMethod: 'explicit' | 'email' | 'phone' | null;
  crmCustomerName: string | null;
  crmCustomerType: string | null;
  lastLoginAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  wishlistCount: number;
  enquiriesCount: number;
  coTravelersCount: number;
  documentsCount: number;
  pendingVisaDocsCount: number;
  referralsCount: number;
  reviewsCount: number;
  unreadChatCount: number;
  chatStatus: string | null;
  bookingsCount: number;
  totalSpent: number;
  activeMembership: PortalMembershipSummary | null;
}

export interface PortalWishlistItem {
  package_id: string;
  wishlisted_at: string;
  title?: string;
  location?: string;
  days?: number;
  price?: number;
  original_price?: number;
  image?: string;
  tag?: string;
  status?: string;
}

export interface PortalEnquiryItem {
  id: string;
  destination: string;
  travel_date?: string;
  pax?: number;
  budget?: string;
  message?: string;
  status?: string;
  created_at: string;
}

export interface PortalCoTraveler {
  id: number;
  name: string;
  relation?: string;
  phone?: string;
  passport_no?: string;
  passport_expiry?: string;
  nationality?: string;
  gender?: string;
  age?: number;
  dob?: string;
  aadhar_no?: string;
  meal_preference?: string;
  emergency_contact?: string;
}

export interface PortalDocumentItem {
  id: string;
  doc_type: string;
  filename: string;
  created_at: string;
  canView: boolean;
}

export interface PortalVisaDocumentItem {
  id: number;
  visa_application_id: number;
  document_name: string;
  status: string;
  file_url?: string | null;
  hasFile: boolean;
  canView: boolean;
  rejection_reason?: string | null;
  uploaded_at?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
}

export interface PortalVisaApplicationItem {
  id: number;
  booking_id: string;
  booking_title?: string;
  travel_date?: string;
  country: string;
  status: string;
  remarks?: string;
  updated_at?: string;
  documents: PortalVisaDocumentItem[];
}

export interface PortalLoyaltyEntry {
  id: number;
  points: number;
  transaction_type: string;
  description: string;
  created_at: string;
}

export interface PortalReferralEntry {
  id: number;
  referral_code?: string;
  referred_email: string;
  status: string;
  created_at: string;
}

export interface PortalNotificationEntry {
  id: number;
  type: string;
  title: string;
  message: string;
  link?: string | null;
  is_read: boolean | number;
  created_at: string;
}

export interface PortalReviewEntry {
  id: number;
  booking_id: string;
  booking_title?: string;
  rating: number;
  review_text?: string;
  created_at: string;
}

export interface PortalPackingChecklist {
  id: string;
  booking_id: string;
  booking_title?: string;
  items: string;
  updated_at?: string;
}

export interface PortalTripFormSummary {
  id: string;
  token: string;
  lead_id?: string;
  booking_id?: string;
  destination?: string;
  start_date?: string;
  end_date?: string;
  pax_adult?: number;
  pax_child?: number;
  pax_infant?: number;
  status: string;
  trip_occasion?: string;
  submitted_at?: string;
  created_at: string;
}

export interface PortalCustomerDetails {
  profile: {
    id: number;
    name: string;
    email: string;
    phone: string;
    whatsapp: string;
    address: string;
    dob: string;
    isActive: boolean;
    travelPreferences: any;
    referralCode: string;
    loyaltyPoints: number;
    referredBy: { id: number; name: string; email: string; referral_code: string } | null;
    crmCustomerId: string | null;
    lastLoginAt: string | null;
    createdAt: string | null;
  };
  canViewIdDocs: boolean;
  wishlist: PortalWishlistItem[];
  enquiries: PortalEnquiryItem[];
  coTravelers: PortalCoTraveler[];
  documents: PortalDocumentItem[];
  visaApplications: PortalVisaApplicationItem[];
  loyaltyHistory: PortalLoyaltyEntry[];
  referrals: PortalReferralEntry[];
  notifications: PortalNotificationEntry[];
  reviews: PortalReviewEntry[];
  packingChecklists: PortalPackingChecklist[];
  tripForms: PortalTripFormSummary[];
  chatSummary: {
    customer_id: number;
    status: string;
    priority: string;
    unread_count: number;
    last_message?: string;
    last_message_at?: string;
  } | null;
}

/**
 * Unified row representing either:
 * - Both CRM + Website Portal (merged)
 * - CRM-only customer
 * - Website Portal-only customer
 */
export interface UnifiedCustomerRow {
  rowKey: string;
  sourceKind: 'merged' | 'crm_only' | 'portal_only';
  name: string;
  prefix?: string;
  email: string;
  phone: string;
  whatsapp?: string;
  location?: string;
  crm: Customer | null;
  portal: PortalCustomerSummary | null;
  bookingsCount: number;
  totalSpent: number;
  lastActive: string;
  joinedDate: string;
  isActive: boolean;
  isPortalActive: boolean | null;
}

function getAdminHeaders(): Record<string, string> {
  const token = localStorage.getItem('shravya_jwt');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function adminPortalFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { ...getAdminHeaders(), ...(options.headers as Record<string, string> || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export const portalCustomerApi = {
  list: async (): Promise<PortalCustomerSummary[]> => {
    const res = await adminPortalFetch<{ data: PortalCustomerSummary[] }>('/api/admin/portal-customers');
    return res.data || [];
  },
  getDetails: async (portalId: number): Promise<PortalCustomerDetails> => {
    const res = await adminPortalFetch<{ data: PortalCustomerDetails }>(`/api/admin/portal-customers/${portalId}/details`);
    return res.data;
  },
  setStatus: (portalId: number, isActive: boolean, reason?: string) =>
    adminPortalFetch<{ success: boolean; isActive: boolean }>(`/api/admin/portal-customers/${portalId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive, reason }),
    }),
  linkCrm: (portalId: number, payload: { mode: 'link' | 'create' | 'unlink'; crmCustomerId?: string; syncMissingFields?: boolean }) =>
    adminPortalFetch<{ success: boolean; crmCustomerId: string | null }>(`/api/admin/portal-customers/${portalId}/link-crm`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adjustLoyalty: (portalId: number, payload: { points: number; reason: string; notifyCustomer?: boolean }) =>
    adminPortalFetch<{ success: boolean; loyaltyPoints: number }>(`/api/admin/portal-customers/${portalId}/loyalty`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  sendNotification: (portalId: number, payload: { title: string; message: string; link?: string; sendEmailCopy?: boolean }) =>
    adminPortalFetch<{ success: boolean; emailSent: boolean }>(`/api/admin/portal-customers/${portalId}/notify`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  bulkNotify: (payload: { customerIds: number[]; title: string; message: string; link?: string }) =>
    adminPortalFetch<{ success: boolean; sentCount: number }>('/api/admin/portal-customers/bulk-notify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reviewVisaDoc: (docId: number, payload: { action: 'approve' | 'reject'; reason?: string }) =>
    adminPortalFetch<{ success: boolean; docStatus: string; applicationStatus: string }>(
      `/api/admin/portal-customers/visa-documents/${docId}/review`,
      { method: 'PATCH', body: JSON.stringify(payload) }
    ),
  sendResetOtp: (portalId: number) =>
    adminPortalFetch<{ success: boolean; message: string }>(`/api/admin/portal-customers/${portalId}/send-reset-otp`, {
      method: 'POST',
    }),
  fetchFileBlobUrl: async (kind: 'vault' | 'visa', docId: string | number): Promise<{ url: string; mimeType: string }> => {
    const token = localStorage.getItem('shravya_jwt');
    const endpoint =
      kind === 'vault'
        ? `/api/admin/portal-customers/documents/${encodeURIComponent(String(docId))}/file`
        : `/api/admin/portal-customers/visa-documents/${encodeURIComponent(String(docId))}/file`;
    const res = await fetch(`${API_BASE}${endpoint}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to load document.');
    }
    const blob = await res.blob();
    return { url: URL.createObjectURL(blob), mimeType: blob.type };
  },
};
