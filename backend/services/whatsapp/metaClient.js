/**
 * Meta WhatsApp Business Cloud API v21.0 Client
 *
 * Uses named-argument option objects so token/phoneNumberId params
 * can never be accidentally swapped. Translates Meta API errors
 * into clear human-readable messages for travel agents.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { decryptSecret } from './crypto.js';

const META_API_VERSION = 'v21.0';
const META_API_BASE = `https://graph.facebook.com/${META_API_VERSION}`;

export class MetaApiError extends Error {
    constructor(message, meta = {}) {
        super(message);
        this.name = 'MetaApiError';
        this.status = meta.status || 502;
        this.code = meta.code || null;
        this.subcode = meta.subcode || null;
        this.fbtraceId = meta.fbtraceId || null;
        this.details = meta.details || null;
        this.friendlyReason = explainMetaError(meta.code, message, meta.details);
    }
}

export function explainMetaError(code, fallbackMessage = '', details = '') {
    const num = Number(code);
    switch (num) {
        case 190:
            return 'Meta access token expired or is invalid. Generate a permanent System User token in Meta Business Suite and save it in Settings → Integrations.';
        case 10:
        case 200:
            return 'Permission denied by Meta. Verify that your System User token has `whatsapp_business_messaging` and `whatsapp_business_management` permissions.';
        case 131026:
            return 'This phone number is not registered on WhatsApp or could not receive the message.';
        case 131047:
            return '24-hour customer service window expired. Send an approved WhatsApp Template Message to reopen the chat.';
        case 131031:
            return 'WhatsApp Business Account is temporarily locked or restricted in Meta Business Suite.';
        case 131056:
            return 'Too many messages sent to this number too quickly (pair rate limit). Wait a minute before retrying.';
        case 130429:
            return 'Meta API throughput rate limit exceeded. Slow down broadcast batch speed and retry.';
        case 132000:
        case 132001:
        case 132012:
            return 'Template name, language, or placeholder variables do not match the approved template in Meta.';
        case 131009:
            return 'Invalid message parameter or unsupported media format. Check phone formatting and attachment limits.';
        case 131042:
            return 'Meta billing payment issue on the WhatsApp Business Account. Check payment method in Meta Business Manager.';
        default:
            return details || fallbackMessage || 'Meta WhatsApp Cloud API request failed.';
    }
}

async function metaRequest(endpoint, { accessToken, method = 'GET', body = null, isFormData = false } = {}) {
    if (!accessToken) {
        throw new MetaApiError('WhatsApp Access Token is not configured.', { status: 400, code: 190 });
    }
    const url = endpoint.startsWith('http') ? endpoint : `${META_API_BASE}${endpoint}`;
    const headers = {
        Authorization: `Bearer ${accessToken}`,
    };
    if (body && !isFormData) {
        headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(url, {
        method,
        headers,
        body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
    });

    const text = await res.text();
    let json = {};
    try {
        json = text ? JSON.parse(text) : {};
    } catch {
        json = { raw: text };
    }

    if (!res.ok) {
        const err = json?.error || {};
        throw new MetaApiError(err.message || `Meta API HTTP ${res.status}`, {
            status: res.status,
            code: err.code,
            subcode: err.error_subcode,
            fbtraceId: err.fbtrace_id,
            details: err.error_data?.details || null,
        });
    }
    return json;
}

/**
 * Loads active WhatsApp config from DB with decrypted secrets.
 */
export async function loadActiveWaConfig(pool, phoneNumberId = null) {
    const [rows] = phoneNumberId
        ? await pool.query('SELECT * FROM wa_configs WHERE phone_number_id = ? LIMIT 1', [phoneNumberId])
        : await pool.query('SELECT * FROM wa_configs ORDER BY id ASC LIMIT 1');

    const row = rows[0];
    if (!row) return null;
    return {
        ...row,
        enabled: Boolean(row.enabled),
        auto_create_leads: Boolean(row.auto_create_leads),
        ai_auto_parse_leads: Boolean(row.ai_auto_parse_leads),
        accessToken: decryptSecret(row.access_token_enc),
        appSecret: decryptSecret(row.app_secret_enc),
    };
}

/**
 * Resolves `to` recipient field: phone number (digits only) or Meta BSUID (`recipient`).
 */
function recipientPayload(to) {
    const clean = String(to || '').trim();
    if (!clean) throw new MetaApiError('Recipient phone number or BSUID is required.', { status: 400 });
    const isBsuid = /[a-zA-Z._-]/.test(clean) && !/^\+?\d+$/.test(clean);
    return isBsuid ? { recipient: clean } : { to: clean.replace(/\D/g, '') };
}

export async function sendTextMessage({ phoneNumberId, accessToken, to, text, replyToWamid = null, previewUrl = true }) {
    const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        ...recipientPayload(to),
        type: 'text',
        text: { body: String(text || '').slice(0, 4096), preview_url: Boolean(previewUrl) },
    };
    if (replyToWamid) payload.context = { message_id: replyToWamid };

    const data = await metaRequest(`/${phoneNumberId}/messages`, {
        accessToken,
        method: 'POST',
        body: payload,
    });
    return { messageId: data?.messages?.[0]?.id || null, raw: data };
}

export async function sendMediaMessage({
    phoneNumberId,
    accessToken,
    to,
    mediaType,
    mediaId = null,
    mediaUrl = null,
    caption = '',
    filename = '',
    replyToWamid = null,
}) {
    const allowed = new Set(['image', 'video', 'document', 'audio']);
    if (!allowed.has(mediaType)) {
        throw new MetaApiError(`Unsupported media type: ${mediaType}`, { status: 400 });
    }
    const mediaObj = mediaId ? { id: mediaId } : { link: mediaUrl };
    if (caption && (mediaType === 'image' || mediaType === 'video' || mediaType === 'document')) {
        mediaObj.caption = String(caption).slice(0, 1024);
    }
    if (filename && mediaType === 'document') {
        mediaObj.filename = filename;
    }

    const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        ...recipientPayload(to),
        type: mediaType,
        [mediaType]: mediaObj,
    };
    if (replyToWamid) payload.context = { message_id: replyToWamid };

    const data = await metaRequest(`/${phoneNumberId}/messages`, {
        accessToken,
        method: 'POST',
        body: payload,
    });
    return { messageId: data?.messages?.[0]?.id || null, raw: data };
}

export async function sendInteractiveButtons({
    phoneNumberId,
    accessToken,
    to,
    bodyText,
    buttons = [],
    headerText = '',
    footerText = '',
}) {
    const trimmed = buttons.slice(0, 3).map((b, i) => ({
        type: 'reply',
        reply: {
            id: String(b.id || b.reply_id || `btn_${i + 1}`).slice(0, 256),
            title: String(b.title || `Option ${i + 1}`).slice(0, 20),
        },
    }));

    const interactive = {
        type: 'button',
        body: { text: String(bodyText || '').slice(0, 1024) },
        action: { buttons: trimmed },
    };
    if (headerText) interactive.header = { type: 'text', text: String(headerText).slice(0, 60) };
    if (footerText) interactive.footer = { text: String(footerText).slice(0, 60) };

    const data = await metaRequest(`/${phoneNumberId}/messages`, {
        accessToken,
        method: 'POST',
        body: {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            ...recipientPayload(to),
            type: 'interactive',
            interactive,
        },
    });
    return { messageId: data?.messages?.[0]?.id || null, raw: data };
}

export async function sendInteractiveList({
    phoneNumberId,
    accessToken,
    to,
    bodyText,
    buttonLabel = 'Choose Option',
    sections = [],
    headerText = '',
    footerText = '',
}) {
    let totalRows = 0;
    const normalizedSections = [];
    for (const sec of sections) {
        if (totalRows >= 10) break;
        const rows = [];
        for (const r of sec.rows || []) {
            if (totalRows >= 10) break;
            rows.push({
                id: String(r.id || r.reply_id || `row_${totalRows + 1}`).slice(0, 200),
                title: String(r.title || 'Option').slice(0, 24),
                ...(r.description ? { description: String(r.description).slice(0, 72) } : {}),
            });
            totalRows++;
        }
        if (rows.length > 0) {
            normalizedSections.push({
                ...(sec.title ? { title: String(sec.title).slice(0, 24) } : {}),
                rows,
            });
        }
    }

    const interactive = {
        type: 'list',
        body: { text: String(bodyText || '').slice(0, 1024) },
        action: {
            button: String(buttonLabel || 'Options').slice(0, 20),
            sections: normalizedSections,
        },
    };
    if (headerText) interactive.header = { type: 'text', text: String(headerText).slice(0, 60) };
    if (footerText) interactive.footer = { text: String(footerText).slice(0, 60) };

    const data = await metaRequest(`/${phoneNumberId}/messages`, {
        accessToken,
        method: 'POST',
        body: {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            ...recipientPayload(to),
            type: 'interactive',
            interactive,
        },
    });
    return { messageId: data?.messages?.[0]?.id || null, raw: data };
}

export async function sendTemplateMessage({
    phoneNumberId,
    accessToken,
    to,
    templateName,
    languageCode = 'en',
    bodyParams = [],
    headerParams = [],
    headerMedia = null,
}) {
    const components = [];
    if (headerMedia && headerMedia.type && (headerMedia.id || headerMedia.link)) {
        const mObj = headerMedia.id ? { id: headerMedia.id } : { link: headerMedia.link };
        components.push({
            type: 'header',
            parameters: [{ type: headerMedia.type, [headerMedia.type]: mObj }],
        });
    } else if (Array.isArray(headerParams) && headerParams.length > 0) {
        components.push({
            type: 'header',
            parameters: headerParams.map(val => ({ type: 'text', text: String(val ?? '') })),
        });
    }

    if (Array.isArray(bodyParams) && bodyParams.length > 0) {
        components.push({
            type: 'body',
            parameters: bodyParams.map(val => ({ type: 'text', text: String(val ?? '') })),
        });
    }

    const data = await metaRequest(`/${phoneNumberId}/messages`, {
        accessToken,
        method: 'POST',
        body: {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            ...recipientPayload(to),
            type: 'template',
            template: {
                name: templateName,
                language: { code: languageCode || 'en' },
                ...(components.length > 0 ? { components } : {}),
            },
        },
    });
    return { messageId: data?.messages?.[0]?.id || null, raw: data };
}

export async function sendReactionMessage({ phoneNumberId, accessToken, to, messageId, emoji }) {
    const data = await metaRequest(`/${phoneNumberId}/messages`, {
        accessToken,
        method: 'POST',
        body: {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            ...recipientPayload(to),
            type: 'reaction',
            reaction: {
                message_id: messageId,
                emoji: emoji || '',
            },
        },
    });
    return { messageId: data?.messages?.[0]?.id || null, raw: data };
}

export async function markMessageAsRead({ phoneNumberId, accessToken, messageId }) {
    if (!phoneNumberId || !accessToken || !messageId) return;
    await metaRequest(`/${phoneNumberId}/messages`, {
        accessToken,
        method: 'POST',
        body: {
            messaging_product: 'whatsapp',
            status: 'read',
            message_id: messageId,
        },
    }).catch(() => {});
}

export async function fetchPhoneHealth({ phoneNumberId, accessToken }) {
    return metaRequest(
        `/${phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating,whatsapp_business_manager_messaging_limit`,
        { accessToken }
    );
}

export async function subscribeWabaApp({ wabaId, accessToken }) {
    return metaRequest(`/${wabaId}/subscribed_apps`, {
        accessToken,
        method: 'POST',
    });
}

export async function syncTemplatesFromMeta({ wabaId, accessToken }) {
    const all = [];
    let nextUrl = `/${wabaId}/message_templates?fields=id,name,language,category,status,rejected_reason,components&limit=100`;
    let guard = 0;
    while (nextUrl && guard < 10) {
        const page = await metaRequest(nextUrl, { accessToken });
        if (Array.isArray(page.data)) all.push(...page.data);
        nextUrl = page?.paging?.next || null;
        guard++;
    }
    return all;
}

export async function submitTemplateToMeta({ wabaId, accessToken, name, language = 'en', category = 'UTILITY', components = [] }) {
    return metaRequest(`/${wabaId}/message_templates`, {
        accessToken,
        method: 'POST',
        body: { name, language, category, components },
    });
}

export async function deleteTemplateFromMeta({ wabaId, accessToken, name }) {
    return metaRequest(`/${wabaId}/message_templates?name=${encodeURIComponent(name)}`, {
        accessToken,
        method: 'DELETE',
    });
}

export async function uploadMediaBufferToMeta({ phoneNumberId, accessToken, buffer, mimeType, filename }) {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    const blob = new Blob([buffer], { type: mimeType || 'application/octet-stream' });
    form.append('file', blob, filename || 'attachment');

    const res = await metaRequest(`/${phoneNumberId}/media`, {
        accessToken,
        method: 'POST',
        body: form,
        isFormData: true,
    });
    return res?.id || null;
}

const MIME_EXT_MAP = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'video/mp4': '.mp4',
    'video/3gpp': '.3gp',
    'audio/ogg': '.ogg',
    'audio/mpeg': '.mp3',
    'audio/aac': '.aac',
    'audio/amr': '.amr',
    'application/pdf': '.pdf',
    'application/msword': '.doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'application/vnd.ms-excel': '.xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
};

/**
 * Downloads inbound Meta media (URL expires in ~5 minutes) and stores it
 * in the private WhatsApp media folder outside public static hosting.
 */
export async function mirrorInboundMetaMedia({ mediaId, accessToken, storageDir, preferredFilename = '' }) {
    if (!mediaId || !accessToken) return null;
    try {
        const info = await metaRequest(`/${mediaId}`, { accessToken });
        if (!info?.url) return null;

        const mediaRes = await fetch(info.url, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!mediaRes.ok) return null;

        const arrayBuf = await mediaRes.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        const mime = (info.mime_type || mediaRes.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
        const ext =
            (preferredFilename && path.extname(preferredFilename)) ||
            MIME_EXT_MAP[mime] ||
            '.bin';

        if (!fs.existsSync(storageDir)) {
            fs.mkdirSync(storageDir, { recursive: true });
        }
        const localFilename = `wa-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
        fs.writeFileSync(path.join(storageDir, localFilename), buf);

        return {
            localFilename,
            mediaUrl: `/api/whatsapp/media/${localFilename}`,
            mimeType: mime,
            sizeBytes: buf.length,
        };
    } catch (err) {
        console.warn('[WA Media Mirror] Failed:', err.message);
        return null;
    }
}
