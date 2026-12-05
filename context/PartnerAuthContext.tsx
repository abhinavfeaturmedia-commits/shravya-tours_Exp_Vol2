import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { Partner } from '../types';
import { decodeJwtPayload, isJwtExpired } from '../src/lib/jwtUtils';
import { formatFallbackDisplayName } from '../utils/nameUtils';

const PARTNER_JWT_KEY = 'shrawello_partner_jwt';
const PARTNER_PROFILE_CACHE_KEY = 'shrawello_partner_profile_cache';
const API_BASE = import.meta.env.VITE_API_URL || '';

interface PartnerAuthContextType {
  partner: Partner | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => void;
  refreshPartner: () => Promise<void>;
  agreeToTerms: () => Promise<void>;
}

const PartnerAuthContext = (globalThis as any).__SHRAWELLO_PARTNER_AUTH_CONTEXT__ ?? ((globalThis as any).__SHRAWELLO_PARTNER_AUTH_CONTEXT__ = createContext<PartnerAuthContextType | undefined>(undefined));

async function fetchWithPartnerToken(path: string, options: RequestInit = {}) {
  const token = localStorage.getItem(PARTNER_JWT_KEY);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const err = new Error(errBody.error || `API Error: ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function mapPartner(raw: any): Partner & Record<string, any> {
  return {
    id: raw.id,
    name: raw.name,
    email: raw.email,
    phone: raw.phone || '',
    companyName: raw.company_name || '',
    location: raw.location || '',
    status: raw.status,
    commissionType: raw.commission_type,
    commissionValue: Number(raw.commission_value) || 0,
    cabCommissionType: raw.cab_commission_type || 'Flat_Amount',
    cabCommissionValue: raw.cab_commission_value !== undefined && raw.cab_commission_value !== null ? Number(raw.cab_commission_value) : 300,
    busCommissionType: raw.bus_commission_type || 'Flat_Amount',
    busCommissionValue: raw.bus_commission_value !== undefined && raw.bus_commission_value !== null ? Number(raw.bus_commission_value) : 150,
    trainCommissionType: raw.train_commission_type || 'Flat_Amount',
    trainCommissionValue: raw.train_commission_value !== undefined && raw.train_commission_value !== null ? Number(raw.train_commission_value) : 100,
    flightCommissionType: raw.flight_commission_type || 'Flat_Amount',
    flightCommissionValue: raw.flight_commission_value !== undefined && raw.flight_commission_value !== null ? Number(raw.flight_commission_value) : 200,
    hotelCommissionType: raw.hotel_commission_type || 'Percentage',
    hotelCommissionValue: raw.hotel_commission_value !== undefined && raw.hotel_commission_value !== null ? Number(raw.hotel_commission_value) : 5,
    totalEarnings: Number(raw.total_earnings) || 0,
    pendingPayout: Number(raw.pending_payout) || 0,
    totalLeadsSubmitted: Number(raw.total_leads_submitted) || 0,
    totalBookingsConverted: Number(raw.total_bookings_converted) || 0,
    joinedDate: raw.joined_date || raw.created_at,
    notes: raw.notes || '',
    bankDetails: raw.bank_details || undefined,
    // KYC fields
    kyc_status: raw.kyc_status || 'Pending',
    kyc_pan_number: raw.kyc_pan_number || null,
    kyc_aadhaar_number: raw.kyc_aadhaar_number || null,
    kyc_submitted_at: raw.kyc_submitted_at || null,
    kyc_verified_at: raw.kyc_verified_at || null,
    kyc_rejection_reason: raw.kyc_rejection_reason || null,
    kyc_pan_front_url: raw.kyc_pan_front_url || null,
    kyc_pan_back_url: raw.kyc_pan_back_url || null,
    kyc_aadhaar_front_url: raw.kyc_aadhaar_front_url || null,
    kyc_aadhaar_back_url: raw.kyc_aadhaar_back_url || null,
    // Bank completeness
    bank_complete: raw.bank_complete || false,
    // Loyalty fields
    loyalty_tier: raw.loyalty_tier || 'Bronze',
    next_loyalty_tier: raw.next_loyalty_tier || null,
    loyalty_progress_pct: raw.loyalty_progress_pct || 0,
    loyalty_next_threshold: raw.loyalty_next_threshold || null,
    total_bookings_converted: Number(raw.total_bookings_converted) || 0,
    // Terms agreement
    terms_agreed_at: raw.terms_agreed_at || null,
    terms_version: raw.terms_version || null,
  };
}

export const PartnerAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [partner, setPartner] = useState<Partner | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchPartnerProfile = useCallback(async () => {
    const data = await fetchWithPartnerToken('/api/partner/me');
    const mapped = mapPartner(data);
    setPartner(mapped);
    try { localStorage.setItem(PARTNER_PROFILE_CACHE_KEY, JSON.stringify(mapped)); } catch {}
  }, []);

  // Initialize from stored JWT
  const initializePartnerAuth = useCallback(async () => {
    try {
      const token = localStorage.getItem(PARTNER_JWT_KEY);
      if (!token) {
        setPartner(null);
        setLoading(false);
        return;
      }

      const payload = decodeJwtPayload(token);
      if (!payload || isJwtExpired(payload) || payload.role !== 'partner') {
        localStorage.removeItem(PARTNER_JWT_KEY);
        localStorage.removeItem(PARTNER_PROFILE_CACHE_KEY);
        setPartner(null);
        setLoading(false);
        return;
      }

      try {
        await fetchPartnerProfile();
      } catch (err: any) {
        if (err?.status === 401 || err?.status === 403 || err?.status === 404) {
          localStorage.removeItem(PARTNER_JWT_KEY);
          localStorage.removeItem(PARTNER_PROFILE_CACHE_KEY);
          setPartner(null);
          return;
        }
        // Keep session alive during temporary network/5xx blips
        try {
          const cachedRaw = localStorage.getItem(PARTNER_PROFILE_CACHE_KEY);
          const cached = cachedRaw ? JSON.parse(cachedRaw) : null;
          if (cached && (!payload.email || cached.email?.toLowerCase() === payload.email.toLowerCase())) {
            setPartner(cached);
            return;
          }
        } catch {}
        if (payload.email) {
          setPartner({
            id: payload.partnerId || payload.id || 0,
            name: formatFallbackDisplayName(payload.email, 'Partner'),
            email: payload.email,
            phone: '',
            companyName: '',
            location: '',
            status: 'Active',
            commissionType: 'Percentage',
            commissionValue: 0,
            totalEarnings: 0,
            pendingPayout: 0,
            totalLeadsSubmitted: 0,
            totalBookingsConverted: 0,
            joinedDate: new Date().toISOString(),
            terms_agreed_at: 'cached',
          } as any);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [fetchPartnerProfile]);

  useEffect(() => {
    initializePartnerAuth();
  }, [initializePartnerAuth]);

  // Sync partner login/logout across browser tabs
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== PARTNER_JWT_KEY) return;
      if (!e.newValue) {
        localStorage.removeItem(PARTNER_PROFILE_CACHE_KEY);
        setPartner(null);
      } else {
        initializePartnerAuth();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [initializePartnerAuth]);

  const login = useCallback(async (email: string, password: string): Promise<boolean> => {
    const data = await fetchWithPartnerToken('/api/partner/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    localStorage.setItem(PARTNER_JWT_KEY, data.token);
    const mapped = mapPartner(data.partner);
    setPartner(mapped);
    try { localStorage.setItem(PARTNER_PROFILE_CACHE_KEY, JSON.stringify(mapped)); } catch {}
    return true;
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(PARTNER_JWT_KEY);
    localStorage.removeItem(PARTNER_PROFILE_CACHE_KEY);
    setPartner(null);
  }, []);

  const refreshPartner = useCallback(async () => {
    try {
      await fetchPartnerProfile();
    } catch {
      // silent
    }
  }, [fetchPartnerProfile]);

  const agreeToTerms = useCallback(async () => {
    const data = await fetchWithPartnerToken('/api/partner/auth/agree-terms', {
      method: 'POST',
      body: JSON.stringify({ version: 'v1.0' }),
    });
    // Optimistically update partner state so UI gate lifts immediately
    setPartner(prev => prev ? { ...prev, terms_agreed_at: data.terms_agreed_at, terms_version: data.terms_version } : prev);
  }, []);

  const value = useMemo(() => ({
    partner,
    isAuthenticated: !!partner,
    isLoading: loading,
    login,
    logout,
    refreshPartner,
    agreeToTerms,
  }), [partner, loading, login, logout, refreshPartner, agreeToTerms]);

  return <PartnerAuthContext.Provider value={value}>{children}</PartnerAuthContext.Provider>;
};

export const usePartnerAuth = () => {
  const ctx = useContext(PartnerAuthContext);
  if (!ctx) throw new Error('usePartnerAuth must be used within PartnerAuthProvider');
  return ctx;
};

export { PARTNER_JWT_KEY, fetchWithPartnerToken };
