import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { decodeJwtPayload, isJwtExpired } from '../src/lib/jwtUtils';
import { formatFallbackDisplayName } from '../utils/nameUtils';

export const CUSTOMER_JWT_KEY = 'shrawello_customer_jwt';
const CUSTOMER_PROFILE_CACHE_KEY = 'shrawello_customer_profile_cache';
const API_BASE = import.meta.env.VITE_API_URL || '';

export interface CustomerProfile {
  id: number;
  name: string;
  email: string;
  phone: string;
  whatsapp?: string;
  address?: string;
  dob?: string;
  createdAt?: string;
  travel_preferences?: string | any;
  referral_code?: string;
  loyalty_points?: number;
}

interface CustomerAuthContextType {
  customer: CustomerProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  register: (data: RegisterData) => Promise<{ success: boolean; message: string }>;
  logout: () => void;
  refreshCustomer: () => Promise<void>;
}

export interface RegisterData {
  name: string;
  email: string;
  password: string;
  phone: string;
  whatsapp?: string;
  referralCode?: string;
}

const CustomerAuthContext = (globalThis as any).__SHRAWELLO_CUSTOMER_AUTH_CONTEXT__ ?? ((globalThis as any).__SHRAWELLO_CUSTOMER_AUTH_CONTEXT__ = createContext<CustomerAuthContextType | undefined>(undefined));

async function apiFetch(path: string, options: RequestInit = {}) {
  const token = localStorage.getItem(CUSTOMER_JWT_KEY);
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

function mapCustomer(raw: any): CustomerProfile {
  return {
    id: raw.id,
    name: raw.name,
    email: raw.email,
    phone: raw.phone || '',
    whatsapp: raw.whatsapp || '',
    address: raw.address || '',
    dob: raw.dob || '',
    createdAt: raw.created_at || '',
    travel_preferences: raw.travel_preferences || null,
    referral_code: raw.referral_code || '',
    loyalty_points: raw.loyalty_points || 0
  };
}

export const CustomerAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [customer, setCustomer] = useState<CustomerProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = useCallback(async () => {
    const data = await apiFetch('/api/customer/me');
    const mapped = mapCustomer(data);
    setCustomer(mapped);
    try { localStorage.setItem(CUSTOMER_PROFILE_CACHE_KEY, JSON.stringify(mapped)); } catch {}
  }, []);

  const initializeCustomerAuth = useCallback(async () => {
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      if (!token) {
        setCustomer(null);
        setLoading(false);
        return;
      }
      const payload = decodeJwtPayload(token);
      if (!payload || isJwtExpired(payload) || payload.role !== 'customer') {
        localStorage.removeItem(CUSTOMER_JWT_KEY);
        localStorage.removeItem(CUSTOMER_PROFILE_CACHE_KEY);
        setCustomer(null);
        setLoading(false);
        return;
      }

      try {
        await fetchProfile();
      } catch (err: any) {
        if (err?.status === 401 || err?.status === 403 || err?.status === 404) {
          localStorage.removeItem(CUSTOMER_JWT_KEY);
          localStorage.removeItem(CUSTOMER_PROFILE_CACHE_KEY);
          setCustomer(null);
          return;
        }
        // Keep session alive during temporary network/5xx blips
        try {
          const cachedRaw = localStorage.getItem(CUSTOMER_PROFILE_CACHE_KEY);
          const cached = cachedRaw ? JSON.parse(cachedRaw) : null;
          if (cached && (!payload.email || cached.email?.toLowerCase() === payload.email.toLowerCase())) {
            setCustomer(cached);
            return;
          }
        } catch {}
        if (payload.email) {
          setCustomer({
            id: Number(payload.id || 0),
            name: formatFallbackDisplayName(payload.email, 'Traveler'),
            email: payload.email,
            phone: '',
          });
        }
      }
    } finally {
      setLoading(false);
    }
  }, [fetchProfile]);

  useEffect(() => {
    initializeCustomerAuth();
  }, [initializeCustomerAuth]);

  // Sync customer login/logout across browser tabs
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== CUSTOMER_JWT_KEY) return;
      if (!e.newValue) {
        localStorage.removeItem(CUSTOMER_PROFILE_CACHE_KEY);
        setCustomer(null);
      } else {
        initializeCustomerAuth();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [initializeCustomerAuth]);

  const login = useCallback(async (email: string, password: string): Promise<boolean> => {
    const data = await apiFetch('/api/customer/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    localStorage.setItem(CUSTOMER_JWT_KEY, data.token);
    const mapped = mapCustomer(data.customer);
    setCustomer(mapped);
    try { localStorage.setItem(CUSTOMER_PROFILE_CACHE_KEY, JSON.stringify(mapped)); } catch {}
    return true;
  }, []);

  const register = useCallback(async (formData: RegisterData): Promise<{ success: boolean; message: string }> => {
    const data = await apiFetch('/api/customer/auth/register', {
      method: 'POST',
      body: JSON.stringify(formData),
    });
    return { success: true, message: data.message || 'Account created successfully!' };
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(CUSTOMER_JWT_KEY);
    localStorage.removeItem(CUSTOMER_PROFILE_CACHE_KEY);
    setCustomer(null);
  }, []);

  const refreshCustomer = useCallback(async () => {
    try { await fetchProfile(); } catch { /* silent */ }
  }, [fetchProfile]);

  const value = useMemo(() => ({
    customer,
    isAuthenticated: !!customer,
    isLoading: loading,
    login,
    register,
    logout,
    refreshCustomer,
  }), [customer, loading, login, register, logout, refreshCustomer]);

  return <CustomerAuthContext.Provider value={value}>{children}</CustomerAuthContext.Provider>;
};

export const useCustomerAuth = () => {
  const ctx = useContext(CustomerAuthContext);
  if (!ctx) throw new Error('useCustomerAuth must be used within CustomerAuthProvider');
  return ctx;
};
