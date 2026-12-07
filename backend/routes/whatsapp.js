/**
 * WhatsApp Business CRM Routes Module
 *
 * Mounts:
 * - Meta Cloud API Webhook (GET handshake + POST signature-verified events)
 * - Config & Health verification (encrypted credentials, masked responses)
 * - Shared Inbox conversations, messages, media proxy, quick replies
 * - Contacts & CSV import
 * - Meta Templates & Broadcast Campaigns (with resume)
 * - Rule Automations, Visual Button Flows & Free AI Travel Concierge
 */

import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import {
    decryptSecret,
    encryptSecret,
    maskSecret,
    normalizeWhatsAppPhone,
    parseAppSecrets,
    verifyMetaWebhookSignature,
} from '../services/whatsapp/crypto.js';
import {
    deleteTemplateFromMeta,
    explainMetaError,
    fetchPhoneHealth,
    loadActiveWaConfig,
    markMessageAsRead,
    mirrorInboundMetaMedia,
    sendReactionMessage,
    subscribeWabaApp,
    submitTemplateToMeta,
    syncTemplatesFromMeta,
} from '../services/whatsapp/metaClient.js';
import { resolveOrCreateWaThread } from '../services/whatsapp/leadSync.js';
import {
    emitWaEvent,
    saveLocalWhatsAppMedia,
    sendAndStoreWhatsAppMessage,
} from '../services/whatsapp/messageService.js';
import {
    executeAutomationSteps,
    generateTravelAiReply,
    maybeRunAiAutoReply,
    runAutomationsForEvent,
    runInboundFlows,
} from '../services/whatsapp/automationEngine.js';
import { dispatchBroadcastCampaign } from '../services/whatsapp/broadcastWorker.js';
import { getJwtSecret } from '../middleware/security.js';

function parseJsonSafe(val, fallback) {
    if (!val) return fallback;
    if (typeof val !== 'string') return val;
    try { return JSON.parse(val); } catch { return fallback; }
}

const WA_ALLOWED_UPLOAD_MIMES = new Set([
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/3gpp',
    'audio/ogg', 'audio/mpeg', 'audio/aac', 'audio/mp4',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const waMemoryUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 16 * 1024 * 1024 }, // 16MB WhatsApp standard limit
    fileFilter: (_req, file, cb) => {
        cb(null, WA_ALLOWED_UPLOAD_MIMES.has(file.mimetype));
    },
});

export function createWhatsAppRoutes(app, pool, authMiddleware, deps) {
    const {
        getStaffPermissionsAndScope,
        auditLog,
        callAiCompletion,
        eventBus,
        backendRootDir,
    } = deps;

    const privateMediaDir = path.join(backendRootDir, 'uploads_private', 'whatsapp');
    if (!fs.existsSync(privateMediaDir)) {
        fs.mkdirSync(privateMediaDir, { recursive: true });
    }

    const router = express.Router();

    const requirePerm = async (req, res, moduleKey = 'whatsapp_inbox', mode = 'view') => {
        if (!req.user) {
            res.status(401).json({ error: 'Authentication required.' });
            return null;
        }
        const permCtx = await getStaffPermissionsAndScope(req.user);
        if (permCtx.isAdmin || req.user.role === 'admin' || req.user.role === 'Admin') {
            return { permCtx, isAdmin: true };
        }
        const modPerms =
            permCtx.permissions?.[moduleKey] ||
            (moduleKey === 'marketing' ? permCtx.permissions?.marketing_logs : null) ||
            permCtx.permissions?.whatsapp_inbox ||
            permCtx.permissions?.leads ||
            {};
        if (mode === 'admin') {
            res.status(403).json({ error: 'Administrator access required.' });
            return null;
        }
        if (mode === 'view' && !modPerms.view && !modPerms.manage) {
            res.status(403).json({ error: 'Permission denied for WhatsApp CRM.' });
            return null;
        }
        if (mode === 'manage' && !modPerms.manage) {
            res.status(403).json({ error: 'Manage permission required for this action.' });
            return null;
        }
        return { permCtx, isAdmin: false };
    };

    /**
     * Core inbound message processor shared by live Meta webhooks & local Admin Simulator.
     */
    async function processInboundMessage({
        msg,
        contactMeta = {},
        cfg,
        simulated = false,
    }) {
        const wamid = msg.id || `wamid.sim.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`;

        // 1. Deduplicate by wamid
        const [dupRows] = await pool.query('SELECT id FROM wa_messages WHERE wamid = ? LIMIT 1', [wamid]);
        if (dupRows.length > 0) return { deduplicated: true };

        // 2. Parse message content & type
        const msgType = msg.type || 'text';
        let body = '';
        let mediaUrl = null;
        let mediaMime = null;
        let mediaFilename = null;
        let metaMediaId = null;
        let interactivePayload = null;
        let interactiveReplyId = null;
        let interactiveReplyTitle = '';

        if (msgType === 'text') {
            body = msg.text?.body || '';
        } else if (msgType === 'image' && msg.image) {
            metaMediaId = msg.image.id || null;
            mediaMime = msg.image.mime_type || 'image/jpeg';
            body = msg.image.caption || '';
        } else if (msgType === 'video' && msg.video) {
            metaMediaId = msg.video.id || null;
            mediaMime = msg.video.mime_type || 'video/mp4';
            body = msg.video.caption || '';
        } else if (msgType === 'document' && msg.document) {
            metaMediaId = msg.document.id || null;
            mediaMime = msg.document.mime_type || 'application/pdf';
            mediaFilename = msg.document.filename || 'document.pdf';
            body = msg.document.caption || mediaFilename;
        } else if (msgType === 'audio' && msg.audio) {
            metaMediaId = msg.audio.id || null;
            mediaMime = msg.audio.mime_type || 'audio/ogg';
            body = '[Voice Message]';
        } else if (msgType === 'sticker' && msg.sticker) {
            metaMediaId = msg.sticker.id || null;
            mediaMime = msg.sticker.mime_type || 'image/webp';
            body = '[Sticker]';
        } else if (msgType === 'location' && msg.location) {
            const loc = msg.location;
            body = `📍 ${loc.name || 'Shared Location'}${loc.address ? ` — ${loc.address}` : ''} (${loc.latitude}, ${loc.longitude})`;
            interactivePayload = loc;
        } else if (msgType === 'interactive' && msg.interactive) {
            if (msg.interactive.button_reply) {
                interactiveReplyId = msg.interactive.button_reply.id;
                interactiveReplyTitle = msg.interactive.button_reply.title || '';
                body = interactiveReplyTitle || interactiveReplyId;
            } else if (msg.interactive.list_reply) {
                interactiveReplyId = msg.interactive.list_reply.id;
                interactiveReplyTitle = msg.interactive.list_reply.title || '';
                body = interactiveReplyTitle || interactiveReplyId;
            }
            interactivePayload = msg.interactive;
        } else if (msgType === 'button' && msg.button) {
            interactiveReplyId = msg.button.payload || msg.button.text;
            interactiveReplyTitle = msg.button.text || msg.button.payload || '';
            body = interactiveReplyTitle;
            interactivePayload = msg.button;
        } else if (msgType === 'reaction' && msg.reaction) {
            const targetWamid = msg.reaction.message_id;
            const emoji = msg.reaction.emoji || '';
            if (targetWamid) {
                const [tRows] = await pool.query('SELECT id, conversation_id, reactions FROM wa_messages WHERE wamid = ? LIMIT 1', [targetWamid]);
                if (tRows[0]) {
                    const existing = parseJsonSafe(tRows[0].reactions, []);
                    const filtered = existing.filter(r => r.from !== (msg.from || msg.from_user_id));
                    if (emoji) filtered.push({ from: msg.from || msg.from_user_id, emoji, at: new Date().toISOString() });
                    await pool.query('UPDATE wa_messages SET reactions = ? WHERE id = ?', [JSON.stringify(filtered), tRows[0].id]);
                    emitWaEvent(eventBus, 'message:reaction', {
                        conversationId: tRows[0].conversation_id,
                        messageId: tRows[0].id,
                        reactions: filtered,
                    });
                }
            }
            return { reactionHandled: true };
        } else if (msgType === 'unsupported') {
            const reason = msg.errors?.[0]?.error_data?.details || msg.errors?.[0]?.title || 'Unsupported WhatsApp message type (e.g. view-once or poll).';
            body = `[Unsupported] ${reason}`;
        }

        // 3. Mirror inbound media immediately before Meta temp URL expires
        if (metaMediaId && cfg?.accessToken && !simulated) {
            const mirrored = await mirrorInboundMetaMedia({
                mediaId: metaMediaId,
                accessToken: cfg.accessToken,
                storageDir: privateMediaDir,
                preferredFilename: mediaFilename || '',
            });
            if (mirrored) {
                mediaUrl = mirrored.mediaUrl;
                mediaMime = mirrored.mimeType || mediaMime;
            }
        }

        // 4. Resolve or create deduplicated contact, conversation, and auto-lead
        const senderIdentifier = msg.from || msg.from_user_id || contactMeta.wa_id || contactMeta.user_id;
        if (!senderIdentifier) return { skipped: 'no_sender_id' };

        const thread = await resolveOrCreateWaThread(pool, {
            fromRaw: senderIdentifier,
            profileName: contactMeta.profile?.name || '',
            username: contactMeta.profile?.username || '',
            parentUserId: msg.from_parent_user_id || contactMeta.parent_user_id || null,
            defaultCountryCode: cfg?.default_country_code || '91',
            autoCreateLead: cfg?.auto_create_leads !== false,
            aiAutoParse: cfg?.ai_auto_parse_leads !== false,
            inboundText: body,
            callAiCompletion,
            eventBus,
        });

        const { contact, conversation, isNewContact } = thread;
        const [msgCountRows] = await pool.query(
            `SELECT COUNT(*) AS cnt FROM wa_messages WHERE conversation_id = ? AND direction = 'inbound'`,
            [conversation.id]
        );
        const isFirstInbound = Number(msgCountRows[0]?.cnt || 0) === 0;

        // 5. Insert message
        const msgId = `WAM-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        await pool.query(`
            INSERT INTO wa_messages (
                id, conversation_id, wamid, direction, sender_type,
                message_type, body, media_url, media_mime, media_filename, meta_media_id,
                reply_to_wamid, interactive_payload, status
            ) VALUES (?, ?, ?, 'inbound', 'customer', ?, ?, ?, ?, ?, ?, ?, ?, 'delivered')
        `, [
            msgId,
            conversation.id,
            wamid,
            msgType,
            body,
            mediaUrl,
            mediaMime,
            mediaFilename,
            metaMediaId,
            msg.context?.id || null,
            interactivePayload ? JSON.stringify(interactivePayload) : null,
        ]);

        // 6. Reopen conversation + refresh 24-hour customer service window + bump unread
        const preview = String(body || `[${msgType}]`).slice(0, 480);
        await pool.query(`
            UPDATE wa_conversations
            SET status = 'Open',
                unread_count = unread_count + 1,
                last_message_preview = ?,
                last_message_direction = 'inbound',
                last_message_at = NOW(),
                last_inbound_at = NOW(),
                window_expires_at = DATE_ADD(NOW(), INTERVAL 24 HOUR)
            WHERE id = ?
        `, [preview, conversation.id]);

        const [savedMsgRows] = await pool.query('SELECT * FROM wa_messages WHERE id = ? LIMIT 1', [msgId]);
        const savedMsg = savedMsgRows[0];

        // Mark latest sent broadcast as replied if applicable
        try {
            const [recentBcast] = await pool.query(`
                SELECT id, broadcast_id FROM wa_broadcast_recipients
                WHERE wa_contact_id = ? AND replied = 0 AND status IN ('sent', 'delivered', 'read')
                ORDER BY sent_at DESC LIMIT 1
            `, [contact.id]);
            if (recentBcast[0]) {
                await pool.query('UPDATE wa_broadcast_recipients SET replied = 1 WHERE id = ?', [recentBcast[0].id]);
                await pool.query('UPDATE wa_broadcasts SET replied_count = replied_count + 1 WHERE id = ?', [recentBcast[0].broadcast_id]);
            }
        } catch (_) {}

        // Emit live SSE to inbox UI immediately
        emitWaEvent(eventBus, 'message:new', {
            conversationId: conversation.id,
            message: savedMsg,
            contact,
            isNewContact,
        });

        // Mark read on Meta if enabled
        if (!simulated && cfg?.accessToken && cfg?.phone_number_id && msg.id) {
            markMessageAsRead({
                phoneNumberId: cfg.phone_number_id,
                accessToken: cfg.accessToken,
                messageId: msg.id,
            }).catch(() => {});
        }

        // 7. Resume any automation waiting for reply
        try {
            const [waitingAutos] = await pool.query(`
                SELECT p.*, a.steps, a.name AS automation_name, a.trigger_type
                FROM wa_automation_pending p
                JOIN wa_automations a ON p.automation_id = a.id
                WHERE p.conversation_id = ? AND p.status = 'pending' AND p.waiting_for_reply = 1
                LIMIT 3
            `, [conversation.id]);
            for (const w of waitingAutos) {
                await pool.query(`UPDATE wa_automation_pending SET status = 'completed' WHERE id = ?`, [w.id]);
                await executeAutomationSteps(pool, {
                    automation: { id: w.automation_id, name: w.automation_name, trigger_type: w.trigger_type },
                    steps: parseJsonSafe(w.steps, []),
                    startIndex: Number(w.next_step_index || 0),
                    conversation,
                    contact,
                    vars: { ...parseJsonSafe(w.context_vars, {}), reply: body },
                    eventBus,
                });
            }
        } catch (_) {}

        // 8. Run Flows -> Rule Automations -> AI Auto-Reply
        const flowHandled = await runInboundFlows(pool, {
            conversation,
            contact,
            inboundText: body,
            interactiveReplyId,
            interactiveReplyTitle,
            isFirstInbound,
            eventBus,
        }).catch(err => {
            console.warn('[WA Flow Engine]', err.message);
            return false;
        });

        if (isFirstInbound) {
            await runAutomationsForEvent(pool, { triggerType: 'first_inbound', conversation, contact, inboundText: body, eventBus }).catch(() => {});
        }
        await runAutomationsForEvent(pool, { triggerType: 'keyword_match', conversation, contact, inboundText: body, eventBus }).catch(() => {});
        await runAutomationsForEvent(pool, { triggerType: 'inbound_message', conversation, contact, inboundText: body, eventBus }).catch(() => {});

        if (!flowHandled) {
            const [freshConvRows] = await pool.query('SELECT * FROM wa_conversations WHERE id = ? LIMIT 1', [conversation.id]);
            await maybeRunAiAutoReply(pool, {
                conversation: freshConvRows[0] || conversation,
                contact,
                callAiCompletion,
                eventBus,
            }).catch(() => {});
        }

        return { message: savedMsg, conversationId: conversation.id, contactId: contact.id, leadId: contact.lead_id };
    }

    // ══════════════════════════════════════════════════════════════════
    // 1. META WEBHOOK HANDSHAKE & EVENT INGESTION (Public / Signature-Verified)
    // ══════════════════════════════════════════════════════════════════

    router.get('/webhook', async (req, res) => {
        const mode = req.query['hub.mode'];
        const token = req.query['hub.verify_token'];
        const challenge = req.query['hub.challenge'];

        if (mode !== 'subscribe' || !token || !challenge) {
            return res.status(400).send('Invalid webhook verification query');
        }

        try {
            const [rows] = await pool.query('SELECT verify_token FROM wa_configs WHERE verify_token IS NOT NULL');
            const validTokens = rows.map(r => r.verify_token).filter(Boolean);
            if (process.env.META_VERIFY_TOKEN) validTokens.push(process.env.META_VERIFY_TOKEN);

            if (validTokens.some(t => t === token)) {
                return res.status(200).send(String(challenge));
            }
            return res.status(403).send('Verify token mismatch');
        } catch (err) {
            return res.status(500).send('Webhook verification error');
        }
    });

    router.post('/webhook', async (req, res) => {
        try {
            // Collect configured app secrets (DB + env comma-separated)
            const [cfgSecretsRows] = await pool.query('SELECT app_secret_enc FROM wa_configs WHERE app_secret_enc IS NOT NULL');
            const secretList = [];
            for (const row of cfgSecretsRows) {
                const dec = decryptSecret(row.app_secret_enc);
                if (dec) secretList.push(...parseAppSecrets(dec));
            }
            if (process.env.META_APP_SECRET) {
                secretList.push(...parseAppSecrets(process.env.META_APP_SECRET));
            }

            if (secretList.length > 0) {
                const sigHeader = req.headers['x-hub-signature-256'];
                const ok = verifyMetaWebhookSignature(req.rawBody || JSON.stringify(req.body), sigHeader, secretList);
                if (!ok) {
                    console.warn('[WA Webhook] Invalid X-Hub-Signature-256 rejected.');
                    return res.status(401).json({ error: 'Invalid webhook signature' });
                }
            } else if (process.env.NODE_ENV === 'production') {
                console.warn('[WA Webhook] Rejected in production: no Meta App Secret configured.');
                return res.status(401).json({ error: 'Meta App Secret not configured' });
            }

            // Acknowledge Meta immediately before async fanout
            res.status(200).json({ received: true });

            const payload = req.body || {};
            if (payload.object !== 'whatsapp_business_account') return;

            for (const entry of payload.entry || []) {
                for (const change of entry.changes || []) {
                    const field = change.field;
                    const value = change.value || {};

                    if (field === 'message_template_status_update') {
                        const tName = value.message_template_name;
                        const tLang = value.message_template_language;
                        const eventStatus = value.event;
                        if (tName) {
                            await pool.query(
                                `UPDATE wa_templates SET status = ?, rejected_reason = ?, updated_at = NOW()
                                 WHERE name = ? AND (? IS NULL OR language = ?)`,
                                [String(eventStatus || 'PENDING').toUpperCase(), value.reason || null, tName, tLang || null, tLang || null]
                            ).catch(() => {});
                        }
                        continue;
                    }

                    if (field !== 'messages') continue;

                    const phoneNumberId = value.metadata?.phone_number_id || null;
                    const cfg = await loadActiveWaConfig(pool, phoneNumberId);
                    await pool.query('UPDATE wa_configs SET last_webhook_at = NOW() WHERE id = ?', [cfg?.id || 1]).catch(() => {});

                    // Process delivery/read status ticks
                    for (const st of value.statuses || []) {
                        if (!st.id || !st.status) continue;
                        const errObj = st.errors?.[0];
                        const errCode = errObj?.code ? String(errObj.code) : null;
                        const errMsg = errObj ? explainMetaError(errObj.code, errObj.title, errObj.error_data?.details) : null;

                        await pool.query(
                            `UPDATE wa_messages
                             SET status = ?, error_code = COALESCE(?, error_code), error_message = COALESCE(?, error_message)
                             WHERE wamid = ?`,
                            [st.status, errCode, errMsg, st.id]
                        ).catch(() => {});

                        const [msgRow] = await pool.query('SELECT id, conversation_id, broadcast_id FROM wa_messages WHERE wamid = ? LIMIT 1', [st.id]);
                        if (msgRow[0]) {
                            emitWaEvent(eventBus, 'message:status', {
                                conversationId: msgRow[0].conversation_id,
                                messageId: msgRow[0].id,
                                wamid: st.id,
                                status: st.status,
                                errorMessage: errMsg,
                            });
                        }

                        if (['sent', 'delivered', 'read', 'failed'].includes(st.status)) {
                            const tsCol = st.status === 'delivered' ? ', delivered_at = NOW()' : st.status === 'read' ? ', read_at = NOW()' : '';
                            await pool.query(
                                `UPDATE wa_broadcast_recipients SET status = ?, error_message = COALESCE(?, error_message) ${tsCol} WHERE wamid = ?`,
                                [st.status, errMsg, st.id]
                            ).catch(() => {});

                            if (msgRow[0]?.broadcast_id) {
                                await pool.query(`
                                    UPDATE wa_broadcasts b
                                    SET delivered_count = (SELECT COUNT(*) FROM wa_broadcast_recipients WHERE broadcast_id = b.id AND status IN ('delivered','read')),
                                        read_count = (SELECT COUNT(*) FROM wa_broadcast_recipients WHERE broadcast_id = b.id AND status = 'read'),
                                        failed_count = (SELECT COUNT(*) FROM wa_broadcast_recipients WHERE broadcast_id = b.id AND status = 'failed')
                                    WHERE b.id = ?
                                `, [msgRow[0].broadcast_id]).catch(() => {});
                            }
                        }
                    }

                    // Process inbound messages
                    const contactsMap = new Map();
                    for (const c of value.contacts || []) {
                        if (c.wa_id) contactsMap.set(c.wa_id, c);
                        if (c.user_id) contactsMap.set(c.user_id, c);
                    }

                    for (const msg of value.messages || []) {
                        const senderKey = msg.from || msg.from_user_id;
                        const contactMeta = contactsMap.get(senderKey) || {};
                        await processInboundMessage({ msg, contactMeta, cfg, simulated: false }).catch(err =>
                            console.error('[WA Webhook Inbound Error]', err)
                        );
                    }
                }
            }
        } catch (err) {
            console.error('[WA Webhook Error]:', err);
            if (!res.headersSent) res.status(500).json({ error: 'Webhook processing error' });
        }
    });

    // Authenticated Admin Simulator to test inbound messages, flows, leads & AI without live Meta number
    router.post('/webhook/simulate', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { fromPhone, profileName, text, interactiveReplyId, interactiveReplyTitle } = req.body || {};
        if (!fromPhone || (!text && !interactiveReplyId)) {
            return res.status(400).json({ error: 'fromPhone and text (or interactiveReplyId) are required.' });
        }
        try {
            const cfg = await loadActiveWaConfig(pool);
            const fakeMsg = interactiveReplyId
                ? {
                    id: `wamid.sim.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`,
                    from: fromPhone,
                    type: 'interactive',
                    interactive: {
                        type: 'button_reply',
                        button_reply: { id: interactiveReplyId, title: interactiveReplyTitle || text || interactiveReplyId },
                    },
                }
                : {
                    id: `wamid.sim.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`,
                    from: fromPhone,
                    type: 'text',
                    text: { body: text },
                };

            const result = await processInboundMessage({
                msg: fakeMsg,
                contactMeta: { wa_id: fromPhone, profile: { name: profileName || 'Test Traveler' } },
                cfg,
                simulated: true,
            });
            return res.json({ success: true, ...result });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    // ══════════════════════════════════════════════════════════════════
    // 2. CONFIGURATION & PHONE HEALTH
    // ══════════════════════════════════════════════════════════════════

    router.get('/config', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        try {
            const cfg = await loadActiveWaConfig(pool);
            if (!cfg) return res.json({ enabled: false });
            return res.json({
                enabled: cfg.enabled,
                provider: cfg.provider,
                phoneNumberId: cfg.phone_number_id || '',
                wabaId: cfg.waba_id || '',
                metaAppId: cfg.meta_app_id || '',
                displayPhoneNumber: cfg.display_phone_number || '',
                verifiedName: cfg.verified_name || '',
                verifyToken: cfg.verify_token || '',
                hasAccessToken: Boolean(cfg.accessToken),
                accessTokenMasked: maskSecret(cfg.accessToken),
                hasAppSecret: Boolean(cfg.appSecret),
                appSecretMasked: maskSecret(cfg.appSecret),
                defaultCountryCode: cfg.default_country_code || '91',
                defaultGreeting: cfg.default_greeting || '',
                autoCreateLeads: cfg.auto_create_leads,
                aiAutoParseLeads: cfg.ai_auto_parse_leads,
                qualityRating: cfg.quality_rating || null,
                messagingLimit: cfg.messaging_limit || null,
                lastHealthCheckAt: cfg.last_health_check_at,
                lastWebhookAt: cfg.last_webhook_at,
            });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.put('/config', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'settings', 'admin');
        if (!perm) return;
        const {
            enabled,
            provider = 'meta',
            phoneNumberId,
            wabaId,
            metaAppId,
            verifyToken,
            accessToken,
            appSecret,
            defaultCountryCode = '91',
            defaultGreeting = '',
            autoCreateLeads = true,
            aiAutoParseLeads = true,
        } = req.body || {};

        try {
            const existing = await loadActiveWaConfig(pool);
            const nextTokenEnc = accessToken && !String(accessToken).includes('••••')
                ? encryptSecret(accessToken)
                : (existing?.access_token_enc || '');
            const nextSecretEnc = appSecret && !String(appSecret).includes('••••')
                ? encryptSecret(appSecret)
                : (existing?.app_secret_enc || '');

            if (existing) {
                await pool.query(`
                    UPDATE wa_configs
                    SET enabled = ?, provider = ?, phone_number_id = ?, waba_id = ?, meta_app_id = ?,
                        verify_token = ?, access_token_enc = ?, app_secret_enc = ?,
                        default_country_code = ?, default_greeting = ?, auto_create_leads = ?, ai_auto_parse_leads = ?
                    WHERE id = ?
                `, [
                    enabled ? 1 : 0, provider, phoneNumberId || null, wabaId || null, metaAppId || null,
                    verifyToken || null, nextTokenEnc || null, nextSecretEnc || null,
                    defaultCountryCode || '91', defaultGreeting, autoCreateLeads ? 1 : 0, aiAutoParseLeads ? 1 : 0,
                    existing.id,
                ]);
            } else {
                await pool.query(`
                    INSERT INTO wa_configs (
                        enabled, provider, phone_number_id, waba_id, meta_app_id,
                        verify_token, access_token_enc, app_secret_enc,
                        default_country_code, default_greeting, auto_create_leads, ai_auto_parse_leads
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [
                    enabled ? 1 : 0, provider, phoneNumberId || null, wabaId || null, metaAppId || null,
                    verifyToken || null, nextTokenEnc || null, nextSecretEnc || null,
                    defaultCountryCode || '91', defaultGreeting, autoCreateLeads ? 1 : 0, aiAutoParseLeads ? 1 : 0,
                ]);
            }

            await auditLog('UpdateWhatsAppConfig', 'settings', `WhatsApp Business API config updated (enabled=${Boolean(enabled)})`, req.user?.email);
            return res.json({ success: true });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.post('/config/verify', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'settings', 'admin');
        if (!perm) return;
        try {
            const cfg = await loadActiveWaConfig(pool);
            if (!cfg?.phone_number_id || !cfg?.accessToken) {
                return res.status(400).json({ error: 'Save your Meta Phone Number ID and Permanent Access Token first.' });
            }
            const health = await fetchPhoneHealth({
                phoneNumberId: cfg.phone_number_id,
                accessToken: cfg.accessToken,
            });
            if (cfg.waba_id) {
                await subscribeWabaApp({ wabaId: cfg.waba_id, accessToken: cfg.accessToken }).catch(() => {});
            }
            await pool.query(`
                UPDATE wa_configs
                SET display_phone_number = ?, verified_name = ?, quality_rating = ?,
                    messaging_limit = ?, last_health_check_at = NOW()
                WHERE id = ?
            `, [
                health.display_phone_number || null,
                health.verified_name || null,
                health.quality_rating || null,
                health.whatsapp_business_manager_messaging_limit || null,
                cfg.id,
            ]);
            return res.json({ success: true, health });
        } catch (err) {
            return res.status(err.status || 502).json({ error: err.friendlyReason || err.message });
        }
    });

    router.get('/health', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const cfg = await loadActiveWaConfig(pool);
        return res.json({
            enabled: Boolean(cfg?.enabled),
            connected: Boolean(cfg?.enabled && cfg?.phone_number_id && cfg?.accessToken),
            displayPhoneNumber: cfg?.display_phone_number || null,
            verifiedName: cfg?.verified_name || null,
            qualityRating: cfg?.quality_rating || null,
            messagingLimit: cfg?.messaging_limit || null,
            lastWebhookAt: cfg?.last_webhook_at || null,
        });
    });

    // ══════════════════════════════════════════════════════════════════
    // 3. SHARED INBOX: CONVERSATIONS, MESSAGES, NOTES & MEDIA PROXY
    // ══════════════════════════════════════════════════════════════════

    router.get('/conversations', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const { filter = 'all', q = '' } = req.query;
        const staffId = perm.permCtx?.staffId || req.user?.staffId || null;

        try {
            let where = '1=1';
            const params = [];

            if (filter === 'open') { where += ` AND c.status = 'Open'`; }
            else if (filter === 'snoozed') { where += ` AND c.status = 'Snoozed'`; }
            else if (filter === 'resolved') { where += ` AND c.status = 'Resolved'`; }
            else if (filter === 'unassigned') { where += ` AND c.assigned_staff_id IS NULL`; }
            else if (filter === 'mine' && staffId) { where += ` AND c.assigned_staff_id = ?`; params.push(staffId); }
            else if (filter === 'window_open') { where += ` AND c.window_expires_at > NOW()`; }

            if (q && String(q).trim()) {
                const like = `%${String(q).trim()}%`;
                where += ` AND (ct.display_name LIKE ? OR ct.profile_name LIKE ? OR ct.phone_e164 LIKE ? OR c.last_message_preview LIKE ? OR l.destination LIKE ?)`;
                params.push(like, like, like, like, like);
            }

            const [rows] = await pool.query(`
                SELECT
                    c.*,
                    ct.phone_e164, ct.phone_last10, ct.bsuid, ct.wa_username,
                    ct.display_name, ct.profile_name, ct.customer_id, ct.tags AS contact_tags,
                    ct.opted_out,
                    COALESCE(c.lead_id, ct.lead_id) AS linked_lead_id,
                    l.destination AS lead_destination,
                    l.status AS lead_status,
                    l.potential_value AS lead_value,
                    l.travelers AS lead_travelers,
                    s.name AS assigned_staff_name
                FROM wa_conversations c
                JOIN wa_contacts ct ON c.wa_contact_id = ct.id
                LEFT JOIN leads l ON COALESCE(c.lead_id, ct.lead_id) = l.id
                LEFT JOIN staff_members s ON c.assigned_staff_id = s.id
                WHERE ${where}
                ORDER BY COALESCE(c.last_message_at, c.created_at) DESC
                LIMIT 150
            `, params);

            return res.json(rows.map(r => ({
                ...r,
                contact_tags: parseJsonSafe(r.contact_tags, []),
                tags: parseJsonSafe(r.tags, []),
                window_open: Boolean(r.window_expires_at && new Date(r.window_expires_at).getTime() > Date.now()),
            })));
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.get('/conversations/:id/messages', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const { id } = req.params;
        try {
            const [convRows] = await pool.query(`
                SELECT c.*, ct.phone_e164, ct.phone_last10, ct.bsuid, ct.wa_username,
                       ct.display_name, ct.profile_name, ct.customer_id, ct.lead_id AS contact_lead_id,
                       ct.tags AS contact_tags, ct.notes AS contact_notes, ct.opted_out
                FROM wa_conversations c
                JOIN wa_contacts ct ON c.wa_contact_id = ct.id
                WHERE c.id = ? LIMIT 1
            `, [id]);
            if (convRows.length === 0) return res.status(404).json({ error: 'Conversation not found.' });
            const conv = convRows[0];

            const [messages] = await pool.query(`
                SELECT * FROM wa_messages
                WHERE conversation_id = ?
                ORDER BY created_at ASC
                LIMIT 300
            `, [id]);

            // Reset unread count
            await pool.query('UPDATE wa_conversations SET unread_count = 0 WHERE id = ?', [id]).catch(() => {});

            // Linked Lead & Bookings for Traveler 360 sidebar
            const linkedLeadId = conv.lead_id || conv.contact_lead_id;
            let lead = null;
            if (linkedLeadId) {
                const [lRows] = await pool.query('SELECT * FROM leads WHERE id = ? LIMIT 1', [linkedLeadId]);
                lead = lRows[0] || null;
            }
            let bookings = [];
            if (conv.customer_id) {
                try {
                    const [bRows] = await pool.query(
                        'SELECT id, booking_number, title, status, booking_date AS start_date, total_price AS amount, payment_status FROM bookings WHERE customer_id = ? ORDER BY created_at DESC LIMIT 10',
                        [conv.customer_id]
                    );
                    bookings = bRows;
                } catch (_) {
                    bookings = [];
                }
            }

            return res.json({
                conversation: {
                    ...conv,
                    contact_tags: parseJsonSafe(conv.contact_tags, []),
                    window_open: Boolean(conv.window_expires_at && new Date(conv.window_expires_at).getTime() > Date.now()),
                },
                messages: messages.map(m => ({
                    ...m,
                    interactive_payload: parseJsonSafe(m.interactive_payload, null),
                    reactions: parseJsonSafe(m.reactions, []),
                })),
                lead,
                bookings,
            });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    // Embedded Lead Drawer WhatsApp lookup
    router.get('/by-lead/:leadId', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'leads', 'view');
        if (!perm) return;
        const { leadId } = req.params;
        try {
            const [lRows] = await pool.query('SELECT * FROM leads WHERE id = ? LIMIT 1', [leadId]);
            const lead = lRows[0];
            if (!lead) return res.status(404).json({ error: 'Lead not found.' });

            const rawPhone = lead.whatsapp || lead.phone;
            const norm = normalizeWhatsAppPhone(rawPhone, '91');
            const [convRows] = await pool.query(`
                SELECT c.*, ct.phone_e164, ct.display_name, ct.profile_name
                FROM wa_conversations c
                JOIN wa_contacts ct ON c.wa_contact_id = ct.id
                WHERE c.lead_id = ? OR ct.lead_id = ? OR (? != '' AND ct.phone_last10 = ?)
                ORDER BY c.last_message_at DESC
                LIMIT 1
            `, [leadId, leadId, norm.last10, norm.last10]);

            if (!convRows[0]) {
                return res.json({ conversation: null, messages: [], phone: norm.display || rawPhone || '' });
            }

            const conv = convRows[0];
            const [messages] = await pool.query(
                'SELECT * FROM wa_messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 200',
                [conv.id]
            );
            return res.json({
                conversation: {
                    ...conv,
                    window_open: Boolean(conv.window_expires_at && new Date(conv.window_expires_at).getTime() > Date.now()),
                },
                messages: messages.map(m => ({
                    ...m,
                    interactive_payload: parseJsonSafe(m.interactive_payload, null),
                    reactions: parseJsonSafe(m.reactions, []),
                })),
                phone: conv.phone_e164 ? `+${conv.phone_e164}` : (rawPhone || ''),
            });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.patch('/conversations/:id', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { id } = req.params;
        const { status, priority, assigned_staff_id, ai_enabled, ai_paused_by_human, lead_id, booking_id } = req.body || {};

        try {
            const updates = [];
            const vals = [];
            if (status !== undefined) { updates.push('status = ?'); vals.push(status); }
            if (priority !== undefined) { updates.push('priority = ?'); vals.push(priority); }
            if (assigned_staff_id !== undefined) { updates.push('assigned_staff_id = ?'); vals.push(assigned_staff_id || null); }
            if (ai_enabled !== undefined) { updates.push('ai_enabled = ?'); vals.push(ai_enabled ? 1 : 0); }
            if (ai_paused_by_human !== undefined) { updates.push('ai_paused_by_human = ?'); vals.push(ai_paused_by_human ? 1 : 0); }
            if (lead_id !== undefined) { updates.push('lead_id = ?'); vals.push(lead_id || null); }
            if (booking_id !== undefined) { updates.push('booking_id = ?'); vals.push(booking_id || null); }

            if (updates.length > 0) {
                vals.push(id);
                await pool.query(`UPDATE wa_conversations SET ${updates.join(', ')} WHERE id = ?`, vals);
                emitWaEvent(eventBus, 'conversation:updated', { conversationId: id });
            }
            return res.json({ success: true });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    // Send Text, Template, Interactive Menu, Internal Note, or Uploaded Media
    router.post('/send', authMiddleware, waMemoryUpload.single('file'), async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;

        try {
            const body = req.body || {};
            const file = req.file || null;
            let mediaFile = null;
            let detectedMediaType = body.mediaType || null;

            if (file) {
                const saved = saveLocalWhatsAppMedia(privateMediaDir, file);
                mediaFile = { ...file, localUrl: saved.localUrl };
                if (!detectedMediaType) {
                    if (file.mimetype.startsWith('image/')) detectedMediaType = 'image';
                    else if (file.mimetype.startsWith('video/')) detectedMediaType = 'video';
                    else if (file.mimetype.startsWith('audio/')) detectedMediaType = 'audio';
                    else detectedMediaType = 'document';
                }
            }

            const bodyParams = parseJsonSafe(body.bodyParams, []);
            const headerParams = parseJsonSafe(body.headerParams, []);
            const interactive = parseJsonSafe(body.interactive, null);

            const result = await sendAndStoreWhatsAppMessage(pool, {
                conversationId: body.conversationId || null,
                toPhone: body.toPhone || null,
                leadId: body.leadId || null,
                bookingId: body.bookingId || null,
                customerName: body.customerName || '',
                messageType: body.messageType || (body.templateName ? 'template' : (detectedMediaType || 'text')),
                text: body.text || body.caption || '',
                caption: body.caption || '',
                templateName: body.templateName || null,
                templateLanguage: body.templateLanguage || 'en',
                bodyParams,
                headerParams,
                mediaType: detectedMediaType,
                mediaFile,
                mediaUrl: body.mediaUrl || null,
                mediaFilename: body.mediaFilename || file?.originalname || null,
                interactive,
                replyToWamid: body.replyToWamid || null,
                isInternalNote: body.isInternalNote === true || body.isInternalNote === 'true',
                senderType: 'staff',
                staffId: perm.permCtx?.staffId || req.user?.staffId || null,
                staffName: req.user?.email || 'Agent',
                simulateIfUnconfigured: body.simulateIfUnconfigured === true || body.simulateIfUnconfigured === 'true',
                eventBus,
            });

            return res.json({ success: true, ...result });
        } catch (err) {
            return res.status(err.status || 400).json({ error: err.message, code: err.code || null, messageRecord: err.messageRecord || null });
        }
    });

    router.post('/react', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { messageId, emoji = '' } = req.body || {};
        if (!messageId) return res.status(400).json({ error: 'messageId is required.' });
        try {
            const [rows] = await pool.query(`
                SELECT m.*, c.wa_contact_id, ct.phone_e164, ct.bsuid
                FROM wa_messages m
                JOIN wa_conversations c ON m.conversation_id = c.id
                JOIN wa_contacts ct ON c.wa_contact_id = ct.id
                WHERE m.id = ? LIMIT 1
            `, [messageId]);
            const msg = rows[0];
            if (!msg) return res.status(404).json({ error: 'Message not found.' });

            const cfg = await loadActiveWaConfig(pool);
            if (cfg?.enabled && cfg?.accessToken && cfg?.phone_number_id && msg.wamid) {
                await sendReactionMessage({
                    phoneNumberId: cfg.phone_number_id,
                    accessToken: cfg.accessToken,
                    to: msg.phone_e164 || msg.bsuid,
                    messageId: msg.wamid,
                    emoji,
                });
            }

            const existing = parseJsonSafe(msg.reactions, []);
            const actor = `staff:${req.user?.email || 'agent'}`;
            const filtered = existing.filter(r => r.from !== actor);
            if (emoji) filtered.push({ from: actor, emoji, at: new Date().toISOString() });
            await pool.query('UPDATE wa_messages SET reactions = ? WHERE id = ?', [JSON.stringify(filtered), msg.id]);
            emitWaEvent(eventBus, 'message:reaction', { conversationId: msg.conversation_id, messageId: msg.id, reactions: filtered });
            return res.json({ success: true, reactions: filtered });
        } catch (err) {
            return res.status(err.status || 500).json({ error: err.friendlyReason || err.message });
        }
    });

    // Staff-authenticated private media streaming
    router.get('/media/:filename', async (req, res) => {
        const filename = path.basename(req.params.filename || '');
        if (!filename || filename === '.' || filename === '..') {
            return res.status(404).json({ error: 'Media not found' });
        }

        const header = req.headers.authorization;
        const queryToken = req.query.token || req.query.auth;
        const rawToken = (header && header.startsWith('Bearer ')) ? header.split(' ')[1] : queryToken;
        if (!rawToken) return res.status(401).json({ error: 'Authentication required' });

        try {
            const decoded = jwt.verify(rawToken, getJwtSecret());
            const role = String(decoded.role || '').toLowerCase();
            if (!['admin', 'staff', 'editor'].includes(role)) {
                return res.status(403).json({ error: 'Forbidden' });
            }
        } catch {
            return res.status(401).json({ error: 'Invalid or expired token' });
        }

        const fullPath = path.join(privateMediaDir, filename);
        if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File not found' });
        return res.sendFile(fullPath);
    });

    // ══════════════════════════════════════════════════════════════════
    // 4. CONTACTS, TAGS, CSV IMPORT & QUICK REPLIES
    // ══════════════════════════════════════════════════════════════════

    router.get('/contacts', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const { q = '', tag = '' } = req.query;
        try {
            let where = '1=1';
            const params = [];
            if (q && String(q).trim()) {
                const like = `%${String(q).trim()}%`;
                where += ` AND (display_name LIKE ? OR profile_name LIKE ? OR phone_e164 LIKE ? OR email LIKE ?)`;
                params.push(like, like, like, like);
            }
            if (tag && String(tag).trim()) {
                where += ` AND JSON_CONTAINS(COALESCE(tags, '[]'), ?)`;
                params.push(JSON.stringify(String(tag).trim()));
            }
            const [rows] = await pool.query(`SELECT * FROM wa_contacts WHERE ${where} ORDER BY updated_at DESC LIMIT 300`, params);
            return res.json(rows.map(r => ({
                ...r,
                tags: parseJsonSafe(r.tags, []),
                custom_fields: parseJsonSafe(r.custom_fields, {}),
            })));
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.post('/contacts', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { phone, name = '', email = '', tags = [], notes = '' } = req.body || {};
        if (!phone) return res.status(400).json({ error: 'Phone number is required.' });
        try {
            const cfg = await loadActiveWaConfig(pool);
            const thread = await resolveOrCreateWaThread(pool, {
                fromRaw: phone,
                profileName: name,
                defaultCountryCode: cfg?.default_country_code || '91',
                autoCreateLead: false,
                eventBus,
            });
            await pool.query(
                `UPDATE wa_contacts SET display_name = COALESCE(NULLIF(?, ''), display_name), email = COALESCE(NULLIF(?, ''), email), tags = ?, notes = COALESCE(NULLIF(?, ''), notes) WHERE id = ?`,
                [name, email, JSON.stringify(Array.isArray(tags) ? tags : []), notes, thread.contact.id]
            );
            const [updated] = await pool.query('SELECT * FROM wa_contacts WHERE id = ? LIMIT 1', [thread.contact.id]);
            return res.json({ success: true, contact: updated[0], conversationId: thread.conversation.id });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.patch('/contacts/:id', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { id } = req.params;
        const { display_name, email, tags, custom_fields, notes, opted_out } = req.body || {};
        try {
            const updates = [];
            const vals = [];
            if (display_name !== undefined) { updates.push('display_name = ?'); vals.push(display_name); }
            if (email !== undefined) { updates.push('email = ?'); vals.push(email); }
            if (tags !== undefined) { updates.push('tags = ?'); vals.push(JSON.stringify(tags)); }
            if (custom_fields !== undefined) { updates.push('custom_fields = ?'); vals.push(JSON.stringify(custom_fields)); }
            if (notes !== undefined) { updates.push('notes = ?'); vals.push(notes); }
            if (opted_out !== undefined) { updates.push('opted_out = ?'); vals.push(opted_out ? 1 : 0); }

            if (updates.length > 0) {
                vals.push(id);
                await pool.query(`UPDATE wa_contacts SET ${updates.join(', ')} WHERE id = ?`, vals);
            }
            return res.json({ success: true });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.post('/contacts/import', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { contacts = [], defaultTags = [] } = req.body || {};
        if (!Array.isArray(contacts)) return res.status(400).json({ error: 'contacts array required.' });
        try {
            const cfg = await loadActiveWaConfig(pool);
            let imported = 0;
            let skipped = 0;
            for (const row of contacts.slice(0, 1000)) {
                const phone = row.phone || row.whatsapp || row.mobile;
                if (!phone) { skipped++; continue; }
                const thread = await resolveOrCreateWaThread(pool, {
                    fromRaw: phone,
                    profileName: row.name || '',
                    defaultCountryCode: cfg?.default_country_code || '91',
                    autoCreateLead: false,
                });
                const existingTags = parseJsonSafe(thread.contact.tags, []);
                const rowTags = Array.isArray(row.tags) ? row.tags : [];
                const mergedTags = Array.from(new Set([...existingTags, ...defaultTags, ...rowTags]));
                await pool.query(
                    `UPDATE wa_contacts SET tags = ?, email = COALESCE(NULLIF(?, ''), email), display_name = COALESCE(NULLIF(?, ''), display_name) WHERE id = ?`,
                    [JSON.stringify(mergedTags), row.email || '', row.name || '', thread.contact.id]
                );
                imported++;
            }
            return res.json({ success: true, imported, skipped });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.get('/quick-replies', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const [rows] = await pool.query('SELECT * FROM wa_quick_replies ORDER BY category ASC, shortcut ASC');
        return res.json(rows);
    });

    router.post('/quick-replies', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { shortcut, title, category = 'General', body } = req.body || {};
        if (!shortcut || !title || !body) return res.status(400).json({ error: 'shortcut, title, and body are required.' });
        const cleanShortcut = String(shortcut).trim().toLowerCase().replace(/^\/+/, '').replace(/\s+/g, '-');
        try {
            await pool.query(
                `INSERT INTO wa_quick_replies (shortcut, title, category, body, created_by)
                 VALUES (?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE title = VALUES(title), category = VALUES(category), body = VALUES(body)`,
                [cleanShortcut, title, category, body, perm.permCtx?.staffId || null]
            );
            return res.json({ success: true });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.delete('/quick-replies/:id', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        await pool.query('DELETE FROM wa_quick_replies WHERE id = ?', [req.params.id]);
        return res.json({ success: true });
    });

    // ══════════════════════════════════════════════════════════════════
    // 5. TEMPLATES & BROADCAST CAMPAIGNS
    // ══════════════════════════════════════════════════════════════════

    router.get('/templates', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const [rows] = await pool.query('SELECT * FROM wa_templates ORDER BY name ASC');
        return res.json(rows.map(r => ({ ...r, components: parseJsonSafe(r.components, []) })));
    });

    router.post('/templates/sync', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        try {
            const cfg = await loadActiveWaConfig(pool);
            if (!cfg?.waba_id || !cfg?.accessToken) {
                return res.status(400).json({ error: 'Save your Meta WABA ID and Permanent Access Token first.' });
            }
            const metaTemplates = await syncTemplatesFromMeta({ wabaId: cfg.waba_id, accessToken: cfg.accessToken });
            for (const tpl of metaTemplates) {
                const tplId = `WAT-${crypto.createHash('md5').update(`${tpl.name}:${tpl.language}`).digest('hex').slice(0, 12)}`;
                await pool.query(`
                    INSERT INTO wa_templates (id, meta_template_id, name, language, category, status, rejected_reason, components, last_synced_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())
                    ON DUPLICATE KEY UPDATE
                        meta_template_id = VALUES(meta_template_id),
                        category = VALUES(category),
                        status = VALUES(status),
                        rejected_reason = VALUES(rejected_reason),
                        components = VALUES(components),
                        last_synced_at = NOW()
                `, [
                    tplId,
                    tpl.id || null,
                    tpl.name,
                    tpl.language || 'en',
                    tpl.category || 'UTILITY',
                    tpl.status || 'PENDING',
                    tpl.rejected_reason || null,
                    JSON.stringify(tpl.components || []),
                ]);
            }
            return res.json({ success: true, syncedCount: metaTemplates.length });
        } catch (err) {
            return res.status(err.status || 502).json({ error: err.friendlyReason || err.message });
        }
    });

    router.post('/templates/submit', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { name, language = 'en', category = 'MARKETING', bodyText, headerText = '', footerText = '' } = req.body || {};
        if (!name || !bodyText) return res.status(400).json({ error: 'Template name and bodyText are required.' });
        const cleanName = String(name).trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');

        const components = [];
        if (headerText) components.push({ type: 'HEADER', format: 'TEXT', text: headerText });
        components.push({ type: 'BODY', text: bodyText });
        if (footerText) components.push({ type: 'FOOTER', text: footerText });

        try {
            const cfg = await loadActiveWaConfig(pool);
            let metaId = null;
            let status = 'PENDING';
            if (cfg?.waba_id && cfg?.accessToken) {
                const created = await submitTemplateToMeta({
                    wabaId: cfg.waba_id,
                    accessToken: cfg.accessToken,
                    name: cleanName,
                    language,
                    category,
                    components,
                });
                metaId = created?.id || null;
                status = created?.status || 'PENDING';
            } else {
                status = 'DRAFT_LOCAL';
            }

            const tplId = `WAT-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
            await pool.query(`
                INSERT INTO wa_templates (id, meta_template_id, name, language, category, status, components, last_synced_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
                ON DUPLICATE KEY UPDATE meta_template_id = VALUES(meta_template_id), category = VALUES(category), status = VALUES(status), components = VALUES(components)
            `, [tplId, metaId, cleanName, language, category, status, JSON.stringify(components)]);

            return res.json({ success: true, id: tplId, name: cleanName, status });
        } catch (err) {
            return res.status(err.status || 502).json({ error: err.friendlyReason || err.message });
        }
    });

    router.delete('/templates/:id', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        try {
            const [rows] = await pool.query('SELECT * FROM wa_templates WHERE id = ? LIMIT 1', [req.params.id]);
            if (rows[0]) {
                const cfg = await loadActiveWaConfig(pool);
                if (cfg?.waba_id && cfg?.accessToken && rows[0].meta_template_id) {
                    await deleteTemplateFromMeta({ wabaId: cfg.waba_id, accessToken: cfg.accessToken, name: rows[0].name }).catch(() => {});
                }
                await pool.query('DELETE FROM wa_templates WHERE id = ?', [req.params.id]);
            }
            return res.json({ success: true });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.get('/broadcasts', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'marketing', 'view');
        if (!perm) return;
        const [rows] = await pool.query('SELECT * FROM wa_broadcasts ORDER BY created_at DESC LIMIT 100');
        return res.json(rows.map(r => ({
            ...r,
            audience_filter: parseJsonSafe(r.audience_filter, {}),
            variable_mapping: parseJsonSafe(r.variable_mapping, []),
        })));
    });

    router.post('/broadcasts', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'marketing', 'manage');
        if (!perm) return;
        const {
            name,
            templateId = null,
            templateName,
            templateLanguage = 'en',
            audienceFilter = {}, // { tag, leadStatus, contactIds }
            variableMapping = [],
            headerMediaUrl = null,
            scheduledAt = null,
            sendNow = false,
        } = req.body || {};

        if (!name || !templateName) return res.status(400).json({ error: 'Campaign name and templateName are required.' });

        try {
            // Build deduplicated non-opted-out recipient list
            let where = 'c.opted_out = 0 AND c.phone_e164 IS NOT NULL';
            const params = [];

            if (Array.isArray(audienceFilter.contactIds) && audienceFilter.contactIds.length > 0) {
                where += ` AND c.id IN (${audienceFilter.contactIds.map(() => '?').join(',')})`;
                params.push(...audienceFilter.contactIds);
            }
            if (audienceFilter.tag) {
                where += ` AND JSON_CONTAINS(COALESCE(c.tags, '[]'), ?)`;
                params.push(JSON.stringify(audienceFilter.tag));
            }
            if (audienceFilter.leadStatus) {
                where += ` AND l.status = ?`;
                params.push(audienceFilter.leadStatus);
            }

            const [contacts] = await pool.query(`
                SELECT DISTINCT c.id, c.phone_e164
                FROM wa_contacts c
                LEFT JOIN leads l ON c.lead_id = l.id
                WHERE ${where}
            `, params);

            const bId = `WAB-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
            const status = sendNow ? (contacts.length > 0 ? 'Sending' : 'Completed') : (scheduledAt ? 'Scheduled' : 'Draft');

            await pool.query(`
                INSERT INTO wa_broadcasts (
                    id, name, template_id, template_name, template_language,
                    audience_filter, variable_mapping, header_media_url,
                    status, scheduled_at, total_count, created_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                bId, name, templateId, templateName, templateLanguage,
                JSON.stringify(audienceFilter), JSON.stringify(variableMapping), headerMediaUrl,
                status, scheduledAt || null, contacts.length, perm.permCtx?.staffId || null,
            ]);

            for (const c of contacts) {
                const recId = `WABR-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
                await pool.query(
                    `INSERT INTO wa_broadcast_recipients (id, broadcast_id, wa_contact_id, phone_e164, status) VALUES (?, ?, ?, ?, 'pending')`,
                    [recId, bId, c.id, c.phone_e164]
                );
            }

            if (sendNow && contacts.length > 0) {
                setImmediate(() => {
                    dispatchBroadcastCampaign(pool, { broadcastId: bId, eventBus }).catch(err =>
                        console.error('[WA Broadcast Dispatch Error]', err.message)
                    );
                });
            }

            return res.json({ success: true, id: bId, totalCount: contacts.length, status });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    });

    router.get('/broadcasts/:id', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'marketing', 'view');
        if (!perm) return;
        const [bRows] = await pool.query('SELECT * FROM wa_broadcasts WHERE id = ? LIMIT 1', [req.params.id]);
        if (!bRows[0]) return res.status(404).json({ error: 'Broadcast not found.' });
        const [recipients] = await pool.query(`
            SELECT r.*, c.display_name, c.profile_name
            FROM wa_broadcast_recipients r
            JOIN wa_contacts c ON r.wa_contact_id = c.id
            WHERE r.broadcast_id = ?
            ORDER BY r.created_at ASC LIMIT 500
        `, [req.params.id]);
        return res.json({ broadcast: bRows[0], recipients });
    });

    router.post('/broadcasts/:id/send', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'marketing', 'manage');
        if (!perm) return;
        setImmediate(() => {
            dispatchBroadcastCampaign(pool, { broadcastId: req.params.id, eventBus }).catch(err =>
                console.error('[WA Broadcast Send Error]', err.message)
            );
        });
        return res.json({ success: true, status: 'Sending' });
    });

    router.post('/broadcasts/:id/resume', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'marketing', 'manage');
        if (!perm) return;
        await pool.query(
            `UPDATE wa_broadcast_recipients SET status = 'pending', error_message = NULL WHERE broadcast_id = ? AND status = 'failed'`,
            [req.params.id]
        );
        setImmediate(() => {
            dispatchBroadcastCampaign(pool, { broadcastId: req.params.id, eventBus }).catch(err =>
                console.error('[WA Broadcast Resume Error]', err.message)
            );
        });
        return res.json({ success: true, status: 'Sending' });
    });

    // ══════════════════════════════════════════════════════════════════
    // 6. AUTOMATIONS, INTERACTIVE FLOWS & FREE AI CONCIERGE
    // ══════════════════════════════════════════════════════════════════

    router.get('/automations', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const [rows] = await pool.query('SELECT * FROM wa_automations ORDER BY created_at DESC');
        return res.json(rows.map(r => ({
            ...r,
            is_active: Boolean(r.is_active),
            trigger_config: parseJsonSafe(r.trigger_config, {}),
            steps: parseJsonSafe(r.steps, []),
        })));
    });

    router.post('/automations', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { name, description = '', triggerType = 'keyword_match', triggerConfig = {}, steps = [], isActive = true } = req.body || {};
        if (!name) return res.status(400).json({ error: 'Automation name is required.' });
        const id = `WAA-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        await pool.query(
            `INSERT INTO wa_automations (id, name, description, trigger_type, trigger_config, steps, is_active, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, name, description, triggerType, JSON.stringify(triggerConfig), JSON.stringify(steps), isActive ? 1 : 0, perm.permCtx?.staffId || null]
        );
        return res.json({ success: true, id });
    });

    router.put('/automations/:id', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { name, description, triggerType, triggerConfig, steps, isActive } = req.body || {};
        const updates = [];
        const vals = [];
        if (name !== undefined) { updates.push('name = ?'); vals.push(name); }
        if (description !== undefined) { updates.push('description = ?'); vals.push(description); }
        if (triggerType !== undefined) { updates.push('trigger_type = ?'); vals.push(triggerType); }
        if (triggerConfig !== undefined) { updates.push('trigger_config = ?'); vals.push(JSON.stringify(triggerConfig)); }
        if (steps !== undefined) { updates.push('steps = ?'); vals.push(JSON.stringify(steps)); }
        if (isActive !== undefined) { updates.push('is_active = ?'); vals.push(isActive ? 1 : 0); }
        if (updates.length > 0) {
            vals.push(req.params.id);
            await pool.query(`UPDATE wa_automations SET ${updates.join(', ')} WHERE id = ?`, vals);
        }
        return res.json({ success: true });
    });

    router.delete('/automations/:id', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        await pool.query('DELETE FROM wa_automations WHERE id = ?', [req.params.id]);
        return res.json({ success: true });
    });

    router.get('/automations/:id/logs', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const [rows] = await pool.query('SELECT * FROM wa_automation_logs WHERE automation_id = ? ORDER BY created_at DESC LIMIT 100', [req.params.id]);
        return res.json(rows);
    });

    // Interactive Button Flows
    router.get('/flows', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const [rows] = await pool.query('SELECT * FROM wa_flows ORDER BY created_at DESC');
        return res.json(rows.map(r => ({
            ...r,
            is_active: Boolean(r.is_active),
            trigger_keywords: parseJsonSafe(r.trigger_keywords, []),
            nodes: parseJsonSafe(r.nodes, []),
            edges: parseJsonSafe(r.edges, []),
        })));
    });

    router.post('/flows', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { name, description = '', triggerType = 'keyword_match', triggerKeywords = [], nodes = [], edges = [], isActive = true } = req.body || {};
        if (!name) return res.status(400).json({ error: 'Flow name is required.' });
        const id = `WAF-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        await pool.query(
            `INSERT INTO wa_flows (id, name, description, trigger_type, trigger_keywords, nodes, edges, is_active, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, name, description, triggerType, JSON.stringify(triggerKeywords), JSON.stringify(nodes), JSON.stringify(edges), isActive ? 1 : 0, perm.permCtx?.staffId || null]
        );
        return res.json({ success: true, id });
    });

    router.put('/flows/:id', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { name, description, triggerType, triggerKeywords, nodes, edges, isActive } = req.body || {};
        const updates = [];
        const vals = [];
        if (name !== undefined) { updates.push('name = ?'); vals.push(name); }
        if (description !== undefined) { updates.push('description = ?'); vals.push(description); }
        if (triggerType !== undefined) { updates.push('trigger_type = ?'); vals.push(triggerType); }
        if (triggerKeywords !== undefined) { updates.push('trigger_keywords = ?'); vals.push(JSON.stringify(triggerKeywords)); }
        if (nodes !== undefined) { updates.push('nodes = ?'); vals.push(JSON.stringify(nodes)); }
        if (edges !== undefined) { updates.push('edges = ?'); vals.push(JSON.stringify(edges)); }
        if (isActive !== undefined) { updates.push('is_active = ?'); vals.push(isActive ? 1 : 0); }
        if (updates.length > 0) {
            vals.push(req.params.id);
            await pool.query(`UPDATE wa_flows SET ${updates.join(', ')} WHERE id = ?`, vals);
        }
        return res.json({ success: true });
    });

    router.delete('/flows/:id', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        await pool.query('DELETE FROM wa_flows WHERE id = ?', [req.params.id]);
        return res.json({ success: true });
    });

    // AI Concierge Setup, Knowledge Base, Drafts & Playground
    router.get('/ai/config', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const [rows] = await pool.query('SELECT * FROM wa_ai_configs ORDER BY id ASC LIMIT 1');
        return res.json(rows[0] || {});
    });

    router.put('/ai/config', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const {
            is_active,
            auto_reply_enabled,
            model_id,
            system_prompt,
            max_replies_per_conversation,
            rate_limit_per_minute,
            handoff_staff_id,
            include_packages_catalog,
        } = req.body || {};

        const [rows] = await pool.query('SELECT id FROM wa_ai_configs ORDER BY id ASC LIMIT 1');
        if (rows[0]) {
            await pool.query(`
                UPDATE wa_ai_configs
                SET is_active = ?, auto_reply_enabled = ?, model_id = ?, system_prompt = ?,
                    max_replies_per_conversation = ?, rate_limit_per_minute = ?,
                    handoff_staff_id = ?, include_packages_catalog = ?
                WHERE id = ?
            `, [
                is_active ? 1 : 0,
                auto_reply_enabled ? 1 : 0,
                model_id || null,
                system_prompt || '',
                Number(max_replies_per_conversation || 5),
                Number(rate_limit_per_minute || 25),
                handoff_staff_id || null,
                include_packages_catalog !== false ? 1 : 0,
                rows[0].id,
            ]);
        }
        return res.json({ success: true });
    });

    router.get('/ai/knowledge', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const [rows] = await pool.query('SELECT * FROM wa_ai_knowledge_docs ORDER BY updated_at DESC');
        return res.json(rows);
    });

    router.post('/ai/knowledge', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        const { title, category = 'FAQ', content } = req.body || {};
        if (!title || !content) return res.status(400).json({ error: 'title and content are required.' });
        const id = `WAKB-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        await pool.query('INSERT INTO wa_ai_knowledge_docs (id, title, category, content) VALUES (?, ?, ?, ?)', [id, title, category, content]);
        return res.json({ success: true, id });
    });

    router.delete('/ai/knowledge/:id', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'manage');
        if (!perm) return;
        await pool.query('DELETE FROM wa_ai_knowledge_docs WHERE id = ?', [req.params.id]);
        return res.json({ success: true });
    });

    router.post('/ai/draft', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const { conversationId } = req.body || {};
        if (!conversationId) return res.status(400).json({ error: 'conversationId is required.' });
        try {
            const out = await generateTravelAiReply(pool, { conversationId, callAiCompletion, mode: 'draft' });
            return res.json({ success: true, draft: out.text, model: out.model, latencyMs: out.latencyMs });
        } catch (err) {
            return res.status(502).json({ error: err.message });
        }
    });

    router.post('/ai/playground', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const { message } = req.body || {};
        if (!message) return res.status(400).json({ error: 'message is required.' });
        try {
            const out = await generateTravelAiReply(pool, { playgroundMessage: message, callAiCompletion, mode: 'playground' });
            return res.json({ success: true, reply: out.text, handoff: out.handoff, model: out.model, latencyMs: out.latencyMs });
        } catch (err) {
            return res.status(502).json({ error: err.message });
        }
    });

    router.get('/ai/usage', authMiddleware, async (req, res) => {
        const perm = await requirePerm(req, res, 'whatsapp_inbox', 'view');
        if (!perm) return;
        const [rows] = await pool.query(`
            SELECT DATE(created_at) AS day, mode, COUNT(*) AS calls,
                   SUM(total_tokens) AS total_tokens, SUM(handoff_triggered) AS handoffs
            FROM wa_ai_usage_logs
            WHERE created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
            GROUP BY DATE(created_at), mode
            ORDER BY day DESC
        `);
        return res.json(rows);
    });

    app.use('/api/whatsapp', router);
}
