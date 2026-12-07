import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from '../node_modules/express/index.js';

import {
    decryptSecret,
    encryptSecret,
    isBusinessScopedUserId,
    maskSecret,
    normalizeWhatsAppPhone,
    verifyMetaWebhookSignature,
} from '../services/whatsapp/crypto.js';
import { explainMetaError } from '../services/whatsapp/metaClient.js';
import { extractTravelHintsFromText } from '../services/whatsapp/leadSync.js';
import { isWindowOpen } from '../services/whatsapp/messageService.js';
import { createWhatsAppRoutes } from '../routes/whatsapp.js';

test('AES-256-GCM encryptSecret & decryptSecret roundtrip and masking', () => {
    const token = 'EAAQ1234567890SecretMetaTokenXYZ';
    const enc = encryptSecret(token);
    assert.ok(enc.startsWith('v1:'), 'encrypted payload should have v1 prefix');
    assert.notEqual(enc, token);
    assert.equal(decryptSecret(enc), token);
    assert.equal(maskSecret(token), 'EAAQ••••nXYZ');
});

test('verifyMetaWebhookSignature validates raw payload and supports multi-WABA secrets', () => {
    const rawBody = Buffer.from('{"object":"whatsapp_business_account","entry":[]}');
    const secretA = 'app_secret_alpha';
    const secretB = 'app_secret_beta';
    const sig = 'sha256=' + crypto.createHmac('sha256', secretB).update(rawBody).digest('hex');

    assert.equal(verifyMetaWebhookSignature(rawBody, sig, `${secretA}, ${secretB}`), true);
    assert.equal(verifyMetaWebhookSignature(Buffer.from('{"tampered":true}'), sig, secretB), false);
    assert.equal(verifyMetaWebhookSignature(rawBody, 'sha1=bad', secretB), false);
    assert.equal(verifyMetaWebhookSignature(rawBody, sig, ''), false);
});

test('normalizeWhatsAppPhone and isBusinessScopedUserId handle E.164, Indian 10-digit, and BSUID', () => {
    assert.deepEqual(normalizeWhatsAppPhone('+91 98765-43210'), {
        e164: '919876543210',
        last10: '9876543210',
        display: '+919876543210',
    });
    assert.deepEqual(normalizeWhatsAppPhone('09876543210'), {
        e164: '919876543210',
        last10: '9876543210',
        display: '+919876543210',
    });
    assert.equal(isBusinessScopedUserId('wa_user_abc123'), true);
    assert.equal(isBusinessScopedUserId('919876543210'), false);
});

test('extractTravelHintsFromText parses destination, pax, nights, and budget', () => {
    const hints = extractTravelHintsFromText('Hi, planning a 5 nights Kashmir trip for 4 adults, budget around 65k');
    assert.equal(hints.destination, 'Kashmir');
    assert.equal(hints.paxAdult, 4);
    assert.equal(hints.nights, 5);
    assert.equal(hints.potentialValue, 65000);
    assert.equal(hints.budget, '₹65,000');
});

test('explainMetaError and isWindowOpen enforce Meta rules clearly', () => {
    assert.match(explainMetaError(131047), /24-hour customer service window expired/i);
    assert.match(explainMetaError(190), /access token expired/i);
    assert.equal(isWindowOpen({ window_expires_at: new Date(Date.now() + 60_000).toISOString() }), true);
    assert.equal(isWindowOpen({ window_expires_at: new Date(Date.now() - 60_000).toISOString() }), false);
});

test('Express WhatsApp webhook verifies handshake and rejects tampered signatures', async () => {
    const appSecret = 'test_meta_app_secret_123';
    const verifyToken = 'verify_me_token';
    const app = express();
    app.use(express.json({
        verify: (req, _res, buf) => {
            req.rawBody = buf;
        },
    }));

    const mockPool = {
        async query(sql) {
            if (sql.includes('SELECT verify_token FROM wa_configs')) {
                return [[{ verify_token: verifyToken }]];
            }
            if (sql.includes('SELECT app_secret_enc FROM wa_configs')) {
                return [[{ app_secret_enc: encryptSecret(appSecret) }]];
            }
            return [[]];
        },
    };

    createWhatsAppRoutes(app, mockPool, (_req, _res, next) => next(), {
        getStaffPermissionsAndScope: async () => ({ isAdmin: true, permissions: {} }),
        auditLog: async () => {},
        callAiCompletion: null,
        eventBus: null,
        backendRootDir: process.cwd() + '/backend',
    });

    const server = await new Promise(resolve => {
        const s = app.listen(0, () => resolve(s));
    });
    const { port } = server.address();
    try {
        // 1. Handshake verify success vs mismatch
        const okRes = await fetch(`http://127.0.0.1:${port}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${verifyToken}&hub.challenge=CHAL99`);
        assert.equal(okRes.status, 200);
        assert.equal(await okRes.text(), 'CHAL99');

        const badRes = await fetch(`http://127.0.0.1:${port}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=CHAL99`);
        assert.equal(badRes.status, 403);

        // 2. Tampered POST signature rejected 401
        const payload = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
        const badPost = await fetch(`http://127.0.0.1:${port}/api/whatsapp/webhook`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64) },
            body: payload,
        });
        assert.equal(badPost.status, 401);

        // 3. Valid POST signature accepted 200
        const validSig = 'sha256=' + crypto.createHmac('sha256', appSecret).update(payload).digest('hex');
        const goodPost = await fetch(`http://127.0.0.1:${port}/api/whatsapp/webhook`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': validSig },
            body: payload,
        });
        assert.equal(goodPost.status, 200);
    } finally {
        server.close();
    }
});
