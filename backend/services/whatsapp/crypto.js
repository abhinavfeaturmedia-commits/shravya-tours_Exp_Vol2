/**
 * WhatsApp Security, Encryption & Webhook Signature Utilities
 *
 * Uses Node's built-in `crypto` module:
 * - AES-256-GCM authenticated encryption for Meta access tokens and app secrets at rest
 * - Constant-time HMAC-SHA256 verification for Meta X-Hub-Signature-256 webhooks
 * - E.164 + last-10-digit phone normalization & BSUID username handling
 */

import crypto from 'crypto';

const LEGACY_PREFIX = 'v1:';

function getEncryptionKeyBytes() {
    const raw =
        process.env.WA_ENCRYPTION_KEY ||
        process.env.ENCRYPTION_KEY ||
        process.env.JWT_SECRET ||
        'shrawello-dev-fallback-key-change-in-prod';

    // If a 64-char hex key is explicitly provided, decode directly to 32 bytes
    if (/^[0-9a-fA-F]{64}$/.test(raw.trim())) {
        return Buffer.from(raw.trim(), 'hex');
    }
    return crypto.createHash('sha256').update(String(raw)).digest();
}

/**
 * Encrypts a sensitive credential string using AES-256-GCM.
 * Returns empty string for empty inputs.
 */
export function encryptSecret(plaintext) {
    if (!plaintext) return '';
    const str = String(plaintext).trim();
    if (!str) return '';
    if (str.startsWith(LEGACY_PREFIX)) return str; // Already encrypted

    const key = getEncryptionKeyBytes();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${LEGACY_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts an AES-256-GCM credential string.
 * Gracefully returns legacy plaintext values if not prefixed with `v1:`.
 */
export function decryptSecret(ciphertext) {
    if (!ciphertext) return '';
    const str = String(ciphertext).trim();
    if (!str) return '';
    if (!str.startsWith(LEGACY_PREFIX)) return str;

    try {
        const parts = str.slice(LEGACY_PREFIX.length).split(':');
        if (parts.length !== 3) return '';
        const [ivHex, tagHex, dataHex] = parts;
        const key = getEncryptionKeyBytes();
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
        decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
        const decrypted = Buffer.concat([
            decipher.update(Buffer.from(dataHex, 'hex')),
            decipher.final(),
        ]);
        return decrypted.toString('utf8');
    } catch (err) {
        console.warn('[WA Crypto] Failed to decrypt secret (check WA_ENCRYPTION_KEY / JWT_SECRET):', err.message);
        return '';
    }
}

/**
 * Masks a token for safe display in API responses (never expose full secret to client).
 */
export function maskSecret(plaintext) {
    if (!plaintext) return '';
    const clean = String(plaintext).trim();
    if (clean.length <= 8) return '••••••••';
    return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

/**
 * Parses a comma-separated list of Meta App Secrets (supports multiple WABAs/Apps).
 */
export function parseAppSecrets(secretInput) {
    if (!secretInput) return [];
    return String(secretInput)
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
}

/**
 * Constant-time verification of Meta's `X-Hub-Signature-256: sha256=<hex>` header
 * against the untouched raw request body Buffer.
 */
export function verifyMetaWebhookSignature(rawBody, signatureHeader, secretOrList) {
    if (!rawBody || !signatureHeader) return false;
    const header = String(signatureHeader).trim();
    if (!header.startsWith('sha256=')) return false;

    const providedHex = header.slice('sha256='.length).trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(providedHex)) return false;
    const providedBuf = Buffer.from(providedHex, 'hex');

    const secrets = Array.isArray(secretOrList) ? secretOrList : parseAppSecrets(secretOrList);
    if (secrets.length === 0) return false;

    const payloadBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');

    for (const secret of secrets) {
        const expectedBuf = crypto.createHmac('sha256', secret).update(payloadBuf).digest();
        if (expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf)) {
            return true;
        }
    }
    return false;
}

/**
 * Normalizes a phone number into E.164 digits-only (e.g. `919876543210`)
 * plus its last-10-digit lookup key (`9876543210`).
 * Defaults 10-digit Indian mobile numbers to country code `91`.
 */
export function normalizeWhatsAppPhone(input, defaultCountryCode = '91') {
    if (!input) return { e164: '', last10: '', display: '' };
    const digits = String(input).replace(/\D/g, '').replace(/^0+/, '');
    if (!digits) return { e164: '', last10: '', display: '' };

    let e164 = digits;
    if (digits.length === 10 && defaultCountryCode) {
        e164 = `${defaultCountryCode}${digits}`;
    }
    const last10 = e164.length >= 10 ? e164.slice(-10) : e164;
    return {
        e164,
        last10,
        display: e164 ? `+${e164}` : '',
    };
}

/**
 * Checks if a WhatsApp identifier is a Meta Business-Scoped User ID (BSUID)
 * rather than a numeric E.164 phone number.
 */
export function isBusinessScopedUserId(value) {
    if (!value) return false;
    const s = String(value).trim();
    // Meta BSUIDs are opaque alphanumeric tokens (often containing letters, dots, or underscores)
    return /[a-zA-Z._-]/.test(s) && !/^\+?\d+$/.test(s);
}
