/**
 * Unified WhatsApp Outbound & Storage Service
 *
 * Single shared path used by Inbox agents, Automations, Visual Flows,
 * Broadcasts, AI Concierge, and Booking/Operations 1-click sends.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
    loadActiveWaConfig,
    sendInteractiveButtons,
    sendInteractiveList,
    sendMediaMessage,
    sendTemplateMessage,
    sendTextMessage,
    uploadMediaBufferToMeta,
} from './metaClient.js';
import { normalizeWhatsAppPhone } from './crypto.js';
import { resolveOrCreateWaThread } from './leadSync.js';

export function emitWaEvent(eventBus, eventName, payload) {
    if (!eventBus) return;
    eventBus.emit('app-whatsapp', {
        event: eventName,
        ...payload,
        timestamp: new Date().toISOString(),
    });
}

/**
 * Checks whether the 24-hour customer service window is still open.
 */
export function isWindowOpen(conversation) {
    if (!conversation?.window_expires_at) return false;
    return new Date(conversation.window_expires_at).getTime() > Date.now();
}

/**
 * Resolves a recipient (by conversationId, phone, or leadId) and sends a WhatsApp message,
 * persists it in `wa_messages`, updates `wa_conversations`, and emits SSE updates.
 */
export async function sendAndStoreWhatsAppMessage(pool, {
    conversationId = null,
    toPhone = null,
    leadId = null,
    bookingId = null,
    customerName = '',
    messageType = 'text',
    text = '',
    templateName = null,
    templateLanguage = 'en',
    bodyParams = [],
    headerParams = [],
    headerMedia = null,
    mediaType = null,
    mediaFile = null, // { buffer, originalname, mimetype, localUrl }
    mediaUrl = null,
    mediaFilename = null,
    caption = '',
    interactive = null, // { kind: 'buttons'|'list', bodyText, buttons, sections, buttonLabel, headerText, footerText }
    replyToWamid = null,
    isInternalNote = false,
    senderType = 'staff', // 'staff' | 'ai' | 'flow' | 'automation' | 'broadcast'
    staffId = null,
    staffName = null,
    aiGenerated = false,
    broadcastId = null,
    simulateIfUnconfigured = false,
    eventBus = null,
}) {
    // 1. Resolve conversation + contact
    let conv = null;
    let contact = null;

    if (conversationId) {
        const [cRows] = await pool.query(`
            SELECT c.*, ct.phone_e164, ct.bsuid, ct.display_name, ct.profile_name, ct.customer_id, ct.lead_id AS contact_lead_id
            FROM wa_conversations c
            JOIN wa_contacts ct ON c.wa_contact_id = ct.id
            WHERE c.id = ? LIMIT 1
        `, [conversationId]);
        if (cRows.length === 0) throw new Error('Conversation not found.');
        conv = cRows[0];
        contact = {
            id: conv.wa_contact_id,
            phone_e164: conv.phone_e164,
            bsuid: conv.bsuid,
            display_name: conv.display_name,
        };
    } else if (toPhone) {
        const cfg = await loadActiveWaConfig(pool);
        const resolved = await resolveOrCreateWaThread(pool, {
            fromRaw: toPhone,
            profileName: customerName,
            defaultCountryCode: cfg?.default_country_code || '91',
            autoCreateLead: false,
            eventBus,
        });
        conv = resolved.conversation;
        contact = resolved.contact;
        if (leadId || bookingId) {
            await pool.query(
                `UPDATE wa_conversations SET lead_id = COALESCE(lead_id, ?), booking_id = COALESCE(booking_id, ?) WHERE id = ?`,
                [leadId || null, bookingId || null, conv.id]
            );
        }
    } else {
        throw new Error('conversationId or toPhone is required.');
    }

    const msgId = `WAM-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    // 2. Internal Note (never goes to Meta)
    if (isInternalNote) {
        await pool.query(`
            INSERT INTO wa_messages (
                id, conversation_id, direction, sender_type, staff_id, staff_name,
                message_type, body, status, is_internal_note
            ) VALUES (?, ?, 'outbound', 'staff', ?, ?, 'text', ?, 'sent', 1)
        `, [msgId, conv.id, staffId, staffName || 'Agent', text]);

        const preview = `[Note] ${String(text || '').slice(0, 120)}`;
        await pool.query(
            `UPDATE wa_conversations SET last_message_preview = ?, last_message_at = NOW() WHERE id = ?`,
            [preview, conv.id]
        );
        const [saved] = await pool.query('SELECT * FROM wa_messages WHERE id = ? LIMIT 1', [msgId]);
        emitWaEvent(eventBus, 'message:new', { conversationId: conv.id, message: saved[0] });
        return { message: saved[0], conversationId: conv.id, contact };
    }

    // 3. Load Meta config
    const cfg = await loadActiveWaConfig(pool);
    const recipient = contact.phone_e164 || contact.bsuid;
    if (!recipient) throw new Error('Contact has no phone number or WhatsApp BSUID.');

    const hasLiveCreds = Boolean(cfg?.enabled && cfg?.phone_number_id && cfg?.accessToken);

    // Enforce 24h window for non-template outbound messages when live Meta is enabled
    if (hasLiveCreds && messageType !== 'template' && !isWindowOpen(conv)) {
        const err = new Error('24-hour customer service window has expired. Please send an approved WhatsApp Template Message to reopen the conversation.');
        err.status = 400;
        err.code = 'WINDOW_EXPIRED';
        throw err;
    }

    let wamid = null;
    let sendStatus = 'sent';
    let errCode = null;
    let errMsg = null;
    let storedMediaUrl = mediaUrl || null;
    let storedMediaMime = mediaFile?.mimetype || null;
    let storedFilename = mediaFilename || mediaFile?.originalname || null;
    let previewText = text || '';

    if (hasLiveCreds) {
        try {
            if (messageType === 'template') {
                const res = await sendTemplateMessage({
                    phoneNumberId: cfg.phone_number_id,
                    accessToken: cfg.accessToken,
                    to: recipient,
                    templateName,
                    languageCode: templateLanguage,
                    bodyParams,
                    headerParams,
                    headerMedia,
                });
                wamid = res.messageId;
                previewText = previewText || `Template: ${templateName}`;
            } else if (messageType === 'interactive' && interactive) {
                const res = interactive.kind === 'list'
                    ? await sendInteractiveList({
                        phoneNumberId: cfg.phone_number_id,
                        accessToken: cfg.accessToken,
                        to: recipient,
                        bodyText: interactive.bodyText || text,
                        buttonLabel: interactive.buttonLabel,
                        sections: interactive.sections || [],
                        headerText: interactive.headerText,
                        footerText: interactive.footerText,
                    })
                    : await sendInteractiveButtons({
                        phoneNumberId: cfg.phone_number_id,
                        accessToken: cfg.accessToken,
                        to: recipient,
                        bodyText: interactive.bodyText || text,
                        buttons: interactive.buttons || [],
                        headerText: interactive.headerText,
                        footerText: interactive.footerText,
                    });
                wamid = res.messageId;
                previewText = interactive.bodyText || text || 'Interactive Menu';
            } else if (mediaType && (mediaFile || mediaUrl)) {
                let uploadedMediaId = null;
                if (mediaFile?.buffer) {
                    uploadedMediaId = await uploadMediaBufferToMeta({
                        phoneNumberId: cfg.phone_number_id,
                        accessToken: cfg.accessToken,
                        buffer: mediaFile.buffer,
                        mimeType: mediaFile.mimetype,
                        filename: mediaFile.originalname,
                    });
                    storedMediaUrl = mediaFile.localUrl || storedMediaUrl;
                }
                const res = await sendMediaMessage({
                    phoneNumberId: cfg.phone_number_id,
                    accessToken: cfg.accessToken,
                    to: recipient,
                    mediaType,
                    mediaId: uploadedMediaId,
                    mediaUrl: uploadedMediaId ? null : storedMediaUrl,
                    caption: caption || text,
                    filename: storedFilename,
                    replyToWamid,
                });
                wamid = res.messageId;
                previewText = caption || text || `[${mediaType}] ${storedFilename || ''}`.trim();
            } else {
                const res = await sendTextMessage({
                    phoneNumberId: cfg.phone_number_id,
                    accessToken: cfg.accessToken,
                    to: recipient,
                    text,
                    replyToWamid,
                });
                wamid = res.messageId;
                previewText = text;
            }
        } catch (metaErr) {
            sendStatus = 'failed';
            errCode = metaErr.code ? String(metaErr.code) : 'META_SEND_ERROR';
            errMsg = metaErr.friendlyReason || metaErr.message;

            // Still store failed message in thread so staff see why it bounced
            await pool.query(`
                INSERT INTO wa_messages (
                    id, conversation_id, wamid, direction, sender_type, staff_id, staff_name,
                    message_type, body, media_url, media_mime, media_filename, reply_to_wamid,
                    interactive_payload, template_name, status, error_code, error_message, ai_generated, broadcast_id
                ) VALUES (?, ?, NULL, 'outbound', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'failed', ?, ?, ?, ?)
            `, [
                msgId, conv.id, senderType, staffId, staffName,
                mediaType || messageType, previewText, storedMediaUrl, storedMediaMime, storedFilename, replyToWamid,
                interactive ? JSON.stringify(interactive) : null, templateName, errCode, errMsg, aiGenerated ? 1 : 0, broadcastId,
            ]);
            const [failedRow] = await pool.query('SELECT * FROM wa_messages WHERE id = ? LIMIT 1', [msgId]);
            emitWaEvent(eventBus, 'message:new', { conversationId: conv.id, message: failedRow[0] });
            const e = new Error(errMsg);
            e.status = metaErr.status || 502;
            e.messageRecord = failedRow[0];
            throw e;
        }
    } else if (simulateIfUnconfigured) {
        wamid = `wamid.sim.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`;
        sendStatus = 'sent';
        previewText = previewText || (templateName ? `Template: ${templateName}` : 'Message');
    } else {
        const err = new Error('WhatsApp Cloud API is not enabled or configured in Settings → Integrations.');
        err.status = 400;
        err.code = 'WA_NOT_CONFIGURED';
        throw err;
    }

    // 4. Persist outbound message
    await pool.query(`
        INSERT INTO wa_messages (
            id, conversation_id, wamid, direction, sender_type, staff_id, staff_name,
            message_type, body, media_url, media_mime, media_filename, reply_to_wamid,
            interactive_payload, template_name, status, ai_generated, broadcast_id
        ) VALUES (?, ?, ?, 'outbound', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
        msgId, conv.id, wamid, senderType, staffId, staffName,
        mediaType || messageType, previewText, storedMediaUrl, storedMediaMime, storedFilename, replyToWamid,
        interactive ? JSON.stringify(interactive) : null, templateName, sendStatus, aiGenerated ? 1 : 0, broadcastId,
    ]);

    // 5. Update conversation summary (and auto-pause AI if a human agent replied manually)
    const pauseAiSql = senderType === 'staff' ? ', ai_paused_by_human = 1' : '';
    await pool.query(`
        UPDATE wa_conversations
        SET last_message_preview = ?,
            last_message_direction = 'outbound',
            last_message_at = NOW(),
            unread_count = 0
            ${pauseAiSql}
        WHERE id = ?
    `, [String(previewText || '').slice(0, 480), conv.id]);

    const [savedRows] = await pool.query('SELECT * FROM wa_messages WHERE id = ? LIMIT 1', [msgId]);
    emitWaEvent(eventBus, 'message:new', {
        conversationId: conv.id,
        message: savedRows[0],
        conversationUpdate: {
            id: conv.id,
            last_message_preview: String(previewText || '').slice(0, 480),
            last_message_direction: 'outbound',
            last_message_at: new Date().toISOString(),
            ai_paused_by_human: senderType === 'staff' ? 1 : conv.ai_paused_by_human,
        },
    });

    return {
        message: savedRows[0],
        conversationId: conv.id,
        contact,
        simulated: !hasLiveCreds,
    };
}

/**
 * Helper to save a multipart uploaded media buffer to private WhatsApp storage.
 */
export function saveLocalWhatsAppMedia(storageDir, file) {
    if (!fs.existsSync(storageDir)) {
        fs.mkdirSync(storageDir, { recursive: true });
    }
    const ext = path.extname(file.originalname || '') || '.bin';
    const filename = `wa-out-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(storageDir, filename), file.buffer);
    return {
        filename,
        localUrl: `/api/whatsapp/media/${filename}`,
    };
}
