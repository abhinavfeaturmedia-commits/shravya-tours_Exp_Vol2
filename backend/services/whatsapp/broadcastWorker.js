/**
 * WhatsApp Broadcast Worker & Background Job Tick
 *
 * Handles:
 * - Throttled template broadcast sending with per-recipient variable mapping
 * - Safe resume of failed/pending recipients without duplicate sends
 * - Scheduled broadcasts & pending automation waits (`wait_for_reply` / `wait`)
 */

import crypto from 'crypto';
import { sendAndStoreWhatsAppMessage, emitWaEvent } from './messageService.js';
import { executeAutomationSteps } from './automationEngine.js';

function parseJsonSafe(val, fallback) {
    if (!val) return fallback;
    if (typeof val !== 'string') return val;
    try { return JSON.parse(val); } catch { return fallback; }
}

function resolveVarToken(token, contact, lead = null) {
    const t = String(token || '').trim();
    switch (t) {
        case '{{name}}':
        case '{{customer_name}}':
            return contact.display_name || contact.profile_name || 'Traveler';
        case '{{phone}}':
            return contact.phone_e164 ? `+${contact.phone_e164}` : '';
        case '{{destination}}':
            return lead?.destination || 'your dream destination';
        case '{{travelers}}':
            return lead?.travelers || 'your group';
        default:
            return t;
    }
}

/**
 * Executes sending for all `pending` recipients of a broadcast campaign.
 */
export async function dispatchBroadcastCampaign(pool, { broadcastId, eventBus = null, batchDelayMs = 180 }) {
    const [bRows] = await pool.query('SELECT * FROM wa_broadcasts WHERE id = ? LIMIT 1', [broadcastId]);
    const broadcast = bRows[0];
    if (!broadcast) throw new Error('Broadcast campaign not found.');

    await pool.query(
        `UPDATE wa_broadcasts SET status = 'Sending', started_at = COALESCE(started_at, NOW()) WHERE id = ?`,
        [broadcastId]
    );

    const [recipients] = await pool.query(`
        SELECT r.*, c.display_name, c.profile_name, c.phone_e164 AS contact_phone, c.lead_id
        FROM wa_broadcast_recipients r
        JOIN wa_contacts c ON r.wa_contact_id = c.id
        WHERE r.broadcast_id = ? AND r.status = 'pending'
    `, [broadcastId]);

    const varMapping = parseJsonSafe(broadcast.variable_mapping, []);
    const headerMedia = broadcast.header_media_url
        ? { type: 'image', link: broadcast.header_media_url }
        : null;

    let sentInc = 0;
    let failedInc = 0;

    for (const rec of recipients) {
        try {
            let lead = null;
            if (rec.lead_id) {
                const [lRows] = await pool.query('SELECT destination, travelers FROM leads WHERE id = ? LIMIT 1', [rec.lead_id]);
                lead = lRows[0] || null;
            }
            const resolvedParams = Array.isArray(varMapping)
                ? varMapping.map(tok => resolveVarToken(tok, {
                    display_name: rec.display_name,
                    profile_name: rec.profile_name,
                    phone_e164: rec.contact_phone || rec.phone_e164,
                }, lead))
                : [];

            const res = await sendAndStoreWhatsAppMessage(pool, {
                toPhone: rec.phone_e164,
                customerName: rec.display_name || rec.profile_name,
                messageType: 'template',
                templateName: broadcast.template_name,
                templateLanguage: broadcast.template_language || 'en',
                bodyParams: resolvedParams,
                headerMedia,
                senderType: 'broadcast',
                staffName: broadcast.name,
                broadcastId,
                simulateIfUnconfigured: true,
                eventBus,
            });

            await pool.query(
                `UPDATE wa_broadcast_recipients
                 SET status = 'sent', wamid = ?, resolved_vars = ?, sent_at = NOW(), error_message = NULL
                 WHERE id = ?`,
                [res.message?.wamid || null, JSON.stringify(resolvedParams), rec.id]
            );
            sentInc++;
        } catch (err) {
            await pool.query(
                `UPDATE wa_broadcast_recipients SET status = 'failed', error_message = ? WHERE id = ?`,
                [err.message || 'Send failed', rec.id]
            );
            failedInc++;
        }

        if (batchDelayMs > 0) {
            await new Promise(r => setTimeout(r, batchDelayMs));
        }
    }

    await pool.query(`
        UPDATE wa_broadcasts b
        SET status = 'Completed',
            completed_at = NOW(),
            sent_count = (SELECT COUNT(*) FROM wa_broadcast_recipients WHERE broadcast_id = b.id AND status IN ('sent','delivered','read')),
            delivered_count = (SELECT COUNT(*) FROM wa_broadcast_recipients WHERE broadcast_id = b.id AND status IN ('delivered','read')),
            read_count = (SELECT COUNT(*) FROM wa_broadcast_recipients WHERE broadcast_id = b.id AND status = 'read'),
            failed_count = (SELECT COUNT(*) FROM wa_broadcast_recipients WHERE broadcast_id = b.id AND status = 'failed')
        WHERE b.id = ?
    `, [broadcastId]);

    emitWaEvent(eventBus, 'broadcast:updated', { broadcastId, sentInc, failedInc });
    return { broadcastId, sentInc, failedInc };
}

/**
 * Periodic cron tick called every 30s in `backend/index.js`.
 * Safe if tables are still initializing.
 */
export async function processPendingWhatsAppJobs(pool, { eventBus = null } = {}) {
    try {
        // 1. Trigger due scheduled broadcasts
        const [dueBroadcasts] = await pool.query(`
            SELECT id FROM wa_broadcasts
            WHERE status = 'Scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= NOW()
            LIMIT 3
        `);
        for (const b of dueBroadcasts) {
            await dispatchBroadcastCampaign(pool, { broadcastId: b.id, eventBus }).catch(err =>
                console.warn('[WA Broadcast Cron] Error:', err.message)
            );
        }

        // 2. Resume due pending automation waits
        const [dueAutomations] = await pool.query(`
            SELECT p.*, a.steps, a.name AS automation_name, a.trigger_type
            FROM wa_automation_pending p
            JOIN wa_automations a ON p.automation_id = a.id
            WHERE p.status = 'pending'
              AND p.resume_at <= NOW()
              AND (p.locked_until IS NULL OR p.locked_until < NOW())
            LIMIT 10
        `);

        for (const item of dueAutomations) {
            const [claim] = await pool.query(
                `UPDATE wa_automation_pending SET locked_until = DATE_ADD(NOW(), INTERVAL 2 MINUTE) WHERE id = ? AND status = 'pending'`,
                [item.id]
            );
            if (claim.affectedRows === 0) continue;

            try {
                const [cRows] = await pool.query('SELECT * FROM wa_conversations WHERE id = ? LIMIT 1', [item.conversation_id]);
                const [ctRows] = await pool.query('SELECT * FROM wa_contacts WHERE id = ? LIMIT 1', [item.wa_contact_id]);
                if (cRows[0] && ctRows[0]) {
                    await executeAutomationSteps(pool, {
                        automation: { id: item.automation_id, name: item.automation_name, trigger_type: item.trigger_type },
                        steps: parseJsonSafe(item.steps, []),
                        startIndex: Number(item.next_step_index || 0),
                        conversation: cRows[0],
                        contact: ctRows[0],
                        vars: parseJsonSafe(item.context_vars, {}),
                        eventBus,
                    });
                }
                await pool.query(`UPDATE wa_automation_pending SET status = 'completed' WHERE id = ?`, [item.id]);
            } catch (err) {
                await pool.query(`UPDATE wa_automation_pending SET status = 'failed' WHERE id = ?`, [item.id]);
            }
        }
    } catch (_) {
        // Ignore startup race before migrations complete
    }
}
