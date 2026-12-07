/**
 * WhatsApp Contact Deduplication & Automatic CRM Customer/Lead Sync
 *
 * Bridges incoming WhatsApp senders directly into Shrawello's existing
 * `customers` and `leads` tables without duplicating contacts or threads.
 */

import crypto from 'crypto';
import { isBusinessScopedUserId, normalizeWhatsAppPhone } from './crypto.js';

const POPULAR_TRAVEL_DESTINATIONS = [
    'Kashmir', 'Srinagar', 'Gulmarg', 'Pahalgam', 'Leh Ladakh', 'Ladakh',
    'Himachal', 'Shimla', 'Manali', 'Spiti', 'Dharamshala', 'Dalhousie',
    'Uttarakhand', 'Nainital', 'Mussoorie', 'Rishikesh', 'Haridwar', 'Kedarnath', 'Char Dham',
    'Kerala', 'Munnar', 'Alleppey', 'Kochi', 'Wayanad',
    'Goa', 'Rajasthan', 'Jaipur', 'Udaipur', 'Jaisalmer', 'Jodhpur',
    'Andaman', 'Mahabaleshwar', 'Lonavala', 'Alibaug', 'Shirdi', 'Konkan',
    'Varanasi', 'Ayodhya', 'Sikkim', 'Gangtok', 'Darjeeling', 'Coorg', 'Ooty',
    'Dubai', 'Bali', 'Thailand', 'Phuket', 'Krabi', 'Singapore', 'Malaysia',
    'Vietnam', 'Maldives', 'Sri Lanka', 'Nepal', 'Bhutan', 'Europe', 'Switzerland', 'Turkey', 'Baku', 'Mauritius'
];

/**
 * Lightweight heuristic parser for inbound WhatsApp messages on the server.
 * Extracts destination, traveler count, and approximate budget cleanly with zero latency.
 */
export function extractTravelHintsFromText(text) {
    if (!text) return {};
    const str = String(text);
    const lower = str.toLowerCase();

    let destination = null;
    for (const dest of POPULAR_TRAVEL_DESTINATIONS) {
        if (lower.includes(dest.toLowerCase())) {
            destination = dest;
            break;
        }
    }

    let paxAdult = null;
    const paxMatch = str.match(/(\d{1,2})\s*(adults?|pax|people|persons|guests?|travelers?|travellers?|members?)/i);
    if (paxMatch) {
        paxAdult = Math.max(1, Math.min(99, parseInt(paxMatch[1], 10)));
    } else if (/\b(honeymoon|couple)\b/i.test(str)) {
        paxAdult = 2;
    }

    let nights = null;
    const nightsMatch = str.match(/(\d{1,2})\s*(nights?|n\b)/i) || str.match(/(\d{1,2})\s*days?/i);
    if (nightsMatch) {
        const n = parseInt(nightsMatch[1], 10);
        nights = /days?/i.test(nightsMatch[0]) ? Math.max(1, n - 1) : n;
    }

    let budget = null;
    let potentialValue = null;
    const budgetMatch = str.match(/(?:budget|rs\.?|inr|₹)\s*(?:is|of|around|approx\.?|about|under|upto)?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,.]+)\s*(k|lakh|lac)?/i);
    if (budgetMatch) {
        const rawNum = parseFloat(budgetMatch[1].replace(/,/g, ''));
        if (!Number.isNaN(rawNum)) {
            const unit = (budgetMatch[2] || '').toLowerCase();
            const val = unit === 'k' ? rawNum * 1000 : (unit === 'lakh' || unit === 'lac') ? rawNum * 100000 : rawNum;
            potentialValue = Math.round(val);
            budget = `₹${potentialValue.toLocaleString('en-IN')}`;
        }
    }

    return {
        destination,
        paxAdult,
        nights,
        budget,
        potentialValue,
    };
}

/**
 * Finds or creates a deduplicated `wa_contacts` row and guarantees a single
 * `wa_conversations` row (`UNIQUE (wa_contact_id)`), plus bridges to `customers` & `leads`.
 */
export async function resolveOrCreateWaThread(pool, {
    fromRaw,
    profileName = '',
    username = '',
    parentUserId = null,
    defaultCountryCode = '91',
    autoCreateLead = true,
    aiAutoParse = true,
    inboundText = '',
    callAiCompletion = null,
    eventBus = null,
}) {
    const rawStr = String(fromRaw || '').trim();
    const bsuidMode = isBusinessScopedUserId(rawStr);
    const norm = bsuidMode ? { e164: '', last10: '', display: '' } : normalizeWhatsAppPhone(rawStr, defaultCountryCode);
    const bsuid = bsuidMode ? rawStr : (parentUserId || null);

    // 1. Lookup existing wa_contact
    let contact = null;
    if (norm.e164) {
        const [rows] = await pool.query(
            'SELECT * FROM wa_contacts WHERE phone_e164 = ? OR phone_last10 = ? LIMIT 1',
            [norm.e164, norm.last10]
        );
        if (rows.length > 0) contact = rows[0];
    }
    if (!contact && bsuid) {
        const [rows] = await pool.query('SELECT * FROM wa_contacts WHERE bsuid = ? LIMIT 1', [bsuid]);
        if (rows.length > 0) contact = rows[0];
    }

    // 2. Match existing CRM Customer & Lead by phone last-10
    let matchedCustomer = null;
    let matchedLead = null;
    if (norm.last10 && norm.last10.length >= 6) {
        const [custRows] = await pool.query(`
            SELECT id, name, email, phone, whatsapp
            FROM customers
            WHERE RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(phone,''), ' ', ''), '-', ''), '+', ''), '()', ''), 10) = ?
               OR RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(whatsapp,''), ' ', ''), '-', ''), '+', ''), '()', ''), 10) = ?
               OR RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(alt_phone,''), ' ', ''), '-', ''), '+', ''), '()', ''), 10) = ?
            LIMIT 1
        `, [norm.last10, norm.last10, norm.last10]);
        if (custRows.length > 0) matchedCustomer = custRows[0];

        const [leadRows] = await pool.query(`
            SELECT id, name, status, destination, assigned_to
            FROM leads
            WHERE (RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(phone,''), ' ', ''), '-', ''), '+', ''), '()', ''), 10) = ?
               OR RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(whatsapp,''), ' ', ''), '-', ''), '+', ''), '()', ''), 10) = ?)
              AND status NOT IN ('Lost', 'Converted')
            ORDER BY id DESC
            LIMIT 1
        `, [norm.last10, norm.last10]);
        if (leadRows.length > 0) matchedLead = leadRows[0];
    }

    let isNewContact = false;
    let createdLeadId = null;

    if (!contact) {
        isNewContact = true;
        const contactId = `WAC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const bestName = (matchedCustomer?.name || matchedLead?.name || profileName || username || norm.display || bsuid || 'WhatsApp Guest').trim();

        // Auto-create CRM Lead if enabled and no open lead exists
        if (autoCreateLead && !matchedLead && norm.e164) {
            const hints = extractTravelHintsFromText(inboundText);
            const newLeadId = `LD-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
            const leadPhone = norm.display || norm.e164;
            const travelersStr = hints.paxAdult ? `${hints.paxAdult} Adults` : '2 Adults';

            try {
                // Ensure customer exists if none matched
                let custId = matchedCustomer?.id || null;
                if (!custId) {
                    custId = `CUST-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
                    await pool.query(`
                        INSERT INTO customers (id, name, phone, whatsapp, is_whatsapp_same, type, status, total_spent, bookings_count)
                        VALUES (?, ?, ?, ?, 1, 'New', 'Active', 0.00, 0)
                    `, [custId, bestName, leadPhone, leadPhone]);
                    matchedCustomer = { id: custId, name: bestName };
                }

                await pool.query(`
                    INSERT INTO leads (
                        id, name, phone, whatsapp, is_whatsapp_same,
                        destination, travelers, pax_adult, budget, potential_value,
                        type, status, priority, source, preferences,
                        customer_id, is_returning_customer
                    ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 'Tour', 'New', ?, 'WhatsApp', ?, ?, ?)
                `, [
                    newLeadId,
                    bestName,
                    leadPhone,
                    leadPhone,
                    hints.destination || 'General Inquiry',
                    travelersStr,
                    hints.paxAdult || 2,
                    hints.budget || 'TBD',
                    hints.potentialValue || 0,
                    matchedCustomer ? 'High' : 'Medium',
                    inboundText ? JSON.stringify({ note: `First WhatsApp message: "${String(inboundText).slice(0, 300)}"` }) : null,
                    custId,
                    matchedCustomer ? 1 : 0,
                ]);
                createdLeadId = newLeadId;
                matchedLead = { id: newLeadId, name: bestName, status: 'New', destination: hints.destination || 'General Inquiry' };

                if (eventBus) {
                    eventBus.emitActivity({
                        action: 'WhatsAppLeadCreated',
                        module: 'leads',
                        details: `Auto-created WhatsApp lead for ${bestName} (${leadPhone})`,
                        entity_type: 'lead',
                        entity_id: newLeadId,
                    });
                }
            } catch (leadErr) {
                console.warn('[WA LeadSync] Auto-create lead skipped:', leadErr.message);
            }
        }

        try {
            await pool.query(`
                INSERT INTO wa_contacts (
                    id, phone_e164, phone_last10, bsuid, wa_username,
                    profile_name, display_name, customer_id, lead_id, last_inbound_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
            `, [
                contactId,
                norm.e164 || null,
                norm.last10 || null,
                bsuid || null,
                username || null,
                profileName || null,
                bestName,
                matchedCustomer?.id || null,
                matchedLead?.id || null,
            ]);
            const [inserted] = await pool.query('SELECT * FROM wa_contacts WHERE id = ? LIMIT 1', [contactId]);
            contact = inserted[0];
        } catch (dupErr) {
            // Race condition fallback: re-select if concurrent webhook inserted first
            const [existing] = norm.e164
                ? await pool.query('SELECT * FROM wa_contacts WHERE phone_e164 = ? LIMIT 1', [norm.e164])
                : await pool.query('SELECT * FROM wa_contacts WHERE bsuid = ? LIMIT 1', [bsuid]);
            contact = existing[0];
        }
    } else {
        // Keep profile name, customer link, and lead link fresh
        const nextCustomerId = contact.customer_id || matchedCustomer?.id || null;
        const nextLeadId = contact.lead_id || matchedLead?.id || null;
        const nextProfile = profileName || contact.profile_name;
        const nextDisplay = contact.display_name || matchedCustomer?.name || nextProfile || norm.display;

        await pool.query(`
            UPDATE wa_contacts
            SET profile_name = COALESCE(?, profile_name),
                display_name = COALESCE(?, display_name),
                wa_username = COALESCE(?, wa_username),
                customer_id = COALESCE(customer_id, ?),
                lead_id = COALESCE(lead_id, ?),
                last_inbound_at = NOW()
            WHERE id = ?
        `, [nextProfile, nextDisplay, username || null, nextCustomerId, nextLeadId, contact.id]);

        const [refreshed] = await pool.query('SELECT * FROM wa_contacts WHERE id = ? LIMIT 1', [contact.id]);
        contact = refreshed[0];
    }

    // Non-blocking AI lead enrichment when a brand-new WhatsApp lead was just created
    if (createdLeadId && aiAutoParse && callAiCompletion && inboundText && String(inboundText).trim().length >= 12) {
        setImmediate(async () => {
            try {
                const aiRes = await callAiCompletion({
                    taskType: 'wa_lead_parse',
                    jsonMode: true,
                    maxTokens: 450,
                    timeoutMs: 12000,
                    totalDeadlineMs: 15000,
                    systemPrompt: 'Extract travel lead fields from this WhatsApp message. Return ONLY valid JSON with keys: destination (string|null), paxAdult (number|null), nights (number|null), budget (string|null), potentialValue (number|null), type ("Tour"|"Hotel"|"Car"|"Custom Package").',
                    prompt: `Message: "${String(inboundText).slice(0, 800)}"`,
                });
                const parsed = JSON.parse(aiRes?.text || '{}');
                const updates = [];
                const vals = [];
                if (parsed.destination) { updates.push('destination = ?'); vals.push(String(parsed.destination).slice(0, 120)); }
                if (parsed.paxAdult) {
                    updates.push('pax_adult = ?', 'travelers = ?');
                    vals.push(Number(parsed.paxAdult), `${Number(parsed.paxAdult)} Adults`);
                }
                if (parsed.budget) { updates.push('budget = ?'); vals.push(String(parsed.budget).slice(0, 64)); }
                if (parsed.potentialValue) { updates.push('potential_value = ?'); vals.push(Number(parsed.potentialValue)); }
                if (updates.length > 0) {
                    vals.push(createdLeadId);
                    await pool.query(`UPDATE leads SET ${updates.join(', ')} WHERE id = ?`, vals);
                }
            } catch (_) {
                // Silent best-effort enrichment
            }
        });
    }

    // 3. Find or create strictly ONE conversation per contact
    let [convRows] = await pool.query('SELECT * FROM wa_conversations WHERE wa_contact_id = ? LIMIT 1', [contact.id]);
    let conversation = convRows[0];

    if (!conversation) {
        const convId = `WACV-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const assignedStaffId = matchedLead?.assigned_to ? Number(matchedLead.assigned_to) || null : null;
        try {
            await pool.query(`
                INSERT INTO wa_conversations (
                    id, wa_contact_id, status, assigned_staff_id, lead_id,
                    last_inbound_at, window_expires_at
                ) VALUES (?, ?, 'Open', ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL 24 HOUR))
            `, [convId, contact.id, assignedStaffId, contact.lead_id || null]);
        } catch (_) {
            // Concurrent insert race handled below
        }
        [convRows] = await pool.query('SELECT * FROM wa_conversations WHERE wa_contact_id = ? LIMIT 1', [contact.id]);
        conversation = convRows[0];
    }

    return {
        contact,
        conversation,
        isNewContact,
        createdLeadId,
    };
}
