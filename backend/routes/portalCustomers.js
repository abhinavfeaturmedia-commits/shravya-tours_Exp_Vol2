/**
 * Unified Customer 360° Admin Routes (Website Portal Accounts + Bridge to CRM)
 *
 * Exposes permission-gated endpoints for managing logged-in website customers
 * (`customer_users`) alongside their wishlists, enquiries, co-travelers,
 * private document vault, visa reviews, loyalty wallet, referrals, and alerts.
 */

import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';

export function createPortalCustomerRoutes(app, pool, authMiddleware, deps) {
    const {
        getStaffPermissionsAndScope,
        auditLog,
        normalisePhone,
        customerDocsDir,
        uploadsDir,
        sendEmail,
        sendOTPEmail,
        wrapTemplate,
        generateOTP,
    } = deps;

    const router = express.Router();

    const safeQuery = async (sql, params = [], fallback = []) => {
        try {
            const [rows] = await pool.query(sql, params);
            return rows;
        } catch (err) {
            console.warn('[PortalCustomers SQL Warning]', err.message?.split('\n')[0]);
            return fallback;
        }
    };

    const isAdminUser = (user, permCtx) =>
        Boolean(permCtx?.isAdmin || user?.role === 'admin' || user?.role === 'Admin');

    const checkCustomerPerm = async (req, res, mode = 'view') => {
        if (!req.user) {
            res.status(401).json({ error: 'Authentication required.' });
            return null;
        }
        const permCtx = await getStaffPermissionsAndScope(req.user);
        if (isAdminUser(req.user, permCtx)) return { permCtx, isAdmin: true };

        const custPerms = permCtx.permissions?.customers || {};
        if (mode === 'view' && !custPerms.view) {
            res.status(403).json({ error: 'Unauthorized: Customers view permission required.' });
            return null;
        }
        if (mode === 'manage' && !custPerms.manage) {
            res.status(403).json({ error: 'Unauthorized: Customers manage permission required.' });
            return null;
        }
        if (mode === 'edit' && (!custPerms.manage || custPerms.features?.edit_customer === false)) {
            res.status(403).json({ error: 'Unauthorized: Edit customer permission required.' });
            return null;
        }
        if (mode === 'add' && (!custPerms.manage || custPerms.features?.add_customer === false)) {
            res.status(403).json({ error: 'Unauthorized: Add customer permission required.' });
            return null;
        }
        if (mode === 'docs' && custPerms.features?.view_id_docs !== true) {
            res.status(403).json({ error: 'Unauthorized: View Passports & ID Documents permission required.' });
            return null;
        }
        return { permCtx, isAdmin: false };
    };

    const canViewIdDocs = (permCtx, user) => {
        if (isAdminUser(user, permCtx)) return true;
        return permCtx?.permissions?.customers?.features?.view_id_docs === true;
    };

    const escapeHtml = (val) =>
        String(val ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');

    const streamStoredFile = async (res, fileUrl) => {
        const diskFilename = path.basename(String(fileUrl || ''));
        if (!diskFilename) return res.status(404).json({ error: 'File reference missing.' });

        const privatePath = path.join(customerDocsDir, diskFilename);
        const legacyPath = path.join(uploadsDir, diskFilename);
        if (fs.existsSync(privatePath)) return res.sendFile(privatePath);
        if (fs.existsSync(legacyPath)) return res.sendFile(legacyPath);

        const [dbFiles] = await pool.query(
            'SELECT mime_type, data FROM uploaded_files WHERE filename = ? LIMIT 1',
            [diskFilename]
        );
        if (dbFiles.length > 0 && dbFiles[0].data) {
            res.setHeader('Content-Type', dbFiles[0].mime_type || 'application/octet-stream');
            return res.send(dbFiles[0].data);
        }
        return res.status(404).json({ error: 'File content missing on server.' });
    };

    // ─── GET /api/admin/portal-customers ──────────────────────────────────────
    // Unified summary of all registered website users + activity counts + CRM match
    router.get('/', authMiddleware, async (req, res) => {
        const auth = await checkCustomerPerm(req, res, 'view');
        if (!auth) return;

        try {
            const users = await safeQuery(`
                SELECT id, name, email, phone, whatsapp, address, dob,
                       is_active, travel_preferences, referral_code,
                       loyalty_points, referred_by_customer_id,
                       crm_customer_id, last_login_at, created_at, updated_at
                FROM customer_users
                ORDER BY created_at DESC
            `);

            const [
                crmCustomers,
                wishlistCounts,
                enquiryCounts,
                coTravelerCounts,
                docCounts,
                referralCounts,
                reviewCounts,
                chatRows,
                membershipRows,
                bookingRows,
                visaPendingRows,
            ] = await Promise.all([
                safeQuery('SELECT id, name, email, phone, whatsapp, alt_phone, location, type, status FROM customers'),
                safeQuery('SELECT customer_id, COUNT(*) AS cnt FROM customer_wishlists GROUP BY customer_id'),
                safeQuery('SELECT customer_id, COUNT(*) AS cnt FROM customer_enquiries GROUP BY customer_id'),
                safeQuery('SELECT customer_id, COUNT(*) AS cnt FROM customer_co_travelers GROUP BY customer_id'),
                safeQuery('SELECT customer_id, COUNT(*) AS cnt FROM customer_documents GROUP BY customer_id'),
                safeQuery('SELECT customer_id, COUNT(*) AS cnt FROM customer_referrals GROUP BY customer_id'),
                safeQuery('SELECT customer_id, COUNT(*) AS cnt FROM customer_reviews GROUP BY customer_id'),
                safeQuery('SELECT customer_id, status, unread_count, last_message_at FROM customer_chat_conversations'),
                safeQuery(`
                    SELECT id, customer_id, customer_email, plan_id, plan_name, tier, status, expires_on
                    FROM customer_memberships
                    WHERE status IN ('Active', 'Pending')
                    ORDER BY FIELD(status, 'Active', 'Pending'), created_at DESC
                `),
                safeQuery(`
                    SELECT id, customer_id, customer_email, customer_phone, total_price, status
                    FROM bookings
                    WHERE LOWER(COALESCE(status, '')) != 'cancelled'
                `),
                safeQuery(`
                    SELECT va.customer_id, b.customer_email, COUNT(*) AS pending_cnt
                    FROM visa_application_documents vad
                    JOIN visa_applications va ON va.id = vad.visa_application_id
                    LEFT JOIN bookings b ON b.id = va.booking_id
                    WHERE LOWER(COALESCE(vad.status, '')) IN ('pending upload', 'uploaded', 'pending', 'pending review', 'in progress', 'rejected')
                       OR (vad.file_url IS NOT NULL AND LOWER(COALESCE(vad.status, '')) != 'approved')
                    GROUP BY va.customer_id, b.customer_email
                `),
            ]);

            // Build quick lookup maps
            const toCountMap = (rows) => {
                const m = new Map();
                for (const r of rows) m.set(String(r.customer_id), Number(r.cnt || 0));
                return m;
            };
            const wishMap = toCountMap(wishlistCounts);
            const enqMap = toCountMap(enquiryCounts);
            const coMap = toCountMap(coTravelerCounts);
            const docMap = toCountMap(docCounts);
            const refMap = toCountMap(referralCounts);
            const revMap = toCountMap(reviewCounts);

            const chatMap = new Map();
            for (const c of chatRows) chatMap.set(String(c.customer_id), c);

            // CRM lookup maps (ID -> row, email -> row, phone10 -> row)
            const crmById = new Map();
            const crmByEmail = new Map();
            const crmByPhone = new Map();
            for (const c of crmCustomers) {
                crmById.set(String(c.id), c);
                if (c.email && c.email.trim()) {
                    crmByEmail.set(c.email.trim().toLowerCase(), c);
                }
                for (const rawPh of [c.phone, c.whatsapp, c.alt_phone]) {
                    const norm = normalisePhone(rawPh);
                    if (norm && norm.length >= 10 && !crmByPhone.has(norm)) {
                        crmByPhone.set(norm, c);
                    }
                }
            }

            // Membership lookup by portal ID, CRM ID, or email
            const membershipByKey = new Map();
            for (const m of membershipRows) {
                if (m.customer_id && !membershipByKey.has(`id:${m.customer_id}`)) {
                    membershipByKey.set(`id:${m.customer_id}`, m);
                }
                if (m.customer_email && !membershipByKey.has(`email:${m.customer_email.trim().toLowerCase()}`)) {
                    membershipByKey.set(`email:${m.customer_email.trim().toLowerCase()}`, m);
                }
            }

            // Visa pending lookup by portal ID or email
            const visaPendingByPortalId = new Map();
            const visaPendingByEmail = new Map();
            for (const v of visaPendingRows) {
                if (v.customer_id) {
                    visaPendingByPortalId.set(
                        String(v.customer_id),
                        (visaPendingByPortalId.get(String(v.customer_id)) || 0) + Number(v.pending_cnt || 0)
                    );
                }
                if (v.customer_email) {
                    const em = v.customer_email.trim().toLowerCase();
                    visaPendingByEmail.set(em, (visaPendingByEmail.get(em) || 0) + Number(v.pending_cnt || 0));
                }
            }

            const result = users.map((u) => {
                const emailLower = (u.email || '').trim().toLowerCase();
                const normPh = normalisePhone(u.phone || u.whatsapp);

                let linkedCrm = u.crm_customer_id ? crmById.get(String(u.crm_customer_id)) : null;
                let linkMethod = linkedCrm ? 'explicit' : null;
                if (!linkedCrm && emailLower && crmByEmail.has(emailLower)) {
                    linkedCrm = crmByEmail.get(emailLower);
                    linkMethod = 'email';
                }
                if (!linkedCrm && normPh && crmByPhone.has(normPh)) {
                    linkedCrm = crmByPhone.get(normPh);
                    linkMethod = 'phone';
                }

                // Compute matched bookings & spend (via CRM customer_id, email, or phone)
                let bookingsCount = 0;
                let totalSpent = 0;
                for (const b of bookingRows) {
                    const bEmail = (b.customer_email || '').trim().toLowerCase();
                    const bPh = normalisePhone(b.customer_phone);
                    const matchesCrmId = linkedCrm && b.customer_id && String(b.customer_id) === String(linkedCrm.id);
                    const matchesEmail = emailLower && bEmail && bEmail === emailLower;
                    const matchesPhone = normPh && bPh && normPh.length >= 10 && bPh === normPh;
                    if (matchesCrmId || matchesEmail || matchesPhone) {
                        bookingsCount += 1;
                        totalSpent += Number(b.total_price || 0);
                    }
                }

                const activeMembership =
                    membershipByKey.get(`id:${u.id}`) ||
                    (linkedCrm ? membershipByKey.get(`id:${linkedCrm.id}`) : null) ||
                    (emailLower ? membershipByKey.get(`email:${emailLower}`) : null) ||
                    null;

                const chat = chatMap.get(String(u.id)) || null;
                const pendingVisaDocsCount = Math.max(
                    visaPendingByPortalId.get(String(u.id)) || 0,
                    emailLower ? (visaPendingByEmail.get(emailLower) || 0) : 0
                );

                return {
                    id: u.id,
                    name: u.name,
                    email: u.email,
                    phone: u.phone || '',
                    whatsapp: u.whatsapp || '',
                    address: u.address || '',
                    dob: u.dob || '',
                    isActive: Boolean(u.is_active),
                    travelPreferences: u.travel_preferences || null,
                    referralCode: u.referral_code || '',
                    loyaltyPoints: Number(u.loyalty_points || 0),
                    referredByCustomerId: u.referred_by_customer_id || null,
                    crmCustomerId: linkedCrm ? String(linkedCrm.id) : (u.crm_customer_id || null),
                    crmLinkMethod: linkMethod,
                    crmCustomerName: linkedCrm?.name || null,
                    crmCustomerType: linkedCrm?.type || null,
                    lastLoginAt: u.last_login_at || null,
                    createdAt: u.created_at || null,
                    updatedAt: u.updated_at || null,
                    wishlistCount: wishMap.get(String(u.id)) || 0,
                    enquiriesCount: enqMap.get(String(u.id)) || 0,
                    coTravelersCount: coMap.get(String(u.id)) || 0,
                    documentsCount: docMap.get(String(u.id)) || 0,
                    pendingVisaDocsCount,
                    referralsCount: refMap.get(String(u.id)) || 0,
                    reviewsCount: revMap.get(String(u.id)) || 0,
                    unreadChatCount: Number(chat?.unread_count || 0),
                    chatStatus: chat?.status || null,
                    bookingsCount,
                    totalSpent,
                    activeMembership: activeMembership
                        ? {
                              id: activeMembership.id,
                              planId: activeMembership.plan_id,
                              planName: activeMembership.plan_name,
                              tier: activeMembership.tier,
                              status: activeMembership.status,
                              expiresOn: activeMembership.expires_on,
                          }
                        : null,
                };
            });

            return res.json({ data: result });
        } catch (err) {
            console.error('[PortalCustomers] GET / error:', err.message);
            return res.status(500).json({ error: 'Failed to load portal customers.' });
        }
    });

    // ─── GET /api/admin/portal-customers/:id/details ──────────────────────────
    router.get('/:id/details', authMiddleware, async (req, res) => {
        const auth = await checkCustomerPerm(req, res, 'view');
        if (!auth) return;

        const portalId = Number(req.params.id);
        if (!Number.isFinite(portalId)) {
            return res.status(400).json({ error: 'Invalid portal customer ID.' });
        }

        try {
            const [uRows] = await pool.query(
                `SELECT id, name, email, phone, whatsapp, address, dob,
                        is_active, travel_preferences, referral_code,
                        loyalty_points, referred_by_customer_id,
                        crm_customer_id, last_login_at, created_at, updated_at
                 FROM customer_users WHERE id = ? LIMIT 1`,
                [portalId]
            );
            if (uRows.length === 0) {
                return res.status(404).json({ error: 'Website customer account not found.' });
            }
            const user = uRows[0];
            const emailLower = (user.email || '').trim().toLowerCase();
            const allowDocs = canViewIdDocs(auth.permCtx, req.user);

            const [
                wishlist,
                enquiries,
                coTravelers,
                rawDocs,
                loyaltyHistory,
                referrals,
                notifications,
                reviews,
                packingChecklists,
                tripForms,
                chatConvRows,
                visaApps,
                referrerRows,
            ] = await Promise.all([
                safeQuery(
                    `SELECT w.package_id, w.created_at AS wishlisted_at,
                            p.title, p.location, p.days, p.price, p.original_price, p.image, p.tag, p.status
                     FROM customer_wishlists w
                     LEFT JOIN packages p ON p.id = w.package_id
                     WHERE w.customer_id = ?
                     ORDER BY w.created_at DESC`,
                    [portalId]
                ),
                safeQuery(
                    'SELECT * FROM customer_enquiries WHERE customer_id = ? ORDER BY created_at DESC',
                    [portalId]
                ),
                safeQuery(
                    'SELECT * FROM customer_co_travelers WHERE customer_id = ? ORDER BY created_at DESC',
                    [portalId]
                ),
                safeQuery(
                    'SELECT id, customer_id, doc_type, filename, file_url, created_at FROM customer_documents WHERE customer_id = ? ORDER BY created_at DESC',
                    [portalId]
                ),
                safeQuery(
                    'SELECT * FROM customer_loyalty_points WHERE customer_id = ? ORDER BY created_at DESC LIMIT 100',
                    [portalId]
                ),
                safeQuery(
                    'SELECT * FROM customer_referrals WHERE customer_id = ? ORDER BY created_at DESC',
                    [portalId]
                ),
                safeQuery(
                    'SELECT * FROM customer_notifications WHERE customer_id = ? ORDER BY created_at DESC LIMIT 30',
                    [portalId]
                ),
                safeQuery(
                    `SELECT r.*, b.title AS booking_title
                     FROM customer_reviews r
                     LEFT JOIN bookings b ON b.id = r.booking_id
                     WHERE r.customer_id = ?
                     ORDER BY r.created_at DESC`,
                    [portalId]
                ),
                safeQuery(
                    `SELECT pc.*, b.title AS booking_title
                     FROM customer_packing_checklists pc
                     LEFT JOIN bookings b ON b.id = pc.booking_id
                     WHERE LOWER(pc.customer_email) = ?
                     ORDER BY pc.updated_at DESC`,
                    [emailLower]
                ),
                safeQuery(
                    `SELECT id, token, lead_id, booking_id, destination, start_date, end_date,
                            pax_adult, pax_child, pax_infant, status, trip_occasion, submitted_at, created_at
                     FROM trip_detail_forms
                     WHERE LOWER(COALESCE(customer_email, '')) = ?
                        ${user.crm_customer_id ? 'OR customer_id = ?' : ''}
                     ORDER BY created_at DESC LIMIT 20`,
                    user.crm_customer_id ? [emailLower, user.crm_customer_id] : [emailLower]
                ),
                safeQuery(
                    'SELECT * FROM customer_chat_conversations WHERE customer_id = ? LIMIT 1',
                    [portalId]
                ),
                safeQuery(
                    `SELECT va.*, b.title AS booking_title, b.booking_date AS travel_date
                     FROM visa_applications va
                     LEFT JOIN bookings b ON b.id = va.booking_id
                     WHERE va.customer_id = ?
                        ${emailLower ? 'OR LOWER(COALESCE(b.customer_email, "")) = ?' : ''}
                     ORDER BY va.updated_at DESC`,
                    emailLower ? [String(portalId), emailLower] : [String(portalId)]
                ),
                user.referred_by_customer_id
                    ? safeQuery('SELECT id, name, email, referral_code FROM customer_users WHERE id = ? LIMIT 1', [user.referred_by_customer_id])
                    : Promise.resolve([]),
            ]);

            // Fetch visa documents for all matched visa applications
            let visaDocuments = [];
            if (visaApps.length > 0) {
                const appIds = visaApps.map((v) => v.id);
                const placeholders = appIds.map(() => '?').join(',');
                visaDocuments = await safeQuery(
                    `SELECT * FROM visa_application_documents WHERE visa_application_id IN (${placeholders}) ORDER BY id ASC`,
                    appIds
                );
            }

            // Redact sensitive file URLs / passport details if staff lacks view_id_docs permission
            const documents = rawDocs.map((d) => ({
                id: d.id,
                doc_type: d.doc_type,
                filename: d.filename,
                created_at: d.created_at,
                canView: allowDocs,
            }));

            const sanitizedCoTravelers = coTravelers.map((ct) => ({
                ...ct,
                passport_no: allowDocs ? ct.passport_no : (ct.passport_no ? '••••' + String(ct.passport_no).slice(-4) : null),
                aadhar_no: allowDocs ? ct.aadhar_no : (ct.aadhar_no ? '••••' + String(ct.aadhar_no).slice(-4) : null),
            }));

            const sanitizedVisaApps = visaApps.map((va) => ({
                ...va,
                documents: visaDocuments
                    .filter((vd) => vd.visa_application_id === va.id)
                    .map((vd) => ({
                        ...vd,
                        file_url: allowDocs ? vd.file_url : null,
                        hasFile: Boolean(vd.file_url),
                        canView: allowDocs,
                    })),
            }));

            return res.json({
                data: {
                    profile: {
                        id: user.id,
                        name: user.name,
                        email: user.email,
                        phone: user.phone || '',
                        whatsapp: user.whatsapp || '',
                        address: user.address || '',
                        dob: user.dob || '',
                        isActive: Boolean(user.is_active),
                        travelPreferences: user.travel_preferences || null,
                        referralCode: user.referral_code || '',
                        loyaltyPoints: Number(user.loyalty_points || 0),
                        referredBy: referrerRows[0] || null,
                        crmCustomerId: user.crm_customer_id || null,
                        lastLoginAt: user.last_login_at || null,
                        createdAt: user.created_at || null,
                    },
                    canViewIdDocs: allowDocs,
                    wishlist,
                    enquiries,
                    coTravelers: sanitizedCoTravelers,
                    documents,
                    visaApplications: sanitizedVisaApps,
                    loyaltyHistory,
                    referrals,
                    notifications,
                    reviews,
                    packingChecklists,
                    tripForms,
                    chatSummary: chatConvRows[0] || null,
                },
            });
        } catch (err) {
            console.error('[PortalCustomers] GET /:id/details error:', err.message);
            return res.status(500).json({ error: 'Failed to load portal customer details.' });
        }
    });

    // ─── PATCH /api/admin/portal-customers/:id/status ─────────────────────────
    router.patch('/:id/status', authMiddleware, async (req, res) => {
        const auth = await checkCustomerPerm(req, res, 'edit');
        if (!auth) return;

        const portalId = Number(req.params.id);
        const { isActive, reason } = req.body || {};
        if (typeof isActive !== 'boolean') {
            return res.status(400).json({ error: 'isActive boolean is required.' });
        }

        try {
            const [rows] = await pool.query('SELECT id, name, email, is_active FROM customer_users WHERE id = ? LIMIT 1', [portalId]);
            if (rows.length === 0) return res.status(404).json({ error: 'Website customer not found.' });

            await pool.query('UPDATE customer_users SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, portalId]);

            await auditLog(
                'PortalAccountStatus',
                'customers',
                `${isActive ? 'Activated' : 'Suspended'} website account for ${rows[0].name} (${rows[0].email})${reason ? ` — ${reason}` : ''}`,
                req.user?.email,
                { staffId: req.user?.staffId, entityType: 'portal_customer', entityId: String(portalId) }
            );

            return res.json({ success: true, isActive });
        } catch (err) {
            console.error('[PortalCustomers] PATCH status error:', err.message);
            return res.status(500).json({ error: 'Failed to update account status.' });
        }
    });

    // ─── POST /api/admin/portal-customers/:id/link-crm ────────────────────────
    router.post('/:id/link-crm', authMiddleware, async (req, res) => {
        const portalId = Number(req.params.id);
        const { mode = 'link', crmCustomerId, syncMissingFields = true } = req.body || {};

        const auth = await checkCustomerPerm(req, res, mode === 'create' ? 'add' : 'edit');
        if (!auth) return;

        try {
            const [uRows] = await pool.query('SELECT * FROM customer_users WHERE id = ? LIMIT 1', [portalId]);
            if (uRows.length === 0) return res.status(404).json({ error: 'Website customer not found.' });
            const portalUser = uRows[0];

            if (mode === 'unlink') {
                await pool.query('UPDATE customer_users SET crm_customer_id = NULL WHERE id = ?', [portalId]);
                await auditLog('UnlinkCRM', 'customers', `Unlinked portal user #${portalId} (${portalUser.email}) from CRM`, req.user?.email);
                return res.json({ success: true, crmCustomerId: null });
            }

            let targetCrmId = crmCustomerId ? String(crmCustomerId) : null;

            if (mode === 'create') {
                const newCrmId = `CUST-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
                await pool.query(
                    `INSERT INTO customers (id, name, email, phone, whatsapp, is_whatsapp_same, address, dob, type, status, bookings_count, total_spent, notes, tags, preferences)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'New', 'Active', 0, 0, '[]', '["Website Portal"]', ?)`,
                    [
                        newCrmId,
                        portalUser.name || 'Website Traveler',
                        portalUser.email || null,
                        portalUser.phone || null,
                        portalUser.whatsapp || portalUser.phone || null,
                        portalUser.whatsapp && portalUser.phone && portalUser.whatsapp !== portalUser.phone ? 0 : 1,
                        portalUser.address || null,
                        portalUser.dob || null,
                        portalUser.travel_preferences || '{}',
                    ]
                );
                targetCrmId = newCrmId;
            } else {
                if (!targetCrmId) {
                    return res.status(400).json({ error: 'crmCustomerId is required when mode is link.' });
                }
                const [cRows] = await pool.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [targetCrmId]);
                if (cRows.length === 0) return res.status(404).json({ error: 'Target CRM customer not found.' });

                if (syncMissingFields) {
                    const crm = cRows[0];
                    await pool.query(
                        `UPDATE customers SET
                            email = COALESCE(NULLIF(email, ''), ?),
                            phone = COALESCE(NULLIF(phone, ''), ?),
                            whatsapp = COALESCE(NULLIF(whatsapp, ''), ?),
                            address = COALESCE(NULLIF(address, ''), ?),
                            dob = COALESCE(NULLIF(dob, ''), ?)
                         WHERE id = ?`,
                        [
                            portalUser.email || null,
                            portalUser.phone || null,
                            portalUser.whatsapp || null,
                            portalUser.address || null,
                            portalUser.dob || null,
                            targetCrmId,
                        ]
                    );
                }
            }

            await pool.query('UPDATE customer_users SET crm_customer_id = ? WHERE id = ?', [targetCrmId, portalId]);

            // Also backfill bookings matching email that lack customer_id so spend/counts align
            if (portalUser.email) {
                await pool.query(
                    `UPDATE bookings SET customer_id = ? WHERE (customer_id IS NULL OR customer_id = '') AND LOWER(TRIM(customer_email)) = ?`,
                    [targetCrmId, portalUser.email.trim().toLowerCase()]
                ).catch(() => {});
            }

            await auditLog(
                'LinkPortalToCRM',
                'customers',
                `Linked website user #${portalId} (${portalUser.email}) to CRM customer ${targetCrmId} (${mode})`,
                req.user?.email,
                { staffId: req.user?.staffId, entityType: 'customer', entityId: targetCrmId }
            );

            return res.json({ success: true, crmCustomerId: targetCrmId });
        } catch (err) {
            console.error('[PortalCustomers] link-crm error:', err.message);
            return res.status(500).json({ error: 'Failed to link website user with CRM customer.' });
        }
    });

    // ─── POST /api/admin/portal-customers/:id/loyalty ─────────────────────────
    router.post('/:id/loyalty', authMiddleware, async (req, res) => {
        const auth = await checkCustomerPerm(req, res, 'edit');
        if (!auth) return;

        const portalId = Number(req.params.id);
        const { points, reason, notifyCustomer = true } = req.body || {};
        const delta = parseInt(points, 10);

        if (!Number.isFinite(delta) || delta === 0) {
            return res.status(400).json({ error: 'Enter a non-zero integer for points.' });
        }
        if (!reason || !String(reason).trim()) {
            return res.status(400).json({ error: 'A reason is required for loyalty point adjustments.' });
        }

        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const [uRows] = await conn.query(
                'SELECT id, name, email, loyalty_points FROM customer_users WHERE id = ? FOR UPDATE',
                [portalId]
            );
            if (uRows.length === 0) {
                await conn.rollback();
                return res.status(404).json({ error: 'Website customer not found.' });
            }

            const current = Number(uRows[0].loyalty_points || 0);
            const nextBalance = current + delta;
            if (nextBalance < 0) {
                await conn.rollback();
                return res.status(400).json({
                    error: `Cannot deduct ${Math.abs(delta)} points because balance is only ${current} points.`,
                });
            }

            await conn.query('UPDATE customer_users SET loyalty_points = ? WHERE id = ?', [nextBalance, portalId]);
            const txType = delta > 0 ? 'Admin Bonus' : 'Admin Adjustment';
            const cleanReason = String(reason).trim();
            await conn.query(
                `INSERT INTO customer_loyalty_points (customer_id, points, transaction_type, description)
                 VALUES (?, ?, ?, ?)`,
                [portalId, delta, txType, `${cleanReason} (by ${req.user?.email || 'Admin'})`]
            );

            if (notifyCustomer) {
                const title = delta > 0 ? `🪙 +${delta} Bonus Loyalty Points!` : `Loyalty Points Adjusted (${delta})`;
                const msg =
                    delta > 0
                        ? `We credited ${delta} bonus loyalty points to your travel wallet! Reason: ${cleanReason}`
                        : `${Math.abs(delta)} loyalty points were adjusted from your wallet. Reason: ${cleanReason}`;
                await conn.query(
                    `INSERT INTO customer_notifications (customer_id, type, title, message, link, is_read)
                     VALUES (?, 'loyalty_adjustment', ?, ?, '/my-account?tab=membership', 0)`,
                    [portalId, title, msg]
                );
            }

            await conn.commit();

            await auditLog(
                'LoyaltyAdjustment',
                'customers',
                `${delta > 0 ? '+' : ''}${delta} loyalty points for ${uRows[0].name} (${uRows[0].email}) -> balance ${nextBalance}. Reason: ${cleanReason}`,
                req.user?.email,
                { staffId: req.user?.staffId, entityType: 'portal_customer', entityId: String(portalId) }
            );

            return res.json({ success: true, loyaltyPoints: nextBalance });
        } catch (err) {
            await conn.rollback();
            console.error('[PortalCustomers] loyalty adjust error:', err.message);
            return res.status(500).json({ error: 'Failed to adjust loyalty points.' });
        } finally {
            conn.release();
        }
    });

    // ─── POST /api/admin/portal-customers/:id/notify ──────────────────────────
    router.post('/:id/notify', authMiddleware, async (req, res) => {
        const auth = await checkCustomerPerm(req, res, 'manage');
        if (!auth) return;

        const portalId = Number(req.params.id);
        const { title, message, link, sendEmailCopy = false } = req.body || {};
        if (!title?.trim() || !message?.trim()) {
            return res.status(400).json({ error: 'Title and message are required.' });
        }

        try {
            const [uRows] = await pool.query('SELECT id, name, email FROM customer_users WHERE id = ? LIMIT 1', [portalId]);
            if (uRows.length === 0) return res.status(404).json({ error: 'Website customer not found.' });

            await pool.query(
                `INSERT INTO customer_notifications (customer_id, type, title, message, link, is_read)
                 VALUES (?, 'admin_message', ?, ?, ?, 0)`,
                [portalId, title.trim(), message.trim(), link?.trim() || '/my-account']
            );

            let emailSent = false;
            if (sendEmailCopy && uRows[0].email && sendEmail && wrapTemplate) {
                try {
                    const bodyHtml = `
                        <p style="font-size:15px;color:#334155;">Hi <strong>${escapeHtml(uRows[0].name || 'Traveler')}</strong>,</p>
                        <p style="font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(message.trim())}</p>
                        <p style="margin-top:20px;font-size:13px;color:#64748b;">Sign in to your Shrawello Travel Portal to view more details.</p>
                    `;
                    const resMail = await sendEmail({
                        type: 'general',
                        to: uRows[0].email,
                        subject: title.trim(),
                        html: wrapTemplate(title.trim(), bodyHtml),
                    });
                    emailSent = Boolean(resMail?.success);
                } catch (mailErr) {
                    console.warn('[PortalCustomers] Notify email skipped:', mailErr.message);
                }
            }

            await auditLog(
                'SendPortalNotification',
                'customers',
                `Sent portal alert "${title.trim()}" to ${uRows[0].email}${emailSent ? ' (+email)' : ''}`,
                req.user?.email
            );

            return res.json({ success: true, emailSent });
        } catch (err) {
            console.error('[PortalCustomers] notify error:', err.message);
            return res.status(500).json({ error: 'Failed to send portal notification.' });
        }
    });

    // ─── POST /api/admin/portal-customers/bulk-notify ─────────────────────────
    router.post('/bulk-notify', authMiddleware, async (req, res) => {
        const auth = await checkCustomerPerm(req, res, 'manage');
        if (!auth) return;

        const { customerIds, title, message, link } = req.body || {};
        if (!Array.isArray(customerIds) || customerIds.length === 0) {
            return res.status(400).json({ error: 'Select at least one website customer.' });
        }
        if (!title?.trim() || !message?.trim()) {
            return res.status(400).json({ error: 'Title and message are required.' });
        }

        const cleanIds = customerIds.map(Number).filter((n) => Number.isFinite(n));
        if (cleanIds.length === 0) return res.status(400).json({ error: 'No valid customer IDs supplied.' });

        try {
            const values = cleanIds.map((cid) => [cid, 'admin_broadcast', title.trim(), message.trim(), link?.trim() || '/packages', 0]);
            await pool.query(
                `INSERT INTO customer_notifications (customer_id, type, title, message, link, is_read) VALUES ?`,
                [values]
            );
            await auditLog(
                'BulkPortalNotify',
                'customers',
                `Broadcast portal notification "${title.trim()}" to ${cleanIds.length} website customer(s)`,
                req.user?.email
            );
            return res.json({ success: true, sentCount: cleanIds.length });
        } catch (err) {
            console.error('[PortalCustomers] bulk-notify error:', err.message);
            return res.status(500).json({ error: 'Failed to send bulk notification.' });
        }
    });

    // ─── GET /api/admin/portal-customers/documents/:docId/file ────────────────
    router.get('/documents/:docId/file', authMiddleware, async (req, res) => {
        const auth = await checkCustomerPerm(req, res, 'docs');
        if (!auth) return;

        try {
            const [rows] = await pool.query('SELECT * FROM customer_documents WHERE id = ? LIMIT 1', [req.params.docId]);
            if (rows.length === 0) return res.status(404).json({ error: 'Document not found.' });
            return await streamStoredFile(res, rows[0].file_url);
        } catch (err) {
            console.error('[PortalCustomers] doc stream error:', err.message);
            return res.status(500).json({ error: 'Failed to load document.' });
        }
    });

    // ─── GET /api/admin/portal-customers/visa-documents/:docId/file ───────────
    router.get('/visa-documents/:docId/file', authMiddleware, async (req, res) => {
        const auth = await checkCustomerPerm(req, res, 'docs');
        if (!auth) return;

        try {
            const [rows] = await pool.query('SELECT * FROM visa_application_documents WHERE id = ? LIMIT 1', [req.params.docId]);
            if (rows.length === 0) return res.status(404).json({ error: 'Visa document not found.' });
            return await streamStoredFile(res, rows[0].file_url);
        } catch (err) {
            console.error('[PortalCustomers] visa doc stream error:', err.message);
            return res.status(500).json({ error: 'Failed to load visa document.' });
        }
    });

    // ─── PATCH /api/admin/portal-customers/visa-documents/:docId/review ───────
    router.patch('/visa-documents/:docId/review', authMiddleware, async (req, res) => {
        const auth = await checkCustomerPerm(req, res, 'edit');
        if (!auth) return;

        const { action, reason } = req.body || {};
        if (!['approve', 'reject'].includes(action)) {
            return res.status(400).json({ error: 'Action must be approve or reject.' });
        }
        if (action === 'reject' && !String(reason || '').trim()) {
            return res.status(400).json({ error: 'Please enter a rejection reason so the customer knows what to re-upload.' });
        }

        const nextDocStatus = action === 'approve' ? 'Approved' : 'Rejected';
        const reviewer = req.user?.email || 'Admin';

        try {
            const [docRows] = await pool.query(
                `SELECT vad.*, va.booking_id, va.customer_id, va.country
                 FROM visa_application_documents vad
                 JOIN visa_applications va ON va.id = vad.visa_application_id
                 WHERE vad.id = ? LIMIT 1`,
                [req.params.docId]
            );
            if (docRows.length === 0) return res.status(404).json({ error: 'Visa document not found.' });
            const doc = docRows[0];

            await pool.query(
                `UPDATE visa_application_documents
                 SET status = ?, rejection_reason = ?, reviewed_by = ?, reviewed_at = NOW()
                 WHERE id = ?`,
                [nextDocStatus, action === 'reject' ? String(reason).trim() : null, reviewer, req.params.docId]
            );

            // Recompute parent visa_applications status
            const [siblingDocs] = await pool.query(
                'SELECT status FROM visa_application_documents WHERE visa_application_id = ?',
                [doc.visa_application_id]
            );
            const allApproved = siblingDocs.length > 0 && siblingDocs.every((s) => s.status === 'Approved');
            const anyRejected = siblingDocs.some((s) => s.status === 'Rejected');
            const nextAppStatus = anyRejected ? 'Action Required' : allApproved ? 'Documents Approved' : 'In Progress';
            const nextRemarks = anyRejected
                ? `Re-upload needed for ${doc.document_name}: ${String(reason).trim()}`
                : allApproved
                  ? 'All visa documents verified by agency visa desk.'
                  : `${doc.document_name} verified by agency visa desk.`;

            await pool.query(
                'UPDATE visa_applications SET status = ?, remarks = ? WHERE id = ?',
                [nextAppStatus, nextRemarks, doc.visa_application_id]
            );

            // Notify portal customer (resolve numeric ID from va.customer_id or booking email)
            let targetPortalId = Number(doc.customer_id);
            if (!Number.isFinite(targetPortalId) || targetPortalId <= 0) {
                const [bRows] = await pool.query('SELECT customer_email FROM bookings WHERE id = ? LIMIT 1', [doc.booking_id]);
                if (bRows[0]?.customer_email) {
                    const [cu] = await pool.query('SELECT id FROM customer_users WHERE LOWER(email) = ? LIMIT 1', [bRows[0].customer_email.trim().toLowerCase()]);
                    if (cu[0]?.id) targetPortalId = cu[0].id;
                }
            }
            if (Number.isFinite(targetPortalId) && targetPortalId > 0) {
                const notifTitle =
                    action === 'approve'
                        ? `✅ Visa Document Approved: ${doc.document_name}`
                        : `⚠️ Visa Document Needs Re-upload: ${doc.document_name}`;
                const notifMsg =
                    action === 'approve'
                        ? `Your "${doc.document_name}" for ${doc.country || 'your trip'} has been verified by our visa desk.`
                        : `Please re-upload "${doc.document_name}" for ${doc.country || 'your trip'}. Note: ${String(reason).trim()}`;
                await pool.query(
                    `INSERT INTO customer_notifications (customer_id, type, title, message, link, is_read)
                     VALUES (?, ?, ?, ?, ?, 0)`,
                    [targetPortalId, `visa_doc_${action}`, notifTitle, notifMsg, `/my-account/booking/${doc.booking_id}`]
                ).catch(() => {});
            }

            await auditLog(
                'VisaDocumentReview',
                'customers',
                `${nextDocStatus} visa doc "${doc.document_name}" (Booking ${doc.booking_id})`,
                reviewer
            );

            return res.json({ success: true, docStatus: nextDocStatus, applicationStatus: nextAppStatus });
        } catch (err) {
            console.error('[PortalCustomers] visa review error:', err.message);
            return res.status(500).json({ error: 'Failed to update visa document review.' });
        }
    });

    // ─── POST /api/admin/portal-customers/:id/send-reset-otp ──────────────────
    router.post('/:id/send-reset-otp', authMiddleware, async (req, res) => {
        const auth = await checkCustomerPerm(req, res, 'edit');
        if (!auth) return;

        const portalId = Number(req.params.id);
        try {
            const [uRows] = await pool.query('SELECT id, name, email FROM customer_users WHERE id = ? LIMIT 1', [portalId]);
            if (uRows.length === 0) return res.status(404).json({ error: 'Website customer not found.' });
            const u = uRows[0];
            if (!u.email) return res.status(400).json({ error: 'Customer does not have an email address.' });

            const trimmedEmail = u.email.trim().toLowerCase();
            const otp = generateOTP ? generateOTP() : Math.floor(100000 + Math.random() * 900000).toString();
            const otpHash = await bcrypt.hash(otp, 10);
            const id = crypto.randomBytes(16).toString('hex');

            await pool.query('DELETE FROM otp_tokens WHERE email = ? AND portal = ?', [trimmedEmail, 'customer']);
            await pool.query(
                `INSERT INTO otp_tokens (id, email, portal, otp_hash, expires_at)
                 VALUES (?, ?, 'customer', ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
                [id, trimmedEmail, otpHash]
            );
            await sendOTPEmail({ to: trimmedEmail, name: u.name, otp, portal: 'Customer', expiresInMinutes: 10 });

            await auditLog(
                'SendCustomerPasswordResetOTP',
                'customers',
                `Triggered password reset OTP email for website user #${portalId} (${trimmedEmail})`,
                req.user?.email
            );

            return res.json({ success: true, message: `Password reset OTP sent to ${trimmedEmail}.` });
        } catch (err) {
            console.error('[PortalCustomers] send-reset-otp error:', err.message);
            return res.status(500).json({ error: 'Failed to send password reset OTP.' });
        }
    });

    app.use('/api/admin/portal-customers', router);
}
