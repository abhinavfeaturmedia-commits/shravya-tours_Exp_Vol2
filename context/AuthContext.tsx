import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { StaffMember, StaffPermissions } from '../types';
import { api, mapStaffRow } from '../src/lib/api';
import { activityTracker } from '../src/lib/activityTracker';
import { decodeJwtPayload, isJwtExpired } from '../src/lib/jwtUtils';
import { computeInitials, formatFallbackDisplayName } from '../utils/nameUtils';

// Helper for localStorage
const STORAGE_KEY = 'shravya_auth_data';
const JWT_KEY = 'shravya_jwt';

const loadFromStorage = <T,>(key: string, fallback: T): T => {
    try {
        const saved = localStorage.getItem(key);
        return saved ? JSON.parse(saved) : fallback;
    } catch {
        return fallback;
    }
};

const saveToStorage = <T,>(key: string, data: T) => {
    try {
        localStorage.setItem(key, JSON.stringify(data));
    } catch (e) {
        console.warn('Failed to save to localStorage:', e);
    }
};

import { buildDefaultPermissions, buildAdminPermissions, normalizePermissions, DataScopeLevel, ALL_MODULE_DEFINITIONS } from '../src/config/permissionsConfig';

// Default and Admin permissions built from central registry
const DEFAULT_PERMISSIONS: StaffPermissions = buildDefaultPermissions() as StaffPermissions;
const ADMIN_PERMISSIONS: StaffPermissions = buildAdminPermissions() as StaffPermissions;

const INITIAL_STAFF: StaffMember[] = [];

interface AuthContextType {
    staff: StaffMember[];
    currentUser: StaffMember | null;
    isAuthenticated: boolean;
    isLoading: boolean;
    login: (email: string, password: string) => Promise<boolean>;
    logout: () => void;
    addStaff: (member: StaffMember, password?: string) => void;
    updateStaff: (id: number, member: Partial<StaffMember>) => void;
    deleteStaff: (id: number) => void;
    hasPermission: (module: keyof StaffPermissions | string, action: 'view' | 'manage') => boolean;
    canAccess: (module: string, subFeature?: string) => boolean;
    getModuleScope: (module: string) => DataScopeLevel;
    isContactMasked: (module?: string) => boolean;
    canViewCostMargins: (module?: string) => boolean;
    masqueradeAs: (staffId: number) => void;
    stopMasquerading: () => void;
    isMasquerading: boolean;
    realUser: StaffMember | null;
    refreshStaff: () => Promise<void>;
}

const AuthContext = (globalThis as any).__SHRAWELLO_AUTH_CONTEXT__ ?? ((globalThis as any).__SHRAWELLO_AUTH_CONTEXT__ = createContext<AuthContextType | undefined>(undefined));

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [staff, setStaff] = useState<StaffMember[]>([]);
    const [currentUser, setCurrentUser] = useState<StaffMember | null>(null);
    const [realUser, setRealUser] = useState<StaffMember | null>(null);
    const [loading, setLoading] = useState(true);
    const isFallbackProfileRef = useRef(false);
    const profileRetryTimerRef = useRef<number | null>(null);
    const realUserRef = useRef<StaffMember | null>(null);

    useEffect(() => {
        return () => {
            if (profileRetryTimerRef.current) {
                window.clearTimeout(profileRetryTimerRef.current);
            }
        };
    }, []);

    // Mock persistence key
    const STORAGE_KEY_MOCK = 'shravya_mock_session';

    // Mock Admin User Constant
    const MOCK_ADMIN_USER: StaffMember = {
        id: 999,
        name: 'Admin User',
        email: 'admin@shravyatours.com',
        role: 'Administrator',
        userType: 'Admin',
        initials: 'AD',
        department: 'Executive',
        status: 'Active',
        lastActive: new Date().toISOString(),
        color: 'indigo',
        queryScope: 'Show All Queries',
        whatsappScope: 'All Messages',
        permissions: ADMIN_PERMISSIONS,
    };

    // Ensures loaded permissions always have all keys & sub-features — fills in new keys with defaults
    // if a staff record was created before new permissions were added.
    const mergePermissions = useCallback((stored: any, userType?: 'Staff' | 'Admin', queryScope?: string): StaffPermissions => {
        return normalizePermissions(stored, userType, queryScope) as unknown as StaffPermissions;
    }, []);

    const applyStaffProfile = useCallback((rawProfile: StaffMember, email: string, isAdminOverride?: boolean): StaffMember => {
        const userProfile: StaffMember = {
            ...rawProfile,
            permissions: mergePermissions(rawProfile.permissions, rawProfile.userType, rawProfile.queryScope),
        };
        if (isAdminOverride || (rawProfile.email && rawProfile.email.toLowerCase() === email.toLowerCase() && isAdminOverride)) {
            userProfile.userType = 'Admin';
            userProfile.permissions = ADMIN_PERMISSIONS;
            if (userProfile.role !== 'Administrator') {
                userProfile.role = 'Administrator';
            }
        }
        return userProfile;
    }, [mergePermissions]);

    const buildFallbackProfile = useCallback((email: string, id = 0, isAdminOverride?: boolean): StaffMember => {
        const displayName = formatFallbackDisplayName(email, isAdminOverride ? 'Admin' : 'Team');
        return {
            id,
            name: displayName,
            email,
            role: isAdminOverride ? 'Administrator' : 'Agent',
            userType: isAdminOverride ? 'Admin' : 'Staff',
            initials: computeInitials(displayName, email),
            department: 'General',
            status: 'Active',
            lastActive: new Date().toISOString(),
            color: 'indigo',
            queryScope: 'Show All Queries',
            whatsappScope: 'All Messages',
            permissions: isAdminOverride ? ADMIN_PERMISSIONS : DEFAULT_PERMISSIONS,
        };
    }, []);

    const findMatchingStaff = useCallback((list: StaffMember[], email: string, staffId?: number): StaffMember | undefined => {
        const lowerEmail = email.trim().toLowerCase();
        if (staffId) {
            const byId = list.find(s => Number(s.id) === Number(staffId));
            if (byId) return byId;
        }
        return list.find(s => {
            if (s.email && s.email.trim().toLowerCase() === lowerEmail) return true;
            const alternates = (s as any).alternate_emails || (s as any).alternateEmails;
            if (alternates) {
                try {
                    const parsed = typeof alternates === 'string' ? JSON.parse(alternates) : alternates;
                    if (Array.isArray(parsed) && parsed.map((e: string) => String(e).trim().toLowerCase()).includes(lowerEmail)) {
                        return true;
                    }
                } catch (_) {}
            }
            return false;
        });
    }, []);

    // Unified User Loading Logic — returns true if a real DB staff profile was resolved
    const loadUserProfile = useCallback(async (email: string, isAdminOverride?: boolean, staffId?: number): Promise<boolean> => {
        try {
            // 1. Try /api/staff/me first (resolves via token's staffId, alternate_emails, and DB profile directly)
            let me: StaffMember | null = null;
            try {
                me = await api.getStaffMe();
            } catch (_) {}

            // 2. Fallback to getStaffByEmail if getStaffMe returned null (never skip Step 3 on non-401 errors)
            if (!me) {
                try {
                    me = await api.getStaffByEmail(email);
                } catch (err: any) {
                    if (err?.status === 401) throw err;
                }
            }

            // 3. Fallback to full staff list (supports alternate_emails & staffId matching)
            let preloadedAllStaff: StaffMember[] | null = null;
            if (!me) {
                try {
                    preloadedAllStaff = await api.getStaff();
                    me = findMatchingStaff(preloadedAllStaff, email, staffId) || null;
                } catch (err: any) {
                    if (err?.status === 401) throw err;
                }
            }

            if (me) {
                const userProfile = applyStaffProfile(me, email, isAdminOverride);
                isFallbackProfileRef.current = false;
                if (!realUserRef.current) {
                    setCurrentUser(userProfile);
                }

                // Fetch full staff directory (falls back to lightweight /api/staff/directory if crud/staff_members is restricted)
                try {
                    let all: StaffMember[] = preloadedAllStaff || [];
                    if (!preloadedAllStaff) {
                        try {
                            all = await api.getStaff();
                        } catch {
                            all = await api.getStaffDirectory();
                        }
                    }
                    const normalized = all.map(s => {
                        if (s.email && s.email.toLowerCase() === email.toLowerCase() && isAdminOverride) {
                            return { ...s, userType: 'Admin' as const, role: 'Administrator', permissions: ADMIN_PERMISSIONS };
                        }
                        return { ...s, permissions: mergePermissions(s.permissions, s.userType, s.queryScope) };
                    });
                    const exists = normalized.some(s => String(s.id) === String(userProfile.id));
                    setStaff(exists ? normalized : [userProfile, ...normalized]);
                } catch {
                    setStaff(prev => (prev.length > 1 ? prev : [userProfile]));
                }
                return true;
            }

            // 4. Lightweight directory lookup by staffId so real name/initials still resolve if full profile was blocked
            if (staffId) {
                try {
                    const directory = await api.getStaffDirectory();
                    const dirMatch = directory.find(s => Number(s.id) === Number(staffId));
                    if (dirMatch) {
                        const fallback = buildFallbackProfile(email, dirMatch.id, isAdminOverride);
                        isFallbackProfileRef.current = true;
                        if (!realUserRef.current) {
                            setCurrentUser({
                                ...fallback,
                                name: dirMatch.name,
                                initials: dirMatch.initials,
                                role: isAdminOverride ? 'Administrator' : dirMatch.role,
                                department: dirMatch.department,
                                color: dirMatch.color,
                            });
                        }
                        setStaff(directory);
                        return false;
                    }
                } catch (err: any) {
                    if (err?.status === 401) throw err;
                }
            }

            // No auto-create: use cleanly formatted basic profile from email.
            console.warn(`No staff profile found for ${email}. Using basic profile.`);
            isFallbackProfileRef.current = true;
            if (!realUserRef.current) {
                setCurrentUser(buildFallbackProfile(email, staffId || 0, isAdminOverride));
            }
            if (preloadedAllStaff) {
                setStaff(preloadedAllStaff.map(s => ({ ...s, permissions: mergePermissions(s.permissions, s.userType, s.queryScope) })));
            }
            return false;
        } catch (e) {
            console.error("Error loading user profile:", e);
            throw e;
        }
    }, [applyStaffProfile, buildFallbackProfile, findMatchingStaff, mergePermissions]);

    // Consolidated Initialization
    const initializeAuth = useCallback(async () => {
        if (profileRetryTimerRef.current) {
            window.clearTimeout(profileRetryTimerRef.current);
            profileRetryTimerRef.current = null;
        }
        try {
            // 1. Check for JWT Token (honors the real server JWT expiry instead of a short inactivity wipe)
            const token = localStorage.getItem(JWT_KEY);
            if (token) {
                try {
                    const payload = decodeJwtPayload(token);

                    // Check if token is malformed or expired
                    if (!payload || isJwtExpired(payload)) {
                        localStorage.removeItem(JWT_KEY);
                        localStorage.removeItem('shrawello_last_active_ts');
                        isFallbackProfileRef.current = false;
                        setCurrentUser(null);
                        setLoading(false);
                        return;
                    }

                    if (payload.email) {
                        localStorage.setItem('shrawello_last_active_ts', String(Date.now()));
                        const tokenEmail = String(payload.email);
                        const isTokenAdmin = payload.role === 'admin';
                        const tokenStaffId = Number(payload.staffId || 0) || undefined;

                        // Heartbeat: update last_active for this user on every app load and self-heal currentUser if needed
                        api.heartbeat().then(async hb => {
                            if (hb?.staff) {
                                const hydrated = applyStaffProfile(mapStaffRow(hb.staff), tokenEmail, isTokenAdmin);
                                isFallbackProfileRef.current = false;
                                if (!realUserRef.current) {
                                    setCurrentUser(prev => {
                                        if (!prev || prev.id === 0 || prev.name !== hydrated.name || prev.initials !== hydrated.initials) {
                                            return hydrated;
                                        }
                                        return prev;
                                    });
                                }
                                try {
                                    let all: StaffMember[] = [];
                                    try {
                                        all = await api.getStaff();
                                    } catch {
                                        all = await api.getStaffDirectory();
                                    }
                                    setStaff(all.map(s => {
                                        if (s.email && s.email.toLowerCase() === tokenEmail.toLowerCase() && isTokenAdmin) {
                                            return { ...s, userType: 'Admin' as const, role: 'Administrator', permissions: ADMIN_PERMISSIONS };
                                        }
                                        return { ...s, permissions: mergePermissions(s.permissions, s.userType, s.queryScope) };
                                    }));
                                } catch (err) {
                                    console.warn(err);
                                }
                            }
                        }).catch(console.warn);

                        // Admin bypass user — use mock admin directly, no DB needed
                        if (payload.id === 999) {
                            isFallbackProfileRef.current = false;
                            setCurrentUser(MOCK_ADMIN_USER);
                            // Also load staff list so Staff Management page works
                            api.getStaff().then(setStaff).catch(console.warn);
                        } else {
                            try {
                                const resolved = await loadUserProfile(tokenEmail, isTokenAdmin, tokenStaffId);
                                if (!resolved && tokenStaffId) {
                                    profileRetryTimerRef.current = window.setTimeout(() => {
                                        if (isFallbackProfileRef.current && !realUserRef.current) {
                                            loadUserProfile(tokenEmail, isTokenAdmin, tokenStaffId).catch(() => {});
                                        }
                                    }, 2000);
                                }
                            } catch (profileErr: any) {
                                if (profileErr?.status === 401) {
                                    localStorage.removeItem(JWT_KEY);
                                    localStorage.removeItem('shrawello_last_active_ts');
                                    isFallbackProfileRef.current = false;
                                    setCurrentUser(null);
                                    return;
                                }
                                console.warn('Could not load staff profile on init, using basic info:', profileErr);
                                isFallbackProfileRef.current = true;
                                if (!realUserRef.current) {
                                    setCurrentUser(buildFallbackProfile(tokenEmail, Number(payload.staffId || payload.id || 0), isTokenAdmin));
                                }
                                profileRetryTimerRef.current = window.setTimeout(() => {
                                    if (isFallbackProfileRef.current && !realUserRef.current) {
                                        loadUserProfile(tokenEmail, isTokenAdmin, tokenStaffId).catch(() => {});
                                    }
                                }, 2000);
                            }
                        }
                    } else {
                        localStorage.removeItem(JWT_KEY);
                        localStorage.removeItem('shrawello_last_active_ts');
                        isFallbackProfileRef.current = false;
                        setCurrentUser(null);
                    }
                } catch (e) {
                    console.error('JWT decode failed:', e);
                    localStorage.removeItem(JWT_KEY);
                    localStorage.removeItem('shrawello_last_active_ts');
                    isFallbackProfileRef.current = false;
                    setCurrentUser(null);
                }
            } else {
                isFallbackProfileRef.current = false;
                setCurrentUser(null);
            }

        } catch (error) {
            console.error("Auth initialization failed", error);
            isFallbackProfileRef.current = false;
            setCurrentUser(null);
        } finally {
            setLoading(false);
        }
    }, [applyStaffProfile, buildFallbackProfile, loadUserProfile, mergePermissions]);

    // Force safety timeout
    useEffect(() => {
        const safetyTimer = setTimeout(() => {
            console.warn('Auth loading safety timeout after 5s');
            setLoading(false);
        }, 5000); // 5s absolute max loading time
        return () => clearTimeout(safetyTimer);
    }, []);

    useEffect(() => {
        initializeAuth();
    }, [initializeAuth]);

    // Sync staff login/logout across browser tabs (e.g. opening homepage in a new tab)
    useEffect(() => {
        const handleStorage = (e: StorageEvent) => {
            if (e.key !== JWT_KEY) return;
            if (!e.newValue) {
                setCurrentUser(null);
            } else {
                initializeAuth();
            }
        };
        window.addEventListener('storage', handleStorage);
        return () => window.removeEventListener('storage', handleStorage);
    }, [initializeAuth]);

    const logAuthAction = useCallback(async (action: string, module: string, details: string, performedBy?: string) => {
        try {
            const user = performedBy || currentUser?.name || 'System';
            await api.createAuditLog({ action, module, details, severity: 'Info', performedBy: user, timestamp: new Date().toISOString() });
        } catch (e) {
            console.error('Failed to log auth action', e);
        }
    }, [currentUser]);

    const login = useCallback(async (email: string, password: string): Promise<boolean> => {
        try {
            const API_BASE = import.meta.env.VITE_API_URL || '';
            const response = await fetch(`${API_BASE}/api/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            });

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                throw new Error(errData.error || 'Login failed on server');
            }

            const data = await response.json();

            // Store the JWT token & fresh active timestamp
            localStorage.setItem(JWT_KEY, data.token);
            localStorage.setItem('shrawello_last_active_ts', String(Date.now()));

            // If admin bypass user (id 999), use mock admin directly — no DB needed
            if (data.user?.id === 999) {
                isFallbackProfileRef.current = false;
                setCurrentUser(MOCK_ADMIN_USER);
                // Also load staff list so Staff Management page works
                api.getStaff().then(setStaff).catch(console.warn);
            } else {
                const isLoginAdmin = data.user?.role === 'admin';
                // If backend returned staff profile on login, set it immediately
                if (data.staff) {
                    const mappedStaff = applyStaffProfile(mapStaffRow(data.staff), email, isLoginAdmin);
                    isFallbackProfileRef.current = false;
                    setCurrentUser(mappedStaff);
                }

                // Load user profile from DB to complete state
                try {
                    await loadUserProfile(email, isLoginAdmin, Number(data.staff?.id || 0) || undefined);
                } catch (profileErr) {
                    console.warn('Could not load staff profile, keeping response user info:', profileErr);
                    if (!data.staff) {
                        isFallbackProfileRef.current = true;
                        setCurrentUser(buildFallbackProfile(email, Number(data.user?.id || 0), isLoginAdmin));
                    }
                }
            }

            logAuthAction('Login', 'Authentication', `User ${email} logged in`, email).catch(console.error);
            return true;
        } catch (e: any) {
            console.error("Login exception:", e);
            throw new Error(e.message || "Network error or server unreachable");
        }
    }, [loadUserProfile, logAuthAction, mergePermissions]);

    // Automatically initialize activityTracker globally whenever an active user is loaded
    useEffect(() => {
        if (currentUser?.id) {
            activityTracker.init(currentUser.id, 180);
        }
    }, [currentUser?.id]);

    // Inactivity presence is handled non-destructively by activityTracker (switching between Active and Idle state without terminating the user session or shift)


    const logout = useCallback(async () => {
        const userEmail = currentUser?.email || 'Unknown User';
        if (profileRetryTimerRef.current) {
            window.clearTimeout(profileRetryTimerRef.current);
            profileRetryTimerRef.current = null;
        }
        try {
            await activityTracker.endSession('user_logout', true);
            await api.logout(true);
        } catch (e) {
            console.warn('Logout session end error:', e);
        }
        localStorage.removeItem(STORAGE_KEY_MOCK);
        localStorage.removeItem(JWT_KEY);
        localStorage.removeItem('shrawello_last_active_ts');
        isFallbackProfileRef.current = false;
        realUserRef.current = null;
        setRealUser(null);
        setCurrentUser(null);
        logAuthAction('Logout', 'Authentication', `User ${userEmail} logged out`, userEmail).catch(console.error);
    }, [currentUser, logAuthAction]);

    const addStaff = useCallback(async (member: StaffMember, password?: string) => {
        try {
            const created = await api.createStaff(member, password);
            setStaff(prev => [created, ...prev]);
            logAuthAction('Create', 'Staff', `Added new staff member: ${member.name}`).catch(console.error);
        } catch (e) {
            console.error(e);
            throw e;
        }
    }, [logAuthAction]);

    const updateStaff = useCallback(async (id: number, member: Partial<StaffMember>) => {
        try {
            // Only update profile database if updates contain fields other than daily attendance/operational fields
            const hasProfileUpdates = Object.keys(member).some(
                k => !['attendanceStatus', 'checkInTime', 'currentLocation'].includes(k)
            );
            if (hasProfileUpdates) {
                await api.updateStaff(id, member);
            }
            setStaff(prev => prev.map(s => s.id === id ? { ...s, ...member } : s));
            // Fix #2: If editing self, update currentUser immediately so changes reflect without re-login
            setCurrentUser(prev => prev && prev.id === id ? { ...prev, ...member } : prev);
            logAuthAction('Update', 'Staff', `Updated staff member: ${member.name || `ID ${id}`}`).catch(console.error);
        } catch (e) {
            console.error(e);
            throw e;
        }
    }, [logAuthAction]);

    const deleteStaff = useCallback(async (id: number) => {
        try {
            await api.deleteStaff(id);
            setStaff(prev => prev.filter(s => s.id !== id));
            logAuthAction('Delete', 'Staff', `Deleted staff member ID: ${id}`).catch(console.error);
        } catch (e) {
            console.error(e);
            throw e;
        }
    }, [logAuthAction]);

    // Masquerade Logic (Client-side mainly)
    const masqueradeAs = useCallback((staffId: number) => {
        const target = staff.find(s => s.id === staffId);
        if (target) {
            if (!realUser) {
                realUserRef.current = currentUser;
                setRealUser(currentUser);
            }
            setCurrentUser(target);
            // Fix #10: Audit log for masquerade
            logAuthAction('Masquerade', 'Staff', `Admin ${currentUser?.name} is now viewing as ${target.name} (ID: ${staffId})`, currentUser?.email).catch(console.error);
        }
    }, [currentUser, staff, realUser, logAuthAction]);

    const stopMasquerading = useCallback(() => {
        if (realUser) {
            // Fix #10: Audit log for ending masquerade
            logAuthAction('StopMasquerade', 'Staff', `Admin ${realUser.name} stopped viewing as ${currentUser?.name}`, realUser.email).catch(console.error);
            setCurrentUser(realUser);
            realUserRef.current = null;
            setRealUser(null);
        }
    }, [realUser, currentUser, logAuthAction]);

    const resolveModulePerm = useCallback((module: string): any => {
        if (!currentUser?.permissions) return undefined;
        const perms = currentUser.permissions as any;
        if (perms[module]) return perms[module];
        
        // Canonical alias mappings across navigation, backend tables, and permission keys
        const ALIAS_MAP: Record<string, string[]> = {
            support: ['support_inbox', 'supportInbox'],
            support_inbox: ['support', 'supportInbox', 'inbox'],
            supportInbox: ['support_inbox', 'support'],
            trainingHub: ['training', 'training_hub'],
            training_hub: ['training', 'trainingHub'],
            training: ['trainingHub', 'training_hub'],
            activityFeed: ['audit', 'activity_feed', 'activity'],
            activity_feed: ['audit', 'activityFeed', 'activity'],
            activity: ['audit', 'activityFeed', 'activity_feed'],
            audit: ['activityFeed', 'activity_feed', 'activity', 'auditLogs', 'audit_logs'],
            marketing: ['marketing_logs', 'marketingLogs'],
            marketing_logs: ['marketing', 'marketingLogs'],
            marketingLogs: ['marketing_logs', 'marketing'],
            carRental: ['car_rental'],
            car_rental: ['carRental'],
            financeVerification: ['finance_verification', 'finance', 'accounts'],
            finance_verification: ['financeVerification', 'finance', 'accounts'],
            finance: ['finance_verification', 'financeVerification', 'accounts', 'expenses'],
            offerBanners: ['offer_banners'],
            offer_banners: ['offerBanners', 'cms'],
            teamPerformance: ['team_performance', 'performance'],
            team_performance: ['teamPerformance', 'performance'],
            performance: ['team_performance', 'teamPerformance'],
            flightHotels: ['flight_hotels'],
            flight_hotels: ['flightHotels'],
            visaServices: ['visa_services'],
            visa_services: ['visaServices'],
            staff: ['staff_management', 'staffManagement'],
            staff_management: ['staff', 'staffManagement'],
            staffManagement: ['staff', 'staff_management'],
            cms: ['content_cms', 'contentCms', 'testimonials', 'trending', 'offer_banners'],
            content_cms: ['cms', 'contentCms', 'testimonials', 'trending', 'offer_banners'],
            contentCms: ['cms', 'content_cms', 'testimonials', 'trending', 'offer_banners'],
        };

        if (ALIAS_MAP[module]) {
            for (const alias of ALIAS_MAP[module]) {
                if (perms[alias]) return perms[alias];
            }
        }

        // Snake-case fallback (e.g. carRental -> car_rental)
        const snakeKey = module.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
        if (perms[snakeKey]) return perms[snakeKey];

        // Camel-case fallback (e.g. car_rental -> carRental)
        const camelKey = module.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
        if (perms[camelKey]) return perms[camelKey];

        return undefined;
    }, [currentUser]);

    const hasPermission = useCallback(
        (module: keyof StaffPermissions | string, action: 'view' | 'manage'): boolean => {
            if (!currentUser) return false;
            if (currentUser.userType === 'Admin') return true;
            const modPerm = resolveModulePerm(String(module));
            return modPerm?.[action] ?? false;
        },
        [currentUser, resolveModulePerm]
    );

    const canAccess = useCallback(
        (module: string, subFeature?: string): boolean => {
            if (!currentUser) return false;
            if (currentUser.userType === 'Admin') return true;
            const modPerm = resolveModulePerm(module);
            if (!modPerm || !modPerm.view) return false;
            if (!subFeature) return true;
            if (modPerm.features && typeof modPerm.features[subFeature] === 'boolean') {
                return modPerm.features[subFeature];
            }
            return modPerm.manage ?? false;
        },
        [currentUser, resolveModulePerm]
    );

    const getModuleScope = useCallback(
        (module: string): DataScopeLevel => {
            if (!currentUser) return 'assigned';
            if (currentUser.userType === 'Admin') return 'all';

            // Global scope string
            const userScopeStr = String(currentUser.queryScope || '').toLowerCase();
            let globalScope: DataScopeLevel = 'assigned';
            if (userScopeStr.includes('all') || userScopeStr === 'global') {
                globalScope = 'all';
            } else if (userScopeStr.includes('department')) {
                globalScope = 'department';
            }

            const modPerm = resolveModulePerm(module);
            if (modPerm?.scope) {
                const modScopeStr = String(modPerm.scope).toLowerCase();
                let modScope: DataScopeLevel = 'assigned';
                if (modScopeStr.includes('all') || modScopeStr === 'global') {
                    modScope = 'all';
                } else if (modScopeStr.includes('department')) {
                    modScope = 'department';
                }

                // If global scope was explicitly set to 'all', don't let a default 'assigned' trap the user
                if (globalScope === 'all') {
                    return 'all';
                }
                if (globalScope === 'department' && modScope === 'assigned') {
                    return 'department';
                }
                return modScope;
            }

            return globalScope;
        },
        [currentUser, resolveModulePerm]
    );

    const isContactMasked = useCallback(
        (_module?: string): boolean => {
            // In CRM, client phone numbers and contact details are never masked so staff can communicate with leads
            return false;
        },
        []
    );

    const canViewCostMargins = useCallback(
        (module?: string): boolean => {
            if (!currentUser) return false;
            if (currentUser.userType === 'Admin') return true;
            return canAccess(module || 'bookings', 'view_cost_margins');
        },
        [currentUser, canAccess]
    );

    const refreshStaff = useCallback(async () => {
        try {
            let all: StaffMember[] = [];
            try {
                all = await api.getStaff();
            } catch {
                all = await api.getStaffDirectory();
            }
            const normalized = all.map(s => ({ ...s, permissions: mergePermissions(s.permissions, s.userType, s.queryScope) }));
            setStaff(normalized);

            if (isFallbackProfileRef.current && !realUserRef.current && currentUser?.email) {
                const match = findMatchingStaff(normalized, currentUser.email, currentUser.id);
                if (match && match.name) {
                    const isAdmin = currentUser.userType === 'Admin';
                    const upgraded = applyStaffProfile(match, currentUser.email, isAdmin);
                    isFallbackProfileRef.current = false;
                    setCurrentUser(upgraded);
                }
            }
        } catch (e: any) {
            try {
                const me = await api.getStaffMe();
                if (me) {
                    const normalizedMe = { ...me, permissions: mergePermissions(me.permissions, me.userType, me.queryScope) };
                    setStaff(prev => {
                        const exists = prev.some(s => s.id === me.id);
                        if (exists) return prev.map(s => s.id === me.id ? normalizedMe : s);
                        return [normalizedMe, ...prev];
                    });
                    if (isFallbackProfileRef.current && !realUserRef.current) {
                        isFallbackProfileRef.current = false;
                        setCurrentUser(applyStaffProfile(normalizedMe, me.email, currentUser?.userType === 'Admin'));
                    }
                }
            } catch {
                console.warn('refreshStaff failed:', e);
            }
        }
    }, [applyStaffProfile, currentUser?.email, currentUser?.id, currentUser?.userType, findMatchingStaff, mergePermissions]);

    const value = useMemo(
        () => ({
            staff,
            currentUser,
            isAuthenticated: !!currentUser,
            isLoading: loading,
            login,
            logout,
            addStaff,
            updateStaff,
            deleteStaff,
            hasPermission,
            canAccess,
            getModuleScope,
            isContactMasked,
            canViewCostMargins,
            masqueradeAs,
            stopMasquerading,
            isMasquerading: !!realUser,
            realUser,
            refreshStaff,
        }),
        [staff, currentUser, loading, login, logout, addStaff, updateStaff, deleteStaff, hasPermission, canAccess, getModuleScope, isContactMasked, canViewCostMargins, masqueradeAs, stopMasquerading, realUser, refreshStaff]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) throw new Error('useAuth must be used within an AuthProvider');
    return context;
};

export { DEFAULT_PERMISSIONS, ADMIN_PERMISSIONS };
