/**
 * Customer Self-Service Trip Details Form Routes
 * - Admin (auth):  /api/trip-forms (generate token, fetch form details)
 * - Public (token): /api/public/trip-details/:token (view form, submit/edit form)
 */

import express from 'express';
import crypto from 'crypto';

const newId = () => `TF-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
const newToken = () => crypto.randomBytes(24).toString('hex');

// Format clean base URL
const cleanBase = (u) => String(u || '').replace(/\/+$/, '');

// Normalize MySQL DATE / Date object / ISO timestamp to YYYY-MM-DD without timezone drift
const toIsoDateStr = (val) => {
    if (!val) return null;
    if (val instanceof Date) {
        if (Number.isNaN(val.getTime())) return null;
        const y = val.getFullYear();
        const m = String(val.getMonth() + 1).padStart(2, '0');
        const d = String(val.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    const s = String(val).trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const d = String(parsed.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    return null;
};

const parsePassengersJson = (raw) => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
};

const normalizeFormRow = (row) => {
    if (!row) return null;
    return {
        ...row,
        start_date: toIsoDateStr(row.start_date),
        end_date: toIsoDateStr(row.end_date),
        passengers: parsePassengersJson(row.passengers_data),
        edit_count: Number(row.edit_count || 0),
        coupon_discount_amount: Number(row.coupon_discount_amount || 0),
    };
};

const buildWhatsappShareText = (form, shareableUrl) => {
    const destName = form.destination || 'your upcoming trip';
    const clientName = form.customer_name || 'Valued Traveler';
    const isAlreadySubmitted = form.status === 'Submitted' || form.status === 'Reviewed';
    if (isAlreadySubmitted) {
        return `Hello ${clientName}! Greetings from Shrawello Travel Hub. You can review or update your submitted trip preferences and traveler details for ${destName} anytime using this link: ${shareableUrl}\n\nWarm regards,\nShrawello Travel Hub`;
    }
    return `Hello ${clientName}! Greetings from Shrawello Travel Hub. To help us craft your perfect customized itinerary for ${destName}, please take 2 minutes to fill in your trip preferences and traveler details here: ${shareableUrl}\n\nWarm regards,\nShrawello Travel Hub`;
};

const safeNonNegInt = (val, fallback = 0, min = 0) => {
    if (val === undefined || val === null || val === '') return fallback;
    const n = parseInt(val, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, n);
};

// Extract MySQL-safe DATE (YYYY-MM-DD) and numeric age from passenger input
const extractPassengerAgeAndDob = (pax) => {
    const rawDobOrAge = String(pax.dob_or_age || '').trim();
    let dob = toIsoDateStr(pax.dob);
    if (!dob && /^\d{4}-\d{2}-\d{2}$/.test(rawDobOrAge)) {
        dob = rawDobOrAge;
    }

    let age = null;
    if (pax.age !== undefined && pax.age !== null && String(pax.age).trim() !== '') {
        const parsedAge = parseInt(pax.age, 10);
        if (Number.isFinite(parsedAge) && parsedAge >= 0 && parsedAge <= 120) age = parsedAge;
    } else if (/^\d{1,3}(\s*(yrs?|years?))?$/i.test(rawDobOrAge)) {
        const parsedAge = parseInt(rawDobOrAge, 10);
        if (Number.isFinite(parsedAge) && parsedAge >= 0 && parsedAge <= 120) age = parsedAge;
    }

    return { dob, age };
};

// Compute concise human-readable diff between previous submission and updated fields
const computeEditSummary = (prevRow, nextFields, prevPassengers, nextPassengers) => {
    const changes = [];
    const check = (label, oldVal, newVal) => {
        const o = String(oldVal ?? '').trim();
        const n = String(newVal ?? '').trim();
        if (o !== n) {
            if (!o && n) changes.push(`${label} added`);
            else if (o && !n) changes.push(`${label} cleared`);
            else changes.push(`${label} (${o} → ${n})`);
        }
    };

    check('Name', prevRow.customer_name, nextFields.customer_name);
    check('Mobile', prevRow.customer_phone, nextFields.customer_phone);
    check('Destination', prevRow.destination, nextFields.destination);
    check('Start Date', toIsoDateStr(prevRow.start_date), nextFields.start_date);
    check('End Date', toIsoDateStr(prevRow.end_date), nextFields.end_date);
    check('Trip Vibe', prevRow.trip_occasion, nextFields.trip_occasion);

    const oldPaxLabel = `${prevRow.pax_adult || 1}A/${prevRow.pax_child || 0}C/${prevRow.pax_infant || 0}I`;
    const newPaxLabel = `${nextFields.pax_adult}A/${nextFields.pax_child}C/${nextFields.pax_infant}I`;
    if (oldPaxLabel !== newPaxLabel) changes.push(`Guests (${oldPaxLabel} → ${newPaxLabel})`);

    check('Rooms', prevRow.rooms_count || 1, nextFields.rooms_count);
    check('Bed Type', prevRow.room_type_preference, nextFields.room_type_preference);
    check('Pickup/Drop', prevRow.pickup_drop_location, nextFields.pickup_drop_location);
    check('Hotel', prevRow.hotel_preference, nextFields.hotel_preference);
    check('Vehicle', prevRow.vehicle_preference, nextFields.vehicle_preference);
    check('Meal Plan', prevRow.meal_plan_preference, nextFields.meal_plan_preference);
    check('Food', prevRow.food_preference, nextFields.food_preference);
    check('Pace', prevRow.sightseeing_pace, nextFields.sightseeing_pace);
    check('Travel Mode', prevRow.transportation_mode, nextFields.transportation_mode);
    check('Flight/Train', prevRow.flight_train_details, nextFields.flight_train_details);
    check('Budget', prevRow.travel_budget, nextFields.travel_budget);
    check('Special Requests', prevRow.special_requirements, nextFields.special_requirements);
    check('Notes', prevRow.additional_notes, nextFields.additional_notes);
    check('Coupon', prevRow.applied_coupon_code, nextFields.applied_coupon_code);

    const prevNames = (prevPassengers || []).map(p => String(p.name || '').trim()).filter(Boolean);
    const nextNames = (nextPassengers || []).map(p => String(p.name || '').trim()).filter(Boolean);
    if (JSON.stringify(prevPassengers || []) !== JSON.stringify(nextPassengers || [])) {
        if (prevNames.length !== nextNames.length) {
            changes.push(`Co-Travelers (${prevNames.length} → ${nextNames.length})`);
        } else {
            changes.push('Co-Traveler details updated');
        }
    }

    if (changes.length === 0) return 'Customer re-saved trip form (confirmed existing details)';
    return changes.slice(0, 6).join(', ') + (changes.length > 6 ? ` (+${changes.length - 6} more)` : '');
};

export function createTripFormRoutes(app, pool, authMiddleware) {
    const adminRouter = express.Router();
    adminRouter.use(authMiddleware);

    const publicRouter = express.Router();

    // ────────────────────────────────────────────────────────────
    // ADMIN ENDPOINT: Generate or retrieve shareable link
    // ────────────────────────────────────────────────────────────
    adminRouter.post('/generate', async (req, res) => {
        try {
            const { leadId, bookingId, customerId, baseUrl } = req.body || {};
            if (!leadId && !bookingId && !customerId) {
                return res.status(400).json({ error: 'Either leadId, bookingId, or customerId is required' });
            }

            // Determine base URL (front-end public URL)
            const base = cleanBase(process.env.PUBLIC_APP_URL || baseUrl || `${req.protocol}://${req.get('host')}`);

            // 1. Check if a form already exists for this entity (including lead->booking continuity)
            let existing = [];
            if (leadId) {
                [existing] = await pool.query('SELECT * FROM trip_detail_forms WHERE lead_id = ? LIMIT 1', [leadId]);
            } else if (bookingId) {
                [existing] = await pool.query('SELECT * FROM trip_detail_forms WHERE booking_id = ? LIMIT 1', [bookingId]);
                if ((!existing || existing.length === 0)) {
                    // Check if booking came from a lead that already has a trip form
                    const [bRows] = await pool.query('SELECT lead_id, customer_id FROM bookings WHERE id = ? LIMIT 1', [bookingId]);
                    if (bRows.length > 0 && bRows[0].lead_id) {
                        [existing] = await pool.query('SELECT * FROM trip_detail_forms WHERE lead_id = ? LIMIT 1', [bRows[0].lead_id]);
                        if (existing && existing.length > 0) {
                            await pool.query('UPDATE trip_detail_forms SET booking_id = ? WHERE id = ?', [bookingId, existing[0].id]);
                            existing[0].booking_id = bookingId;
                            await pool.query('UPDATE bookings SET trip_form_token = ?, trip_form_status = ? WHERE id = ?', [
                                existing[0].token,
                                existing[0].status === 'Submitted' || existing[0].status === 'Reviewed' ? 'Submitted' : 'Sent',
                                bookingId
                            ]).catch(() => {});
                        }
                    }
                }
            } else {
                [existing] = await pool.query('SELECT * FROM trip_detail_forms WHERE customer_id = ? ORDER BY created_at DESC LIMIT 1', [customerId]);
            }

            if (existing && existing.length > 0) {
                const form = normalizeFormRow(existing[0]);
                const shareableUrl = `${base}/trip-details/${form.token}`;
                const whatsappShareText = buildWhatsappShareText(form, shareableUrl);

                return res.json({
                    success: true,
                    form,
                    shareableUrl,
                    whatsappShareText
                });
            }

            // 2. Not existing: fetch pre-fill information from Lead, Booking, or Customer
            let prefill = {
                customer_name: '',
                customer_phone: '',
                whatsapp_number: '',
                is_whatsapp_same: 1,
                customer_email: '',
                destination: '',
                start_date: null,
                end_date: null,
                pax_adult: 1,
                pax_child: 0,
                pax_infant: 0,
                residential_address: '',
                office_address: '',
                travel_budget: '',
                dob: ''
            };

            let resolvedCustomerId = customerId || null;
            let resolvedLeadId = leadId || null;

            if (leadId) {
                const [lRows] = await pool.query('SELECT * FROM leads WHERE id = ?', [leadId]);
                if (lRows.length > 0) {
                    const l = lRows[0];
                    prefill.customer_name = l.name || '';
                    prefill.customer_phone = l.phone || '';
                    prefill.whatsapp_number = l.whatsapp || l.phone || '';
                    prefill.is_whatsapp_same = l.is_whatsapp_same !== undefined ? l.is_whatsapp_same : 1;
                    prefill.customer_email = l.email || '';
                    prefill.destination = l.destination || '';
                    prefill.start_date = toIsoDateStr(l.start_date);
                    prefill.end_date = toIsoDateStr(l.end_date);
                    prefill.pax_adult = l.pax_adult || 1;
                    prefill.pax_child = l.pax_child || 0;
                    prefill.pax_infant = l.pax_infant || 0;
                    prefill.residential_address = l.residential_address || '';
                    prefill.office_address = l.office_address || '';
                    prefill.travel_budget = l.budget || '';
                    resolvedCustomerId = l.customer_id || resolvedCustomerId;
                }
            } else if (bookingId) {
                const [bRows] = await pool.query('SELECT * FROM bookings WHERE id = ?', [bookingId]);
                if (bRows.length > 0) {
                    const b = bRows[0];
                    prefill.customer_name = b.customer_name || '';
                    prefill.customer_phone = b.customer_phone || '';
                    prefill.whatsapp_number = b.whatsapp || b.customer_phone || '';
                    prefill.is_whatsapp_same = b.is_whatsapp_same !== undefined ? b.is_whatsapp_same : 1;
                    prefill.customer_email = b.customer_email || '';
                    prefill.destination = b.title || '';
                    prefill.start_date = toIsoDateStr(b.booking_date);
                    prefill.end_date = toIsoDateStr(b.end_date);
                    prefill.pax_adult = b.pax_adult || 1;
                    prefill.pax_child = b.pax_child || 0;
                    prefill.pax_infant = b.pax_infant || 0;
                    prefill.residential_address = b.residential_address || '';
                    prefill.office_address = b.office_address || '';
                    resolvedCustomerId = b.customer_id || resolvedCustomerId;
                    resolvedLeadId = b.lead_id || resolvedLeadId;
                }
            } else if (customerId) {
                const [cRows] = await pool.query('SELECT * FROM customers WHERE id = ?', [customerId]);
                if (cRows.length > 0) {
                    const c = cRows[0];
                    prefill.customer_name = c.name || '';
                    prefill.customer_phone = c.phone || '';
                    prefill.whatsapp_number = c.whatsapp || c.phone || '';
                    prefill.customer_email = c.email || '';
                    prefill.residential_address = c.address || '';
                    prefill.office_address = c.office_address || '';
                    prefill.dob = c.dob || '';
                }
            }

            // 3. Create new form token record
            const id = newId();
            const token = newToken();

            await pool.query(
                `INSERT INTO trip_detail_forms (
                    id, token, lead_id, booking_id, customer_id, customer_name,
                    customer_phone, whatsapp_number, is_whatsapp_same, customer_email,
                    dob, residential_address, office_address, destination,
                    start_date, end_date, pax_adult, pax_child, pax_infant,
                    travel_budget, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
                [
                    id, token, resolvedLeadId || null, bookingId || null, resolvedCustomerId || null,
                    prefill.customer_name, prefill.customer_phone, prefill.whatsapp_number,
                    prefill.is_whatsapp_same, prefill.customer_email, prefill.dob || null,
                    prefill.residential_address, prefill.office_address, prefill.destination,
                    prefill.start_date, prefill.end_date, prefill.pax_adult, prefill.pax_child,
                    prefill.pax_infant, prefill.travel_budget
                ]
            );

            // Update status on lead/booking
            if (resolvedLeadId) {
                await pool.query('UPDATE leads SET trip_form_token = ?, trip_form_status = ? WHERE id = ?', [token, 'Sent', resolvedLeadId]).catch(() => {});
            }
            if (bookingId) {
                await pool.query('UPDATE bookings SET trip_form_token = ?, trip_form_status = ? WHERE id = ?', [token, 'Sent', bookingId]).catch(() => {});
            }

            const [newRows] = await pool.query('SELECT * FROM trip_detail_forms WHERE id = ?', [id]);
            const form = normalizeFormRow(newRows[0]);
            const shareableUrl = `${base}/trip-details/${token}`;
            const whatsappShareText = buildWhatsappShareText(form, shareableUrl);

            res.json({
                success: true,
                form,
                shareableUrl,
                whatsappShareText
            });
        } catch (error) {
            console.error('[TripForms] generate error:', error);
            res.status(500).json({ error: error.message || 'Failed to generate trip form link' });
        }
    });

    // ────────────────────────────────────────────────────────────
    // ADMIN ENDPOINT: Get form by entity (Lead / Booking / Customer)
    // ────────────────────────────────────────────────────────────
    adminRouter.get('/by-entity/:entityType/:entityId', async (req, res) => {
        try {
            const { entityType, entityId } = req.params;
            let col = 'lead_id';
            if (entityType === 'booking') col = 'booking_id';
            if (entityType === 'customer') col = 'customer_id';

            let [rows] = await pool.query(`SELECT * FROM trip_detail_forms WHERE ${col} = ? ORDER BY created_at DESC LIMIT 1`, [entityId]);

            // Fallback: if checking a booking converted from a lead, check the lead's form
            if (!rows.length && entityType === 'booking') {
                const [bRows] = await pool.query('SELECT lead_id FROM bookings WHERE id = ? LIMIT 1', [entityId]);
                if (bRows.length > 0 && bRows[0].lead_id) {
                    [rows] = await pool.query('SELECT * FROM trip_detail_forms WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1', [bRows[0].lead_id]);
                }
            }

            if (!rows.length) {
                return res.status(404).json({ error: 'No trip form found for this entity' });
            }

            const form = normalizeFormRow(rows[0]);
            res.json({ success: true, form });
        } catch (error) {
            console.error('[TripForms] get by entity error:', error);
            res.status(500).json({ error: error.message || 'Failed to fetch trip form' });
        }
    });

    // ────────────────────────────────────────────────────────────
    // PUBLIC ENDPOINT: Get Form Data for Customer by Token
    // ────────────────────────────────────────────────────────────
    publicRouter.get('/:token', async (req, res) => {
        try {
            const { token } = req.params;
            if (!token) return res.status(400).json({ error: 'Token is required' });

            const [rows] = await pool.query('SELECT * FROM trip_detail_forms WHERE token = ?', [token]);
            if (!rows.length) {
                return res.status(404).json({ error: 'Trip details link is invalid or has expired.' });
            }

            const form = normalizeFormRow(rows[0]);

            // Fetch active promotional coupons to showcase to customer
            let coupons = [];
            try {
                const [cRows] = await pool.query(
                    `SELECT code, type, discount_type, discount_value, min_booking_amount, valid_to 
                     FROM coupons 
                     WHERE (status = 'Active' OR status IS NULL) 
                       AND (valid_to IS NULL OR valid_to >= CURDATE())
                     ORDER BY discount_value DESC 
                     LIMIT 6`
                );
                coupons = cRows || [];
            } catch (err) {
                console.warn('[TripForms] coupons fetch notice:', err.message);
            }

            // Fallback coupons if DB has none
            if (!coupons || coupons.length === 0) {
                coupons = [
                    { code: 'SHRAWELLO1000', discount_type: 'Fixed', discount_value: 1000, min_booking_amount: 25000 },
                    { code: 'EARLYBIRD5', discount_type: 'Percentage', discount_value: 5, min_booking_amount: 15000 },
                    { code: 'FAMILYPERK', discount_type: 'Fixed', discount_value: 2000, min_booking_amount: 50000 }
                ];
            }

            res.json({
                success: true,
                form,
                coupons,
                agency: {
                    name: 'Shrawello Travel Hub',
                    tagline: 'Your Trusted Travel Partner for Sacred & Leisure Journeys',
                    phone: '+91 80109 55675',
                    email: 'shrawello@gmail.com',
                    supportWhatsapp: '918010955675'
                }
            });
        } catch (error) {
            console.error('[TripForms Public] fetch error:', error);
            res.status(500).json({ error: error.message || 'Failed to load trip details form' });
        }
    });

    // ────────────────────────────────────────────────────────────
    // PUBLIC ENDPOINT: Submit OR Update Existing Trip Details Form
    // ────────────────────────────────────────────────────────────
    publicRouter.post('/:token/submit', async (req, res) => {
        try {
            const { token } = req.params;
            if (!token) return res.status(400).json({ error: 'Token is required' });

            const [rows] = await pool.query('SELECT * FROM trip_detail_forms WHERE token = ?', [token]);
            if (!rows.length) {
                return res.status(404).json({ error: 'Trip details link is invalid or has expired.' });
            }

            const current = rows[0];
            const prevPassengers = parsePassengersJson(current.passengers_data);
            const isUpdate = current.status === 'Submitted' || current.status === 'Reviewed';
            const b = req.body || {};

            // Extract submitted fields (allow intentional clearing of optional fields on edit)
            const customer_name = (b.customer_name || current.customer_name || '').trim();
            const salutation = (b.salutation || current.salutation || 'Mr.').trim();
            const customer_phone = (b.customer_phone || current.customer_phone || '').trim();
            const is_whatsapp_same = b.is_whatsapp_same !== undefined ? (b.is_whatsapp_same ? 1 : 0) : 1;
            const whatsapp_number = is_whatsapp_same
                ? customer_phone
                : (b.whatsapp_number !== undefined ? String(b.whatsapp_number || '').trim() : (current.whatsapp_number || customer_phone));
            const customer_email = b.customer_email !== undefined ? String(b.customer_email || '').trim() : (current.customer_email || '');
            const dob = b.dob !== undefined ? (String(b.dob || '').trim() || null) : (current.dob || null);
            const residential_address = b.residential_address !== undefined ? String(b.residential_address || '').trim() : (current.residential_address || '');
            const office_address = b.office_address !== undefined ? String(b.office_address || '').trim() : (current.office_address || '');

            const destination = (b.destination || current.destination || '').trim();
            const start_date = b.start_date !== undefined ? toIsoDateStr(b.start_date) : toIsoDateStr(current.start_date);
            const end_date = b.end_date !== undefined ? toIsoDateStr(b.end_date) : toIsoDateStr(current.end_date);
            const pax_adult = safeNonNegInt(b.pax_adult, current.pax_adult || 1, 1);
            const pax_child = safeNonNegInt(b.pax_child, current.pax_child || 0, 0);
            const pax_infant = safeNonNegInt(b.pax_infant, current.pax_infant || 0, 0);
            const children_ages = b.children_ages !== undefined ? String(b.children_ages || '').trim() : (current.children_ages || '');
            const rooms_count = safeNonNegInt(b.rooms_count, current.rooms_count || 1, 1);
            const room_type_preference = b.room_type_preference !== undefined ? String(b.room_type_preference || '').trim() : (current.room_type_preference || '');

            const pickup_drop_location = b.pickup_drop_location !== undefined ? String(b.pickup_drop_location || '').trim() : (current.pickup_drop_location || '');
            const travel_budget = b.travel_budget !== undefined ? String(b.travel_budget || '').trim() : (current.travel_budget || '');
            const vehicle_preference = b.vehicle_preference !== undefined ? String(b.vehicle_preference || '').trim() : (current.vehicle_preference || '');
            const hotel_preference = b.hotel_preference !== undefined ? String(b.hotel_preference || '').trim() : (current.hotel_preference || '');
            const meal_plan_preference = b.meal_plan_preference !== undefined ? String(b.meal_plan_preference || '').trim() : (current.meal_plan_preference || '');
            const food_preference = b.food_preference !== undefined ? String(b.food_preference || '').trim() : (current.food_preference || '');
            const special_requirements = b.special_requirements !== undefined ? String(b.special_requirements || '').trim() : (current.special_requirements || '');
            const sightseeing_pace = b.sightseeing_pace !== undefined ? (String(b.sightseeing_pace || '').trim() || 'Moderate') : (current.sightseeing_pace || 'Moderate');
            const transportation_mode = b.transportation_mode !== undefined ? String(b.transportation_mode || '').trim() : (current.transportation_mode || '');
            const flight_train_details = b.flight_train_details !== undefined ? String(b.flight_train_details || '').trim() : (current.flight_train_details || '');
            const additional_notes = b.additional_notes !== undefined ? String(b.additional_notes || '').trim() : (current.additional_notes || '');
            const trip_occasion = b.trip_occasion !== undefined ? (String(b.trip_occasion || '').trim() || null) : (current.trip_occasion || null);

            const passengers = Array.isArray(b.passengers)
                ? b.passengers.filter(p => p && String(p.name || '').trim() !== '')
                : prevPassengers;
            const passengers_json = JSON.stringify(passengers);

            const applied_coupon_code = b.applied_coupon_code !== undefined
                ? (String(b.applied_coupon_code || '').trim() || null)
                : (current.applied_coupon_code || null);
            const coupon_discount_amount = applied_coupon_code
                ? parseFloat(b.coupon_discount_amount || 0) || 0
                : 0;

            const editSummary = isUpdate
                ? computeEditSummary(
                    current,
                    {
                        customer_name, customer_phone, destination, start_date, end_date,
                        trip_occasion, pax_adult, pax_child, pax_infant, rooms_count,
                        room_type_preference, pickup_drop_location, hotel_preference,
                        vehicle_preference, meal_plan_preference, food_preference,
                        sightseeing_pace, transportation_mode, flight_train_details,
                        travel_budget, special_requirements, additional_notes, applied_coupon_code
                    },
                    prevPassengers,
                    passengers
                )
                : null;

            const nextEditCount = isUpdate ? Number(current.edit_count || 0) + 1 : Number(current.edit_count || 0);

            // 1. Update trip_detail_forms (preserve original submitted_at, track edits separately)
            await pool.query(
                `UPDATE trip_detail_forms SET
                    customer_name = ?, salutation = ?, customer_phone = ?, whatsapp_number = ?,
                    is_whatsapp_same = ?, customer_email = ?, dob = ?, residential_address = ?,
                    office_address = ?, destination = ?, start_date = ?, end_date = ?,
                    pax_adult = ?, pax_child = ?, pax_infant = ?, children_ages = ?,
                    rooms_count = ?, room_type_preference = ?, pickup_drop_location = ?,
                    travel_budget = ?, vehicle_preference = ?, hotel_preference = ?,
                    meal_plan_preference = ?, food_preference = ?, special_requirements = ?,
                    sightseeing_pace = ?, transportation_mode = ?, flight_train_details = ?,
                    additional_notes = ?, trip_occasion = ?, passengers_data = ?,
                    applied_coupon_code = ?, coupon_discount_amount = ?,
                    status = 'Submitted',
                    submitted_at = COALESCE(submitted_at, NOW()),
                    edit_count = ?,
                    last_edited_at = CASE WHEN ? = 1 THEN NOW() ELSE last_edited_at END,
                    last_edit_summary = CASE WHEN ? = 1 THEN ? ELSE last_edit_summary END
                WHERE token = ?`,
                [
                    customer_name, salutation, customer_phone, whatsapp_number,
                    is_whatsapp_same, customer_email, dob, residential_address,
                    office_address, destination, start_date, end_date,
                    pax_adult, pax_child, pax_infant, children_ages,
                    rooms_count, room_type_preference, pickup_drop_location,
                    travel_budget, vehicle_preference, hotel_preference,
                    meal_plan_preference, food_preference, special_requirements,
                    sightseeing_pace, transportation_mode, flight_train_details,
                    additional_notes, trip_occasion, passengers_json,
                    applied_coupon_code, coupon_discount_amount,
                    nextEditCount,
                    isUpdate ? 1 : 0,
                    isUpdate ? 1 : 0,
                    editSummary,
                    token
                ]
            );

            // Build structured preferences object for CRM
            const preferencesObj = {
                tripOccasion: trip_occasion,
                hotelPreference: hotel_preference,
                mealPlan: meal_plan_preference,
                foodPreference: food_preference,
                roomsCount: rooms_count,
                roomType: room_type_preference,
                vehicleType: vehicle_preference,
                sightseeingPace: sightseeing_pace,
                pickupDropLocation: pickup_drop_location,
                transportationMode: transportation_mode,
                flightTrainDetails: flight_train_details,
                specialRequirements: special_requirements,
                additionalNotes: additional_notes,
                childrenAges: children_ages,
                couponCode: applied_coupon_code,
                submittedVia: 'Customer Self-Service Trip Form',
                submittedAt: current.submitted_at ? new Date(current.submitted_at).toISOString() : new Date().toISOString(),
                lastEditedAt: isUpdate ? new Date().toISOString() : null,
                editCount: nextEditCount,
                lastEditSummary: editSummary
            };
            const preferencesJsonStr = JSON.stringify(preferencesObj);

            const totalPax = pax_adult + pax_child + pax_infant;
            const travelersStr = `${totalPax} (${pax_adult} Adults${pax_child > 0 ? `, ${pax_child} Children` : ''}${pax_infant > 0 ? `, ${pax_infant} Infants` : ''})`;

            let resolvedBookingId = current.booking_id || null;
            let assignedStaffCandidate = null;

            // 2. Synchronize to LEAD (if linked)
            if (current.lead_id) {
                try {
                    const [lMeta] = await pool.query('SELECT assigned_to, converted_booking_id FROM leads WHERE id = ? LIMIT 1', [current.lead_id]);
                    if (lMeta.length > 0) {
                        assignedStaffCandidate = lMeta[0].assigned_to || assignedStaffCandidate;
                        if (!resolvedBookingId && lMeta[0].converted_booking_id) {
                            resolvedBookingId = lMeta[0].converted_booking_id;
                        }
                    }

                    await pool.query(
                        `UPDATE leads SET
                            name = COALESCE(NULLIF(?, ''), name),
                            phone = COALESCE(NULLIF(?, ''), phone),
                            whatsapp = COALESCE(NULLIF(?, ''), whatsapp),
                            is_whatsapp_same = ?,
                            email = ?,
                            destination = COALESCE(NULLIF(?, ''), destination),
                            start_date = ?,
                            end_date = ?,
                            pax_adult = ?,
                            pax_child = ?,
                            pax_infant = ?,
                            travelers = ?,
                            residential_address = ?,
                            office_address = ?,
                            budget = ?,
                            preferences = ?,
                            trip_form_status = 'Submitted'
                        WHERE id = ?`,
                        [
                            customer_name, customer_phone, whatsapp_number, is_whatsapp_same,
                            customer_email || null, destination, start_date, end_date,
                            pax_adult, pax_child, pax_infant, travelersStr,
                            residential_address || null, office_address || null, travel_budget || null,
                            preferencesJsonStr, current.lead_id
                        ]
                    );

                    const logMessage = isUpdate
                        ? `Customer updated Trip Form (Edit #${nextEditCount}): ${editSummary}`
                        : `Customer completed Self-Service Trip Form. Total ${totalPax} traveler(s), ${rooms_count} room(s), Hotel: ${hotel_preference || 'Standard'}, Vehicle: ${vehicle_preference || 'Standard'}.`;

                    await pool.query(
                        `INSERT INTO lead_logs (lead_id, type, content, timestamp, sender)
                         VALUES (?, 'System', ?, NOW(), 'Customer Portal')`,
                        [current.lead_id, logMessage]
                    );
                } catch (leadSyncErr) {
                    console.error('[TripForms] lead sync error:', leadSyncErr);
                }
            }

            // 3. Synchronize to CUSTOMER profile & Co-Travelers (deduplicated update-or-insert)
            let customerIdToUse = current.customer_id;
            try {
                if (!customerIdToUse && customer_phone) {
                    const cleanPhone = customer_phone.replace(/\D/g, '').slice(-10);
                    if (cleanPhone.length >= 8) {
                        const [cMatches] = await pool.query(
                            `SELECT id FROM customers WHERE REPLACE(phone, ' ', '') LIKE ? LIMIT 1`,
                            [`%${cleanPhone}%`]
                        );
                        if (cMatches.length > 0) {
                            customerIdToUse = cMatches[0].id;
                        }
                    }
                }

                if (customerIdToUse) {
                    await pool.query(
                        `UPDATE customers SET
                            prefix = COALESCE(NULLIF(?, ''), prefix),
                            dob = COALESCE(NULLIF(?, ''), dob),
                            address = ?,
                            office_address = ?,
                            whatsapp = COALESCE(NULLIF(?, ''), whatsapp),
                            is_whatsapp_same = ?,
                            preferences = ?
                        WHERE id = ?`,
                        [
                            salutation, dob, residential_address || null, office_address || null,
                            whatsapp_number, is_whatsapp_same, preferencesJsonStr, customerIdToUse
                        ]
                    );

                    if (passengers.length > 0) {
                        const [existingCotravelers] = await pool.query(
                            'SELECT id, name FROM customer_co_travelers WHERE customer_id = ?',
                            [customerIdToUse]
                        );
                        const existingByName = new Map(
                            (existingCotravelers || []).map(r => [String(r.name || '').trim().toLowerCase(), r.id])
                        );

                        for (const pax of passengers) {
                            const paxName = String(pax.name || '').trim();
                            if (!paxName) continue;
                            const { dob: paxDob, age: paxAge } = extractPassengerAgeAndDob(pax);
                            const paxPhone = pax.mobile || pax.phone || null;
                            const paxAadhar = pax.aadhar_no || pax.aadharCardNo || null;
                            const existingId = existingByName.get(paxName.toLowerCase());

                            try {
                                if (existingId) {
                                    await pool.query(
                                        `UPDATE customer_co_travelers SET
                                            relation = ?, phone = ?, passport_no = COALESCE(?, passport_no),
                                            dob = COALESCE(?, dob), aadhar_no = ?, gender = ?, age = COALESCE(?, age)
                                         WHERE id = ? AND customer_id = ?`,
                                        [
                                            pax.relation || 'Co-Traveler',
                                            paxPhone,
                                            pax.passport_no || null,
                                            paxDob,
                                            paxAadhar,
                                            pax.gender || null,
                                            paxAge,
                                            existingId,
                                            customerIdToUse
                                        ]
                                    );
                                } else {
                                    const [insRes] = await pool.query(
                                        `INSERT INTO customer_co_travelers (
                                            customer_id, name, relation, phone, passport_no, dob, aadhar_no, gender, age
                                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                                        [
                                            customerIdToUse,
                                            paxName,
                                            pax.relation || 'Co-Traveler',
                                            paxPhone,
                                            pax.passport_no || null,
                                            paxDob,
                                            paxAadhar,
                                            pax.gender || null,
                                            paxAge
                                        ]
                                    );
                                    if (insRes?.insertId) {
                                        existingByName.set(paxName.toLowerCase(), insRes.insertId);
                                    }
                                }
                            } catch (paxErr) {
                                console.warn('[TripForms] co-traveler sync error:', paxErr.message);
                            }
                        }
                    }
                }
            } catch (custSyncErr) {
                console.error('[TripForms] customer sync error:', custSyncErr);
            }

            // 4. Synchronize to BOOKING (if linked directly or via converted lead)
            if (resolvedBookingId) {
                try {
                    if (!assignedStaffCandidate) {
                        const [bMeta] = await pool.query('SELECT assigned_to FROM bookings WHERE id = ? LIMIT 1', [resolvedBookingId]);
                        if (bMeta.length > 0) assignedStaffCandidate = bMeta[0].assigned_to;
                    }

                    await pool.query(
                        `UPDATE bookings SET
                            customer_name = COALESCE(NULLIF(?, ''), customer_name),
                            customer_phone = COALESCE(NULLIF(?, ''), customer_phone),
                            customer_email = ?,
                            whatsapp = COALESCE(NULLIF(?, ''), whatsapp),
                            is_whatsapp_same = ?,
                            residential_address = ?,
                            office_address = ?,
                            pax_adult = ?,
                            pax_child = ?,
                            pax_infant = ?,
                            pax_count = ?,
                            booking_date = COALESCE(?, booking_date),
                            end_date = ?,
                            applied_coupon_code = ?,
                            coupon_discount_amount = ?,
                            trip_form_status = 'Submitted'
                        WHERE id = ?`,
                        [
                            customer_name, customer_phone, customer_email || null, whatsapp_number, is_whatsapp_same,
                            residential_address || null, office_address || null, pax_adult, pax_child, pax_infant, totalPax,
                            start_date, end_date, applied_coupon_code, coupon_discount_amount,
                            resolvedBookingId
                        ]
                    );
                } catch (bookingSyncErr) {
                    console.error('[TripForms] booking sync error:', bookingSyncErr);
                }
            }

            // 5. In-app notification for assigned Staff / Admins
            try {
                let targetStaffIds = [];
                if (assignedStaffCandidate && !Number.isNaN(Number(assignedStaffCandidate))) {
                    targetStaffIds.push(Number(assignedStaffCandidate));
                } else {
                    const [admins] = await pool.query(
                        `SELECT id FROM staff_members WHERE LOWER(role) IN ('admin', 'super admin', 'manager') AND (status = 'Active' OR status IS NULL) LIMIT 3`
                    ).catch(() => [[]]);
                    if (Array.isArray(admins) && admins.length > 0) {
                        targetStaffIds = admins.map(a => Number(a.id)).filter(n => Number.isFinite(n));
                    }
                }
                if (targetStaffIds.length === 0) targetStaffIds = [0];

                const destTitle = destination || 'their customized trip';
                const notifTitle = isUpdate
                    ? `Trip Form Updated (#${nextEditCount}): ${customer_name}`
                    : `Trip Form Submitted: ${customer_name}`;
                const notifBody = isUpdate
                    ? `Customer updated details for ${destTitle}: ${editSummary}`
                    : `Customer submitted trip specifications for ${destTitle} (${totalPax} passengers, ${rooms_count} rooms).`;

                for (const staffId of targetStaffIds) {
                    const notifId = `NOTIF-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
                    await pool.query(
                        `INSERT INTO in_app_notifications (id, staff_id, sender_id, title, message, type, is_read, created_at)
                         VALUES (?, ?, 0, ?, ?, 'lead', 0, NOW())`,
                        [notifId, staffId, notifTitle, notifBody]
                    ).catch(() => {});
                }
            } catch (_) {}

            const [freshRows] = await pool.query('SELECT * FROM trip_detail_forms WHERE token = ?', [token]);
            const updatedForm = normalizeFormRow(freshRows[0]);

            res.json({
                success: true,
                isUpdate,
                editCount: nextEditCount,
                editSummary,
                message: isUpdate
                    ? 'Your trip details have been updated! Our travel specialist has been notified.'
                    : 'Thank you! Your trip preferences and traveler details have been received successfully.',
                referenceToken: token,
                submittedAt: updatedForm?.submitted_at || new Date().toISOString(),
                form: updatedForm
            });
        } catch (error) {
            console.error('[TripForms Submit] error:', error);
            res.status(500).json({ error: error.message || 'Failed to submit trip details' });
        }
    });

    // Mount routers on Express app
    app.use('/api/trip-forms', adminRouter);
    app.use('/api/public/trip-details', publicRouter);
    console.log('[TripForms] Registered /api/trip-forms and /api/public/trip-details routes');
}
