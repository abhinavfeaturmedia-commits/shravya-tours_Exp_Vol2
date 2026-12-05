import imageCompression from 'browser-image-compression';
import { Package, Booking, Lead, LeadLog, BookingStatus, BookingType, StaffMember, Customer, Department, Designation, Branch, HierarchyManager, HierarchyChainItem, HierarchyDownline, MyReportingResponse, ApproverResolution, HRGrievance, MasterRoomType, MasterMealPlan, MasterActivity, MasterTransport, MasterPlan, MasterLeadSource, MasterTermsTemplate, CMSBanner, CMSTestimonial, CMSGalleryImage, CMSPost, FollowUp, Proposal, HotelAvailabilityRequest, HotelAvailabilityStatus, DailyTarget, TimeSession, AssignmentRule, UserActivity, Campaign, MasterHotel, Task, AuditLog, Expense, AttendanceLog, StaffLeave, AttendanceSettings, TodayAttendanceResponse, AttendanceReportResponse, Coupon, DailyMarketingLog, MarketingTarget, LogComment, LogReaction, InAppNotification, BookingDailyDeliverable, DailySlot, MembershipPlan, Account, AccountTransaction, ReportHistoryItem } from '../../types';
import { normalisePhone } from '../../utils/phoneUtils';
import { computeInitials, formatFallbackDisplayName } from '../../utils/nameUtils';
import { parsePaxString, formatPaxString } from '../../utils/paxUtils';
import { inclusiveDaysBetween, toPlainDateYMD, todayDateStr } from '../../utils/tourReadiness';
import { parseTimeToMinutes } from '../../utils/timeUtils';

// ─── BASE API URL ───
// In dev mode, use Vite proxy (empty string) so request goes to the same origin.
// Only override if VITE_API_URL is explicitly set (e.g. for production, use '').
const API_BASE = import.meta.env.VITE_API_URL || '';

// ─── Fetch Helper ───
async function fetchApi(path: string, options: RequestInit = {}): Promise<any> {
    const isPartnerPath = path.startsWith('/api/partner');
    const token = isPartnerPath
        ? (localStorage.getItem('shrawello_partner_jwt') || localStorage.getItem('shravya_jwt'))
        : (localStorage.getItem('shravya_jwt') || localStorage.getItem('shrawello_partner_jwt'));
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string> || {}),
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE}${path}`, { ...options, headers });

    if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        const err = new Error(errBody.error || errBody.message || `API Error: ${res.status}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
    }
    return res.json();
}

// CRUD helpers
const crud = {
    getAll: (table: string, opts?: { order?: string; asc?: boolean; limit?: number; select?: string; filters?: Record<string, string> }) => {
        const params = new URLSearchParams();
        if (opts?.order) params.set('order', opts.order);
        if (opts?.asc !== undefined) params.set('asc', String(opts.asc));
        if (opts?.limit) params.set('limit', String(opts.limit));
        if (opts?.select) params.set('select', opts.select);
        if (opts?.filters) {
            Object.entries(opts.filters).forEach(([k, v]) => params.set(`eq_${k}`, v));
        }
        const qs = params.toString();
        return fetchApi(`/api/crud/${table}${qs ? `?${qs}` : ''}`);
    },
    getOne: (table: string, id: string | number) => fetchApi(`/api/crud/${table}/${encodeURIComponent(String(id))}`),
    create: (table: string, body: any) => fetchApi(`/api/crud/${table}`, { method: 'POST', body: JSON.stringify(body) }),
    update: (table: string, id: string | number, body: any) => fetchApi(`/api/crud/${table}/${encodeURIComponent(String(id))}`, { method: 'PUT', body: JSON.stringify(body) }),
    remove: (table: string, id: string | number) => fetchApi(`/api/crud/${table}/${encodeURIComponent(String(id))}`, { method: 'DELETE' }),
    upsert: (table: string, body: any) => fetchApi(`/api/crud/${table}/upsert`, { method: 'POST', body: JSON.stringify(body) }),
};


// --- IMAGE COMPRESSION UTILITY ---
const MAX_FILE_SIZE_KB = 800;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_KB * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

async function compressImageFile(file: File): Promise<File> {
    if (!IMAGE_TYPES.includes(file.type)) return file;
    if (file.size <= MAX_FILE_SIZE_BYTES) {
        console.log(`[Compress] Skipped: ${file.name} is already ${(file.size / 1024).toFixed(0)}KB`);
        return file;
    }
    console.log(`[Compress] Compressing ${file.name}: ${(file.size / 1024).toFixed(0)}KB → target <${MAX_FILE_SIZE_KB}KB`);
    const options = {
        maxSizeMB: MAX_FILE_SIZE_KB / 1024,
        maxWidthOrHeight: 1920,
        useWebWorker: true,
        fileType: file.type === 'image/png' ? 'image/webp' as const : undefined,
    };
    try {
        const compressed = await imageCompression(file, options);
        console.log(`[Compress] Done: ${(file.size / 1024).toFixed(0)}KB → ${(compressed.size / 1024).toFixed(0)}KB (${((1 - compressed.size / file.size) * 100).toFixed(0)}% smaller)`);
        return compressed;
    } catch (err) {
        console.warn('[Compress] Compression failed, uploading original:', err);
        return file;
    }
}

const parseJsonFieldSafe = (field: any, defaultValue: any) => {
    if (typeof field === 'string') {
        if (!field.trim()) return defaultValue;
        try { return JSON.parse(field); } catch {
            if (defaultValue && typeof defaultValue === 'object' && !Array.isArray(defaultValue)) {
                return { note: field };
            }
            return defaultValue;
        }
    }
    return field || defaultValue;
};

/**
 * Normalizes a MySQL DATE value (either plain 'YYYY-MM-DD' or UTC ISO string from mysql2)
 * into a location-agnostic 'YYYY-MM-DD' calendar date without UTC off-by-one drift.
 * Filters out MySQL zero-date artifacts (year < 1970, e.g. '1899-11-30').
 */
const normalizeCalendarDateYMD = (d: any): string => {
    if (!d) return '';
    if (typeof d === 'string') {
        const trimmed = d.trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
            const year = Number(trimmed.slice(0, 4));
            if (year < 1970) return '';
            return toPlainDateYMD(trimmed) || trimmed;
        }
    }
    const dateObj = new Date(d);
    if (isNaN(dateObj.getTime()) || dateObj.getFullYear() < 1970) return '';
    return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
};

const mapBookingRow = (row: any): Booking => {
    const txs = (row.booking_transactions || []).map((t: any) => ({
        id: t.id,
        date: t.date,
        amount: Number(t.amount),
        type: t.type,
        method: t.method,
        reference: t.reference,
        notes: t.notes,
        status: t.status || 'Pending',
        receiptUrl: t.receipt_url,
        recordedBy: t.recorded_by || 'System'
    }));

    const totalAmount = Number(row.total_price) || Number(row.amount) || 0;
    const netPaid = txs.reduce((sum: number, t: any) => {
        if (t.status === 'Verified') {
            return sum + (t.type === 'Payment' ? t.amount : t.type === 'Refund' ? -t.amount : 0);
        }
        return sum;
    }, 0);

    const grossPaid = txs.reduce((sum: number, t: any) => {
        if (t.status !== 'Rejected') {
            return sum + (t.type === 'Payment' ? t.amount : t.type === 'Refund' ? -t.amount : 0);
        }
        return sum;
    }, 0);

    let dynamicPayment: BookingStatus | 'Paid' | 'Unpaid' | 'Deposit' | 'Refunded' = 'Unpaid';
    if (row.payment_status === 'paid') dynamicPayment = 'Paid';
    else if (row.payment_status === 'deposit') dynamicPayment = 'Deposit';
    else if (row.payment_status === 'refunded') dynamicPayment = 'Refunded';
    else if (netPaid >= totalAmount && totalAmount > 0) dynamicPayment = 'Paid';
    else if (netPaid > 0) dynamicPayment = 'Deposit';
    else if (netPaid < 0) dynamicPayment = 'Refunded';
    else if (grossPaid > 0) dynamicPayment = 'Deposit';

    const sbs = (row.supplier_bookings || []).map((sb: any) => ({
        id: sb.id,
        bookingId: sb.booking_id,
        vendorId: sb.vendor_id,
        serviceType: sb.service_type,
        confirmationNumber: sb.confirmation_number,
        cost: Number(sb.cost) || 0,
        paidAmount: Number(sb.paid_amount) || 0,
        paymentStatus: sb.payment_status,
        bookingStatus: sb.booking_status,
        paymentDueDate: sb.payment_due_date,
        notes: sb.notes,
        payments: parseJsonFieldSafe(sb.payments, []),
        driverName: sb.driver_name || null,
        driverPhone: sb.driver_phone || null,
        vehicleNumber: sb.vehicle_number || null
    }));

    const formattedDate = normalizeCalendarDateYMD(row.booking_date || row.date);
    const formattedEndDate = normalizeCalendarDateYMD(row.end_date);

    const parsedPaxRow = parsePaxString(row.guests || (row.number_of_people ? `${row.number_of_people} Adults, ${row.pax_child || 0} Children` : ''));
    const pAdult = (row.pax_adult !== null && row.pax_adult !== undefined) ? Number(row.pax_adult) : (row.number_of_people ? Number(row.number_of_people) : parsedPaxRow.adults);
    const pChild = (row.pax_child !== null && row.pax_child !== undefined) ? Number(row.pax_child) : parsedPaxRow.children;
    const pInfant = (row.pax_infant !== null && row.pax_infant !== undefined) ? Number(row.pax_infant) : parsedPaxRow.infants;

    return {
        id: row.id,
        bookingNumber: row.booking_number ? Number(row.booking_number) : undefined,
        type: (row.type ? row.type : 'Tour') as BookingType,
        customerId: row.customer_id ? String(row.customer_id) : undefined,
        customer: row.customer_name || 'Anonymous',
        email: row.customer_email || '',
        phone: row.customer_phone || '',
        assignedTo: row.assigned_to ? Number(row.assigned_to) : undefined,
        assignedStaffIds: parseStaffListSafe(row.assigned_staff_ids, row.assigned_to),
        assignedToName: row.assigned_to_name || undefined,
        assignedToInitials: row.assigned_to_initials || undefined,
        assignedToColor: row.assigned_to_color || undefined,
        assignedToRole: row.assigned_to_role || undefined,
        title: row.title || row.package_title || 'Unknown Package',
        date: formattedDate,
        endDate: formattedEndDate || formattedDate,
        guests: formatPaxString(pAdult, pChild, pInfant),
        amount: totalAmount,
        status: (row.status ? row.status.charAt(0).toUpperCase() + row.status.slice(1) : 'Pending') as BookingStatus,
        payment: dynamicPayment as any,
        packageId: row.tour_id || row.package_id,
        invoiceNo: row.invoice_no || (row.booking_number ? `BK-${String(row.booking_number).padStart(4, '0')}` : (row.id ? `INV-${row.id.slice(0, 8).toUpperCase()}` : '')),
        transactions: txs,
        supplierBookings: sbs,
        notes: parseJsonFieldSafe(row.booking_notes, []),
        durationDays: row.duration_days ? Number(row.duration_days) : undefined,
        paxCount: row.pax_count ? Number(row.pax_count) : (pAdult + pChild),
        whatsappGroupUrl: row.whatsapp_group_url || undefined,
        liveStatus: (row.live_status && row.live_status !== 'Auto') ? (row.live_status as any) : undefined,
        partnerId: row.partner_id || undefined,
        partnerName: row.partner_name || undefined,
        partnerCompanyName: row.partner_company_name || undefined,
        leadId: row.lead_id || undefined,
        whatsapp: row.whatsapp || undefined,
        isWhatsappSame: row.is_whatsapp_same !== null ? !!row.is_whatsapp_same : undefined,
        altPhone: row.alt_phone || undefined,
        paxAdult: pAdult,
        paxChild: pChild,
        paxInfant: pInfant,
        serviceType: row.service_type || undefined,
        residentialAddress: row.residential_address || undefined,
        officeAddress: row.office_address || undefined,
        appliedCouponCode: row.applied_coupon_code || undefined,
        couponDiscountAmount: row.coupon_discount_amount !== null ? Number(row.coupon_discount_amount) : undefined,
        originalPrice: row.original_price !== null ? Number(row.original_price) : undefined,
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : undefined,
        checklist: parseJsonFieldSafe(row.tour_checklist, undefined),
    };
};

const buildDbBookingPayload = (booking: Partial<Booking>) => {
    const parsedPax = parsePaxString(booking.guests);
    const finalAdults = booking.paxAdult !== undefined ? booking.paxAdult : parsedPax.adults;
    const finalChildren = booking.paxChild !== undefined ? booking.paxChild : parsedPax.children;
    const finalInfants = booking.paxInfant !== undefined ? booking.paxInfant : parsedPax.infants;

    const cleanDate = normalizeCalendarDateYMD(booking.date) || todayDateStr();
    const cleanEndDate = normalizeCalendarDateYMD(booking.endDate) || null;

    let autoDuration = booking.durationDays || null;
    if (cleanDate && cleanEndDate) {
        const span = inclusiveDaysBetween(cleanDate, cleanEndDate);
        if (span !== null) {
            autoDuration = span;
        }
    }

    const dbBooking: any = {
        customer_name: booking.customer || 'Unnamed Traveler',
        customer_email: booking.email || '',
        customer_phone: booking.phone || '',
        booking_date: cleanDate,
        end_date: cleanEndDate,
        type: booking.type || 'Tour',
        title: booking.title || 'Unknown',
        total_price: booking.amount || 0,
        number_of_people: finalAdults,
        pax_child: finalChildren,
        pax_count: finalAdults + finalChildren,
        duration_days: autoDuration,
        status: booking.status === 'Confirmed' ? 'confirmed' : 'pending',
        payment_status: booking.payment === 'Paid' ? 'paid' : 'pending',
        notes: booking.details || '',
        booking_notes: booking.notes ? JSON.stringify(booking.notes) : '[]',
        assigned_to: booking.assignedTo || null,
        assigned_staff_ids: booking.assignedStaffIds || (booking.assignedTo ? [booking.assignedTo] : []),
        partner_id: booking.partnerId || null,
        lead_id: booking.leadId || null,
        whatsapp: booking.whatsapp || null,
        is_whatsapp_same: booking.isWhatsappSame !== undefined ? (booking.isWhatsappSame ? 1 : 0) : 1,
        alt_phone: booking.altPhone || null,
        pax_adult: finalAdults,
        pax_infant: finalInfants,
        service_type: booking.serviceType || null,
        residential_address: booking.residentialAddress || null,
        office_address: booking.officeAddress || null,
        applied_coupon_code: booking.appliedCouponCode || null,
        coupon_discount_amount: booking.couponDiscountAmount || 0.00,
        original_price: booking.originalPrice || null,
        customer_id: booking.customerId || null,
        tour_checklist: booking.checklist ? JSON.stringify(booking.checklist) : null
    };

    if (booking.packageId) dbBooking.package_id = booking.packageId;
    return dbBooking;
};

export const parseStaffListSafe = (rawList: any, primaryId?: any): number[] => {
    let ids: number[] = [];
    if (typeof rawList === 'string') {
        try {
            const parsed = JSON.parse(rawList);
            if (Array.isArray(parsed)) ids = parsed.map(Number).filter(n => !isNaN(n) && n > 0);
        } catch (_) {}
    } else if (Array.isArray(rawList)) {
        ids = rawList.map(Number).filter(n => !isNaN(n) && n > 0);
    }
    if (primaryId && !ids.includes(Number(primaryId))) {
        ids.unshift(Number(primaryId));
    }
    return ids;
};

export const parsePermissionsSafe = (raw: any): any => {
    let parsed = raw;
    while (typeof parsed === 'string') {
        if (!parsed.trim()) break;
        try {
            parsed = JSON.parse(parsed);
        } catch {
            break;
        }
    }
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
};

const mapPackage = (row: any): Package => {
    // Extract itinerary: prefer dedicated itinerary JSON column, then extract from builder_data.days
    let itinerary: { day: number; title: string; desc: string }[] = [];
    const rawItinerary = parseJsonFieldSafe(row.itinerary, null);
    if (rawItinerary && Array.isArray(rawItinerary) && rawItinerary.length > 0) {
        itinerary = rawItinerary;
    } else {
        // Fall back: extract from builder_data.days (each day has title + activities)
        const builderData = parseJsonFieldSafe(row.builder_data, null);
        if (builderData?.days && Array.isArray(builderData.days)) {
            itinerary = builderData.days.map((d: any, i: number) => ({
                day: d.day ?? (i + 1),
                title: d.title || `Day ${d.day ?? (i + 1)}`,
                desc: [
                    d.description || '',
                    ...(Array.isArray(d.activities) ? d.activities.map((a: any) =>
                        typeof a === 'string' ? a : (a.name || a.title || '')
                    ) : [])
                ].filter(Boolean).join('\n') || 'Day details not specified.'
            }));
        } else if (builderData?.items && Array.isArray(builderData.items)) {
            // Reconstruct itinerary from new V2 builderData items array
            const daysCount = builderData.tripDetails?.days || row.days || 4;
            const days = Array.from({ length: daysCount }, (_, i) => i + 1);
            itinerary = days.map(day => {
                const dayItems = builderData.items
                    .filter((i: any) => i.day === day)
                    .sort((a: any, b: any) => {
                        const orderA = typeof a.order === 'number' ? a.order : 9999;
                        const orderB = typeof b.order === 'number' ? b.order : 9999;
                        if (orderA !== orderB) return orderA - orderB;
                        return parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time);
                    });
                const desc = dayItems.length === 0
                    ? 'Leisure day for personal exploration.'
                    : dayItems
                        .map((item: any) => `• ${item.time ? item.time + ': ' : ''}${item.title}${item.description ? ' - ' + item.description : ''}`)
                        .join('\n');
                
                const dayTheme = (builderData.dayMeta?.[day] as any)?.theme
                    || dayItems.find((i: any) => i.type === 'activity')?.title
                    || (day === 1 ? 'Arrival & Welcome' : `Day ${day} Itinerary`);
                
                return { day, title: dayTheme, desc, items: dayItems };
            });
        }
    }

    // Extract highlights: prefer stored highlights JSON (with icons), fall back to features string[]
    let highlights: { icon: string; label: string }[] = [];
    const rawHighlights = parseJsonFieldSafe(row.highlights, null);
    if (rawHighlights && Array.isArray(rawHighlights) && rawHighlights.length > 0) {
        // Stored as {icon, label} objects
        highlights = rawHighlights.map((h: any) => ({
            icon: h.icon || 'star',
            label: h.label || String(h)
        }));
    } else {
        // Legacy: features stored as plain string[]
        highlights = parseJsonFieldSafe(row.features, []).map((f: any) => ({
            icon: typeof f === 'object' ? (f.icon || 'star') : 'star',
            label: typeof f === 'object' ? (f.label || String(f)) : String(f)
        }));
    }

    return {
        id: row.id,
        title: row.title,
        days: row.days,
        groupSize: row.group_size || 'Family',
        location: row.location || '',
        description: row.description || '',
        price: row.price,
        originalPrice: row.original_price ? Number(row.original_price) : undefined,
        pricingMode: (row.pricing_mode && String(row.pricing_mode).toLowerCase().includes('person')) ? 'per_person' : 'group',
        image: row.image || '',
        tag: row.tag || undefined,
        tagColor: row.tag_color || undefined,
        remainingSeats: row.remaining_seats,
        highlights,
        itinerary,
        theme: row.theme || 'Tour',
        overview: row.overview || row.description || '',
        status: row.status as any || 'Active',
        offerEndTime: row.offer_end_time,
        included: parseJsonFieldSafe(row.included, []),
        notIncluded: parseJsonFieldSafe(row.not_included, []),
        gallery: parseJsonFieldSafe(row.gallery, []),
        addons: parseJsonFieldSafe(row.addons, undefined),
        builderData: parseJsonFieldSafe(row.builder_data, null),
        itinerary_status: row.itinerary_status,
        client_name: row.client_name,
        client_id: row.client_id,
        validity_date: row.validity_date,
        terms_and_conditions: row.terms_and_conditions,
        partnerCommissionType: row.partner_commission_type || undefined,
        partnerCommissionValue: row.partner_commission_value !== null && row.partner_commission_value !== undefined ? Number(row.partner_commission_value) : undefined,
        videos: parseJsonFieldSafe(row.videos, [])
    };
};

export interface LeadLookupCustomer {
    id: string;
    name: string;
    email: string;
    phone: string;
    altPhone: string;
    whatsapp: string;
    isWhatsappSame: boolean;
    location: string;
    address: string;
    officeAddress: string;
    type: 'New' | 'Returning' | 'VIP' | string;
    status: string;
    bookingsCount: number;
    totalSpent: number;
    matchSource?: 'phone' | 'altPhone' | 'whatsapp' | 'email' | 'name';
}

export interface LeadLookupMatchLead {
    id: string;
    leadNumber?: number;
    name: string;
    destination: string;
    status: string;
    phone: string;
    email: string;
    customerId?: string;
    addedOn: string;
}

export interface LeadCustomerLookupResponse {
    customers: LeadLookupCustomer[];
    phoneMatches: LeadLookupCustomer[];
    nameMatches: LeadLookupCustomer[];
    leadMatches: LeadLookupMatchLead[];
}

export function mapCustomerToLookup(
    c: Customer,
    matchSource?: LeadLookupCustomer['matchSource']
): LeadLookupCustomer {
    return {
        id: c.id,
        name: c.name || '',
        email: c.email || '',
        phone: c.phone || '',
        altPhone: c.altPhone || '',
        whatsapp: c.whatsapp || '',
        isWhatsappSame: c.isWhatsappSame !== undefined ? c.isWhatsappSame : true,
        location: c.location || '',
        address: c.address || '',
        officeAddress: c.officeAddress || '',
        type: c.type || 'New',
        status: c.status || 'Active',
        bookingsCount: Number(c.bookingsCount) || 0,
        totalSpent: Number(c.totalSpent) || 0,
        ...(matchSource ? { matchSource } : {}),
    };
}

export function mapLeadToLookupMatch(l: Lead): LeadLookupMatchLead {
    return {
        id: l.id,
        leadNumber: l.leadNumber,
        name: l.name,
        destination: l.destination,
        status: l.status,
        phone: l.phone,
        email: l.email,
        customerId: l.customerId,
        addedOn: l.addedOn,
    };
}

export function mapStaffRow(s: any): StaffMember {
    const rawName = (s.name || '').trim();
    const resolvedName = rawName || formatFallbackDisplayName(s.email, 'Staff Member');
    return {
        id: Number(s.id),
        employeeCode: s.employee_code || undefined,
        employee_code: s.employee_code || undefined,
        name: resolvedName,
        email: s.email || '',
        role: s.role || 'Agent',
        userType: (s.user_type || 'Staff') as 'Staff' | 'Admin',
        department: s.department || 'General',
        designationId: s.designation_id || undefined,
        designation_id: s.designation_id || undefined,
        designationName: s.designation_name || undefined,
        designation_name: s.designation_name || undefined,
        gradeLevel: s.grade_level || 'L8',
        grade_level: s.grade_level || 'L8',
        reportingToId: s.reporting_to_id ? Number(s.reporting_to_id) : null,
        reporting_to_id: s.reporting_to_id ? Number(s.reporting_to_id) : null,
        managerName: s.manager_name || undefined,
        manager_name: s.manager_name || undefined,
        managerEmail: s.manager_email || undefined,
        manager_email: s.manager_email || undefined,
        managerCode: s.manager_code || undefined,
        manager_code: s.manager_code || undefined,
        branchId: s.branch_id || undefined,
        branch_id: s.branch_id || undefined,
        branchName: s.branch_name || undefined,
        branch_name: s.branch_name || undefined,
        employmentStatus: s.employment_status || 'Active',
        employment_status: s.employment_status || 'Active',
        status: s.status != null ? s.status : 'Active',
        initials: (s.initials || '').trim() || computeInitials(resolvedName, s.email),
        color: s.color || 'slate',
        permissions: parsePermissionsSafe(s.permissions),
        queryScope: s.query_scope || 'Show Assigned Query Only',
        whatsappScope: s.whatsapp_scope || 'Assigned Queries Messages',
        lastActive: s.last_active || 'Never',
        phone: s.phone || '',
        joinedDate: s.created_at || undefined,
        attendanceStatus: s.attendance_status || 'Absent',
        checkInTime: s.check_in_time && !isNaN(Date.parse(s.check_in_time))
            ? new Date(s.check_in_time).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
            : '-',
        currentLocation: s.current_location || '',
        ...(s.alternate_emails ? { alternate_emails: s.alternate_emails } : {}),
    } as StaffMember;
}

export const api = {
    // --- ORGANIZATION MASTERS (Departments, Designations, Branches) ---
    getDepartments: async (): Promise<Department[]> => {
        const { data } = await crud.getAll('departments', { order: 'name', asc: true });
        return data || [];
    },
    createDepartment: async (dept: Partial<Department>): Promise<Department> => {
        const { data } = await crud.create('departments', dept);
        return data;
    },
    updateDepartment: async (id: string, updates: Partial<Department>): Promise<Department> => {
        const { data } = await crud.update('departments', id, updates);
        return data;
    },
    deleteDepartment: async (id: string): Promise<void> => {
        await crud.remove('departments', id);
    },

    getDesignations: async (): Promise<Designation[]> => {
        const { data } = await crud.getAll('designations', { order: 'grade_level', asc: true });
        return data || [];
    },
    createDesignation: async (desig: Partial<Designation>): Promise<Designation> => {
        const { data } = await crud.create('designations', desig);
        return data;
    },
    updateDesignation: async (id: string, updates: Partial<Designation>): Promise<Designation> => {
        const { data } = await crud.update('designations', id, updates);
        return data;
    },
    deleteDesignation: async (id: string): Promise<void> => {
        await crud.remove('designations', id);
    },

    getBranches: async (): Promise<Branch[]> => {
        const { data } = await crud.getAll('branches', { order: 'name', asc: true });
        return data || [];
    },
    createBranch: async (branch: Partial<Branch>): Promise<Branch> => {
        const { data } = await crud.create('branches', branch);
        return data;
    },
    updateBranch: async (id: string, updates: Partial<Branch>): Promise<Branch> => {
        const { data } = await crud.update('branches', id, updates);
        return data;
    },
    deleteBranch: async (id: string): Promise<void> => {
        await crud.remove('branches', id);
    },

    // --- HIERARCHY & REPORTING ---
    getMyReporting: async (): Promise<MyReportingResponse> => {
        return fetchApi('/api/hierarchy/my-reporting');
    },
    getStaffChain: async (staffId: number): Promise<{ staff_id: number; chain_length: number; chain: HierarchyChainItem[] }> => {
        return fetchApi(`/api/hierarchy/staff/${staffId}/chain`);
    },
    getStaffDownline: async (staffId: number): Promise<HierarchyDownline> => {
        return fetchApi(`/api/hierarchy/staff/${staffId}/downline`);
    },
    resolveApprover: async (params: { staff_id?: number; approval_type: 'discount' | 'expense' | 'leave'; required_value: number }): Promise<ApproverResolution> => {
        return fetchApi('/api/hierarchy/resolve-approver', {
            method: 'POST',
            body: JSON.stringify(params)
        });
    },

    // --- BULK FETCH (Performance: replaces 35+ calls with 1-2) ---
    bulkFetch: async (tables: string[]): Promise<Record<string, any[]>> => {
        return fetchApi('/api/bulk-fetch', {
            method: 'POST',
            body: JSON.stringify({ tables })
        });
    },

    // Mappers for bulkFetch results
    mapCMSBanner: (r: any): CMSBanner => ({ ...r, imageUrl: r.image_url, ctaText: r.cta_text, ctaLink: r.cta_link, isActive: r.is_active }),
    mapCMSTestimonial: (r: any): CMSTestimonial => ({
        id: r.id, customerName: r.customer_name || '', location: r.location || '',
        rating: Number(r.rating) || 5, text: r.content || '', avatarUrl: r.avatar_url || '',
        isActive: r.is_active === undefined ? true : Boolean(r.is_active)
    }),
    mapCMSGalleryImage: (r: any): CMSGalleryImage => ({
        id: r.id, title: r.title || r.caption || '', imageUrl: r.image_url || r.url || '',
        category: r.category || 'Other', tag: r.tag || undefined, linkUrl: r.link_url || undefined,
        featured: Boolean(r.featured), sortOrder: r.sort_order || 0, isActive: r.is_active !== false
    }),
    mapCMSPost: (r: any): CMSPost => ({ ...r, coverImage: r.cover_image, publishedDate: r.published_date }),
    mapMasterHotel: (h: any): MasterHotel => ({
        id: h.id, name: h.name, locationId: h.location_id, rating: h.rating,
        amenities: typeof h.amenities === 'string' ? (() => { try { return JSON.parse(h.amenities); } catch { return []; } })() : (h.amenities || []),
        pricePerNight: h.price_per_night, image: h.image, address: h.address, status: h.status
    }),
    mapMasterTransport: (r: any): MasterTransport => ({ ...r, baseRate: Number(r.base_rate) || 0 }),
    mapMasterTermsTemplate: (r: any): MasterTermsTemplate => ({
        ...r, title: r.title || r.name || (r.category ? `${r.category} Terms` : 'Untitled Template'),
        isDefault: Boolean(r.is_default)
    }),
    mapTask: (t: any): Task => ({
        id: t.id, title: t.title, description: t.description, assignedTo: t.assigned_to, assignedBy: t.assigned_by,
        status: t.status, priority: t.priority, dueDate: t.due_date, createdAt: t.created_at, completedAt: t.completed_at,
        completedBy: t.completed_by || undefined, completionNote: t.completion_note || undefined,
        relatedLeadId: t.related_lead_id, relatedBookingId: t.related_booking_id, category: t.category,
        source: (t.source as 'playbook' | 'manual') || 'playbook'
    }),
    mapDailyTarget: (r: any): DailyTarget => ({
        ...r, staffId: r.staff_id, targetLeads: r.target_leads, targetCalls: r.target_calls,
        targetConversions: r.target_conversions, targetBookings: r.target_bookings, actualLeads: r.actual_leads,
        actualCalls: r.actual_calls, actualConversions: r.actual_conversions, actualBookings: r.actual_bookings
    }),
    mapMembershipPlan: (r: any): MembershipPlan => ({
        id: r.id, name: r.name, tier: r.tier,
        pricePerMonth: Number(r.price_per_month || 0), pricePerQuarter: Number(r.price_per_quarter || 0),
        pricePerHalfYear: Number(r.price_per_half_year || 0), pricePerYear: Number(r.price_per_year || 0),
        discountType: r.discount_type || 'Percentage', discountPercent: Number(r.discount_percent || 0),
        discountFlat: Number(r.discount_flat || 0), hotelDiscount: Number(r.hotel_discount || 0),
        tourDiscount: Number(r.tour_discount || 0), flightDiscount: Number(r.flight_discount || 0),
        cabDiscount: Number(r.cab_discount || 0),
        perks: typeof r.perks === 'string' ? (() => { try { return JSON.parse(r.perks); } catch { return []; } })() : (r.perks || []),
        color: r.color || '#CD7F32', isActive: Boolean(r.is_active), showOnHomepage: Boolean(r.show_on_homepage)
    }),
    mapCustomerMembership: (r: any) => ({
        id: r.id,
        customerId: r.customer_id || r.customerId,
        customerName: r.customer_name || r.customerName,
        customerEmail: r.customer_email || r.customerEmail,
        planId: r.plan_id || r.planId,
        planName: r.plan_name || r.planName,
        tier: r.tier,
        status: r.status,
        billingCycle: r.billing_cycle || r.billingCycle || 'Yearly',
        pricePaid: Number(r.price_paid !== undefined ? r.price_paid : (r.pricePaid || 0)),
        enrolledOn: r.enrolled_on || r.enrolledOn,
        expiresOn: r.expires_on || r.expiresOn,
        discountType: r.discount_type || r.discountType || 'Percentage',
        discountPercent: Number(r.discount_percent !== undefined ? r.discount_percent : (r.discountPercent || 0)),
        discountFlat: Number(r.discount_flat !== undefined ? r.discount_flat : (r.discountFlat || 0)),
        hotelDiscount: Number(r.hotel_discount !== undefined ? r.hotel_discount : (r.hotelDiscount || 0)),
        tourDiscount: Number(r.tour_discount !== undefined ? r.tour_discount : (r.tourDiscount || 0)),
        flightDiscount: Number(r.flight_discount !== undefined ? r.flight_discount : (r.flightDiscount || 0)),
        cabDiscount: Number(r.cab_discount !== undefined ? r.cab_discount : (r.cabDiscount || 0)),
        notes: r.notes,
        enrolledBy: r.enrolled_by || r.enrolledBy,
    }),
    mapAccount: (a: any): Account => ({
        id: a.id,
        name: a.name || 'Unknown',
        companyName: a.company_name || a.companyName || 'Unnamed Account',
        type: a.type || 'Agent',
        email: a.email || '',
        phone: a.phone || '',
        location: a.location || 'Unknown',
        currentBalance: Number(a.current_balance || a.currentBalance || 0),
        status: a.status || 'Active',
        logo: a.logo || `https://placehold.co/100x100/purple/white?text=${(a.name || 'A').charAt(0)}`,
        transactions: (a.account_transactions || a.transactions || [])
            .sort((x: any, y: any) => new Date(y.created_at || y.date).getTime() - new Date(x.created_at || x.date).getTime())
            .map((t: any) => ({
                id: t.id,
                date: t.date || t.created_at?.split('T')[0],
                amount: Number(t.amount || 0),
                type: t.type,
                status: t.status || 'Pending',
                description: t.description || '',
                reference: t.reference || ''
            }))
    }),

    // --- PACKAGES ---
    // List call: excludes the heavy builder_data blob (~90% smaller payload, fixes ECONNRESET on large responses)
    getPackages: async (): Promise<Package[]> => {
        const SELECT_COLS = [
            'id','title','days','group_size','location','description','price','original_price',
            'pricing_mode','image','tag','tag_color','remaining_seats','highlights','features',
            'theme','overview','status','offer_end_time','included','not_included','gallery',
            'addons','itinerary','itinerary_status','client_name','client_id',
            'validity_date','terms_and_conditions','created_at','videos'
        ].join(',');
        const { data } = await crud.getAll('packages', { order: 'created_at', asc: false, select: SELECT_COLS });
        return (data || []).map(mapPackage);
    },

    // Full fetch for a single package – includes builder_data needed by detail/editing pages
    getPackageById: async (id: string): Promise<Package | null> => {
        try {
            const { data } = await crud.getOne('packages', id);
            return data ? mapPackage(data) : null;
        } catch {
            return null;
        }
    },

    createPackage: async (pkg: Partial<Package>) => {
        const dbPkg = {
            id: pkg.id,
            title: pkg.title,
            description: pkg.description,
            price: pkg.price,
            original_price: pkg.originalPrice ?? null,
            pricing_mode: pkg.pricingMode || 'group',
            location: pkg.location,
            days: pkg.days,
            image: pkg.image,
            tag: pkg.tag || null,
            tag_color: pkg.tagColor || null,
            // Highlights: store full {icon, label}[] so icons are preserved
            features: JSON.stringify(pkg.highlights?.map(h => h.label) || []),
            highlights: pkg.highlights ? JSON.stringify(pkg.highlights) : null,
            // Itinerary: store as dedicated JSON column
            itinerary: pkg.itinerary && pkg.itinerary.length > 0 ? JSON.stringify(pkg.itinerary) : null,
            remaining_seats: pkg.remainingSeats ?? 10,
            group_size: pkg.groupSize || 'Family',
            theme: pkg.theme || 'Tour',
            overview: pkg.overview || pkg.description || '',
            status: pkg.status || 'Active',
            offer_end_time: pkg.offerEndTime,
            included: JSON.stringify(pkg.included || []),
            not_included: JSON.stringify(pkg.notIncluded || []),
            gallery: pkg.gallery ? JSON.stringify(pkg.gallery) : '[]',
            addons: pkg.addons ? JSON.stringify(pkg.addons) : null,
            builder_data: pkg.builderData ? JSON.stringify(pkg.builderData) : null,
            videos: pkg.videos ? JSON.stringify(pkg.videos) : null,
            itinerary_status: (pkg as any).itinerary_status || (pkg as any).itineraryStatus || 'Draft',
            client_name: (pkg as any).client_name || (pkg as any).clientName || null,
            client_id: (pkg as any).client_id || (pkg as any).clientId || null,
            validity_date: (pkg as any).validity_date || (pkg as any).validityDate || null,
            terms_and_conditions: (pkg as any).terms_and_conditions || (pkg as any).termsAndConditions || null,
            partner_commission_type: pkg.partnerCommissionType || null,
            partner_commission_value: pkg.partnerCommissionValue ?? null
        };
        const { data } = await crud.create('packages', dbPkg);
        return mapPackage(data);
    },

    updatePackage: async (id: string, pkg: Partial<Package>) => {
        const dbPkg: any = {};
        if (pkg.title !== undefined) dbPkg.title = pkg.title;
        if (pkg.description !== undefined) dbPkg.description = pkg.description;
        if (pkg.price !== undefined) dbPkg.price = pkg.price;
        if (pkg.originalPrice !== undefined) dbPkg.original_price = pkg.originalPrice;
        if (pkg.pricingMode !== undefined) dbPkg.pricing_mode = pkg.pricingMode;
        if (pkg.location !== undefined) dbPkg.location = pkg.location;
        if (pkg.days !== undefined) dbPkg.days = pkg.days;
        if (pkg.image !== undefined) dbPkg.image = pkg.image;
        if (pkg.tag !== undefined) dbPkg.tag = pkg.tag;
        if (pkg.tagColor !== undefined) dbPkg.tag_color = pkg.tagColor;
        if (pkg.highlights !== undefined) {
            // Store full {icon, label}[] for icons AND legacy label-only array
            dbPkg.features = JSON.stringify(pkg.highlights.map(h => h.label));
            dbPkg.highlights = JSON.stringify(pkg.highlights);
        }
        if (pkg.itinerary !== undefined) dbPkg.itinerary = JSON.stringify(pkg.itinerary);
        if (pkg.remainingSeats !== undefined) dbPkg.remaining_seats = pkg.remainingSeats;
        if (pkg.groupSize !== undefined) dbPkg.group_size = pkg.groupSize;
        if (pkg.theme !== undefined) dbPkg.theme = pkg.theme;
        if (pkg.overview !== undefined) dbPkg.overview = pkg.overview;
        if (pkg.status !== undefined) dbPkg.status = pkg.status;
        if (pkg.offerEndTime !== undefined) dbPkg.offer_end_time = pkg.offerEndTime;
        if (pkg.included !== undefined) dbPkg.included = JSON.stringify(pkg.included);
        if (pkg.notIncluded !== undefined) dbPkg.not_included = JSON.stringify(pkg.notIncluded);
        if (pkg.gallery !== undefined) dbPkg.gallery = JSON.stringify(pkg.gallery);
        if (pkg.addons !== undefined) dbPkg.addons = JSON.stringify(pkg.addons);
        if (pkg.builderData !== undefined) dbPkg.builder_data = JSON.stringify(pkg.builderData);
        if (pkg.videos !== undefined) dbPkg.videos = JSON.stringify(pkg.videos);
        if ((pkg as any).itinerary_status !== undefined) dbPkg.itinerary_status = (pkg as any).itinerary_status;
        if ((pkg as any).itineraryStatus !== undefined) dbPkg.itinerary_status = (pkg as any).itineraryStatus;
        if ((pkg as any).client_name !== undefined) dbPkg.client_name = (pkg as any).client_name;
        if ((pkg as any).clientName !== undefined) dbPkg.client_name = (pkg as any).clientName;
        if ((pkg as any).client_id !== undefined) dbPkg.client_id = (pkg as any).client_id;
        if ((pkg as any).clientId !== undefined) dbPkg.client_id = (pkg as any).clientId;
        if ((pkg as any).validity_date !== undefined) dbPkg.validity_date = (pkg as any).validity_date;
        if ((pkg as any).validityDate !== undefined) dbPkg.validity_date = (pkg as any).validityDate;
        if ((pkg as any).terms_and_conditions !== undefined) dbPkg.terms_and_conditions = (pkg as any).terms_and_conditions;
        if ((pkg as any).termsAndConditions !== undefined) dbPkg.terms_and_conditions = (pkg as any).termsAndConditions;
        if (pkg.partnerCommissionType !== undefined) dbPkg.partner_commission_type = pkg.partnerCommissionType;
        if (pkg.partnerCommissionValue !== undefined) dbPkg.partner_commission_value = pkg.partnerCommissionValue;
        await crud.update('packages', id, dbPkg);
    },

    // Atomically decrement remaining_seats by 1 (race-condition safe)
    decrementSeats: async (id: string): Promise<number | undefined> => {
        const res = await fetchApi(`/api/packages/${encodeURIComponent(id)}/decrement-seats`, { method: 'PATCH' });
        return res.remainingSeats;
    },

    deletePackage: async (id: string) => {
        await crud.remove('packages', id);
    },

    // --- GST SEQUENTIAL INVOICING & SYSTEM ---
    generateInvoiceNumber: async (type: string, dateStr?: string, prefix?: string): Promise<string> => {
        try {
            const token = localStorage.getItem('shravya_jwt') || localStorage.getItem('token');
            const docType = type === 'booking' || !type ? 'Invoice' : type;
            const pfx = prefix || 'ST';
            const dt = dateStr || new Date().toISOString();
            const res = await fetch(`/api/invoices/next-preview?doc_type=${encodeURIComponent(docType)}&date=${encodeURIComponent(dt)}&prefix=${encodeURIComponent(pfx)}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (res.ok) {
                const json = await res.json();
                return json.nextNumber || `ST/${new Date().getFullYear().toString().slice(-2)}-${(new Date().getFullYear() + 1).toString().slice(-2)}/0001`;
            }
        } catch (e) {
            console.warn('[API] Failed to preview invoice sequence from server, fallback format used:', e);
        }
        const yr = new Date().getFullYear();
        const fy = `${String(yr).slice(-2)}-${String(yr + 1).slice(-2)}`;
        return `ST/${fy}/0001`;
    },

    getInvoiceNextPreview: async (docType = 'Invoice', dateStr?: string, prefix = 'ST') => {
        const token = localStorage.getItem('shravya_jwt') || localStorage.getItem('token');
        const dt = dateStr || new Date().toISOString();
        const res = await fetch(`/api/invoices/next-preview?doc_type=${encodeURIComponent(docType)}&date=${encodeURIComponent(dt)}&prefix=${encodeURIComponent(prefix)}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) throw new Error('Failed to fetch next invoice sequence preview');
        return await res.json();
    },

    issueInvoice: async (payload: any) => {
        const token = localStorage.getItem('shravya_jwt') || localStorage.getItem('token');
        const res = await fetch('/api/invoices/issue', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!res.ok) {
            const err = await res.text();
            throw new Error(`Failed to issue invoice: ${err}`);
        }
        return await res.json();
    },

    createCreditNote: async (payload: any) => {
        const token = localStorage.getItem('shravya_jwt') || localStorage.getItem('token');
        const res = await fetch('/api/invoices/credit-note', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!res.ok) {
            const err = await res.text();
            throw new Error(`Failed to create credit note: ${err}`);
        }
        return await res.json();
    },

    getGstr1Summary: async (month?: number, year?: number, financialYear?: string) => {
        const token = localStorage.getItem('shravya_jwt') || localStorage.getItem('token');
        let url = '/api/invoices/gstr1-summary?';
        if (month && year) url += `month=${month}&year=${year}`;
        else if (financialYear) url += `financial_year=${encodeURIComponent(financialYear)}`;
        const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
        if (!res.ok) throw new Error('Failed to fetch GSTR-1 summary');
        return await res.json();
    },

    bookInventorySlot: async (dateStr: string, assetId: string, paxCount: number): Promise<void> => {
        // Fetch current inventory, update booked count
        try {
            const { data } = await crud.getAll('daily_inventory', { filters: { date: dateStr, asset_id: assetId } });
            if (data && data.length > 0) {
                const slot = data[0];
                if (slot.capacity > 0 && slot.booked + paxCount > slot.capacity) throw new Error('Not enough capacity');
                await crud.update('daily_inventory', slot.id, { booked: slot.booked + paxCount });
            }
        } catch (err: any) {
            throw new Error(err.message || 'Failed to lock inventory');
        }
    },

    unlockInventorySlot: async (dateStr: string, assetId: string, paxCount: number): Promise<void> => {
        try {
            const { data } = await crud.getAll('daily_inventory', { filters: { date: dateStr, asset_id: assetId } });
            if (data && data.length > 0) {
                const slot = data[0];
                await crud.update('daily_inventory', slot.id, { booked: Math.max(0, slot.booked - paxCount) });
            }
        } catch (err: any) {
            throw new Error(err.message || 'Failed to unlock inventory');
        }
    },

    createBookingTransaction: async (bookingId: string, tx: any) => {
        const res = await crud.create('booking_transactions', {
            booking_id: bookingId,
            date: tx.date,
            amount: tx.amount,
            type: tx.type,
            method: tx.method,
            reference: tx.reference,
            notes: tx.notes,
            // New payments start as 'Pending' — must be approved on Payment Approvals page
            // to count toward the booking's verified balance.
            status: tx.status || 'Pending',
            receipt_url: tx.receiptUrl,
            recorded_by: tx.recordedBy || 'System'
        });
        return res?.data;
    },

    getFinanceTransactions: async () => {
        const { data } = await fetchApi('/api/finance/booking-transactions');
        const rawList = data || [];
        
        // Defensive client-side deduplication by compound key (source + id)
        const seenKeys = new Set<string>();
        const uniqueList: any[] = [];
        for (const item of rawList) {
            const compoundKey = `${item.source || 'booking_payment'}-${item.id}`;
            if (!seenKeys.has(compoundKey)) {
                seenKeys.add(compoundKey);
                uniqueList.push(item);
            }
        }

        return uniqueList.map((t: any) => ({
            id: String(t.id),
            bookingId: t.bookingId,
            date: t.date,
            amount: Number(t.amount),
            type: t.type,
            method: t.method,
            reference: t.reference,
            notes: t.notes,
            status: t.status || 'Pending',
            receiptUrl: t.receipt_url,
            // Joined fields from the backend join
            customer: t.customer,
            email: t.email,
            phone: t.phone,
            packageId: t.packageId,
            bookingName: t.bookingName,
            recordedBy: t.recordedByName || t.recorded_by || 'System',
            source: t.source // 'booking_payment' | 'expense' | 'vendor_payout' | 'partner_payout'
        }));
    },

    // After verifying a finance transaction, also re-sync the booking's payment_status in DB
    updateFinanceTransactionStatus: async (id: string, status: 'Pending' | 'Verified' | 'Rejected') => {
        const res = await fetchApi('/api/finance/update-transaction-status', {
            method: 'POST',
            body: JSON.stringify({ id, status }),
        });
        if (!String(id).startsWith('EXP-') && !String(id).startsWith('VT-') && !String(id).startsWith('VP-') && !String(id).startsWith('PC-')) {
            window.dispatchEvent(new CustomEvent('booking-transactions-changed', { detail: { transactionId: id } }));
        }
        return res;
    },

    createAccountTransaction: async (accountId: string, tx: any) => {
        await crud.create('account_transactions', {
            account_id: accountId,
            date: tx.date,
            amount: tx.amount,
            type: tx.type,
            status: tx.status || 'Pending',
            description: tx.description,
            reference: tx.reference
        });
    },

    deleteBookingTransaction: async (id: string) => {
        await crud.remove('booking_transactions', id);
    },

    updateAccountTransactionStatus: async (txId: string, status: string) => {
        await crud.update('account_transactions', txId, { status });
    },

    // --- BOOKINGS ---
    getBookingsWithMeta: async (): Promise<{ bookings: Booking[]; unlinkedTransactions: any[] }> => {
        const res: any = await fetchApi(`/api/bookings-with-package`);
        const unlinked = Array.isArray(res?.unlinked_transactions) ? res.unlinked_transactions : [];
        (globalThis as any).__SHRAWELLO_UNLINKED_TXS__ = unlinked;
        const data = res?.data || [];
        return {
            bookings: data.map(mapBookingRow),
            unlinkedTransactions: unlinked,
        };
    },

    getBookings: async (limit: number = 100): Promise<Booking[]> => {
        const { bookings } = await api.getBookingsWithMeta();
        return bookings;
    },

    getUnlinkedTransactions: (): any[] => {
        return (globalThis as any).__SHRAWELLO_UNLINKED_TXS__ || [];
    },

    createSupplierBooking: async (sb: any) => {
        const res = await crud.create('supplier_bookings', {
            id: sb.id,
            booking_id: sb.bookingId,
            vendor_id: sb.vendorId,
            service_type: sb.serviceType,
            confirmation_number: sb.confirmationNumber || null,
            cost: sb.cost,
            paid_amount: sb.paidAmount,
            payment_status: sb.paymentStatus,
            booking_status: sb.bookingStatus,
            payment_due_date: sb.paymentDueDate ? sb.paymentDueDate : null,
            notes: sb.notes || null,
            payments: sb.payments ? (typeof sb.payments === 'string' ? sb.payments : JSON.stringify(sb.payments)) : JSON.stringify([]),
            // Transport-specific fields for Live Operations
            driver_name: sb.driverName || null,
            driver_phone: sb.driverPhone || null,
            vehicle_number: sb.vehicleNumber || null
        });
        return res?.data;
    },

    updateSupplierBooking: async (id: string, sb: any) => {
        const dbSb: any = {};
        if (sb.vendorId !== undefined) dbSb.vendor_id = sb.vendorId;
        if (sb.serviceType !== undefined) dbSb.service_type = sb.serviceType;
        if (sb.confirmationNumber !== undefined) dbSb.confirmation_number = sb.confirmationNumber || null;
        if (sb.cost !== undefined) dbSb.cost = sb.cost;
        if (sb.paidAmount !== undefined) dbSb.paid_amount = sb.paidAmount;
        if (sb.paymentStatus !== undefined) dbSb.payment_status = sb.paymentStatus;
        if (sb.bookingStatus !== undefined) dbSb.booking_status = sb.bookingStatus;
        if (sb.paymentDueDate !== undefined) dbSb.payment_due_date = sb.paymentDueDate ? sb.paymentDueDate : null;
        if (sb.notes !== undefined) dbSb.notes = sb.notes || null;
        if (sb.payments !== undefined) {
            dbSb.payments = Array.isArray(sb.payments) ? JSON.stringify(sb.payments) : (typeof sb.payments === 'string' ? sb.payments : JSON.stringify([]));
        }
        // Transport-specific fields (Live Operations) — must be mapped here for edits to persist
        if (sb.driverName !== undefined) dbSb.driver_name = sb.driverName || null;
        if (sb.driverPhone !== undefined) dbSb.driver_phone = sb.driverPhone || null;
        if (sb.vehicleNumber !== undefined) dbSb.vehicle_number = sb.vehicleNumber || null;
        await crud.update('supplier_bookings', id, dbSb);
    },

    deleteSupplierBooking: async (id: string) => {
        await crud.remove('supplier_bookings', id);
    },
    createBooking: async (booking: Partial<Booking>) => {
        const dbBooking = buildDbBookingPayload(booking);
        const { data } = await crud.create('bookings', dbBooking);
        return data;
    },

    updateBookingStatus: async (id: string, status: string) => {
        await crud.update('bookings', id, { status: status.toLowerCase() });
    },

    updateBooking: async (id: string, updates: Partial<Booking>) => {
        const dbUpdates: any = {};
        if (updates.customer !== undefined) dbUpdates.customer_name = updates.customer;
        if (updates.email !== undefined) dbUpdates.customer_email = updates.email;
        if (updates.phone !== undefined) dbUpdates.customer_phone = updates.phone;
        if (updates.date !== undefined) dbUpdates.booking_date = updates.date;
        if (updates.endDate !== undefined) dbUpdates.end_date = updates.endDate || null;
        if (updates.type !== undefined) dbUpdates.type = updates.type;
        if (updates.title !== undefined) dbUpdates.title = updates.title;
        if (updates.amount !== undefined) dbUpdates.total_price = updates.amount;
        if (updates.packageId !== undefined) {
            dbUpdates.package_id = updates.packageId || null;
        }
        if (updates.status !== undefined) {
            dbUpdates.status = updates.status.toLowerCase();
        }
        if (updates.details !== undefined) {
            dbUpdates.notes = updates.details;
        }
        if (updates.assignedTo !== undefined) {
            dbUpdates.assigned_to = updates.assignedTo || null;
        }
        if (updates.assignedStaffIds !== undefined) {
            dbUpdates.assigned_staff_ids = updates.assignedStaffIds;
        }
        if (updates.partnerId !== undefined) {
            dbUpdates.partner_id = updates.partnerId || null;
        }
        if (updates.leadId !== undefined) {
            dbUpdates.lead_id = updates.leadId || null;
        }
        if (updates.guests !== undefined || updates.paxAdult !== undefined || updates.paxChild !== undefined || updates.paxInfant !== undefined) {
            const parsedPax = parsePaxString(updates.guests);
            const a = updates.paxAdult !== undefined ? updates.paxAdult : parsedPax.adults;
            const c = updates.paxChild !== undefined ? updates.paxChild : parsedPax.children;
            const inf = updates.paxInfant !== undefined ? updates.paxInfant : parsedPax.infants;
            
            dbUpdates.pax_adult = a;
            dbUpdates.pax_child = c;
            dbUpdates.pax_infant = inf;
            dbUpdates.number_of_people = a;
            dbUpdates.pax_count = a + c;
        }
        if (updates.payment !== undefined) {
            const tempMap: any = { 'Paid': 'paid', 'Unpaid': 'pending', 'Deposit': 'deposit', 'Refunded': 'refunded' };
            dbUpdates.payment_status = tempMap[updates.payment] || 'pending';
        }
        if (updates.notes !== undefined) {
            dbUpdates.booking_notes = JSON.stringify(updates.notes);
        }
        if ((updates as any).liveStatus !== undefined) {
            dbUpdates.live_status = (updates as any).liveStatus;
        }
        if ((updates as any).whatsappGroupUrl !== undefined) {
            dbUpdates.whatsapp_group_url = (updates as any).whatsappGroupUrl || null;
        }
        // Keep duration_days synced whenever date + endDate are provided; never let stale durationDays override explicit dates
        if (updates.date && updates.endDate) {
            const span = inclusiveDaysBetween(updates.date, updates.endDate);
            if (span !== null) {
                dbUpdates.duration_days = span;
            } else if (updates.durationDays !== undefined) {
                dbUpdates.duration_days = updates.durationDays || null;
            }
        } else if (updates.durationDays !== undefined) {
            dbUpdates.duration_days = updates.durationDays || null;
        }
        
        // Serialize new carry-forward fields if present in updates
        if (updates.whatsapp !== undefined) dbUpdates.whatsapp = updates.whatsapp || null;
        if (updates.isWhatsappSame !== undefined) dbUpdates.is_whatsapp_same = updates.isWhatsappSame ? 1 : 0;
        if (updates.altPhone !== undefined) dbUpdates.alt_phone = updates.altPhone || null;
        if (updates.serviceType !== undefined) dbUpdates.service_type = updates.serviceType || null;
        if (updates.residentialAddress !== undefined) dbUpdates.residential_address = updates.residentialAddress || null;
        if (updates.officeAddress !== undefined) dbUpdates.office_address = updates.officeAddress || null;
        if (updates.appliedCouponCode !== undefined) dbUpdates.applied_coupon_code = updates.appliedCouponCode || null;
        if (updates.couponDiscountAmount !== undefined) dbUpdates.coupon_discount_amount = updates.couponDiscountAmount || 0.00;
        if (updates.originalPrice !== undefined) dbUpdates.original_price = updates.originalPrice || null;
        if (updates.checklist !== undefined) dbUpdates.tour_checklist = updates.checklist ? JSON.stringify(updates.checklist) : null;
        
        await crud.update('bookings', id, dbUpdates);
    },

    deleteBooking: async (id: string) => {
        console.log('[API] deleteBooking called for id:', id);
        const token = localStorage.getItem('shravya_jwt');
        const res = await fetch(`/api/bookings/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
            },
        });
        if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            const msg = errBody.error || errBody.message || `Delete failed: ${res.status}`;
            console.error('[API] deleteBooking FAILED:', msg, errBody);
            throw new Error(msg);
        }
        const data = await res.json();
        console.log('[API] deleteBooking success:', data);
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('leads-bookings-synced'));
        return data;
    },

    // --- LEADS ---
    getLeads: async (limit: number = 100): Promise<Lead[]> => {
        const { data } = await fetchApi('/api/leads-with-logs');
        return (data || []).map((row: any) => ({
            id: row.id,
            leadNumber: row.lead_number || undefined,
            name: row.name,
            email: row.email,
            phone: row.phone,
            location: row.location || '',
            destination: row.destination,
            startDate: normalizeCalendarDateYMD(row.start_date) || undefined,
            endDate: normalizeCalendarDateYMD(row.end_date) || undefined,
            travelers: row.travelers || 'Unknown',
            budget: row.budget || 'Unknown',
            type: row.type || 'Tour',
            status: row.status as any,
            priority: row.priority || 'Medium',
            potentialValue: Number(row.potential_value) || 0,
            addedOn: row.created_at,
            source: row.source || 'Website',
            preferences: row.preferences,
            logs: (row.lead_logs || []).sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()).map((l: any) => ({
                id: l.id,
                type: l.type,
                content: l.content,
                timestamp: l.timestamp,
                sender: l.sender
            })),
            avatarColor: row.avatar_color,
            assignedTo: row.assigned_to ? Number(row.assigned_to) : undefined,
            assignedStaffIds: parseStaffListSafe(row.assigned_staff_ids, row.assigned_to),
            whatsapp: row.whatsapp,
            isWhatsappSame: row.is_whatsapp_same,
            aiScore: row.ai_score,
            aiSummary: row.ai_summary,
            serviceType: row.service_type,
            paxAdult: row.pax_adult,
            paxChild: row.pax_child,
            paxInfant: row.pax_infant,
            residentialAddress: row.residential_address,
            officeAddress: row.office_address,
            packageId: row.package_id || undefined,        // Source package that generated this lead
            partnerId: row.partner_id || undefined,
            partnerName: row.partner_name || undefined,
            partnerCompanyName: row.partner_company_name || undefined,

            // Carry-Forward Field
            altPhone: row.alt_phone || undefined,

            // Returning Customer Auto-Link Fields (Rank 1 + Rank 4)
            customerId: row.customer_id || undefined,
            isReturningCustomer: !!row.is_returning_customer,
            // UI-only: populated from leads-with-logs JOIN with customers table (Rank 2)
            matchedCustomerName: row.matched_customer_name || undefined,
            matchedCustomerType: row.matched_customer_type || undefined,
            matchedCustomerBookingsCount: row.matched_customer_bookings_count != null
                ? Number(row.matched_customer_bookings_count)
                : undefined,

            // Conversion lock: the booking ID this lead was converted into (null when booking is deleted)
            convertedBookingId: row.converted_booking_id || undefined,
        }));
    },

    createLead: async (lead: Partial<Lead>) => {
        const token = localStorage.getItem('shravya_jwt') || localStorage.getItem('shrawello_partner_jwt');
        const partnerRef = lead.partnerId || sessionStorage.getItem('shravya_partner_ref') || localStorage.getItem('shravya_ref_partner') || null;
        const payload = {
            id: lead.id,
            name: lead.name,
            email: lead.email,
            phone: lead.phone,
            location: lead.location,
            destination: lead.destination,
            start_date: lead.startDate || null,
            end_date: lead.endDate || null,
            travelers: lead.travelers,
            budget: lead.budget,
            type: lead.type || 'Tour',
            status: lead.status || 'New',
            priority: lead.priority || 'Medium',
            potential_value: lead.potentialValue || 0,
            source: lead.source || 'Website',
            preferences: lead.preferences || lead.notes || null,
            avatar_color: lead.avatarColor,
            assigned_to: lead.assignedTo || null,
            assigned_staff_ids: lead.assignedStaffIds || (lead.assignedTo ? [lead.assignedTo] : []),
            whatsapp: lead.whatsapp,
            is_whatsapp_same: lead.isWhatsappSame,
            service_type: lead.serviceType,
            pax_adult: (lead.paxAdult !== undefined ? lead.paxAdult : parsePaxString(lead.travelers).adults),
            pax_child: (lead.paxChild !== undefined ? lead.paxChild : parsePaxString(lead.travelers).children),
            pax_infant: (lead.paxInfant !== undefined ? lead.paxInfant : parsePaxString(lead.travelers).infants),
            residential_address: lead.residentialAddress,
            office_address: lead.officeAddress,
            package_id: lead.packageId || null,          // Link back to source package
            partner_id: partnerRef,
            alt_phone: lead.altPhone || null,
            // Explicit customer link — set when creating a new enquiry from a customer profile
            customer_id: lead.customerId || null,
            is_returning_customer: lead.customerId ? 1 : (lead.isReturningCustomer ? 1 : 0),
        };
        
        if (!token) {
            return await fetchApi('/api/public/leads', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
        } else {
            // Note: Do NOT pass `id` — backend auto-generates UUID + lead_number
            delete payload.id;
            return await crud.create('leads', payload);
        }
    },

    updateLead: async (id: string, updates: Partial<Lead>) => {
        const dbUpdates: any = {};
        if (updates.name !== undefined) dbUpdates.name = updates.name;
        if (updates.email !== undefined) dbUpdates.email = updates.email;
        if (updates.phone !== undefined) dbUpdates.phone = updates.phone;
        if (updates.location !== undefined) dbUpdates.location = updates.location;
        if (updates.destination !== undefined) dbUpdates.destination = updates.destination;
        if (updates.startDate !== undefined) dbUpdates.start_date = updates.startDate || null;
        if (updates.endDate !== undefined) dbUpdates.end_date = updates.endDate || null;
        if (updates.travelers !== undefined || updates.paxAdult !== undefined || updates.paxChild !== undefined || updates.paxInfant !== undefined) {
            const parsedPax = parsePaxString(updates.travelers);
            const a = updates.paxAdult !== undefined ? updates.paxAdult : parsedPax.adults;
            const c = updates.paxChild !== undefined ? updates.paxChild : parsedPax.children;
            const inf = updates.paxInfant !== undefined ? updates.paxInfant : parsedPax.infants;
            dbUpdates.travelers = updates.travelers || formatPaxString(a, c, inf);
            dbUpdates.pax_adult = a;
            dbUpdates.pax_child = c;
            dbUpdates.pax_infant = inf;
        }
        if (updates.budget !== undefined) dbUpdates.budget = updates.budget;
        if (updates.type !== undefined) dbUpdates.type = updates.type;
        if (updates.status !== undefined) dbUpdates.status = updates.status;
        if (updates.priority !== undefined) dbUpdates.priority = updates.priority;
        if (updates.potentialValue !== undefined) dbUpdates.potential_value = updates.potentialValue;
        if (updates.source !== undefined) dbUpdates.source = updates.source;
        if (updates.preferences !== undefined || (updates as any).notes !== undefined) dbUpdates.preferences = updates.preferences !== undefined ? updates.preferences : (updates as any).notes;
        if (updates.assignedTo !== undefined) dbUpdates.assigned_to = updates.assignedTo;
        if (updates.assignedStaffIds !== undefined) dbUpdates.assigned_staff_ids = updates.assignedStaffIds;
        if (updates.whatsapp !== undefined) dbUpdates.whatsapp = updates.whatsapp;
        if (updates.isWhatsappSame !== undefined) dbUpdates.is_whatsapp_same = updates.isWhatsappSame;
        if (updates.serviceType !== undefined) dbUpdates.service_type = updates.serviceType;
        if (updates.residentialAddress !== undefined) dbUpdates.residential_address = updates.residentialAddress;
        if (updates.officeAddress !== undefined) dbUpdates.office_address = updates.officeAddress;
        if (updates.altPhone !== undefined) dbUpdates.alt_phone = updates.altPhone || null;
        // Conversion lock: write the booking back-reference (or clear it on unlock)
        if (updates.convertedBookingId !== undefined)
            dbUpdates.converted_booking_id = updates.convertedBookingId || null;
        await crud.update('leads', id, dbUpdates);
    },

    deleteLead: async (id: string) => {
        await crud.remove('leads', id);
    },

    getLeadLogs: async (leadId: string) => {
        const { data } = await crud.getAll('lead_logs', { order: 'timestamp', asc: false, filters: { lead_id: leadId } });
        return (data || []).map((row: any) => ({
            id: row.id,
            type: row.type,
            content: row.content,
            timestamp: row.timestamp,
            sender: row.sender
        }));
    },

    createLeadLog: async (leadId: string, log: any) => {
        await crud.create('lead_logs', {
            lead_id: leadId,
            type: log.type,
            content: log.content,
            sender: log.sender || 'System',
            timestamp: log.timestamp || new Date().toISOString()
        });
    },

    sendStaffLeadMessage: async (leadId: string, content: string, type: string = 'Chat') => {
        return fetchApi(`/api/leads/${encodeURIComponent(leadId)}/logs`, {
            method: 'POST',
            body: JSON.stringify({ content, type })
        });
    },

    updateLeadLog: async (logId: string, content: string) => {
        await crud.update('lead_logs', logId, { content });
    },

    deleteLeadLog: async (logId: string) => {
        await crud.remove('lead_logs', logId);
    },

    lookupCustomerForLead: async (params: {
        q?: string;
        phone?: string;
        altPhone?: string;
        whatsapp?: string;
        email?: string;
        name?: string;
    }): Promise<LeadCustomerLookupResponse> => {
        const search = new URLSearchParams();
        if (params.q !== undefined) search.set('q', params.q);
        if (params.phone) search.set('phone', params.phone);
        if (params.altPhone) search.set('altPhone', params.altPhone);
        if (params.whatsapp) search.set('whatsapp', params.whatsapp);
        if (params.email) search.set('email', params.email);
        if (params.name) search.set('name', params.name);
        return await fetchApi(`/api/leads/customer-lookup?${search.toString()}`);
    },

    // --- INVENTORY ---
    getInventory: async (): Promise<Record<string, DailySlot>> => {
        try {
            const res = await fetchApi('/api/inventory');
            return res.data || {};
        } catch (e) {
            console.warn('Failed to fetch inventory from server:', e);
            return {};
        }
    },

    updateInventory: async (dateStr: string, assetId: string, assetType: string, updates: any): Promise<any> => {
        return fetchApi('/api/inventory/upsert', {
            method: 'POST',
            body: JSON.stringify({
                date: dateStr,
                assetId: assetId || 'all',
                assetType: assetType || 'Tour',
                isBlocked: updates.isBlocked || updates.is_blocked || false,
                price: updates.price || 0,
                capacity: updates.capacity || 0,
                booked: updates.booked || 0,
                notes: updates.notes || null
            })
        });
    },

    // --- VENDORS ---
    getVendors: async () => {
        const { data } = await fetchApi('/api/vendors-with-stats');
        // Add robust fallback for JSON parsing with strict array enforcement
        const parseJsonField = (field: any, defaultValue: any) => {
            let res = field;
            if (typeof field === 'string') {
                const trimmed = field.trim();
                if (!trimmed || trimmed === 'null' || trimmed === 'undefined') {
                    res = defaultValue;
                } else {
                    try {
                        res = JSON.parse(trimmed);
                    } catch {
                        res = Array.isArray(defaultValue) ? (trimmed ? [trimmed] : []) : defaultValue;
                    }
                }
            }
            if (Array.isArray(defaultValue)) {
                if (!Array.isArray(res)) {
                    if (res && typeof res === 'object') {
                        res = [res];
                    } else if (typeof res === 'string' && res.trim()) {
                        res = [res];
                    } else {
                        res = defaultValue;
                    }
                }
            }
            return res || defaultValue;
        };

        return (data || []).map((v: any) => {
            const rawNotes = parseJsonField(v.notes, []);
            const normalizedNotes = (Array.isArray(rawNotes) ? rawNotes : []).map((n: any, idx: number) => {
                if (typeof n === 'string') {
                    return {
                        id: `n-${idx}`,
                        text: n,
                        date: v.created_at ? (typeof v.created_at === 'string' ? v.created_at.split('T')[0] : new Date(v.created_at).toISOString().split('T')[0]) : new Date().toISOString().split('T')[0],
                        author: 'System'
                    };
                }
                if (n && typeof n === 'object') {
                    return {
                        id: n.id || `n-${idx}`,
                        text: n.text || n.note || n.content || '',
                        date: n.date || n.createdAt || new Date().toISOString().split('T')[0],
                        author: n.author || n.createdBy || 'System'
                    };
                }
                return { id: `n-${idx}`, text: String(n || ''), date: new Date().toISOString().split('T')[0], author: 'System' };
            }).filter((n: any) => Boolean(n.text));

            return {
                id: v.id,
                name: v.name,
                category: v.category,
                subCategory: v.sub_category,
                location: v.location,
                contactName: v.contact_name,
                contactPhone: v.contact_phone,
                contactEmail: v.contact_email,
                rating: Number(v.rating) || 0,
                balanceDue: Number(v.balance_due) || 0,
                status: 'Active',
                contractStatus: v.contract_status || 'Active',
                contractExpiryDate: v.contract_expiry_date
                    ? (typeof v.contract_expiry_date === 'string'
                        ? v.contract_expiry_date.split('T')[0]  // ISO → date only
                        : new Date(v.contract_expiry_date).toISOString().split('T')[0])
                    : undefined,
                createdAt: v.created_at,
                logo: v.logo,
                totalSales: v.total_sales ? Number(v.total_sales) : 0,
                totalCommission: v.total_commission ? Number(v.total_commission) : 0,
                // Backend-computed performance metrics (null = no data yet)
                timeliness: v.timeliness_score !== null && v.timeliness_score !== undefined ? Number(v.timeliness_score) : null,
                value: v.value_score !== null && v.value_score !== undefined ? Number(v.value_score) : null,
                expiringSoon: Boolean(v.expiring_soon),
                linkedBookingIds: Array.isArray(v.linked_booking_ids) ? v.linked_booking_ids : [],
                bankDetails: parseJsonField(v.bank_details, {}),
                notes: normalizedNotes,
                // Use ledger_entries built from real supplier_bookings data (backend join)
                // Fall back to the JSON blob only if no supplier bookings exist
                transactions: (Array.isArray(v.ledger_entries) && v.ledger_entries.length > 0
                    ? v.ledger_entries
                    : parseJsonField(v.transactions, [])
                ).map((le: any) => ({
                    id: le.id || `tx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
                    date: le.date ? (typeof le.date === 'string' ? le.date.split('T')[0] : new Date(le.date).toISOString().split('T')[0]) : new Date().toISOString().split('T')[0],
                    description: le.description || 'Transaction',
                    amount: Number(le.amount) || 0,
                    type: le.type || 'Debit',
                    reference: le.reference || '',
                    bookingTitle: le.bookingTitle || '',
                    status: le.status || 'Verified'
                })),
                services: parseJsonField(v.services, []),
                documents: parseJsonField(v.documents, [])
            };
        });
    },

    createVendor: async (vendor: any) => {
        const payload = {
            id: vendor.id,
            name: vendor.name,
            category: vendor.category,
            sub_category: vendor.subCategory,
            location: vendor.location,
            contact_name: vendor.contactName,
            contact_phone: vendor.contactPhone,
            contact_email: vendor.contactEmail,
            rating: vendor.rating,
            contract_status: vendor.contractStatus,
            contract_expiry_date: vendor.contractExpiryDate || null,  // ← BUG FIX: was missing
            logo: vendor.logo,
            total_sales: vendor.totalSales || 0,
            total_commission: vendor.totalCommission || 0,
            balance_due: vendor.balanceDue || 0,
            bank_details: vendor.bankDetails ? JSON.stringify(vendor.bankDetails) : null,
            notes: vendor.notes ? JSON.stringify(vendor.notes) : '[]',
            transactions: vendor.transactions ? JSON.stringify(vendor.transactions) : '[]',
            services: vendor.services ? JSON.stringify(vendor.services) : '[]',
            documents: vendor.documents ? JSON.stringify(vendor.documents) : '[]'
        };
        const { data } = await crud.create('vendors', payload);
        return data;
    },

    updateVendor: async (id: string, updates: any) => {
        const dbUpdates: any = {};
        if (updates.name !== undefined) dbUpdates.name = updates.name;
        if (updates.category !== undefined) dbUpdates.category = updates.category;
        if (updates.subCategory !== undefined) dbUpdates.sub_category = updates.subCategory;
        if (updates.location !== undefined) dbUpdates.location = updates.location;
        if (updates.contactName !== undefined) dbUpdates.contact_name = updates.contactName;
        if (updates.contactPhone !== undefined) dbUpdates.contact_phone = updates.contactPhone;
        if (updates.contactEmail !== undefined) dbUpdates.contact_email = updates.contactEmail;
        if (updates.rating !== undefined) dbUpdates.rating = updates.rating;
        if (updates.balanceDue !== undefined) dbUpdates.balance_due = updates.balanceDue;
        if (updates.contractStatus !== undefined) dbUpdates.contract_status = updates.contractStatus;
        if (updates.contractExpiryDate !== undefined) dbUpdates.contract_expiry_date = updates.contractExpiryDate || null;
        if (updates.logo !== undefined) dbUpdates.logo = updates.logo;
        if (updates.totalSales !== undefined) dbUpdates.total_sales = updates.totalSales;
        if (updates.totalCommission !== undefined) dbUpdates.total_commission = updates.totalCommission;
        if (updates.bankDetails !== undefined) dbUpdates.bank_details = JSON.stringify(updates.bankDetails);
        if (updates.notes !== undefined) dbUpdates.notes = JSON.stringify(updates.notes);
        if (updates.transactions !== undefined) dbUpdates.transactions = JSON.stringify(updates.transactions);
        if (updates.services !== undefined) dbUpdates.services = Array.isArray(updates.services) ? JSON.stringify(updates.services) : updates.services;
        if (updates.documents !== undefined) dbUpdates.documents = Array.isArray(updates.documents) ? JSON.stringify(updates.documents) : updates.documents;
        
        await crud.update('vendors', id, dbUpdates);
    },

    deleteVendor: async (id: string) => {
        await crud.remove('vendors', id);
    },

    // --- ACCOUNTS ---
    getAccounts: async () => {
        const { data } = await fetchApi('/api/accounts-with-transactions');
        return (data || []).map((a: any) => ({
            id: a.id,
            name: a.name,
            companyName: a.company_name,
            type: a.type,
            email: a.email,
            phone: a.phone,
            currentBalance: a.current_balance,
            status: a.status,
            transactions: (a.account_transactions || [])
                .sort((x: any, y: any) => new Date(y.created_at).getTime() - new Date(x.created_at).getTime())
                .map((t: any) => ({
                    id: t.id,
                    date: t.date,
                    amount: Number(t.amount),
                    type: t.type,
                    status: t.status || 'Pending',
                    description: t.description,
                    reference: t.reference
                }))
        }));
    },

    updateAccount: async (id: string, updates: any) => {
        const dbUpdates: any = {};
        if (updates.status !== undefined) dbUpdates.status = updates.status;
        if (updates.currentBalance !== undefined) dbUpdates.current_balance = updates.currentBalance;
        await crud.update('accounts', id, dbUpdates);
    },

    createAccount: async (acc: any) => {
        const { data } = await crud.create('accounts', {
            id: acc.id,
            name: acc.name,
            company_name: acc.companyName,
            type: acc.type,
            email: acc.email,
            phone: acc.phone
        });
        return data;
    },

    // --- STAFF ---
    getStaff: async (): Promise<StaffMember[]> => {
        const { data } = await crud.getAll('staff_members', { order: 'created_at', asc: false });
        return (data || []).map(mapStaffRow);
    },

    getStaffDirectory: async (includeArchived = false): Promise<StaffMember[]> => {
        const { data } = await fetchApi(`/api/staff/directory${includeArchived ? '?includeArchived=true' : ''}`);
        return (data || []).map((s: any) => ({
            id: Number(s.id),
            name: s.name || 'Unknown Staff',
            email: '',
            role: s.role || 'Agent',
            userType: (s.user_type || 'Staff') as 'Staff' | 'Admin',
            department: s.department || 'General',
            status: (s.status != null ? s.status : 'Active') as 'Active' | 'Inactive',
            initials: s.initials || computeInitials(s.name),
            color: s.color || 'slate',
            lastActive: 'Never',
        }));
    },

    getStaffByEmail: async (email: string): Promise<StaffMember | null> => {
        const { data } = await crud.getAll('staff_members', { filters: { email } });
        if (!data || data.length === 0) return null;
        return mapStaffRow(data[0]);
    },

    // Get the currently logged-in staff member's own profile (no permission needed)
    getStaffMe: async (): Promise<StaffMember | null> => {
        try {
            const { data: s } = await fetchApi('/api/staff/me');
            if (!s) return null;
            return mapStaffRow(s);
        } catch {
            return null;
        }
    },

    createStaff: async (staff: Partial<StaffMember>, password?: string) => {
        const trimmedEmail = staff.email?.trim();
        const safePerms = parsePermissionsSafe(staff.permissions);

        // Use atomic endpoint when password is provided (new staff creation with login)
        if (password) {
            const payload = {
                email: trimmedEmail,
                password,
                name: staff.name,
                role: staff.role,
                user_type: staff.userType,
                department: staff.department,
                status: staff.status,
                initials: staff.initials,
                color: staff.color,
                permissions: safePerms,
                query_scope: staff.queryScope,
                whatsapp_scope: staff.whatsappScope,
                phone: (staff as any).phone,
                employee_code: staff.employeeCode || (staff as any).employee_code,
                designation_id: staff.designationId || (staff as any).designation_id,
                grade_level: staff.gradeLevel || (staff as any).grade_level,
                reporting_to_id: staff.reportingToId !== undefined ? staff.reportingToId : (staff as any).reporting_to_id,
                branch_id: staff.branchId || (staff as any).branch_id,
                employment_status: staff.employmentStatus || (staff as any).employment_status
            };
            const { data } = await fetchApi('/api/staff/create', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
            return {
                id: data.id,
                name: data.name,
                email: data.email,
                role: data.role,
                userType: data.user_type,
                department: data.department,
                status: data.status,
                initials: data.initials,
                color: data.color,
                permissions: parsePermissionsSafe(data.permissions),
                queryScope: data.query_scope,
                whatsappScope: data.whatsapp_scope,
                lastActive: data.last_active,
                employeeCode: data.employee_code || undefined,
                employee_code: data.employee_code || undefined,
                designationId: data.designation_id || undefined,
                gradeLevel: data.grade_level || undefined,
                reportingToId: data.reporting_to_id !== null && data.reporting_to_id !== undefined ? Number(data.reporting_to_id) : undefined,
                branchId: data.branch_id || undefined,
                employmentStatus: data.employment_status || 'Active'
            };
        }

        // No password: just create staff record (auto-create scenario)
        const staffPayload = {
            name: staff.name,
            email: trimmedEmail,
            role: staff.role,
            user_type: staff.userType,
            department: staff.department,
            status: staff.status,
            initials: staff.initials,
            color: staff.color,
            permissions: safePerms,
            query_scope: staff.queryScope,
            whatsapp_scope: staff.whatsappScope,
            employee_code: staff.employeeCode || (staff as any).employee_code,
            designation_id: staff.designationId || (staff as any).designation_id,
            grade_level: staff.gradeLevel || (staff as any).grade_level,
            reporting_to_id: staff.reportingToId !== undefined ? staff.reportingToId : (staff as any).reporting_to_id,
            branch_id: staff.branchId || (staff as any).branch_id,
            employment_status: staff.employmentStatus || (staff as any).employment_status
        };

        const { data } = await crud.create('staff_members', staffPayload);

        return {
            id: data.id,
            name: data.name,
            email: data.email,
            role: data.role,
            userType: data.user_type,
            department: data.department,
            status: data.status,
            initials: data.initials,
            color: data.color,
            permissions: parsePermissionsSafe(data.permissions),
            queryScope: data.query_scope,
            whatsappScope: data.whatsapp_scope,
            lastActive: data.last_active,
            employeeCode: data.employee_code || undefined,
            employee_code: data.employee_code || undefined,
            designationId: data.designation_id || undefined,
            gradeLevel: data.grade_level || undefined,
            reportingToId: data.reporting_to_id !== null && data.reporting_to_id !== undefined ? Number(data.reporting_to_id) : undefined,
            branchId: data.branch_id || undefined,
            employmentStatus: data.employment_status || 'Active'
        };
    },


    syncStaffAuth: async () => {
        return fetchApi('/api/admin/sync-staff-auth', { method: 'POST' });
    },

    updateStaff: async (id: number, updates: Partial<StaffMember>) => {
        const dbUpdates: any = {};
        if (updates.name !== undefined) dbUpdates.name = updates.name;
        if (updates.role !== undefined) dbUpdates.role = updates.role;
        if (updates.userType !== undefined) dbUpdates.user_type = updates.userType;
        if (updates.department !== undefined) dbUpdates.department = updates.department;
        if (updates.status !== undefined) dbUpdates.status = updates.status;
        if (updates.initials !== undefined) dbUpdates.initials = updates.initials;
        if (updates.color !== undefined) dbUpdates.color = updates.color;
        if (updates.queryScope !== undefined) dbUpdates.query_scope = updates.queryScope;
        if (updates.whatsappScope !== undefined) dbUpdates.whatsapp_scope = updates.whatsappScope;
        if ((updates as any).phone !== undefined) dbUpdates.phone = (updates as any).phone;
        if (updates.permissions !== undefined) dbUpdates.permissions = parsePermissionsSafe(updates.permissions);
        if (updates.employeeCode !== undefined || (updates as any).employee_code !== undefined) dbUpdates.employee_code = updates.employeeCode || (updates as any).employee_code;
        if (updates.designationId !== undefined || (updates as any).designation_id !== undefined) dbUpdates.designation_id = updates.designationId || (updates as any).designation_id;
        if (updates.gradeLevel !== undefined || (updates as any).grade_level !== undefined) dbUpdates.grade_level = updates.gradeLevel || (updates as any).grade_level;
        if (updates.reportingToId !== undefined || (updates as any).reporting_to_id !== undefined) dbUpdates.reporting_to_id = updates.reportingToId !== undefined ? updates.reportingToId : (updates as any).reporting_to_id;
        if (updates.branchId !== undefined || (updates as any).branch_id !== undefined) dbUpdates.branch_id = updates.branchId || (updates as any).branch_id;
        if (updates.employmentStatus !== undefined || (updates as any).employment_status !== undefined) dbUpdates.employment_status = updates.employmentStatus || (updates as any).employment_status;
        await crud.update('staff_members', id, dbUpdates);
    },

    deleteStaff: async (id: number) => {
        // Fix #3: Uses dedicated endpoint that also removes the auth user from `users` table
        await fetchApi(`/api/staff/${id}`, { method: 'DELETE' });
    },

    resetStaffPassword: async (id: number, newPassword: string) => {
        // Fix #1: Resets password in the `users` auth table
        return fetchApi(`/api/staff/${id}/reset-password`, {
            method: 'POST',
            body: JSON.stringify({ newPassword })
        });
    },

    // Heartbeat: updates last_active for the current user on app startup
    heartbeat: async (): Promise<{ staff: any } | null> => {
        try {
            const result = await fetchApi('/api/auth/me');
            return result || null;
        } catch {
            return null;
        }
    },

    // --- DAILY DELIVERABLES (Live Operations) ---
    // Pass bookingId to filter at DB level (uses the booking_id,day_number index).
    // Omit bookingId only when you need all rows (e.g. bulk export) — avoid in normal flows.
    getDailyDeliverables: async (bookingId?: string): Promise<BookingDailyDeliverable[]> => {
        const opts = bookingId
            ? { filters: { booking_id: bookingId }, order: 'day_number', asc: true }
            : { order: 'day_number', asc: true };
        const { data } = await crud.getAll('booking_daily_deliverables', opts);
        return (data || []).map((row: any) => ({
            id: row.id,
            bookingId: row.booking_id,
            dayNumber: Number(row.day_number),
            itemName: row.item_name,
            itemType: row.item_type,
            scheduledTime: row.scheduled_time || undefined,
            status: row.status,
            notes: row.notes || undefined,
            createdAt: row.created_at,
            updatedAt: row.updated_at
        }));
    },

    createDailyDeliverable: async (log: BookingDailyDeliverable): Promise<BookingDailyDeliverable> => {
        const dbLog = {
            id: log.id,
            booking_id: log.bookingId,
            day_number: log.dayNumber,
            item_name: log.itemName,
            item_type: log.itemType,
            scheduled_time: log.scheduledTime || null,
            status: log.status,
            notes: log.notes || null
        };
        const { data } = await crud.create('booking_daily_deliverables', dbLog);
        return {
            id: data.id,
            bookingId: data.booking_id,
            dayNumber: Number(data.day_number),
            itemName: data.item_name,
            itemType: data.item_type,
            scheduledTime: data.scheduled_time || undefined,
            status: data.status,
            notes: data.notes || undefined
        };
    },

    updateDailyDeliverable: async (id: string, updates: Partial<BookingDailyDeliverable>): Promise<void> => {
        const dbUpdates: any = {};
        if (updates.bookingId !== undefined) dbUpdates.booking_id = updates.bookingId;
        if (updates.dayNumber !== undefined) dbUpdates.day_number = updates.dayNumber;
        if (updates.itemName !== undefined) dbUpdates.item_name = updates.itemName;
        if (updates.itemType !== undefined) dbUpdates.item_type = updates.itemType;
        if (updates.scheduledTime !== undefined) dbUpdates.scheduled_time = updates.scheduledTime || null;
        if (updates.status !== undefined) dbUpdates.status = updates.status;
        if (updates.notes !== undefined) dbUpdates.notes = updates.notes || null;

        await crud.update('booking_daily_deliverables', id, dbUpdates);
    },

    deleteDailyDeliverable: async (id: string): Promise<void> => {
        await crud.remove('booking_daily_deliverables', id);
    },

    // --- ATTENDANCE LOGS (Live Operations) ---
    // Fetches all attendance logs for a given date (YYYY-MM-DD)
    getAttendanceLogs: async (date: string): Promise<AttendanceLog[]> => {
        const { data } = await crud.getAll('attendance_logs', { filters: { date } });
        return (data || []).map((row: any) => ({
            id: row.id,
            staffId: Number(row.staff_id),
            date: row.date,
            status: row.status as any,
            checkInTime: row.check_in_time || undefined,
            checkOutTime: row.check_out_time || undefined,
            location: row.location || undefined,
            notes: row.notes || undefined
        }));
    },

    // Creates a new attendance log entry for a staff member for today
    createAttendanceLog: async (log: Omit<AttendanceLog, 'id'>): Promise<AttendanceLog> => {
        const crypto = { randomUUID: () => `ATL-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };
        const id = crypto.randomUUID();
        const { data } = await crud.create('attendance_logs', {
            id,
            staff_id: log.staffId,
            date: log.date,
            status: log.status,
            check_in_time: log.checkInTime || null,
            check_out_time: log.checkOutTime || null,
            location: log.location || null,
            notes: log.notes || null
        });
        return { ...log, id: data?.id || id };
    },

    // Updates an existing attendance log (e.g. to set check_out_time or change status)
    updateAttendanceLog: async (id: string, updates: Partial<AttendanceLog>): Promise<void> => {
        const dbUpdates: any = {};
        if (updates.status !== undefined) dbUpdates.status = updates.status;
        if (updates.checkInTime !== undefined) dbUpdates.check_in_time = updates.checkInTime || null;
        if (updates.checkOutTime !== undefined) dbUpdates.check_out_time = updates.checkOutTime || null;
        if (updates.location !== undefined) dbUpdates.location = updates.location || null;
        if (updates.notes !== undefined) dbUpdates.notes = updates.notes || null;
        await crud.update('attendance_logs', id, dbUpdates);
    },

    // Upserts today's attendance log for a staff member using MySQL's ON DUPLICATE KEY UPDATE
    upsertAttendanceLog: async (log: AttendanceLog): Promise<void> => {
        await crud.upsert('attendance_logs', {
            id: log.id,
            staff_id: log.staffId,
            date: log.date,
            status: log.status,
            check_in_time: log.checkInTime || null,
            check_out_time: log.checkOutTime || null,
            location: log.location || null,
            notes: log.notes || null
        });
    },

    // --- CUSTOMERS ---
    mapCustomer: (c: any, fallback: Partial<Customer> = {}): Customer => ({
        id: String(c.id || fallback.id || ''),
        name: c.name || fallback.name || '',
        email: c.email || fallback.email || '',
        phone: c.phone || fallback.phone || '',
        location: c.location || fallback.location || '',
        type: c.type || fallback.type || 'New',
        status: c.status || fallback.status || 'Active',
        totalSpent: Number(c.computed_total_spent ?? c.total_spent ?? fallback.totalSpent ?? 0),
        bookingsCount: Number(c.computed_bookings_count ?? c.bookings_count ?? fallback.bookingsCount ?? 0),
        joinedDate: c.created_at || fallback.joinedDate || new Date().toISOString(),
        lastActive: c.computed_last_active || fallback.lastActive || undefined,
        notes: parseJsonFieldSafe(c.notes, fallback.notes || []),
        tags: parseJsonFieldSafe(c.tags, fallback.tags || []),
        preferences: parseJsonFieldSafe(c.preferences, fallback.preferences || {}),
        prefix: c.prefix ?? fallback.prefix ?? '',
        dob: c.dob ?? fallback.dob ?? '',
        anniversaryDate: c.anniversary_date ?? c.anniversaryDate ?? fallback.anniversaryDate ?? '',
        vacationMonth: c.vacation_month ?? c.vacationMonth ?? fallback.vacationMonth ?? '',
        altPhone: c.alt_phone ?? fallback.altPhone ?? '',
        whatsapp: c.whatsapp ?? fallback.whatsapp ?? '',
        isWhatsappSame: c.is_whatsapp_same === 1 || c.is_whatsapp_same === true || !!fallback.isWhatsappSame,
        address: c.address ?? fallback.address ?? '',
        officeAddress: c.office_address ?? fallback.officeAddress ?? '',
        billingAddress: c.billing_address ?? fallback.billingAddress ?? '',
        gstin: c.gstin ?? fallback.gstin ?? ''
    }),

    getCustomers: async (): Promise<Customer[]> => {
        // Use the dedicated endpoint that computes booking stats server-side
        // (count, spent, lastActive) via customer_id → email → phone matching.
        // This is authoritative and not subject to RBAC scoping.
        const { data } = await fetchApi('/api/customers-with-stats');
        return (data || []).map((c: any) => api.mapCustomer(c));
    },

    // Look up a single customer by email (primary) or phone (fallback) — used for booking auto-sync
    findCustomerByContact: async (email?: string, phone?: string): Promise<Customer | null> => {
        if (email && email.trim()) {
            const { data } = await crud.getAll('customers', { filters: { email: email.trim().toLowerCase() } });
            if (data && data.length > 0) return api.mapCustomer(data[0]);
        }
        if (phone && phone.trim()) {
            const norm = normalisePhone(phone);
            const { data } = await crud.getAll('customers');
            if (data && data.length > 0) {
                const match = data.find((c: any) => {
                    const cNorm = normalisePhone(c.phone);
                    return cNorm === norm || (norm.length >= 10 && cNorm.length >= 10 && cNorm.slice(-10) === norm.slice(-10));
                });
                if (match) return api.mapCustomer(match);
            }
        }
        return null;
    },

    createCustomer: async (customer: Partial<Customer>): Promise<Customer> => {
        const payload: any = {
            id: customer.id,
            name: customer.name ? customer.name.trim() : '',
            email: customer.email ? customer.email.trim() : null,
            phone: customer.phone ? customer.phone.trim() : null,
            location: customer.location || null,
            type: customer.type || 'New',
            status: customer.status || 'Active',
            total_spent: customer.totalSpent || 0,
            bookings_count: customer.bookingsCount || 0,
            notes: customer.notes ? (typeof customer.notes === 'string' ? customer.notes : JSON.stringify(customer.notes)) : '[]',
            tags: customer.tags ? (typeof customer.tags === 'string' ? customer.tags : JSON.stringify(customer.tags)) : '[]',
            preferences: customer.preferences ? (typeof customer.preferences === 'string' ? customer.preferences : JSON.stringify(customer.preferences)) : '{}',
            prefix: customer.prefix || null,
            dob: customer.dob || null,
            anniversary_date: customer.anniversaryDate || null,
            vacation_month: customer.vacationMonth || null,
            alt_phone: customer.altPhone || null,
            whatsapp: customer.whatsapp || null,
            is_whatsapp_same: customer.isWhatsappSame ? 1 : 0,
            address: customer.address || null,
            office_address: customer.officeAddress || null,
            billing_address: customer.billingAddress || null,
            gstin: customer.gstin || null
        };
        const { data } = await crud.create('customers', payload);
        return api.mapCustomer(data || payload, customer);
    },

    updateCustomer: async (id: string, updates: Partial<Customer>) => {
        const dbUpdates: any = {};
        if (updates.name !== undefined) dbUpdates.name = updates.name ? updates.name.trim() : '';
        if (updates.email !== undefined) dbUpdates.email = updates.email ? updates.email.trim() : null;
        if (updates.phone !== undefined) dbUpdates.phone = updates.phone ? updates.phone.trim() : null;
        if (updates.location !== undefined) dbUpdates.location = updates.location || null;
        if (updates.type !== undefined) dbUpdates.type = updates.type;
        if (updates.status !== undefined) dbUpdates.status = updates.status;
        if (updates.totalSpent !== undefined) dbUpdates.total_spent = updates.totalSpent;
        if (updates.bookingsCount !== undefined) dbUpdates.bookings_count = updates.bookingsCount;
        if (updates.notes !== undefined) dbUpdates.notes = typeof updates.notes === 'string' ? updates.notes : JSON.stringify(updates.notes);
        if (updates.tags !== undefined) dbUpdates.tags = typeof updates.tags === 'string' ? updates.tags : JSON.stringify(updates.tags);
        if (updates.preferences !== undefined) dbUpdates.preferences = typeof updates.preferences === 'string' ? updates.preferences : JSON.stringify(updates.preferences);
        if (updates.prefix !== undefined) dbUpdates.prefix = updates.prefix || null;
        if (updates.dob !== undefined) dbUpdates.dob = updates.dob || null;
        if (updates.anniversaryDate !== undefined) dbUpdates.anniversary_date = updates.anniversaryDate || null;
        if (updates.vacationMonth !== undefined) dbUpdates.vacation_month = updates.vacationMonth || null;
        if (updates.altPhone !== undefined) dbUpdates.alt_phone = updates.altPhone || null;
        if (updates.whatsapp !== undefined) dbUpdates.whatsapp = updates.whatsapp || null;
        if (updates.isWhatsappSame !== undefined) dbUpdates.is_whatsapp_same = updates.isWhatsappSame ? 1 : 0;
        if (updates.address !== undefined) dbUpdates.address = updates.address || null;
        if (updates.officeAddress !== undefined) dbUpdates.office_address = updates.officeAddress || null;
        if (updates.billingAddress !== undefined) dbUpdates.billing_address = updates.billingAddress || null;
        if (updates.gstin !== undefined) dbUpdates.gstin = updates.gstin || null;
        await crud.update('customers', id, dbUpdates);
    },

    deleteCustomer: async (id: string) => {
        console.log('[API] deleteCustomer called for id:', id);
        const token = localStorage.getItem('shravya_jwt');
        const res = await fetch(`/api/customers/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json',
                ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
            },
        });
        if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            const msg = errBody.error || errBody.message || `Delete failed: ${res.status}`;
            console.error('[API] deleteCustomer FAILED:', msg);
            throw new Error(msg);
        }
        const data = await res.json();
        console.log('[API] deleteCustomer success:', data);
        return data;
    },

    // Sync / backfill customers from all bookings in the database.
    // Safe to call multiple times (deduplicates by email/phone server-side).
    syncCustomersFromBookings: async (): Promise<{ created: number; updated: number; skipped: number }> => {
        const result = await fetchApi('/api/sync-customers-from-bookings', { method: 'POST' });
        return result;
    },

    // --- CAMPAIGNS ---
    getCampaigns: async (): Promise<Campaign[]> => {
        const { data } = await crud.getAll('campaigns', { order: 'created_at', asc: false });
        return (data || []).map((c: any) => ({
            id: c.id,
            name: c.name,
            type: c.type,
            audience: c.audience,
            status: c.status,
            metrics: typeof c.metrics === 'string' ? JSON.parse(c.metrics) : (c.metrics || { sent: 0, opened: 0, clicked: 0 })
        }));
    },
    createCampaign: async (campaign: Partial<Campaign>) => {
        await crud.create('campaigns', {
            name: campaign.name,
            type: campaign.type,
            audience: campaign.audience,
            status: campaign.status || 'Draft',
            metrics: campaign.metrics || { sent: 0, opened: 0, clicked: 0 }
        });
    },

    // --- MASTERS ---
    getLocations: async () => {
        const { data } = await crud.getAll('master_locations', { order: 'name', asc: true });
        return data || [];
    },
    createMasterLocation: async (location: any) => { await crud.create('master_locations', location); },
    updateMasterLocation: async (id: string, updates: any) => { await crud.update('master_locations', id, updates); },
    deleteMasterLocation: async (id: string) => { await crud.remove('master_locations', id); },

    // Hotels
    getMasterHotels: async (): Promise<MasterHotel[]> => {
        const { data } = await crud.getAll('master_hotels', { order: 'created_at', asc: false });
        return (data || []).map((h: any) => ({
            id: h.id,
            name: h.name,
            locationId: h.location_id,
            rating: h.rating,
            amenities: typeof h.amenities === 'string' ? JSON.parse(h.amenities) : (h.amenities || []),
            pricePerNight: h.price_per_night,
            image: h.image,
            address: h.address,
            status: h.status
        }));
    },
    createMasterHotel: async (hotel: Partial<MasterHotel>) => {
        await crud.create('master_hotels', {
            name: hotel.name, location_id: hotel.locationId, rating: hotel.rating,
            amenities: hotel.amenities, price_per_night: hotel.pricePerNight,
            image: hotel.image, address: hotel.address, status: hotel.status || 'Active'
        });
    },
    updateMasterHotel: async (id: string, hotel: Partial<MasterHotel>) => {
        const dbHotel: any = {};
        if (hotel.name !== undefined) dbHotel.name = hotel.name;
        if (hotel.locationId !== undefined) dbHotel.location_id = hotel.locationId;
        if (hotel.rating !== undefined) dbHotel.rating = hotel.rating;
        if (hotel.amenities !== undefined) dbHotel.amenities = hotel.amenities;
        if (hotel.pricePerNight !== undefined) dbHotel.price_per_night = hotel.pricePerNight;
        if (hotel.image !== undefined) dbHotel.image = hotel.image;
        if (hotel.address !== undefined) dbHotel.address = hotel.address;
        if (hotel.status !== undefined) dbHotel.status = hotel.status;
        await crud.update('master_hotels', id, dbHotel);
    },
    deleteMasterHotel: async (id: string) => { await crud.remove('master_hotels', id); },

    // --- Finance / Expenses ---
    getExpenses: async (): Promise<Expense[]> => {
        try {
            const res = await crud.getAll('expenses', { order: 'date', asc: false });
            const list = Array.isArray(res) ? res : (res?.data || []);
            // Vendor payments are direct booking fulfillment COGS, not corporate OPEX
            return list
                .filter((e: any) => !e.title?.startsWith('Vendor Payment') && !e.notes?.includes('Vendor:'))
                .map((e: any) => ({
                id: String(e.id),
                title: e.title || '',
                amount: typeof e.amount === 'number' ? e.amount : parseFloat(e.amount) || 0,
                category: e.category || 'Other',
                date: e.date ? (typeof e.date === 'string' ? e.date.split('T')[0] : new Date(e.date).toISOString().split('T')[0]) : '',
                paymentMethod: e.paymentMethod || e.payment_method || 'Bank Transfer',
                status: e.status || 'Verified',
                notes: e.notes || '',
                receiptUrl: e.receiptUrl || e.receipt_url || undefined
            }));
        } catch (err) {
            console.warn('[API] Failed to get expenses:', err);
            return [];
        }
    },
    createExpense: async (expense: Partial<Expense>) => {
        await crud.create('expenses', {
            id: expense.id,
            title: expense.title,
            amount: expense.amount,
            category: expense.category,
            date: expense.date,
            paymentMethod: expense.paymentMethod,
            status: expense.status,
            notes: expense.notes,
            receiptUrl: expense.receiptUrl
        });
    },
    updateExpense: async (id: string, updates: Partial<Expense>) => {
        const dbUpdates: any = {};
        if (updates.title !== undefined) dbUpdates.title = updates.title;
        if (updates.amount !== undefined) dbUpdates.amount = updates.amount;
        if (updates.category !== undefined) dbUpdates.category = updates.category;
        if (updates.date !== undefined) dbUpdates.date = updates.date;
        if (updates.paymentMethod !== undefined) dbUpdates.paymentMethod = updates.paymentMethod;
        if (updates.status !== undefined) dbUpdates.status = updates.status;
        if (updates.notes !== undefined) dbUpdates.notes = updates.notes;
        if (updates.receiptUrl !== undefined) dbUpdates.receiptUrl = updates.receiptUrl;
        await crud.update('expenses', id, dbUpdates);
    },
    deleteExpense: async (id: string) => { await crud.remove('expenses', id); },

    // --- TASKS ---
    getTasks: async (): Promise<Task[]> => {
        const { data } = await crud.getAll('tasks', { order: 'due_date', asc: true });
        return (data || []).map((t: any) => ({
            id: t.id, title: t.title, description: t.description,
            assignedTo: t.assigned_to, assignedBy: t.assigned_by,
            status: t.status, priority: t.priority, dueDate: t.due_date,
            createdAt: t.created_at, completedAt: t.completed_at,
            completedBy: t.completed_by || undefined,
            completionNote: t.completion_note || undefined,
            relatedLeadId: t.related_lead_id, relatedBookingId: t.related_booking_id,
            category: t.category,
            source: (t.source as 'playbook' | 'manual') || 'playbook'
        }));
    },
    createTask: async (task: Partial<Task>) => {
        await crud.create('tasks', {
            title: task.title, description: task.description,
            assigned_to: task.assignedTo, assigned_by: task.assignedBy,
            status: task.status || 'Pending', priority: task.priority || 'Medium',
            due_date: task.dueDate, completed_at: task.completedAt,
            completed_by: task.completedBy || null,
            completion_note: task.completionNote || null,
            related_lead_id: task.relatedLeadId, related_booking_id: task.relatedBookingId,
            category: task.category,
            source: task.source || 'manual'  // Fix #2: manual tasks always tagged as 'manual'
        });
    },
    updateTask: async (id: string, updates: Partial<Task>) => {
        const dbUpdates: any = {};
        if (updates.title !== undefined) dbUpdates.title = updates.title;
        if (updates.description !== undefined) dbUpdates.description = updates.description;
        if (updates.assignedTo !== undefined) dbUpdates.assigned_to = updates.assignedTo;
        if (updates.assignedBy !== undefined) dbUpdates.assigned_by = updates.assignedBy;
        if (updates.status !== undefined) dbUpdates.status = updates.status;
        if (updates.priority !== undefined) dbUpdates.priority = updates.priority;
        if (updates.dueDate !== undefined) dbUpdates.due_date = updates.dueDate;
        if (updates.completedAt !== undefined) dbUpdates.completed_at = updates.completedAt;
        if (updates.completedBy !== undefined) dbUpdates.completed_by = updates.completedBy;         // Fix #11
        if (updates.completionNote !== undefined) dbUpdates.completion_note = updates.completionNote; // Fix #14
        if (updates.relatedLeadId !== undefined) dbUpdates.related_lead_id = updates.relatedLeadId;
        if (updates.relatedBookingId !== undefined) dbUpdates.related_booking_id = updates.relatedBookingId;
        if (updates.category !== undefined) dbUpdates.category = updates.category;
        await crud.update('tasks', id, dbUpdates);
    },
    deleteTask: async (id: string) => { await crud.remove('tasks', id); },
    // Fix #24: Fetch available playbook keys from backend so dropdown auto-updates
    getPlaybookKeys: async (): Promise<{ leadStages: string[]; bookingTypes: string[] }> => {
        const data = await fetchApi('/api/playbook-keys');
        return data || { leadStages: ['New','Warm','Hot','Offer Sent','Converted','Cold'], bookingTypes: ['Tour','Hotel','Car','Bus','Train','Flight'] };
    },
    generateLeadPlaybook: async (id: string, status?: string): Promise<void> => {
        await fetchApi(`/api/leads/${encodeURIComponent(id)}/generate-playbook`, {
            method: 'POST',
            body: JSON.stringify({ status })
        });
    },
    generateBookingPlaybook: async (id: string, type?: string): Promise<void> => {
        await fetchApi(`/api/bookings/${encodeURIComponent(id)}/generate-playbook`, {
            method: 'POST',
            body: JSON.stringify({ type })
        });
    },

    // --- PHASE 3: MASTER DATA (generic pattern) ---
    getMasterRoomTypes: async (): Promise<MasterRoomType[]> => {
        const { data } = await crud.getAll('master_room_types', { order: 'created_at', asc: false });
        return (data || []) as MasterRoomType[];
    },
    createMasterRoomType: async (item: Partial<MasterRoomType>) => { 
        await crud.create('master_room_types', {
            id: item.id,
            name: item.name, description: item.description, 
            image: item.image, status: item.status || 'Active'
        }); 
    },
    updateMasterRoomType: async (id: string, updates: Partial<MasterRoomType>) => { 
        const dbItem: any = {};
        if (updates.name !== undefined) dbItem.name = updates.name;
        if (updates.description !== undefined) dbItem.description = updates.description;
        if (updates.image !== undefined) dbItem.image = updates.image;
        if (updates.status !== undefined) dbItem.status = updates.status;
        await crud.update('master_room_types', id, dbItem); 
    },
    deleteMasterRoomType: async (id: string) => { await crud.remove('master_room_types', id); },

    getMasterMealPlans: async (): Promise<MasterMealPlan[]> => {
        const { data } = await crud.getAll('master_meal_plans', { order: 'created_at', asc: false });
        return (data || []) as MasterMealPlan[];
    },
    createMasterMealPlan: async (item: Partial<MasterMealPlan>) => { 
        await crud.create('master_meal_plans', {
            id: item.id,
            code: item.code, name: item.name, description: item.description,
            image: item.image, status: item.status || 'Active'
        }); 
    },
    updateMasterMealPlan: async (id: string, updates: Partial<MasterMealPlan>) => { 
        const dbItem: any = {};
        if (updates.code !== undefined) dbItem.code = updates.code;
        if (updates.name !== undefined) dbItem.name = updates.name;
        if (updates.description !== undefined) dbItem.description = updates.description;
        if (updates.image !== undefined) dbItem.image = updates.image;
        if (updates.status !== undefined) dbItem.status = updates.status;
        await crud.update('master_meal_plans', id, dbItem); 
    },
    deleteMasterMealPlan: async (id: string) => { await crud.remove('master_meal_plans', id); },

    getMasterActivities: async (): Promise<MasterActivity[]> => {
        const { data } = await crud.getAll('master_activities', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => ({
            ...r, locationId: r.location_id, cost: Number(r.cost) || 0
        })) as MasterActivity[];
    },
    createMasterActivity: async (item: Partial<MasterActivity>) => { 
        await crud.create('master_activities', {
            id: item.id,
            name: item.name, location_id: item.locationId, duration: item.duration,
            cost: item.cost, category: item.category, image: item.image,
            status: item.status || 'Active'
        }); 
    },
    updateMasterActivity: async (id: string, updates: Partial<MasterActivity>) => { 
        const dbItem: any = {};
        if (updates.name !== undefined) dbItem.name = updates.name;
        if (updates.locationId !== undefined) dbItem.location_id = updates.locationId;
        if (updates.duration !== undefined) dbItem.duration = updates.duration;
        if (updates.cost !== undefined) dbItem.cost = updates.cost;
        if (updates.category !== undefined) dbItem.category = updates.category;
        if (updates.image !== undefined) dbItem.image = updates.image;
        if (updates.status !== undefined) dbItem.status = updates.status;
        await crud.update('master_activities', id, dbItem); 
    },
    deleteMasterActivity: async (id: string) => { await crud.remove('master_activities', id); },

    getMasterTransports: async (): Promise<MasterTransport[]> => {
        const { data } = await crud.getAll('master_transports', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => ({
            ...r,
            baseRate: Number(r.base_rate ?? r.base_price) || 0,
            rateType: (r.rate_type === 'per_km' || r.unit === 'per_km') ? 'per_km' : 'per_day',
        })) as MasterTransport[];
    },
    createMasterTransport: async (item: Partial<MasterTransport>) => { 
        await crud.create('master_transports', {
            id: item.id,
            name: item.name, type: item.type, capacity: item.capacity,
            base_rate: item.baseRate, unit: item.rateType || 'per_day',
            rate_type: item.rateType || 'per_day',
            image: item.image, status: item.status || 'Active'
        }); 
    },
    updateMasterTransport: async (id: string, updates: Partial<MasterTransport>) => { 
        const dbItem: any = {};
        if (updates.name !== undefined) dbItem.name = updates.name;
        if (updates.type !== undefined) dbItem.type = updates.type;
        if (updates.capacity !== undefined) dbItem.capacity = updates.capacity;
        if (updates.baseRate !== undefined) dbItem.base_rate = updates.baseRate;
        if (updates.rateType !== undefined) {
            dbItem.unit = updates.rateType;
            dbItem.rate_type = updates.rateType;
        }
        if (updates.image !== undefined) dbItem.image = updates.image;
        if (updates.status !== undefined) dbItem.status = updates.status;
        await crud.update('master_transports', id, dbItem); 
    },
    deleteMasterTransport: async (id: string) => { await crud.remove('master_transports', id); },

    getMasterPlans: async (): Promise<MasterPlan[]> => {
        const { data } = await crud.getAll('master_plans', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => ({
            id: r.id, title: r.title, duration: r.duration, 
            locationId: r.location_id, estimatedCost: Number(r.estimated_cost) || 0,
            status: r.status, days: typeof r.plan_days === 'string' ? JSON.parse(r.plan_days) : (r.plan_days || [])
        })) as MasterPlan[];
    },
    createMasterPlan: async (item: Partial<MasterPlan>) => { 
        await crud.create('master_plans', {
            id: item.id,
            title: item.title, duration: item.duration, location_id: item.locationId,
            estimated_cost: item.estimatedCost, status: item.status || 'Active',
            plan_days: item.days
        }); 
    },
    updateMasterPlan: async (id: string, updates: Partial<MasterPlan>) => { 
        const dbItem: any = {};
        if (updates.title !== undefined) dbItem.title = updates.title;
        if (updates.duration !== undefined) dbItem.duration = updates.duration;
        if (updates.locationId !== undefined) dbItem.location_id = updates.locationId;
        if (updates.estimatedCost !== undefined) dbItem.estimated_cost = updates.estimatedCost;
        if (updates.status !== undefined) dbItem.status = updates.status;
        if (updates.days !== undefined) dbItem.plan_days = updates.days;
        await crud.update('master_plans', id, dbItem); 
    },
    deleteMasterPlan: async (id: string) => { await crud.remove('master_plans', id); },

    getMasterLeadSources: async (): Promise<MasterLeadSource[]> => {
        const { data } = await crud.getAll('master_lead_sources', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => ({
            ...r, category: r.category
        })) as MasterLeadSource[];
    },
    createMasterLeadSource: async (item: Partial<MasterLeadSource>) => { 
        await crud.create('master_lead_sources', {
            id: item.id,
            name: item.name, category: item.category, image: item.image,
            status: item.status || 'Active'
        }); 
    },
    updateMasterLeadSource: async (id: string, updates: Partial<MasterLeadSource>) => { 
        const dbItem: any = {};
        if (updates.name !== undefined) dbItem.name = updates.name;
        if (updates.category !== undefined) dbItem.category = updates.category;
        if (updates.image !== undefined) dbItem.image = updates.image;
        if (updates.status !== undefined) dbItem.status = updates.status;
        await crud.update('master_lead_sources', id, dbItem); 
    },
    deleteMasterLeadSource: async (id: string) => { await crud.remove('master_lead_sources', id); },

    getMasterTermsTemplates: async (): Promise<MasterTermsTemplate[]> => {
        const { data } = await crud.getAll('master_terms_templates', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => ({
            ...r,
            // Backcompat: old records may have null title; fall back to name, then category-based label
            title: r.title || r.name || (r.category ? `${r.category} Terms` : 'Untitled Template'),
            isDefault: Boolean(r.is_default)
        })) as MasterTermsTemplate[];
    },
    createMasterTermsTemplate: async (item: Partial<MasterTermsTemplate>) => { 
        await crud.create('master_terms_templates', {
            id: item.id,
            title: item.title, category: item.category, content: item.content,
            is_default: item.isDefault, status: item.status || 'Active',
            image: item.image
        }); 
    },
    updateMasterTermsTemplate: async (id: string, updates: Partial<MasterTermsTemplate>) => { 
        const dbItem: any = {};
        if (updates.title !== undefined) dbItem.title = updates.title;
        if (updates.category !== undefined) dbItem.category = updates.category;
        if (updates.content !== undefined) dbItem.content = updates.content;
        if (updates.isDefault !== undefined) dbItem.is_default = updates.isDefault;
        if (updates.status !== undefined) dbItem.status = updates.status;
        if (updates.image !== undefined) dbItem.image = updates.image;
        await crud.update('master_terms_templates', id, dbItem); 
    },
    deleteMasterTermsTemplate: async (id: string) => { await crud.remove('master_terms_templates', id); },

    // --- PHASE 3: CMS ---
    getCMSBanners: async (): Promise<CMSBanner[]> => {
        const { data } = await crud.getAll('cms_banners', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => ({ ...r, imageUrl: r.image_url, ctaText: r.cta_text, ctaLink: r.cta_link, isActive: r.is_active }));
    },
    createCMSBanner: async (item: Partial<CMSBanner>) => {
        await crud.create('cms_banners', {
            title: item.title, subtitle: item.subtitle, image_url: item.imageUrl,
            cta_text: item.ctaText, cta_link: item.ctaLink, is_active: item.isActive
        });
    },
    updateCMSBanner: async (id: string, updates: Partial<CMSBanner>) => {
        const dbItem: any = {};
        if (updates.title !== undefined) dbItem.title = updates.title;
        if (updates.subtitle !== undefined) dbItem.subtitle = updates.subtitle;
        if (updates.imageUrl !== undefined) dbItem.image_url = updates.imageUrl;
        if (updates.ctaText !== undefined) dbItem.cta_text = updates.ctaText;
        if (updates.ctaLink !== undefined) dbItem.cta_link = updates.ctaLink;
        if (updates.isActive !== undefined) dbItem.is_active = updates.isActive;
        await crud.update('cms_banners', id, dbItem);
    },
    deleteCMSBanner: async (id: string) => { await crud.remove('cms_banners', id); },

    getCMSTestimonials: async (): Promise<CMSTestimonial[]> => {
        const { data } = await crud.getAll('cms_testimonials', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => ({
            id: r.id,
            customerName: r.customer_name || '',
            location: r.location || '',
            rating: Number(r.rating) || 5,
            text: r.content || '',
            avatarUrl: r.avatar_url || '',
            isActive: r.is_active === undefined ? true : Boolean(r.is_active)
        }));
    },
    createCMSTestimonial: async (item: Partial<CMSTestimonial>) => {
        await crud.create('cms_testimonials', {
            id: item.id,
            customer_name: item.customerName,
            content: item.text,
            rating: item.rating,
            avatar_url: item.avatarUrl,
            location: item.location,
            is_active: item.isActive
        });
    },
    updateCMSTestimonial: async (id: string, updates: Partial<CMSTestimonial>) => {
        const dbItem: any = {};
        if (updates.customerName !== undefined) dbItem.customer_name = updates.customerName;
        if (updates.text !== undefined) dbItem.content = updates.text;
        if (updates.rating !== undefined) dbItem.rating = updates.rating;
        if (updates.avatarUrl !== undefined) dbItem.avatar_url = updates.avatarUrl;
        if (updates.location !== undefined) dbItem.location = updates.location;
        if (updates.isActive !== undefined) dbItem.is_active = updates.isActive;
        await crud.update('cms_testimonials', id, dbItem);
    },
    deleteCMSTestimonial: async (id: string) => { await crud.remove('cms_testimonials', id); },

    getCMSGalleryImages: async (): Promise<CMSGalleryImage[]> => {
        const { data } = await crud.getAll('cms_gallery_images', { order: 'sort_order', asc: true });
        return (data || []).map((r: any) => ({
            id: r.id,
            title: r.title || r.caption || '',
            imageUrl: r.image_url || r.url || '',
            category: r.category || 'Other',
            tag: r.tag || undefined,
            linkUrl: r.link_url || undefined,
            featured: Boolean(r.featured),
            sortOrder: r.sort_order || 0,
            isActive: r.is_active !== false,
        }));
    },
    createCMSGalleryImage: async (item: Partial<CMSGalleryImage>) => {
        await crud.create('cms_gallery_images', {
            title: item.title,
            caption: item.title,
            image_url: item.imageUrl,
            url: item.imageUrl,
            category: item.category,
            tag: item.tag || null,
            link_url: item.linkUrl || null,
            featured: item.featured ? 1 : 0,
            sort_order: item.sortOrder || 0,
            is_active: item.isActive !== false ? 1 : 0,
        });
    },
    deleteCMSGalleryImage: async (id: string) => { await crud.remove('cms_gallery_images', id); },

    getCMSPosts: async (): Promise<CMSPost[]> => {
        const { data } = await crud.getAll('cms_posts', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => ({ ...r, coverImage: r.cover_image, publishedDate: r.published_date }));
    },
    createCMSPost: async (item: Partial<CMSPost>) => {
        await crud.create('cms_posts', {
            title: item.title, content: item.content, excerpt: item.excerpt,
            cover_image: item.coverImage, author: item.author, status: item.status,
            tags: item.tags, published_date: item.publishedDate
        });
    },
    updateCMSPost: async (id: string, updates: Partial<CMSPost>) => {
        const dbItem: any = {};
        if (updates.title !== undefined) dbItem.title = updates.title;
        if (updates.content !== undefined) dbItem.content = updates.content;
        if (updates.excerpt !== undefined) dbItem.excerpt = updates.excerpt;
        if (updates.coverImage !== undefined) dbItem.cover_image = updates.coverImage;
        if (updates.author !== undefined) dbItem.author = updates.author;
        if (updates.status !== undefined) dbItem.status = updates.status;
        if (updates.tags !== undefined) dbItem.tags = updates.tags;
        if (updates.publishedDate !== undefined) dbItem.published_date = updates.publishedDate;
        await crud.update('cms_posts', id, dbItem);
    },
    deleteCMSPost: async (id: string) => { await crud.remove('cms_posts', id); },

    // --- PHASE 3: PRODUCTIVITY & EXTRAS ---
    getFollowUps: async (): Promise<FollowUp[]> => {
        const { data } = await fetchApi('/api/follow-ups-with-lead');
        return (data || []).map((r: any) => ({
            ...r,
            leadId: r.lead_id,
            leadName: r.lead_name || 'Unknown',
            description: r.notes,
            notes: r.notes,
            scheduledAt: r.scheduled_at,
            reminderEnabled: r.reminder_enabled,
            assignedTo: r.assigned_to,
            completedAt: r.completed_at,
            createdAt: r.created_at
        }));
    },
    createFollowUp: async (item: Partial<FollowUp>) => {
        await crud.create('follow_ups', {
            lead_id: item.leadId, type: item.type, notes: item.notes, status: item.status,
            scheduled_at: item.scheduledAt, reminder_enabled: item.reminderEnabled,
            assigned_to: item.assignedTo, completed_at: item.completedAt
        });
    },
    updateFollowUp: async (id: string, updates: Partial<FollowUp>) => {
        const dbItem: any = {};
        if (updates.leadId !== undefined) dbItem.lead_id = updates.leadId;
        if (updates.type !== undefined) dbItem.type = updates.type;
        // Map description (frontend) to notes (database)
        if (updates.description !== undefined) dbItem.notes = updates.description;
        else if (updates.notes !== undefined) dbItem.notes = updates.notes;
        
        if (updates.status !== undefined) dbItem.status = updates.status;
        if (updates.scheduledAt !== undefined) dbItem.scheduled_at = updates.scheduledAt;
        if (updates.reminderEnabled !== undefined) dbItem.reminder_enabled = updates.reminderEnabled;
        if (updates.assignedTo !== undefined) dbItem.assigned_to = updates.assignedTo;
        if (updates.completedAt !== undefined) dbItem.completed_at = updates.completedAt;
        await crud.update('follow_ups', id, dbItem);
    },
    deleteFollowUp: async (id: string) => { await crud.remove('follow_ups', id); },

    mapProposal: (r: any): Proposal => {
        let parsedContent: any = {};
        if (r.content) {
            try {
                parsedContent = typeof r.content === 'string' ? JSON.parse(r.content) : r.content;
            } catch {
                parsedContent = {};
            }
        }
        return {
            ...r,
            leadId: r.lead_id || r.leadId || '',
            validUntil: r.valid_until || r.validUntil,
            createdAt: r.created_at || r.createdAt || new Date().toISOString(),
            options: parsedContent.options || r.options || [],
            version: parsedContent.version || r.version || 'v1',
            revisionNumber: parsedContent.revisionNumber || r.revision_number || r.revisionNumber || 1,
            parentId: parsedContent.parentId || r.parent_id || r.parentId || null,
            revisionNote: parsedContent.revisionNote || r.revision_note || r.revisionNote || ''
        };
    },
    getProposals: async (): Promise<Proposal[]> => {
        const { data } = await crud.getAll('proposals', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => api.mapProposal(r));
    },
    createProposal: async (item: Partial<Proposal>) => {
        const payload: any = {
            id: item.id,
            lead_id: item.leadId,
            title: item.title,
            status: item.status || 'Draft',
            valid_until: item.validUntil ? item.validUntil.split('T')[0] : null,
            content: JSON.stringify({
                options: item.options || [],
                version: item.version || 'v1',
                revisionNumber: item.revisionNumber || 1,
                parentId: item.parentId || null,
                revisionNote: item.revisionNote || ''
            })
        };
        await crud.create('proposals', payload);
    },
    updateProposal: async (id: string, updates: Partial<Proposal>) => {
        const dbItem: any = {};
        if (updates.leadId !== undefined) dbItem.lead_id = updates.leadId;
        if (updates.title !== undefined) dbItem.title = updates.title;
        if (updates.status !== undefined) dbItem.status = updates.status;
        if (updates.validUntil !== undefined) dbItem.valid_until = updates.validUntil ? updates.validUntil.split('T')[0] : null;
        if (updates.options !== undefined || updates.version !== undefined || updates.revisionNote !== undefined) {
            dbItem.content = JSON.stringify({
                options: updates.options || [],
                version: updates.version || 'v1',
                revisionNumber: updates.revisionNumber || 1,
                parentId: updates.parentId || null,
                revisionNote: updates.revisionNote || ''
            });
        }
        await crud.update('proposals', id, dbItem);
    },
    deleteProposal: async (id: string) => { await crud.remove('proposals', id); },

    // Hotel Availability Requests (Phase 3)
    getHotelAvailabilityRequests: async (filters?: { proposalId?: string; hotelId?: string; status?: string }): Promise<HotelAvailabilityRequest[]> => {
        const queryFilters: Record<string, string> = {};
        if (filters?.proposalId) queryFilters['proposal_id'] = filters.proposalId;
        if (filters?.hotelId) queryFilters['hotel_id'] = filters.hotelId;
        if (filters?.status) queryFilters['status'] = filters.status;
        const { data } = await crud.getAll('hotel_availability_requests', {
            order: 'created_at',
            asc: false,
            filters: Object.keys(queryFilters).length > 0 ? queryFilters : undefined
        });
        return (data || []).map((r: any) => ({
            id: r.id,
            hotelId: r.hotel_id,
            hotelName: r.hotel_name,
            hotelEmail: r.hotel_email,
            hotelPhone: r.hotel_phone,
            proposalId: r.proposal_id,
            leadId: r.lead_id,
            guestName: r.guest_name,
            destination: r.destination,
            checkInDate: r.check_in_date ? String(r.check_in_date).split('T')[0] : undefined,
            checkOutDate: r.check_out_date ? String(r.check_out_date).split('T')[0] : undefined,
            roomCategory: r.room_category,
            roomCount: r.room_count || 1,
            mealPlan: r.meal_plan || 'CP (Breakfast)',
            adults: r.adults || 2,
            children: r.children || 0,
            status: r.status || 'Pending',
            token: r.token,
            hotelNotes: r.hotel_notes,
            agentNotes: r.agent_notes,
            offeredAlternative: r.offered_alternative,
            respondedBy: r.responded_by,
            respondedAt: r.responded_at,
            createdAt: r.created_at,
            updatedAt: r.updated_at
        }));
    },
    createHotelAvailabilityRequest: async (item: Partial<HotelAvailabilityRequest>): Promise<HotelAvailabilityRequest> => {
        const token = item.token || `hav_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
        const payload: any = {
            id: item.id || `HAV-${Date.now()}`,
            hotel_id: item.hotelId || null,
            hotel_name: item.hotelName,
            hotel_email: item.hotelEmail || null,
            hotel_phone: item.hotelPhone || null,
            proposal_id: item.proposalId || null,
            lead_id: item.leadId || null,
            guest_name: item.guestName || null,
            destination: item.destination || null,
            check_in_date: item.checkInDate ? item.checkInDate.split('T')[0] : null,
            check_out_date: item.checkOutDate ? item.checkOutDate.split('T')[0] : null,
            room_category: item.roomCategory || null,
            room_count: item.roomCount || 1,
            meal_plan: item.mealPlan || 'CP (Breakfast)',
            adults: item.adults ?? 2,
            children: item.children ?? 0,
            status: item.status || 'Pending',
            token,
            hotel_notes: item.hotelNotes || null,
            agent_notes: item.agentNotes || null,
            offered_alternative: item.offeredAlternative || null,
            responded_by: item.respondedBy || null
        };
        await crud.create('hotel_availability_requests', payload);
        return { ...item, id: payload.id, token } as HotelAvailabilityRequest;
    },
    updateHotelAvailabilityRequest: async (id: string, updates: Partial<HotelAvailabilityRequest>) => {
        const payload: any = {};
        if (updates.status !== undefined) payload.status = updates.status;
        if (updates.hotelNotes !== undefined) payload.hotel_notes = updates.hotelNotes;
        if (updates.agentNotes !== undefined) payload.agent_notes = updates.agentNotes;
        if (updates.offeredAlternative !== undefined) payload.offered_alternative = updates.offeredAlternative;
        if (updates.respondedBy !== undefined) payload.responded_by = updates.respondedBy;
        if (updates.respondedAt !== undefined) payload.responded_at = updates.respondedAt;
        if (updates.roomCategory !== undefined) payload.room_category = updates.roomCategory;
        if (updates.roomCount !== undefined) payload.room_count = updates.roomCount;
        if (updates.mealPlan !== undefined) payload.meal_plan = updates.mealPlan;
        if (updates.checkInDate !== undefined) payload.check_in_date = updates.checkInDate ? updates.checkInDate.split('T')[0] : null;
        if (updates.checkOutDate !== undefined) payload.check_out_date = updates.checkOutDate ? updates.checkOutDate.split('T')[0] : null;
        await crud.update('hotel_availability_requests', id, payload);
    },
    deleteHotelAvailabilityRequest: async (id: string) => {
        await crud.remove('hotel_availability_requests', id);
    },
    getPublicHotelAvailability: async (token: string): Promise<HotelAvailabilityRequest> => {
        const res = await fetchApi(`/api/public/hotel-availability/${encodeURIComponent(token)}`);
        return res.data;
    },
    respondToHotelAvailability: async (token: string, data: { status: HotelAvailabilityStatus; hotelNotes?: string; offeredAlternative?: string; respondedBy?: string }) => {
        return fetchApi(`/api/public/hotel-availability/${encodeURIComponent(token)}/respond`, {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },

    // ─── Multi-vendor Availability RFQ ───
    createAvailabilityRfq: async (data: {
        bookingId: string; serviceType: string; summaryLines: { label: string; value: string }[]; notes?: string;
        vendors: { vendorId?: string; name: string; email?: string; phone?: string }[];
        destination?: string; startDate?: string; endDate?: string;
    }): Promise<{ rfqId: string; results: { inviteId: string; vendorName: string; emailStatus: 'Sent' | 'Failed'; emailError?: string | null; link: string }[] }> => {
        return fetchApi('/api/admin/availability-rfqs', {
            method: 'POST',
            body: JSON.stringify({ ...data, baseUrl: window.location.origin })
        });
    },
    getAvailabilityRfqs: async (bookingId: string): Promise<import('../../types').AvailabilityRfq[]> => {
        return fetchApi(`/api/admin/availability-rfqs?bookingId=${encodeURIComponent(bookingId)}&baseUrl=${encodeURIComponent(window.location.origin)}`);
    },
    resendAvailabilityInvite: async (rfqId: string, inviteId: string, email?: string) => {
        return fetchApi(`/api/admin/availability-rfqs/${rfqId}/invites/${inviteId}/resend`, {
            method: 'POST',
            body: JSON.stringify({ baseUrl: window.location.origin, email })
        });
    },
    awardAvailabilityRfq: async (rfqId: string, inviteId: string): Promise<{ success: boolean; supplierBookingId: string }> => {
        return fetchApi(`/api/admin/availability-rfqs/${rfqId}/award`, { method: 'POST', body: JSON.stringify({ inviteId }) });
    },
    closeAvailabilityRfq: async (rfqId: string) => {
        return fetchApi(`/api/admin/availability-rfqs/${rfqId}/close`, { method: 'POST', body: '{}' });
    },
    getPublicAvailabilityRfq: async (token: string): Promise<import('../../types').PublicAvailabilityRfq> => {
        return fetchApi(`/api/public/availability-rfq/${encodeURIComponent(token)}`);
    },
    respondToAvailabilityRfq: async (token: string, data: { status: 'Available' | 'Not Available'; quotedPrice?: number; priceBasis?: string; remark?: string; respondedBy?: string }) => {
        return fetchApi(`/api/public/availability-rfq/${encodeURIComponent(token)}/respond`, {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },


    getDailyTargets: async (): Promise<DailyTarget[]> => {
        const { data } = await crud.getAll('daily_targets', { order: 'date', asc: false });
        return (data || []).map((r: any) => ({ ...r, staffId: r.staff_id, targetLeads: r.target_leads, targetCalls: r.target_calls, targetConversions: r.target_conversions, targetBookings: r.target_bookings, actualLeads: r.actual_leads, actualCalls: r.actual_calls, actualConversions: r.actual_conversions, actualBookings: r.actual_bookings }));
    },
    createDailyTarget: async (item: Partial<DailyTarget>) => {
        await crud.create('daily_targets', {
            staff_id: item.staffId, date: item.date,
            target_leads: item.targetLeads, target_calls: item.targetCalls,
            target_conversions: item.targetConversions, target_bookings: item.targetBookings,
            actual_leads: item.actualLeads, actual_calls: item.actualCalls,
            actual_conversions: item.actualConversions, actual_bookings: item.actualBookings
        });
    },
    updateDailyTarget: async (id: string, updates: Partial<DailyTarget>) => {
        const dbItem: any = {};
        if (updates.staffId !== undefined) dbItem.staff_id = updates.staffId;
        if (updates.date !== undefined) dbItem.date = updates.date;
        if (updates.targetLeads !== undefined) dbItem.target_leads = updates.targetLeads;
        if (updates.targetCalls !== undefined) dbItem.target_calls = updates.targetCalls;
        if (updates.targetConversions !== undefined) dbItem.target_conversions = updates.targetConversions;
        if (updates.targetBookings !== undefined) dbItem.target_bookings = updates.targetBookings;
        if (updates.actualLeads !== undefined) dbItem.actual_leads = updates.actualLeads;
        if (updates.actualCalls !== undefined) dbItem.actual_calls = updates.actualCalls;
        if (updates.actualConversions !== undefined) dbItem.actual_conversions = updates.actualConversions;
        if (updates.actualBookings !== undefined) dbItem.actual_bookings = updates.actualBookings;
        await crud.update('daily_targets', id, dbItem);
    },

    getTimeSessions: async (): Promise<TimeSession[]> => {
        const { data } = await crud.getAll('time_sessions', { order: 'start_time', asc: false });
        return (data || []).map((r: any) => ({ ...r, staffId: r.staff_id, taskId: r.task_id, startTime: r.start_time, endTime: r.end_time, idleTime: r.idle_time }));
    },
    createTimeSession: async (item: Partial<TimeSession>) => {
        await crud.create('time_sessions', {
            staff_id: item.staffId, task_id: item.taskId,
            start_time: item.startTime, end_time: item.endTime, idle_time: item.idleTime, notes: item.notes
        });
    },
    updateTimeSession: async (id: string, updates: Partial<TimeSession>) => {
        const dbItem: any = {};
        if (updates.staffId !== undefined) dbItem.staff_id = updates.staffId;
        if (updates.taskId !== undefined) dbItem.task_id = updates.taskId;
        if (updates.startTime !== undefined) dbItem.start_time = updates.startTime;
        if (updates.endTime !== undefined) dbItem.end_time = updates.endTime;
        if (updates.idleTime !== undefined) dbItem.idle_time = updates.idleTime;
        if (updates.notes !== undefined) dbItem.notes = updates.notes;
        await crud.update('time_sessions', id, dbItem);
    },

    getAssignmentRules: async (): Promise<AssignmentRule[]> => {
        const { data } = await crud.getAll('assignment_rules', { order: 'priority', asc: true });
        return (data || []).map((r: any) => ({ ...r, isActive: r.is_active, triggerOn: r.trigger_on, eligibleStaffIds: typeof r.eligible_staff_ids === 'string' ? JSON.parse(r.eligible_staff_ids) : r.eligible_staff_ids, updatedAt: r.updated_at, createdAt: r.created_at }));
    },
    createAssignmentRule: async (item: Partial<AssignmentRule>) => {
        await crud.create('assignment_rules', {
            name: item.name, is_active: item.isActive,
            trigger_on: item.triggerOn, conditions: item.conditions, strategy: item.strategy,
            priority: item.priority, eligible_staff_ids: item.eligibleStaffIds
        });
    },
    updateAssignmentRule: async (id: string, updates: Partial<AssignmentRule>) => {
        const dbItem: any = { updated_at: new Date().toISOString() };
        if (updates.name !== undefined) dbItem.name = updates.name;
        if (updates.isActive !== undefined) dbItem.is_active = updates.isActive;
        if (updates.triggerOn !== undefined) dbItem.trigger_on = updates.triggerOn;
        if (updates.conditions !== undefined) dbItem.conditions = updates.conditions;
        if (updates.strategy !== undefined) dbItem.strategy = updates.strategy;
        if (updates.priority !== undefined) dbItem.priority = updates.priority;
        if (updates.eligibleStaffIds !== undefined) dbItem.eligible_staff_ids = updates.eligibleStaffIds;
        await crud.update('assignment_rules', id, dbItem);
    },
    deleteAssignmentRule: async (id: string) => { await crud.remove('assignment_rules', id); },

    getUserActivities: async (): Promise<UserActivity[]> => {
        const { data } = await crud.getAll('user_activities', { order: 'timestamp', asc: false, limit: 500 });
        return (data || []).map((r: any) => ({ ...r, staffId: r.staff_id, staffName: r.staff_name }));
    },
    createUserActivity: async (item: Partial<UserActivity>) => {
        await crud.create('user_activities', {
            staff_id: item.staffId, staff_name: item.staffName,
            action: item.action, module: item.module, details: item.details
        });
    },

    // --- AUDIT LOGS ---
    getAuditLogs: async (): Promise<AuditLog[]> => {
        const { data } = await crud.getAll('audit_logs', { order: 'timestamp', asc: false, limit: 500 });
        return (data || []).map((r: any) => ({
            ...r,
            performedBy: r.performed_by,
            staffId: r.staff_id,
            staffName: r.staff_name,
            entityType: r.entity_type,
            entityId: r.entity_id,
            changes: typeof r.changes === 'string' ? parseJsonFieldSafe(r.changes, null) : r.changes
        }));
    },
    getEntityAuditTrail: async (entityType: 'lead' | 'booking' | string, entityId: string): Promise<AuditLog[]> => {
        const res = await fetchApi(`/api/audit-trail?entity_type=${encodeURIComponent(entityType)}&entity_id=${encodeURIComponent(entityId)}`);
        return (res?.data || []).map((r: any) => ({
            id: r.id,
            action: r.action,
            module: r.module,
            details: r.details,
            timestamp: r.timestamp,
            severity: r.severity || 'Info',
            performedBy: r.performed_by,
            staffId: r.staff_id,
            staffName: r.staff_name,
            entityType: r.entity_type,
            entityId: r.entity_id,
            changes: typeof r.changes === 'string' ? parseJsonFieldSafe(r.changes, null) : r.changes
        }));
    },
    createAuditLog: async (log: Omit<AuditLog, 'id'>) => {
        await crud.create('audit_logs', {
            action: log.action, module: log.module, details: log.details,
            severity: log.severity, performed_by: log.performedBy, timestamp: log.timestamp,
            staff_id: (log as any).staffId || null,
            staff_name: (log as any).staffName || null,
            entity_type: (log as any).entityType || null,
            entity_id: (log as any).entityId || null,
            changes: (log as any).changes ? JSON.stringify((log as any).changes) : null
        });
    },

    // --- STORAGE (File Upload) ---
    uploadFile: async (file: File, _bucketPath: string = 'documents'): Promise<string> => {
        // Compress the image first
        const processedFile = await compressImageFile(file);

        // Upload to the backend /api/upload endpoint (multer saves to disk)
        const token = localStorage.getItem('shravya_jwt');
        const formData = new FormData();
        formData.append('file', processedFile);

        const res = await fetch(`${API_BASE}/api/upload`, {
            method: 'POST',
            headers: token ? { 'Authorization': `Bearer ${token}` } : {},
            body: formData,
        });

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || `Upload failed: ${res.status}`);
        }

        const { url } = await res.json();
        // Always return relative URL - works in dev (Vite proxy) and production (Express static)
        return url.startsWith('/') ? url : `/${url}`;
    },

    // ─── DELETION REQUESTS ───
    requestDeletion: async (tableName: string, recordId: string, recordName: string, reason: string) => {
        return fetchApi('/api/deletion-requests', {
            method: 'POST',
            body: JSON.stringify({ table_name: tableName, record_id: recordId, record_name: recordName, reason })
        });
    },
    getDeletionRequests: async () => {
        const { data } = await fetchApi('/api/deletion-requests');
        return data;
    },
    approveDeletionRequest: async (id: string) => {
        return fetchApi(`/api/deletion-requests/${id}/approve`, { method: 'POST' });
    },
    rejectDeletionRequest: async (id: string) => {
        return fetchApi(`/api/deletion-requests/${id}/reject`, { method: 'POST' });
    },

    // ─── TRANSFER REQUESTS ───
    requestTransfer: async (itemType: 'Lead' | 'Booking', itemId: string, toStaffId: number, reason: string) => {
        return fetchApi('/api/transfer-requests', {
            method: 'POST',
            body: JSON.stringify({ item_type: itemType, item_id: itemId, to_staff_id: toStaffId, reason })
        });
    },
    getTransferRequests: async () => {
        const { data } = await fetchApi('/api/transfer-requests');
        return data;
    },
    approveTransferRequest: async (id: string) => {
        return fetchApi(`/api/transfer-requests/${id}/approve`, { method: 'POST' });
    },
    rejectTransferRequest: async (id: string, rejectionReason?: string) => {
        return fetchApi(`/api/transfer-requests/${id}/reject`, {
            method: 'POST',
            body: JSON.stringify({ rejection_reason: rejectionReason })
        });
    },

    // ─── SETTINGS ───
    getSettings: async () => {
        const res = await crud.getAll('settings', { order: 'updated_at', asc: false });
        if (res && res.data) {
            res.data = res.data.map((r: any) => ({
                id: r.id,
                key: r.setting_key,
                value: r.setting_value,
                createdAt: r.created_at,
                updatedAt: r.updated_at
            }));
        }
        return res;
    },
    upsertSetting: async (key: string, value: string) => {
        return fetchApi('/api/settings/upsert', {
            method: 'POST',
            body: JSON.stringify({ setting_key: key, setting_value: value }),
        });
    },


    // ─── MEMBERSHIP PLANS ───
    getMembershipPlans: () =>
        crud.getAll('membership_plans', { order: 'created_at', asc: true }).then((res: any) =>
            (res.data || []).map((r: any) => ({
                id: r.id,
                name: r.name,
                tier: r.tier,
                pricePerMonth: Number(r.price_per_month || 0),
                pricePerQuarter: Number(r.price_per_quarter || 0),
                pricePerHalfYear: Number(r.price_per_half_year || 0),
                pricePerYear: Number(r.price_per_year || 0),
                discountType: r.discount_type || 'Percentage',
                discountPercent: Number(r.discount_percent || 0),
                discountFlat: Number(r.discount_flat || 0),
                hotelDiscount: Number(r.hotel_discount || 0),
                tourDiscount: Number(r.tour_discount || 0),
                flightDiscount: Number(r.flight_discount || 0),
                cabDiscount: Number(r.cab_discount || 0),
                perks: parseJsonFieldSafe(r.perks, []),
                color: r.color || '#CD7F32',
                isActive: Boolean(r.is_active),
                showOnHomepage: Boolean(r.show_on_homepage),
            }))
        ),

    getPublicMembershipPlans: async (): Promise<any[]> => {
        try {
            const res = await fetchApi('/api/public/membership-plans');
            if (Array.isArray(res)) return res.map(api.mapMembershipPlan);
            return [];
        } catch {
            return [];
        }
    },

    createMembershipPlan: (plan: any) =>
        crud.create('membership_plans', {
            id: plan.id,
            name: plan.name,
            tier: plan.tier,
            price_per_month: plan.pricePerMonth,
            price_per_quarter: plan.pricePerQuarter,
            price_per_half_year: plan.pricePerHalfYear,
            price_per_year: plan.pricePerYear,
            discount_type: plan.discountType || 'Percentage',
            discount_percent: plan.discountPercent || 0,
            discount_flat: plan.discountFlat || 0,
            hotel_discount: plan.hotelDiscount || 0,
            tour_discount: plan.tourDiscount || 0,
            flight_discount: plan.flightDiscount || 0,
            cab_discount: plan.cabDiscount || 0,
            perks: JSON.stringify(plan.perks || []),
            color: plan.color,
            is_active: plan.isActive,
            show_on_homepage: plan.showOnHomepage ? 1 : 0,
        }),

    updateMembershipPlan: (id: string, plan: any) =>
        crud.update('membership_plans', id, {
            ...(plan.name !== undefined && { name: plan.name }),
            ...(plan.pricePerMonth !== undefined && { price_per_month: plan.pricePerMonth }),
            ...(plan.pricePerQuarter !== undefined && { price_per_quarter: plan.pricePerQuarter }),
            ...(plan.pricePerHalfYear !== undefined && { price_per_half_year: plan.pricePerHalfYear }),
            ...(plan.pricePerYear !== undefined && { price_per_year: plan.pricePerYear }),
            ...(plan.discountType !== undefined && { discount_type: plan.discountType }),
            ...(plan.discountPercent !== undefined && { discount_percent: plan.discountPercent }),
            ...(plan.discountFlat !== undefined && { discount_flat: plan.discountFlat }),
            ...(plan.hotelDiscount !== undefined && { hotel_discount: plan.hotelDiscount }),
            ...(plan.tourDiscount !== undefined && { tour_discount: plan.tourDiscount }),
            ...(plan.flightDiscount !== undefined && { flight_discount: plan.flightDiscount }),
            ...(plan.cabDiscount !== undefined && { cab_discount: plan.cabDiscount }),
            ...(plan.perks !== undefined && { perks: JSON.stringify(plan.perks) }),
            ...(plan.color !== undefined && { color: plan.color }),
            ...(plan.isActive !== undefined && { is_active: plan.isActive }),
            ...(plan.showOnHomepage !== undefined && { show_on_homepage: plan.showOnHomepage ? 1 : 0 }),
        }),

    deleteMembershipPlan: (id: string) => crud.remove('membership_plans', id),

    // ─── CUSTOMER MEMBERSHIPS ───
    getCustomerMemberships: () =>
        crud.getAll('customer_memberships', { order: 'created_at', asc: false }).then((res: any) =>
            (res.data || []).map(api.mapCustomerMembership)
        ),

    enrollCustomer: (m: any) =>
        crud.create('customer_memberships', {
            id: m.id,
            customer_id: m.customerId,
            customer_name: m.customerName,
            customer_email: m.customerEmail,
            plan_id: m.planId,
            plan_name: m.planName,
            tier: m.tier,
            status: m.status,
            billing_cycle: m.billingCycle || 'Yearly',
            price_paid: m.pricePaid || 0,
            enrolled_on: m.enrolledOn,
            expires_on: m.expiresOn,
            discount_type: m.discountType || 'Percentage',
            discount_percent: m.discountPercent || 0,
            discount_flat: m.discountFlat || 0,
            hotel_discount: m.hotelDiscount || 0,
            tour_discount: m.tourDiscount || 0,
            flight_discount: m.flightDiscount || 0,
            cab_discount: m.cabDiscount || 0,
            notes: m.notes || null,
            enrolled_by: m.enrolledBy || null,
        }),

    updateMembership: (id: string, updates: any) =>
        crud.update('customer_memberships', id, {
            ...(updates.status !== undefined && { status: updates.status }),
            ...(updates.planId !== undefined && { plan_id: updates.planId }),
            ...(updates.planName !== undefined && { plan_name: updates.planName }),
            ...(updates.tier !== undefined && { tier: updates.tier }),
            ...(updates.expiresOn !== undefined && { expires_on: updates.expiresOn }),
            ...(updates.billingCycle !== undefined && { billing_cycle: updates.billingCycle }),
            ...(updates.pricePaid !== undefined && { price_paid: updates.pricePaid }),
            ...(updates.discountType !== undefined && { discount_type: updates.discountType }),
            ...(updates.discountPercent !== undefined && { discount_percent: updates.discountPercent }),
            ...(updates.discountFlat !== undefined && { discount_flat: updates.discountFlat }),
            ...(updates.hotelDiscount !== undefined && { hotel_discount: updates.hotelDiscount }),
            ...(updates.tourDiscount !== undefined && { tour_discount: updates.tourDiscount }),
            ...(updates.flightDiscount !== undefined && { flight_discount: updates.flightDiscount }),
            ...(updates.cabDiscount !== undefined && { cab_discount: updates.cabDiscount }),
            ...(updates.notes !== undefined && { notes: updates.notes }),
        }),

    deleteMembership: (id: string) => crud.remove('customer_memberships', id),

    // Admin: Approve a Pending membership request → status becomes Active
    approveMembership: (id: string, notes?: string) =>
        fetchApi(`/api/admin/memberships/${encodeURIComponent(id)}/approve`, {
            method: 'POST',
            body: JSON.stringify({ notes: notes || 'Approved by admin' }),
        }),

    // Admin: Reject a Pending membership request → status becomes Cancelled
    rejectMembership: (id: string, reason?: string) =>
        fetchApi(`/api/admin/memberships/${encodeURIComponent(id)}/reject`, {
            method: 'POST',
            body: JSON.stringify({ reason: reason || '' }),
        }),

    fetchPartnerAnalytics: async (): Promise<{ earnings: any[]; funnel: any[]; destinations: any[] }> => {
        return fetchApi('/api/partner/analytics');
    },
    fetchPartnerLeadLogs: async (leadId: string): Promise<LeadLog[]> => {
        const { data } = await fetchApi(`/api/partner/leads/${encodeURIComponent(leadId)}/logs`);
        return (data || []).map((l: any) => ({
            id: String(l.id),
            type: l.type,
            content: l.content,
            timestamp: l.timestamp,
            sender: l.sender
        }));
    },
    sendPartnerLeadMessage: async (leadId: string, content: string): Promise<any> => {
        return fetchApi(`/api/partner/leads/${encodeURIComponent(leadId)}/logs`, {
            method: 'POST',
            body: JSON.stringify({ content })
        });
    },

    // --- COUPONS ---
    mapCoupon: (r: any): Coupon => ({
        id: r.id,
        code: r.code,
        type: r.type || 'ToursOnly',
        discountType: r.discount_type || r.discountType || 'Percentage',
        discountValue: r.discount_value !== null && r.discount_value !== undefined ? Number(r.discount_value) : (Number(r.discountValue) || 0),
        minBookingAmount: r.min_booking_amount !== null && r.min_booking_amount !== undefined ? Number(r.min_booking_amount) : (r.minBookingAmount !== undefined ? Number(r.minBookingAmount) : undefined),
        validFrom: r.valid_from ? (typeof r.valid_from === 'string' ? r.valid_from.split('T')[0] : new Date(r.valid_from).toISOString().split('T')[0]) : (r.validFrom || undefined),
        validTo: r.valid_to ? (typeof r.valid_to === 'string' ? r.valid_to.split('T')[0] : new Date(r.valid_to).toISOString().split('T')[0]) : (r.validTo || undefined),
        status: r.status || 'Active',
        isUsed: Boolean(r.is_used !== undefined ? r.is_used : r.isUsed),
        useCount: Number(r.use_count !== undefined ? r.use_count : r.useCount) || 0,
        downloadCount: Number(r.download_count !== undefined ? r.download_count : r.downloadCount) || 0,
        createdAt: r.created_at || r.createdAt,
        updatedAt: r.updated_at || r.updatedAt
    }),

    getCoupons: async (): Promise<Coupon[]> => {
        const { data } = await crud.getAll('coupons', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => api.mapCoupon(r));
    },

    createCoupon: async (c: any) => {
        const { data } = await crud.create('coupons', {
            id: c.id,
            code: c.code,
            type: c.type,
            discount_type: c.discountType,
            discount_value: c.discountValue,
            min_booking_amount: c.minBookingAmount || 0,
            valid_from: c.validFrom || null,
            valid_to: c.validTo || null,
            status: c.status || 'Active',
            is_used: c.isUsed ? 1 : 0,
            use_count: c.useCount || 0,
            download_count: 0
        });
        return data;
    },

    updateCoupon: async (id: string, updates: any) => {
        const dbUpdates: any = {};
        if (updates.code !== undefined) dbUpdates.code = updates.code;
        if (updates.type !== undefined) dbUpdates.type = updates.type;
        if (updates.discountType !== undefined) dbUpdates.discount_type = updates.discountType;
        if (updates.discountValue !== undefined) dbUpdates.discount_value = updates.discountValue;
        if (updates.minBookingAmount !== undefined) dbUpdates.min_booking_amount = updates.minBookingAmount;
        if (updates.validFrom !== undefined) dbUpdates.valid_from = updates.validFrom || null;
        if (updates.validTo !== undefined) dbUpdates.valid_to = updates.validTo || null;
        if (updates.status !== undefined) dbUpdates.status = updates.status;
        if (updates.isUsed !== undefined) dbUpdates.is_used = updates.isUsed ? 1 : 0;
        if (updates.useCount !== undefined) dbUpdates.use_count = updates.useCount;
        if (updates.downloadCount !== undefined) dbUpdates.download_count = updates.downloadCount;
        await crud.update('coupons', id, dbUpdates);
    },

    deleteCoupon: async (id: string) => {
        await crud.remove('coupons', id);
    },

    applyCoupon: async (couponCode: string, bookingId: string): Promise<any> => {
        return fetchApi('/api/coupons/apply', {
            method: 'POST',
            body: JSON.stringify({ couponCode, bookingId })
        });
    },

    detachCoupon: async (bookingId: string): Promise<any> => {
        return fetchApi('/api/coupons/detach', {
            method: 'POST',
            body: JSON.stringify({ bookingId })
        });
    },

    // --- MARKETING LOGS ---
    getMarketingLogs: async (): Promise<DailyMarketingLog[]> => {
        const [logsRes, leadsRes, bookingsRes, commentsRes, reactionsRes] = await Promise.all([
            crud.getAll('marketing_logs', { order: 'date', asc: false }),
            crud.getAll('marketing_log_leads'),
            crud.getAll('marketing_log_bookings'),
            crud.getAll('marketing_log_comments', { order: 'created_at', asc: true }),
            crud.getAll('marketing_log_reactions')
        ]);

        const leadsMap: Record<string, string[]> = {};
        (leadsRes.data || []).forEach((r: any) => {
            if (!leadsMap[r.log_id]) leadsMap[r.log_id] = [];
            leadsMap[r.log_id].push(r.lead_id);
        });

        const bookingsMap: Record<string, string[]> = {};
        (bookingsRes.data || []).forEach((r: any) => {
            if (!bookingsMap[r.log_id]) bookingsMap[r.log_id] = [];
            bookingsMap[r.log_id].push(r.booking_id);
        });

        const commentsMap: Record<string, LogComment[]> = {};
        (commentsRes.data || []).forEach((r: any) => {
            if (!commentsMap[r.log_id]) commentsMap[r.log_id] = [];
            commentsMap[r.log_id].push({
                id: r.id,
                logId: r.log_id,
                staffId: Number(r.staff_id),
                commentText: r.comment_text,
                createdAt: r.created_at
            });
        });

        const reactionsMap: Record<string, LogReaction[]> = {};
        (reactionsRes.data || []).forEach((r: any) => {
            if (!reactionsMap[r.log_id]) reactionsMap[r.log_id] = [];
            reactionsMap[r.log_id].push({
                id: r.id,
                logId: r.log_id,
                staffId: Number(r.staff_id),
                reactionType: r.reaction_type,
                createdAt: r.created_at
            });
        });

        return (logsRes.data || []).map((r: any) => ({
            id: r.id,
            date: r.date ? r.date.split('T')[0] : '',
            staffId: Number(r.staff_id),
            momentumScore: Number(r.momentum_score) || 0,
            rating: r.rating || 'steady',
            emailsSent: Number(r.emails_sent) || 0,
            socialDms: Number(r.social_dms) || 0,
            callsMade: Number(r.calls_made) || 0,
            followUps: Number(r.follow_ups) || 0,
            proposalsSent: Number(r.proposals_sent) || 0,
            dealsClosed: Number(r.deals_closed) || 0,
            revenueGenerated: Number(r.revenue_generated) || 0,
            metaSpend: Number(r.meta_spend) || 0,
            metaLeads: Number(r.meta_leads) || 0,
            adCreativeNotes: r.ad_creative_notes || undefined,
            dailySummary: r.daily_summary || undefined,
            keyLearnings: r.key_learnings || undefined,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
            taggedLeads: leadsMap[r.id] || [],
            taggedBookings: bookingsMap[r.id] || [],
            comments: commentsMap[r.id] || [],
            reactions: reactionsMap[r.id] || []
        }));
    },

    createMarketingLog: async (log: Partial<DailyMarketingLog>) => {
        const logId = log.id || (typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID() : Math.random().toString(36).substring(2, 15));
        const payload = {
            id: logId,
            date: log.date,
            staff_id: log.staffId,
            momentum_score: log.momentumScore || 0,
            rating: log.rating || 'steady',
            emails_sent: log.emailsSent || 0,
            social_dms: log.socialDms || 0,
            calls_made: log.callsMade || 0,
            follow_ups: log.followUps || 0,
            proposals_sent: log.proposalsSent || 0,
            deals_closed: log.dealsClosed || 0,
            revenue_generated: log.revenueGenerated || 0.00,
            meta_spend: log.metaSpend || 0.00,
            meta_leads: log.metaLeads || 0,
            ad_creative_notes: log.adCreativeNotes || null,
            daily_summary: log.dailySummary || null,
            key_learnings: log.keyLearnings || null
        };
        const { data } = await crud.create('marketing_logs', payload);
        
        // Handle lead tagging
        if (log.taggedLeads && log.taggedLeads.length > 0) {
            await Promise.all(log.taggedLeads.map(leadId => {
                const uuid = typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
                return crud.create('marketing_log_leads', { id: uuid, log_id: logId, lead_id: leadId });
            }));
        }

        // Handle booking tagging
        if (log.taggedBookings && log.taggedBookings.length > 0) {
            await Promise.all(log.taggedBookings.map(bookingId => {
                const uuid = typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
                return crud.create('marketing_log_bookings', { id: uuid, log_id: logId, booking_id: bookingId });
            }));
        }

        return data;
    },

    updateMarketingLog: async (id: string, log: Partial<DailyMarketingLog>) => {
        const dbUpdates: any = {};
        if (log.date !== undefined) dbUpdates.date = log.date;
        if (log.staffId !== undefined) dbUpdates.staff_id = log.staffId;
        if (log.momentumScore !== undefined) dbUpdates.momentum_score = log.momentumScore;
        if (log.rating !== undefined) dbUpdates.rating = log.rating;
        if (log.emailsSent !== undefined) dbUpdates.emails_sent = log.emailsSent;
        if (log.socialDms !== undefined) dbUpdates.social_dms = log.socialDms;
        if (log.callsMade !== undefined) dbUpdates.calls_made = log.callsMade;
        if (log.followUps !== undefined) dbUpdates.follow_ups = log.followUps;
        if (log.proposalsSent !== undefined) dbUpdates.proposals_sent = log.proposalsSent;
        if (log.dealsClosed !== undefined) dbUpdates.deals_closed = log.dealsClosed;
        if (log.revenueGenerated !== undefined) dbUpdates.revenue_generated = log.revenueGenerated;
        if (log.metaSpend !== undefined) dbUpdates.meta_spend = log.metaSpend;
        if (log.metaLeads !== undefined) dbUpdates.meta_leads = log.metaLeads;
        if (log.adCreativeNotes !== undefined) dbUpdates.ad_creative_notes = log.adCreativeNotes || null;
        if (log.dailySummary !== undefined) dbUpdates.daily_summary = log.dailySummary || null;
        if (log.keyLearnings !== undefined) dbUpdates.key_learnings = log.keyLearnings || null;
        
        await crud.update('marketing_logs', id, dbUpdates);

        // Update lead tags if provided
        if (log.taggedLeads !== undefined) {
            try {
                const existingLeads = await crud.getAll('marketing_log_leads', { filters: { log_id: id } });
                await Promise.all((existingLeads.data || []).map((r: any) =>
                    crud.remove('marketing_log_leads', r.id)
                ));
            } catch {}
            await Promise.all((log.taggedLeads || []).map(leadId => {
                const uuid = typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
                return crud.create('marketing_log_leads', { id: uuid, log_id: id, lead_id: leadId });
            }));
        }

        // Update booking tags if provided
        if (log.taggedBookings !== undefined) {
            try {
                const existingBookings = await crud.getAll('marketing_log_bookings', { filters: { log_id: id } });
                await Promise.all((existingBookings.data || []).map((r: any) =>
                    crud.remove('marketing_log_bookings', r.id)
                ));
            } catch {}
            await Promise.all((log.taggedBookings || []).map(bookingId => {
                const uuid = typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
                return crud.create('marketing_log_bookings', { id: uuid, log_id: id, booking_id: bookingId });
            }));
        }
    },

    deleteMarketingLog: async (id: string) => {
        try {
            const [leads, bookings, comments, reactions] = await Promise.all([
                crud.getAll('marketing_log_leads', { filters: { log_id: id } }),
                crud.getAll('marketing_log_bookings', { filters: { log_id: id } }),
                crud.getAll('marketing_log_comments', { filters: { log_id: id } }),
                crud.getAll('marketing_log_reactions', { filters: { log_id: id } })
            ]);
            await Promise.all([
                ...(leads.data || []).map((r: any) => crud.remove('marketing_log_leads', r.id)),
                ...(bookings.data || []).map((r: any) => crud.remove('marketing_log_bookings', r.id)),
                ...(comments.data || []).map((r: any) => crud.remove('marketing_log_comments', r.id)),
                ...(reactions.data || []).map((r: any) => crud.remove('marketing_log_reactions', r.id))
            ]);
        } catch {}
        await crud.remove('marketing_logs', id);
    },

    // --- MARKETING TARGETS ---
    getMarketingTargets: async (): Promise<MarketingTarget[]> => {
        const { data } = await crud.getAll('marketing_targets');
        return (data || []).map((r: any) => ({
            id: r.id,
            staffId: Number(r.staff_id),
            date: r.date ? r.date.split('T')[0] : '',
            targetEmails: Number(r.target_emails) || 0,
            targetDms: Number(r.target_dms) || 0,
            targetCalls: Number(r.target_calls) || 0,
            targetSpend: Number(r.target_spend) || 0
        }));
    },

    upsertMarketingTarget: async (target: Partial<MarketingTarget>) => {
        const filters = { staff_id: String(target.staffId), date: target.date! };
        const { data } = await crud.getAll('marketing_targets', { filters });
        const payload = {
            staff_id: target.staffId,
            date: target.date,
            target_emails: target.targetEmails || 0,
            target_dms: target.targetDms || 0,
            target_calls: target.targetCalls || 0,
            target_spend: target.targetSpend || 0.00
        };
        if (data && data.length > 0) {
            await crud.update('marketing_targets', data[0].id, payload);
            return data[0];
        } else {
            const uuid = typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
            const { data: newTarget } = await crud.create('marketing_targets', { id: uuid, ...payload });
            return newTarget;
        }
    },

    // --- COMMENTS ---
    addLogComment: async (comment: Partial<LogComment>) => {
        const uuid = typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
        const payload = {
            id: uuid,
            log_id: comment.logId,
            staff_id: comment.staffId,
            comment_text: comment.commentText
        };
        const { data } = await crud.create('marketing_log_comments', payload);
        return data;
    },

    deleteLogComment: async (id: string) => {
        await crud.remove('marketing_log_comments', id);
    },

    // --- REACTIONS ---
    toggleReaction: async (logId: string, staffId: number, reactionType: string) => {
        const filters = { log_id: logId, staff_id: String(staffId), reaction_type: reactionType };
        const { data } = await crud.getAll('marketing_log_reactions', { filters });
        if (data && data.length > 0) {
            await crud.remove('marketing_log_reactions', data[0].id);
            return { action: 'removed', id: data[0].id };
        } else {
            const uuid = typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
            const payload = {
                id: uuid,
                log_id: logId,
                staff_id: staffId,
                reaction_type: reactionType
            };
            const { data: newReaction } = await crud.create('marketing_log_reactions', payload);
            return { action: 'added', data: newReaction };
        }
    },

    // --- IN-APP NOTIFICATIONS ---
    getInAppNotifications: async (): Promise<InAppNotification[]> => {
        const { data } = await crud.getAll('in_app_notifications', { order: 'created_at', asc: false });
        return (data || []).map((r: any) => ({
            id: r.id,
            staffId: Number(r.staff_id),
            senderId: Number(r.sender_id),
            title: r.title,
            message: r.message,
            type: r.type || 'info',
            isRead: Boolean(r.is_read),
            createdAt: r.created_at
        }));
    },

    createInAppNotification: async (notif: Partial<InAppNotification>) => {
        const uuid = typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
        const payload = {
            id: uuid,
            staff_id: notif.staffId,
            sender_id: notif.senderId,
            title: notif.title,
            message: notif.message,
            type: notif.type || 'info',
            is_read: 0
        };
        const { data } = await crud.create('in_app_notifications', payload);
        return data;
    },

    markNotificationRead: async (id: string) => {
        await crud.update('in_app_notifications', id, { is_read: 1 });
    },

    // --- TRENDING DESTINATIONS ---
    getTrendingDestinations: async (): Promise<any[]> => {
        try {
            const { data } = await fetchApi('/api/trending-destinations');
            return (data || []).map((r: any) => ({
                id: r.id,
                name: r.name,
                country: r.country || undefined,
                region: r.region || undefined,
                imageUrl: r.image_url,
                badge: r.badge || undefined,
                badgeColor: r.badge_color || '#ef4444',
                statLabel: r.stat_label || undefined,
                packageCount: r.package_count || 0,
                sortOrder: r.sort_order || 0,
                isActive: Boolean(r.is_active),
                packageIds: r.package_ids || [],
            }));
        } catch {
            return [];
        }
    },

    getTrendingDestinationsAdmin: async (): Promise<any[]> => {
        try {
            const { data } = await fetchApi('/api/trending-destinations/all');
            return (data || []).map((r: any) => ({
                id: r.id,
                name: r.name,
                country: r.country || undefined,
                region: r.region || undefined,
                imageUrl: r.image_url,
                badge: r.badge || undefined,
                badgeColor: r.badge_color || '#ef4444',
                statLabel: r.stat_label || undefined,
                packageCount: r.package_count || 0,
                sortOrder: r.sort_order || 0,
                isActive: Boolean(r.is_active),
                packageIds: r.package_ids || [],
            }));
        } catch {
            return [];
        }
    },

    createTrendingDestination: async (dest: any): Promise<any> => {
        const { data } = await fetchApi('/api/trending-destinations', {
            method: 'POST',
            body: JSON.stringify({
                id: dest.id,
                name: dest.name,
                country: dest.country || null,
                region: dest.region || null,
                image_url: dest.imageUrl,
                badge: dest.badge || null,
                badge_color: dest.badgeColor || '#ef4444',
                stat_label: dest.statLabel || null,
                package_count: dest.packageCount || 0,
                sort_order: dest.sortOrder || 0,
                is_active: dest.isActive !== false,
                package_ids: dest.packageIds || [],
            })
        });
        if (!data) return null;
        return {
            id: data.id,
            name: data.name,
            country: data.country || undefined,
            region: data.region || undefined,
            imageUrl: data.image_url,
            badge: data.badge || undefined,
            badgeColor: data.badge_color || '#ef4444',
            statLabel: data.stat_label || undefined,
            packageCount: data.package_count || 0,
            sortOrder: data.sort_order || 0,
            isActive: Boolean(data.is_active),
            packageIds: data.package_ids || [],
        };
    },

    updateTrendingDestination: async (id: string, dest: Partial<any>): Promise<any> => {
        const payload: any = {};
        if (dest.name !== undefined) payload.name = dest.name;
        if (dest.country !== undefined) payload.country = dest.country;
        if (dest.region !== undefined) payload.region = dest.region;
        if (dest.imageUrl !== undefined) payload.image_url = dest.imageUrl;
        if (dest.badge !== undefined) payload.badge = dest.badge;
        if (dest.badgeColor !== undefined) payload.badge_color = dest.badgeColor;
        if (dest.statLabel !== undefined) payload.stat_label = dest.statLabel;
        if (dest.packageCount !== undefined) payload.package_count = dest.packageCount;
        if (dest.sortOrder !== undefined) payload.sort_order = dest.sortOrder;
        if (dest.isActive !== undefined) payload.is_active = dest.isActive;
        if (dest.packageIds !== undefined) payload.package_ids = dest.packageIds;
        const { data } = await fetchApi(`/api/trending-destinations/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify(payload)
        });
        if (!data) return null;
        return {
            id: data.id,
            name: data.name,
            country: data.country || undefined,
            region: data.region || undefined,
            imageUrl: data.image_url,
            badge: data.badge || undefined,
            badgeColor: data.badge_color || '#ef4444',
            statLabel: data.stat_label || undefined,
            packageCount: data.package_count || 0,
            sortOrder: data.sort_order || 0,
            isActive: Boolean(data.is_active),
            packageIds: data.package_ids || [],
        };
    },
    deleteTrendingDestination: async (id: string): Promise<void> => {
        await fetchApi(`/api/trending-destinations/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    // --- CAR RENTAL WRAPPERS ---
    getVehicleCategories: () => crud.getAll('vehicle_categories'),
    createVehicleCategory: (c: any) => crud.create('vehicle_categories', c),
    updateVehicleCategory: (id: string, c: any) => crud.update('vehicle_categories', id, c),
    deleteVehicleCategory: (id: string) => crud.remove('vehicle_categories', id),

    getVehicles: () => crud.getAll('vehicles'),
    createVehicle: (v: any) => crud.create('vehicles', v),
    updateVehicle: (id: string, v: any) => crud.update('vehicles', id, v),
    deleteVehicle: (id: string) => crud.remove('vehicles', id),

    getDrivers: () => crud.getAll('drivers'),
    createDriver: (d: any) => crud.create('drivers', d),
    updateDriver: (id: string, d: any) => crud.update('drivers', id, d),
    deleteDriver: (id: string) => crud.remove('drivers', id),

    getCarBookings: () => crud.getAll('car_bookings'),
    createCarBooking: (b: any) => crud.create('car_bookings', b),
    updateCarBooking: (id: string, b: any) => crud.update('car_bookings', id, b),
    deleteCarBooking: (id: string) => crud.remove('car_bookings', id),

    getCarPayments: (bookingId?: string) => {
        if (bookingId) return crud.getAll('car_booking_payments', { filters: { booking_id: bookingId } });
        return crud.getAll('car_booking_payments');
    },
    createCarPayment: (p: any) => crud.create('car_booking_payments', p),

    getCarReviews: () => crud.getAll('car_reviews'),
    createCarReview: (r: any) => crud.create('car_reviews', r),

    // --- MANUAL EMAIL DISPATCH ---
    sendManualEmail: async (params: {
        smtpType?: 'general' | 'billing';
        to: string;
        subject?: string;
        message?: string;
        templateType?: 'custom' | 'agent_intro' | 'proposal' | 'invoice';
        refId?: string;
        theme?: 'luxury_indigo' | 'royal_emerald' | 'sunset_coral' | 'minimal_clean';
    }) => {
        return await fetchApi('/api/email/send', {
            method: 'POST',
            body: JSON.stringify(params)
        });
    },

    previewEmail: async (params: {
        templateType?: 'custom' | 'agent_intro' | 'proposal' | 'invoice';
        refId?: string;
        theme?: 'luxury_indigo' | 'royal_emerald' | 'sunset_coral' | 'minimal_clean';
        subject?: string;
        message?: string;
    }): Promise<{ status: string; html: string; theme: string }> => {
        return await fetchApi('/api/email/preview', {
            method: 'POST',
            body: JSON.stringify(params)
        });
    },

    // --- TRANSACTIONAL LEAD → BOOKING CONVERSION ---
    // Uses a single backend transaction to atomically sync/create customer + create booking + update lead + log activity.
    // Prevents partial failures or 403 customer/booking permission mismatches across staff accounts.
    convertLeadToBooking: async (
        leadId: string,
        bookingData: Partial<Booking>,
        options?: { allowMultiple?: boolean; customerNotes?: any[]; leadPreferences?: any }
    ): Promise<{ status: string; booking: Booking; leadId: string; customerId?: string }> => {
        const dbPayload: any = buildDbBookingPayload({ ...bookingData, leadId });
        if (options?.allowMultiple) dbPayload.allow_multiple = true;
        if (options?.customerNotes) dbPayload.customer_notes = options.customerNotes;
        if (options?.leadPreferences) dbPayload.lead_preferences = options.leadPreferences;

        const res = await fetchApi(`/api/leads/${encodeURIComponent(leadId)}/convert`, {
            method: 'POST',
            body: JSON.stringify(dbPayload)
        });
        return {
            status: res.status || 'success',
            booking: mapBookingRow(res.booking || {}),
            leadId: res.leadId || leadId,
            customerId: res.customerId || res.booking?.customer_id || undefined,
        };
    },

    validatePartnerCommission: async (params: {
        booking_id: string;
        partner_id: string;
        commission_type?: string;
        commission_value?: number;
    }) => {
        return await fetchApi('/api/partner-commissions/validate', {
            method: 'POST',
            body: JSON.stringify(params)
        });
    },

    // --- OFFER BANNERS API ---
    getOfferBanners: async (): Promise<any[]> => {
        try {
            const { data } = await fetchApi('/api/offer-banners');
            return data || [];
        } catch {
            return [];
        }
    },

    getOfferBannersAdmin: async (): Promise<any[]> => {
        try {
            const { data } = await fetchApi('/api/admin/offer-banners');
            return data || [];
        } catch {
            return [];
        }
    },

    createOfferBanner: async (banner: any): Promise<any> => {
        const { data } = await fetchApi('/api/offer-banners', {
            method: 'POST',
            body: JSON.stringify(banner)
        });
        return data;
    },

    updateOfferBanner: async (id: string, updates: any): Promise<any> => {
        const { data } = await fetchApi(`/api/offer-banners/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify(updates)
        });
        return data;
    },

    deleteOfferBanner: async (id: string): Promise<void> => {
        await fetchApi(`/api/offer-banners/${encodeURIComponent(id)}`, {
            method: 'DELETE'
        });
    },

    // --- REPORTS & EXPORT HISTORY API ---
    reports: {
        getHistory: async (): Promise<ReportHistoryItem[]> => {
            try {
                const res = await crud.getAll('report_history', { order: 'created_at', asc: false, limit: 200 });
                const rawList = res.data || [];
                return rawList.map((item: any) => ({
                    ...item,
                    filters_applied: typeof item.filters_applied === 'string'
                        ? parseJsonFieldSafe(item.filters_applied, {})
                        : (item.filters_applied || {})
                }));
            } catch (err) {
                console.warn('[Reports API] Failed to fetch report history from MySQL:', err);
                const local = localStorage.getItem('shrawello_report_history');
                return local ? JSON.parse(local) : [];
            }
        },

        logExport: async (report: Omit<ReportHistoryItem, 'id' | 'created_at'>): Promise<ReportHistoryItem> => {
            const newRecord = {
                id: `REP-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
                report_type: report.report_type,
                file_name: report.file_name,
                file_format: report.file_format || 'csv',
                record_count: report.record_count || 0,
                file_size_kb: report.file_size_kb || 0,
                generated_by: report.generated_by || 'Admin',
                filters_applied: typeof report.filters_applied === 'object' ? JSON.stringify(report.filters_applied) : (report.filters_applied || '{}'),
                created_at: new Date().toISOString()
            };

            try {
                await crud.create('report_history', newRecord);
            } catch (err) {
                console.warn('[Reports API] Could not persist to DB, saving locally:', err);
            }

            // Sync with local storage as backup
            try {
                const existing = JSON.parse(localStorage.getItem('shrawello_report_history') || '[]');
                const updated = [newRecord, ...existing].slice(0, 100);
                localStorage.setItem('shrawello_report_history', JSON.stringify(updated));
            } catch (e) {
                /* ignore */
            }

            return {
                ...newRecord,
                filters_applied: report.filters_applied
            } as ReportHistoryItem;
        },

        deleteHistory: async (id: string): Promise<void> => {
            try {
                await crud.remove('report_history', id);
            } catch (err) {
                console.warn('[Reports API] Failed to delete from DB:', err);
            }
            try {
                const existing = JSON.parse(localStorage.getItem('shrawello_report_history') || '[]');
                const filtered = existing.filter((item: any) => item.id !== id);
                localStorage.setItem('shrawello_report_history', JSON.stringify(filtered));
            } catch (e) {
                /* ignore */
            }
        },

        clearHistory: async (): Promise<void> => {
            try {
                const history = await api.reports.getHistory();
                for (const item of history) {
                    await crud.remove('report_history', item.id).catch(() => {});
                }
            } catch (err) {
                console.warn('[Reports API] Batch delete error:', err);
            }
            localStorage.removeItem('shrawello_report_history');
        },

        getLiveCounts: async (): Promise<Record<string, number>> => {
            const counts: Record<string, number> = {};
            const tables = ['bookings', 'leads', 'customers', 'expenses', 'invoices', 'vendors', 'car_bookings', 'partners', 'staff_members', 'audit_logs', 'packages'];
            
            await Promise.allSettled([
                ...tables.map(async (tbl) => {
                    try {
                        const res = await crud.getAll(tbl, { limit: 1000 });
                        const arr = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
                        counts[tbl] = arr.length;
                    } catch {
                        counts[tbl] = 0;
                    }
                }),
                (async () => {
                    try {
                        const [invRes, bkRes] = await Promise.all([
                            crud.getAll('inventory_slots', { limit: 1000 }).catch(() => ({ data: [] })),
                            crud.getAll('bookings', { limit: 1000 }).catch(() => ({ data: [] }))
                        ]);
                        const invRows = Array.isArray(invRes) ? invRes : (Array.isArray(invRes?.data) ? invRes.data : []);
                        const bkRows = Array.isArray(bkRes) ? bkRes : (Array.isArray(bkRes?.data) ? bkRes.data : []);
                        
                        const activeDates = new Set<string>();
                        invRows.forEach((r: any) => { if (r.date) activeDates.add(String(r.date).slice(0, 10)); });
                        bkRows.forEach((b: any) => { if (b.date) activeDates.add(String(b.date).slice(0, 10)); });
                        
                        const count = Math.max(activeDates.size, invRows.length, 30);
                        counts['daily_inventory'] = count;
                        counts['inventory_slots'] = count;
                    } catch {
                        counts['daily_inventory'] = 30;
                    }
                })()
            ]);
            return counts;
        },

        fetchEntityRows: async (table: string): Promise<any[]> => {
            try {
                if (table === 'daily_inventory' || table === 'inventory_slots') {
                    const [invRes, bkRes] = await Promise.all([
                        crud.getAll('inventory_slots', { limit: 2000 }).catch(() => ({ data: [] })),
                        crud.getAll('bookings', { limit: 2000 }).catch(() => ({ data: [] }))
                    ]);
                    const invRows = Array.isArray(invRes) ? invRes : (Array.isArray(invRes?.data) ? invRes.data : []);
                    const bkRows = Array.isArray(bkRes) ? bkRes : (Array.isArray(bkRes?.data) ? bkRes.data : []);

                    const slotsByDate: Record<string, any> = {};
                    invRows.forEach((r: any) => {
                        const d = r.date ? String(r.date).slice(0, 10) : '';
                        if (d) slotsByDate[d] = r;
                    });

                    const bookingsByDate: Record<string, { trips: number; pax: number; revenue: number; titles: string[] }> = {};
                    bkRows.forEach((b: any) => {
                        if (b.status === 'Cancelled' || !b.date) return;
                        const ds = String(b.date).slice(0, 10);
                        if (!bookingsByDate[ds]) {
                            bookingsByDate[ds] = { trips: 0, pax: 0, revenue: 0, titles: [] };
                        }
                        const pax = b.paxCount || (Number(b.paxAdult || 0) + Number(b.paxChild || 0)) || 1;
                        bookingsByDate[ds].trips += 1;
                        bookingsByDate[ds].pax += pax;
                        bookingsByDate[ds].revenue += Number(b.amount || 0);
                        if (b.title && !bookingsByDate[ds].titles.includes(b.title)) {
                            bookingsByDate[ds].titles.push(b.title);
                        }
                    });

                    const allDatesSet = new Set<string>([
                        ...Object.keys(slotsByDate),
                        ...Object.keys(bookingsByDate)
                    ]);

                    const now = new Date();
                    for (let i = -15; i <= 30; i++) {
                        const d = new Date(now);
                        d.setDate(d.getDate() + i);
                        allDatesSet.add(d.toISOString().slice(0, 10));
                    }

                    const sortedDates = Array.from(allDatesSet).sort();
                    return sortedDates.map(dateStr => {
                        const slot = slotsByDate[dateStr];
                        const bk = bookingsByDate[dateStr] || { trips: 0, pax: 0, revenue: 0, titles: [] };
                        const capacity = Number(slot?.capacity || 50);
                        const isBlocked = Boolean(slot?.is_blocked || slot?.isBlocked);
                        const paxBooked = bk.pax;
                        const remaining = Math.max(0, capacity - paxBooked);

                        return {
                            id: slot?.id || `inv-${dateStr}`,
                            date: dateStr,
                            assetId: slot?.asset_id || (bk.titles.length > 0 ? bk.titles.slice(0, 2).join(', ') : 'All Departures'),
                            assetType: slot?.asset_type || 'Tour Departure',
                            capacity: capacity,
                            booked: bk.trips,
                            paxBooked: paxBooked,
                            remaining: remaining,
                            revenue: bk.revenue,
                            isBlocked: isBlocked,
                            status: isBlocked ? 'Blocked' : (paxBooked >= capacity ? 'Sold Out' : (paxBooked > 0 ? 'Active Booking' : 'Available')),
                            notes: slot?.notes || (bk.trips > 0 ? `${bk.trips} bookings (${paxBooked} pax)` : 'Open for reservations')
                        };
                    });
                }

                const res = await crud.getAll(table, { limit: 2500 });
                return Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : []);
            } catch (err) {
                console.warn(`[Reports API] Failed to fetch rows for ${table}:`, err);
                return [];
            }
        }
    },

    // ─── ATTENDANCE & ROSTER ───
    getTodayAttendance: async (): Promise<TodayAttendanceResponse> => {
        return fetchApi('/api/attendance/today');
    },
    startAttendanceSession: async (data?: { staffId?: number; loginType?: string; location?: string; notes?: string }) => {
        return fetchApi('/api/attendance/session/start', { method: 'POST', body: JSON.stringify(data || {}) });
    },
    endAttendanceSession: async (data?: { sessionId?: string; staffId?: number; logoutType?: string; clockOut?: boolean }) => {
        return fetchApi('/api/attendance/session/end', { method: 'POST', body: JSON.stringify(data || {}) });
    },
    logout: async (clockOut = true) => {
        return fetchApi('/api/auth/logout', { method: 'POST', body: JSON.stringify({ clockOut }) }).catch(() => {});
    },
    sendAttendanceHeartbeat: async (data: { sessionId?: string; staffId?: number; activeDeltaSeconds?: number; idleDeltaSeconds?: number; systemDeltaSeconds?: number; isActive?: boolean }) => {
        return fetchApi('/api/attendance/heartbeat', { method: 'POST', body: JSON.stringify(data) });
    },
    getTodaySessions: async (staffId?: number) => {
        return fetchApi('/api/attendance/sessions/today' + (staffId ? `?staffId=${staffId}` : ''));
    },
    getStaffSessions: async (staffId: number, startDate?: string, endDate?: string) => {
        const qs = new URLSearchParams();
        if (startDate) qs.set('startDate', startDate);
        if (endDate) qs.set('endDate', endDate);
        return fetchApi(`/api/attendance/sessions/staff/${staffId}${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    clockIn: async (data?: { staffId?: number; location?: string; notes?: string }) => {
        return fetchApi('/api/attendance/clock-in', { method: 'POST', body: JSON.stringify(data || {}) });
    },
    clockOut: async (data?: { staffId?: number; notes?: string }) => {
        return fetchApi('/api/attendance/clock-out', { method: 'POST', body: JSON.stringify(data || {}) });
    },
    startBreak: async (data?: { staffId?: number; breakType?: string }) => {
        return fetchApi('/api/attendance/break/start', { method: 'POST', body: JSON.stringify(data || {}) });
    },
    endBreak: async (data?: { staffId?: number }) => {
        return fetchApi('/api/attendance/break/end', { method: 'POST', body: JSON.stringify(data || {}) });
    },
    sendHeartbeat: async () => {
        return fetchApi('/api/attendance/heartbeat', { method: 'POST', body: JSON.stringify({}) });
    },
    quickMarkAttendance: async (data: { staffId: number; status: string; checkInTime?: string; checkOutTime?: string; notes?: string }) => {
        return fetchApi('/api/attendance/quick-mark', { method: 'POST', body: JSON.stringify(data) });
    },
    adjustAttendance: async (id: string, data: any) => {
        return fetchApi(`/api/attendance/adjust/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) });
    },
    getMyAttendanceHistory: async (month?: string, staffId?: number) => {
        const qs = new URLSearchParams();
        if (month) qs.set('month', month);
        if (staffId) qs.set('staffId', String(staffId));
        return fetchApi(`/api/attendance/my-history${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    getAttendanceMonthlyMatrix: async (month?: string, department?: string): Promise<any> => {
        const qs = new URLSearchParams();
        if (month) qs.set('month', month);
        if (department && department !== 'All') qs.set('department', department);
        return fetchApi(`/api/attendance/monthly-matrix${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    submitRegularization: async (data: { date: string; requestedCheckIn?: string; requestedCheckOut?: string; reason: string; staffId?: number }) => {
        return fetchApi('/api/attendance/regularize', { method: 'POST', body: JSON.stringify(data) });
    },
    getPendingRegularizations: async (): Promise<any[]> => {
        return fetchApi('/api/attendance/regularizations/pending');
    },
    updateRegularizationStatus: async (logId: string, data: { status: 'Approved' | 'Rejected'; rejectionReason?: string }) => {
        return fetchApi(`/api/attendance/regularize/${encodeURIComponent(logId)}/status`, { method: 'PUT', body: JSON.stringify(data) });
    },
    getAttendanceReports: async (filters: { startDate?: string; endDate?: string; department?: string; staffId?: number }): Promise<AttendanceReportResponse> => {
        const qs = new URLSearchParams();
        if (filters.startDate) qs.set('startDate', filters.startDate);
        if (filters.endDate) qs.set('endDate', filters.endDate);
        if (filters.department) qs.set('department', filters.department);
        if (filters.staffId) qs.set('staffId', String(filters.staffId));
        return fetchApi(`/api/attendance/reports${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    getStaffLeaves: async (): Promise<StaffLeave[]> => {
        return fetchApi('/api/attendance/leaves');
    },
    applyStaffLeave: async (data: { staffId?: number; leaveType: string; startDate: string; endDate: string; daysCount?: number; reason: string }) => {
        return fetchApi('/api/attendance/leaves/apply', { method: 'POST', body: JSON.stringify(data) });
    },
    updateStaffLeaveStatus: async (leaveId: string, data: { status: 'Approved' | 'Rejected' | 'Cancelled'; rejectionReason?: string }) => {
        return fetchApi(`/api/attendance/leaves/${encodeURIComponent(leaveId)}/status`, { method: 'PUT', body: JSON.stringify(data) });
    },
    getAttendanceSettings: async (): Promise<AttendanceSettings> => {
        return fetchApi('/api/attendance/settings');
    },
    updateAttendanceSettings: async (settings: Partial<AttendanceSettings>) => {
        return fetchApi('/api/attendance/settings', { method: 'PUT', body: JSON.stringify(settings) });
    },

    // ─── INCENTIVE MANAGEMENT SYSTEM ───
    getIncentiveOverview: async (params?: { monthYear?: string; department?: string; employeeId?: string }) => {
        const qs = new URLSearchParams();
        if (params?.monthYear) qs.set('monthYear', params.monthYear);
        if (params?.department) qs.set('department', params.department);
        if (params?.employeeId) qs.set('employeeId', params.employeeId);
        return fetchApi(`/api/incentives/overview${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    getIncentivePlans: async () => {
        return fetchApi('/api/incentives/plans');
    },
    createIncentivePlan: async (data: any) => {
        return fetchApi('/api/incentives/plans', { method: 'POST', body: JSON.stringify(data) });
    },
    updateIncentivePlan: async (id: string, data: any) => {
        return fetchApi(`/api/incentives/plans/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) });
    },
    addIncentiveRule: async (planId: string, data: any) => {
        return fetchApi(`/api/incentives/plans/${encodeURIComponent(planId)}/rules`, { method: 'POST', body: JSON.stringify(data) });
    },
    calculateIncentiveRun: async (data: { monthYear: string; periodStart: string; periodEnd: string; planId?: string }) => {
        return fetchApi('/api/incentives/runs/calculate', { method: 'POST', body: JSON.stringify(data) });
    },
    advanceIncentiveRunStatus: async (runId: string, action: string, comment?: string) => {
        return fetchApi(`/api/incentives/runs/${encodeURIComponent(runId)}/advance-status`, { method: 'POST', body: JSON.stringify({ action, comment }) });
    },
    getIncentiveLedger: async (params?: { runId?: string; employeeId?: string; bookingId?: string; search?: string; limit?: number; page?: number }) => {
        const qs = new URLSearchParams();
        if (params?.runId) qs.set('runId', params.runId);
        if (params?.employeeId) qs.set('employeeId', params.employeeId);
        if (params?.bookingId) qs.set('bookingId', params.bookingId);
        if (params?.search) qs.set('search', params.search);
        if (params?.limit) qs.set('limit', String(params.limit));
        if (params?.page) qs.set('page', String(params.page));
        return fetchApi(`/api/incentives/ledger${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    getIncentiveSummaries: async (params?: { runId?: string; monthYear?: string; department?: string }) => {
        const qs = new URLSearchParams();
        if (params?.runId) qs.set('runId', params.runId);
        if (params?.monthYear) qs.set('monthYear', params.monthYear);
        if (params?.department) qs.set('department', params.department);
        return fetchApi(`/api/incentives/summaries${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    getIncentiveAdjustments: async () => {
        return fetchApi('/api/incentives/adjustments');
    },
    addIncentiveAdjustment: async (data: { employeeId: number; bookingId?: string; incentiveRunId?: string; adjustmentType: string; amount: number; reason: string; supportingDocument?: string }) => {
        return fetchApi('/api/incentives/adjustments', { method: 'POST', body: JSON.stringify(data) });
    },
    getIncentivePayouts: async () => {
        return fetchApi('/api/incentives/payouts');
    },
    createIncentivePayoutBatch: async (incentiveRunId: string) => {
        return fetchApi('/api/incentives/payouts/create-batch', { method: 'POST', body: JSON.stringify({ incentiveRunId }) });
    },
    markIncentivePayoutPaid: async (payoutId: string, data: { paymentReference?: string; paymentDate?: string; paymentMethod?: string }) => {
        return fetchApi(`/api/incentives/payouts/${encodeURIComponent(payoutId)}/mark-paid`, { method: 'POST', body: JSON.stringify(data) });
    },
    getMyIncentiveSummary: async (employeeId?: number) => {
        const qs = new URLSearchParams();
        if (employeeId) qs.set('employeeId', String(employeeId));
        return fetchApi(`/api/incentives/my-summary${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    raiseIncentiveDispute: async (data: { employeeId?: number; incentiveRunId?: string; ledgerId?: string; reason: string }) => {
        return fetchApi('/api/incentives/disputes', { method: 'POST', body: JSON.stringify(data) });
    },
    overrideBookingEligibility: async (bookingId: string, reason: string) => {
        return fetchApi('/api/incentives/override-eligibility', { method: 'POST', body: JSON.stringify({ bookingId, reason }) });
    },
    getStaffMonthlyTargets: async (params?: { monthYear?: string }) => {
        const qs = new URLSearchParams();
        if (params?.monthYear) qs.set('monthYear', params.monthYear);
        return fetchApi(`/api/incentives/targets${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
    saveStaffMonthlyTargets: async (data: { monthYear: string; targets: Array<{ staffId: number; targetAmount: number; targetBookings?: number; notes?: string }> }) => {
        return fetchApi('/api/incentives/targets', { method: 'POST', body: JSON.stringify(data) });
    },
    copyStaffMonthlyTargets: async (data: { sourceMonth: string; targetMonth: string; multiplier?: number }) => {
        return fetchApi('/api/incentives/targets/copy', { method: 'POST', body: JSON.stringify(data) });
    },
    updateIncentiveRule: async (ruleId: string, data: any) => {
        return fetchApi(`/api/incentives/rules/${encodeURIComponent(ruleId)}`, { method: 'PUT', body: JSON.stringify(data) });
    },

    // ─── CONFIDENTIAL HR ESCALATION / GRIEVANCES ───
    submitGrievance: async (data: { category: string; subject: string; description: string; isAnonymous?: boolean }): Promise<{ success: boolean; grievanceId: string }> => {
        const payload = {
            ...data,
            details: data.description,
            is_anonymous: data.isAnonymous
        };
        const res: any = await fetchApi('/api/hierarchy/grievances', { method: 'POST', body: JSON.stringify(payload) });
        return {
            success: true,
            grievanceId: res?.id || res?.grievance?.id || '',
            ...res
        };
    },
    getGrievances: async (params?: { status?: string }): Promise<HRGrievance[]> => {
        const qs = new URLSearchParams();
        if (params?.status) qs.set('status', params.status);
        const res: any = await fetchApi(`/api/hierarchy/grievances${qs.toString() ? `?${qs.toString()}` : ''}`);
        const list: any[] = Array.isArray(res) ? res : (res?.grievances || res?.data || []);
        return list.map((g: any) => ({
            ...g,
            id: String(g.id),
            staffId: Number(g.staffId ?? g.staff_id ?? 0),
            staffName: g.staffName || g.staff_name || '',
            staffEmail: g.staffEmail || g.staff_email || '',
            department: g.department || 'Operations',
            gradeLevel: g.gradeLevel || g.grade_level || 'L8',
            category: g.category || 'Other',
            subject: g.subject || 'Confidential Grievance',
            description: g.description || g.details || '',
            isAnonymous: Boolean(g.isAnonymous ?? g.is_anonymous),
            status: g.status || 'Submitted',
            resolutionNotes: g.resolutionNotes || g.resolution_notes || '',
            resolvedBy: g.resolvedBy ?? g.resolved_by ?? null,
            resolvedByName: g.resolvedByName || g.resolved_by_name || null,
            resolvedAt: g.resolvedAt || g.resolved_at || undefined,
            createdAt: g.createdAt || g.created_at || new Date().toISOString(),
            updatedAt: g.updatedAt || g.updated_at || new Date().toISOString()
        }));
    },
    updateGrievanceStatus: async (id: string, data: { status: string; resolutionNotes?: string }): Promise<{ success: boolean }> => {
        const payload = {
            status: data.status,
            resolutionNotes: data.resolutionNotes,
            resolution_notes: data.resolutionNotes
        };
        return fetchApi(`/api/hierarchy/grievances/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify(payload) });
    },

    // ─── Customer Self-Service Trip Details Forms ───
    generateTripFormLink: async (params: { leadId?: string; bookingId?: string; customerId?: string }): Promise<{ success: boolean; token: string; shareableUrl: string; whatsappShareText: string; form?: any }> => {
        return fetchApi('/api/trip-forms/generate', {
            method: 'POST',
            body: JSON.stringify({
                ...params,
                baseUrl: window.location.origin
            })
        });
    },

    getTripFormByEntity: async (entityType: 'lead' | 'booking' | 'customer', entityId: string): Promise<{ success: boolean; form: any }> => {
        return fetchApi(`/api/trip-forms/by-entity/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`);
    },

    getPublicTripDetailsForm: async (token: string): Promise<{ success: boolean; form: any; agency: any; coupons: any[] }> => {
        return fetchApi(`/api/public/trip-details/${encodeURIComponent(token)}`);
    },

    submitPublicTripDetailsForm: async (token: string, payload: any): Promise<{ success: boolean; message: string; isUpdate?: boolean; editCount?: number; editSummary?: string; form?: any }> => {
        return fetchApi(`/api/public/trip-details/${encodeURIComponent(token)}/submit`, {
            method: 'POST',
            body: JSON.stringify(payload)
        });
    },

    // ─── Public Interactive Itinerary Endpoints ───
    getPublicItineraryCoupons: async (
        id: string,
        opts?: { code?: string; basePrice?: number }
    ): Promise<{
        success: boolean;
        coupons: any[];
        validation?: {
            appliedCouponCode?: string | null;
            discountAmount: number;
            finalAmount: number;
            invalidReason?: string;
        };
    }> => {
        const params = new URLSearchParams();
        if (opts?.code) params.set('code', opts.code);
        if (typeof opts?.basePrice === 'number') params.set('basePrice', String(opts.basePrice));
        const qs = params.toString();
        return fetchApi(`/api/public/itinerary/${encodeURIComponent(id)}/coupons${qs ? `?${qs}` : ''}`);
    },

    trackItineraryView: async (id: string): Promise<{ success: boolean; proposalStatus?: string }> => {
        return fetchApi(`/api/public/itinerary/${encodeURIComponent(id)}/view`, {
            method: 'POST',
        });
    },

    submitItineraryResponse: async (
        id: string,
        payload: {
            action: 'approve' | 'request_changes';
            customerName?: string;
            customerPhone?: string;
            customerEmail?: string;
            whatsapp?: string;
            isWhatsappSame?: boolean;
            preferredDate?: string;
            adults?: number;
            children?: number;
            infants?: number;
            couponCode?: string;
            changeCategories?: string[];
            feedbackText?: string;
            notes?: string;
            partnerId?: string;
        }
    ): Promise<{
        success: boolean;
        proposalStatus: string;
        leadId: string;
        leadNumber?: number;
        formattedLeadNumber?: string;
        appliedCouponCode?: string | null;
        discountAmount?: number;
        finalAmount?: number;
        paymentInfo?: any;
    }> => {
        return fetchApi(`/api/public/itinerary/${encodeURIComponent(id)}/respond`, {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    // ─── Unified Backend AI Proxy (Free OpenRouter Only) ───
    aiComplete: async (payload: {
        prompt: string;
        systemPrompt?: string;
        model?: string;
        taskType?: string;
        jsonMode?: boolean;
        temperature?: number;
        maxTokens?: number;
        imageBase64?: string;
        mimeType?: string;
        images?: Array<string | { base64: string; mimeType?: string }>;
        timeoutMs?: number;
        totalDeadlineMs?: number;
    }, options?: { signal?: AbortSignal }): Promise<{ text: string; model?: string; provider?: string; fallbackNote?: string; usedFallback?: boolean }> => {
        return fetchApi('/api/ai/complete', {
            method: 'POST',
            body: JSON.stringify(payload),
            ...(options?.signal ? { signal: options.signal } : {}),
        });
    },

    aiGetFreeModels: async (refresh = false): Promise<{
        policy: string;
        defaultModel: string;
        configured: boolean;
        models: Array<{
            id: string;
            name: string;
            provider: string;
            badge?: string;
            speed?: string;
            description?: string;
            supportsVision?: boolean;
            contextLength?: number;
            recommended?: boolean;
            recommendedFor?: string[];
            liveAvailable?: boolean;
        }>;
    }> => {
        return fetchApi(`/api/ai/free-models${refresh ? '?refresh=1' : ''}`);
    },

    aiGetLogs: async (limit = 40): Promise<{
        logs: Array<{
            id: string;
            task_type: string;
            requested_model: string | null;
            used_model: string | null;
            provider: string;
            status: string;
            http_status: number | null;
            latency_ms: number | null;
            prompt_chars: number;
            response_chars: number;
            used_fallback: number;
            error_message: string | null;
            created_at: string;
        }>;
        stats: Array<{
            used_model: string;
            total_calls: number;
            ok_calls: number;
            rate_limited_calls: number;
            avg_latency_ms: number | null;
        }>;
    }> => {
        return fetchApi(`/api/ai/logs?limit=${encodeURIComponent(String(limit))}`);
    },

    aiBenchmarkModels: async (models?: string[]): Promise<{
        benchmarkedAt: string;
        recommendedModel: string;
        results: Array<{
            model: string;
            ok: boolean;
            jsonValid: boolean;
            schemaMatch?: boolean;
            latencyMs: number;
            httpStatus?: number;
            error?: string;
        }>;
    }> => {
        return fetchApi('/api/ai/benchmark', {
            method: 'POST',
            body: JSON.stringify({ ...(models ? { models } : {}) }),
        });
    },

    aiPackingChecklist: async (payload: {
        destination: string;
        days: number;
        weather: string;
        activityLevel: string;
        category: string;
        model?: string;
    }): Promise<{ text: string; model?: string; provider?: string }> => {
        return fetchApi('/api/public/ai/packing-checklist', {
            method: 'POST',
            body: JSON.stringify(payload),
        });
    },

    crud
};

