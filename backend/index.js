import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import Razorpay from 'razorpay';
import compression from 'compression';

import { initEmailService, sendEmail, sendTestEmail, sendCustomEmail, sendAgentIntroductionEmail, sendProposalEmail, sendInvoiceEmail,
    sendOTPEmail, sendPartnerKYCVerifiedEmail, sendPartnerKYCRejectedEmail,
    sendPartnerCommissionPaidEmail, sendLoyaltyTierUpgradeEmail, sendPartnerApprovedEmail,
    sendPartnerKYCSubmittedAdminEmail, wrapTemplate, getThemeStyles, getActiveTheme } from './emailService.js';

// ═══════════════════════════════════════════
// MODULAR IMPORTS (Phase 4 — Backend Modularization)
// These are extracted, tested copies of inline code.
// To adopt a module: import it here, delete the inline copy.
// ═══════════════════════════════════════════
// Available modules (uncomment to adopt):
import { createAuthRoutes } from './routes/auth.js';
import { createTrainingRoutes } from './routes/training.js';
import { createAttendanceRoutes, autoCloseOrphanSessions } from './routes/attendance.js';
import { createIncentiveRoutes } from './routes/incentives.js';
import { createAvailabilityRfqRoutes } from './routes/availabilityRfq.js';
import { createTripFormRoutes } from './routes/tripForms.js';
import { createHierarchyRoutes } from './routes/hierarchy.js';
import { createPortalCustomerRoutes } from './routes/portalCustomers.js';
import { createWhatsAppRoutes } from './routes/whatsapp.js';
import { processPendingWhatsAppJobs } from './services/whatsapp/broadcastWorker.js';
import { getStaffDownline, isStaffInDownline } from './utils/hierarchyResolver.js';
import { runStartupMigrations } from './migrations/startup.js';
import {
    DEFAULT_FREE_MODEL,
    AUTO_ROUTER_FREE_MODEL,
    OPENROUTER_FREE_MODELS,
    VISION_FREE_MODEL_ORDER,
    TEXT_FREE_MODEL_ORDER,
    BENCHMARK_DEFAULT_MODELS,
    isExplicitFreeModelId,
    isAllowedFreeModelInput,
    sanitizeFreeModelId,
    isVisionCapableFreeModel,
} from './config/openrouterFreeModels.js';

import {
    configureCors,
    configureHelmet,
    authLimiter,
    otpLimiter,
    chatbotLimiter,
    publicLeadLimiter,
    generalApiLimiter,
    JWT_SECRET,
    getJwtSecret
} from './middleware/security.js';
import { eventBus } from './utils/index.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Trust reverse proxy (Hostinger / Nginx / Cloudflare) for accurate client IPs in rate limiters
app.set('trust proxy', 1);

// HTTP Security Headers (Clickjacking, MIME-sniffing, HSTS)
app.use(configureHelmet());

// Redirect shravyatours.com to shrawello.com
app.use((req, res, next) => {
    const host = req.headers.host || '';
    if (host.includes('shravyatours.com')) {
        return res.redirect(301, `https://shrawello.com${req.originalUrl}`);
    }
    next();
});

// Restricted origin CORS
app.use(configureCors());
app.use(compression({ threshold: 1024 })); // Gzip responses > 1KB — reduces JSON payloads by 70-90%
app.use(express.json({
    limit: '20mb',
    verify: (req, _res, buf) => {
        if (req.originalUrl && req.originalUrl.startsWith('/api/whatsapp/webhook')) {
            req.rawBody = buf;
        }
    }
}));

// ─── KYC Document Privacy Gate (Anti-PII Exposure) ───
// Intercepts /uploads/kyc/* before express.static to prevent unauthenticated access to passports & IDs
app.use('/uploads/kyc', async (req, res, next) => {
    const filename = path.basename(req.path);
    if (!filename || filename === '.' || filename === '/') {
        return res.status(404).json({ error: 'Document not found' });
    }

    const header = req.headers.authorization;
    const queryToken = req.query.token || req.query.auth;
    const rawToken = (header && header.startsWith('Bearer ')) ? header.split(' ')[1] : queryToken;

    if (!rawToken) {
        return res.status(401).json({ error: 'Unauthorized: Authentication required to view KYC documents.' });
    }

    try {
        const decoded = jwt.verify(rawToken, getJwtSecret());
        const userRole = (decoded.role || '').toLowerCase();

        // 1. Administrators and staff have access to review KYC documents
        if (userRole === 'admin' || userRole === 'staff' || userRole === 'editor') {
            return next();
        }

        // 2. Partners can only access their own KYC documents
        if (userRole === 'partner' && (decoded.partnerId || decoded.id)) {
            const partnerId = decoded.partnerId || decoded.id;
            const [rows] = await pool.query(
                `SELECT id FROM partners WHERE id = ? AND (
                    kyc_pan_front_url LIKE ? OR kyc_pan_back_url LIKE ? OR
                    kyc_aadhaar_front_url LIKE ? OR kyc_aadhaar_back_url LIKE ? OR
                    kyc_passport_url LIKE ? OR kyc_dl_url LIKE ?
                )`,
                [partnerId, `%${filename}%`, `%${filename}%`, `%${filename}%`, `%${filename}%`, `%${filename}%`, `%${filename}%`]
            );
            if (rows.length > 0) {
                return next();
            }
        }

        return res.status(403).json({ error: 'Forbidden: You do not have permission to view this document.' });
    } catch (e) {
        return res.status(403).json({ error: 'Forbidden: Invalid or expired token.' });
    }
});

// ─── Customer Private Document Privacy Gate (Passports, Visas, Tickets) ───
// Intercepts /uploads/customer-docs/* before express.static so only the owning customer or authorized staff can access files
app.use('/uploads/customer-docs', async (req, res, next) => {
    const filename = path.basename(req.path);
    if (!filename || filename === '.' || filename === '/') {
        return res.status(404).json({ error: 'Document not found' });
    }

    const header = req.headers.authorization;
    const queryToken = req.query.token || req.query.auth;
    const rawToken = (header && header.startsWith('Bearer ')) ? header.split(' ')[1] : queryToken;

    if (!rawToken) {
        return res.status(401).json({ error: 'Unauthorized: Authentication required to view private travel documents.' });
    }

    try {
        const decoded = jwt.verify(rawToken, getJwtSecret());
        const userRole = (decoded.role || '').toLowerCase();

        if (userRole === 'admin' || userRole === 'staff' || userRole === 'editor') {
            return next();
        }

        if (userRole === 'customer' && decoded.id) {
            const [vaultRows] = await pool.query(
                'SELECT id FROM customer_documents WHERE customer_id = ? AND file_url LIKE ? LIMIT 1',
                [decoded.id, `%${filename}%`]
            );
            if (vaultRows.length > 0) return next();

            const [visaRows] = await pool.query(
                `SELECT vad.id FROM visa_application_documents vad
                 JOIN visa_applications va ON vad.visa_application_id = va.id
                 JOIN bookings b ON va.booking_id = b.id
                 WHERE vad.file_url LIKE ? AND (b.customer_id = ? OR LOWER(b.customer_email) = LOWER(?))
                 LIMIT 1`,
                [`%${filename}%`, String(decoded.id), decoded.email || '']
            );
            if (visaRows.length > 0) return next();
        }

        return res.status(403).json({ error: 'Forbidden: You do not have permission to view this document.' });
    } catch (e) {
        return res.status(403).json({ error: 'Forbidden: Invalid or expired token.' });
    }
});

app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('.mjs')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        } else if (filePath.endsWith('.wasm')) {
            res.setHeader('Content-Type', 'application/wasm');
        }
        // Cache hashed JS/CSS bundles for 1 day; keep index.html uncached so deployments take effect immediately
        if (/\.(m?js|css)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
        } else if (/\.(png|jpe?g|gif|webp|svg|woff2?|ttf|eot|ico)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800');
        }
    }
}));

// ─── Rate Limiting Guards ───
app.use('/api/', generalApiLimiter);
app.use(['/api/auth/login', '/api/customer/auth/login', '/api/partner/auth/login'], authLimiter);
app.use(['/api/otp/request', '/api/auth/forgot-password', '/api/customer/auth/forgot-password', '/api/partner/auth/forgot-password'], otpLimiter);
app.use('/api/public/chatbot', chatbotLimiter);
app.use('/api/ai/complete', chatbotLimiter);
app.use('/api/public/ai/packing-checklist', chatbotLimiter);
app.use('/api/public/leads', publicLeadLimiter);
app.use('/api/public/itinerary/:id/respond', publicLeadLimiter);


// ─── File Upload Setup (Multer) ───
const uploadsDir = path.join(__dirname, 'public', 'uploads');
const customerDocsDir = path.join(uploadsDir, 'customer-docs');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
if (!fs.existsSync(customerDocsDir)) fs.mkdirSync(customerDocsDir, { recursive: true });

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
        cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    }
});

const allowedUploadMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];

const upload = multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
    fileFilter: (_req, file, cb) => {
        cb(null, allowedUploadMimes.includes(file.mimetype));
    }
});

const customerDocStorage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, customerDocsDir),
    filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase() || '.pdf';
        cb(null, `custdoc-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    }
});

const customerDocUpload = multer({
    storage: customerDocStorage,
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
    fileFilter: (_req, file, cb) => {
        cb(null, allowedUploadMimes.includes(file.mimetype));
    }
});

export const pool = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    connectTimeout: 30000, // 30 seconds for remote Hostinger DB
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000
});

initEmailService(pool);
createAuthRoutes(app, pool);
createTrainingRoutes(app, pool);
createAttendanceRoutes(app, pool);
createIncentiveRoutes(app, pool, authMiddleware);
createAvailabilityRfqRoutes(app, pool, authMiddleware);
createTripFormRoutes(app, pool, authMiddleware);
createHierarchyRoutes(app, pool, authMiddleware);
createPortalCustomerRoutes(app, pool, authMiddleware, {
    getStaffPermissionsAndScope,
    auditLog,
    normalisePhone,
    customerDocsDir,
    uploadsDir,
    sendEmail,
    sendOTPEmail,
    wrapTemplate,
    generateOTP,
});
createWhatsAppRoutes(app, pool, authMiddleware, {
    getStaffPermissionsAndScope,
    auditLog,
    callAiCompletion,
    eventBus,
    backendRootDir: __dirname,
});
runStartupMigrations(pool).catch(e => console.error('[Startup Migrations Error]:', e.message));

// Background cron: Auto-close orphan/inactive sessions (5-minute timeout) every 60 seconds
setInterval(() => {
    autoCloseOrphanSessions(pool).catch(e => console.debug('[Attendance Cron Error]:', e.message));
}, 60 * 1000);

// Background cron: Dispatch scheduled WhatsApp broadcasts & resume wait_for_reply automations every 30 seconds
setInterval(() => {
    processPendingWhatsAppJobs(pool, { eventBus }).catch(e => console.debug('[WA Cron Error]:', e.message));
}, 30 * 1000);

// Note: Startup schema migrations are consolidated and executed via runStartupMigrations(pool) above.


// ─── Inventory API Endpoints ───
app.get('/api/inventory', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM inventory_slots');
        const inventoryMap = {};
        if (Array.isArray(rows)) {
            rows.forEach(r => {
                const key = `${r.date}_${r.asset_id}`;
                inventoryMap[key] = {
                    date: r.date,
                    assetId: r.asset_id,
                    assetType: r.asset_type,
                    isBlocked: Boolean(r.is_blocked),
                    price: Number(r.price || 0),
                    capacity: Number(r.capacity || 0),
                    booked: Number(r.booked || 0),
                    notes: r.notes
                };
            });
        }
        res.json({ data: inventoryMap });
    } catch (err) {
        console.error('Failed to fetch inventory slots:', err);
        res.status(500).json({ error: 'Database error fetching inventory slots' });
    }
});

app.post('/api/inventory/upsert', async (req, res) => {
    try {
        const { date, assetId, assetType, isBlocked, price, capacity, booked, notes } = req.body;
        if (!date) return res.status(400).json({ error: 'Date is required' });
        const cleanAssetId = assetId || 'all';
        const cleanAssetType = assetType || 'Tour';
        const id = `${date}_${cleanAssetId}`;

        await pool.query(`
            INSERT INTO inventory_slots (id, date, asset_id, asset_type, is_blocked, price, capacity, booked, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                is_blocked = VALUES(is_blocked),
                price = VALUES(price),
                capacity = VALUES(capacity),
                booked = VALUES(booked),
                notes = VALUES(notes),
                asset_type = VALUES(asset_type)
        `, [id, date, cleanAssetId, cleanAssetType, isBlocked ? 1 : 0, price || 0, capacity || 0, booked || 0, notes || null]);

        res.json({ success: true, id, date, assetId: cleanAssetId, isBlocked });
    } catch (err) {
        console.error('Failed to upsert inventory slot:', err);
        res.status(500).json({ error: 'Database error updating inventory slot' });
    }
});

// ─── Offer Banners API Endpoints ───
app.get('/api/offer-banners', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM offer_banners WHERE isActive = 1 ORDER BY sortOrder ASC, created_at DESC');
        res.json({ data: rows || [] });
    } catch (err) {
        console.error('Failed to fetch offer banners:', err);
        res.status(500).json({ error: 'Database error fetching offer banners' });
    }
});

app.get('/api/admin/offer-banners', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM offer_banners ORDER BY sortOrder ASC, created_at DESC');
        res.json({ data: rows || [] });
    } catch (err) {
        console.error('Failed to fetch admin offer banners:', err);
        res.status(500).json({ error: 'Database error fetching offer banners' });
    }
});

app.post('/api/offer-banners', async (req, res) => {
    try {
        const { title, subtitle, imageUrl, linkUrl, badgeText, tagList, sortOrder, isActive } = req.body;
        if (!title || !imageUrl) {
            return res.status(400).json({ error: 'Title and image URL are required' });
        }
        const id = `offer_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
        await pool.query(
            `INSERT INTO offer_banners (id, title, subtitle, imageUrl, linkUrl, badgeText, tagList, sortOrder, isActive)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, title, subtitle || '', imageUrl, linkUrl || '/packages', badgeText || '', tagList || '', Number(sortOrder || 0), isActive !== false ? 1 : 0]
        );
        const [inserted] = await pool.query('SELECT * FROM offer_banners WHERE id = ?', [id]);
        res.status(201).json({ success: true, data: inserted[0] });
    } catch (err) {
        console.error('Failed to create offer banner:', err);
        res.status(500).json({ error: 'Database error creating offer banner: ' + err.message });
    }
});

app.put('/api/offer-banners/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { title, subtitle, imageUrl, linkUrl, badgeText, tagList, sortOrder, isActive } = req.body;
        await pool.query(
            `UPDATE offer_banners 
             SET title = COALESCE(?, title),
                 subtitle = COALESCE(?, subtitle),
                 imageUrl = COALESCE(?, imageUrl),
                 linkUrl = COALESCE(?, linkUrl),
                 badgeText = COALESCE(?, badgeText),
                 tagList = COALESCE(?, tagList),
                 sortOrder = COALESCE(?, sortOrder),
                 isActive = COALESCE(?, isActive)
             WHERE id = ?`,
            [title, subtitle, imageUrl, linkUrl, badgeText, tagList, sortOrder, isActive !== undefined ? (isActive ? 1 : 0) : undefined, id]
        );
        const [updated] = await pool.query('SELECT * FROM offer_banners WHERE id = ?', [id]);
        res.json({ success: true, data: updated[0] });
    } catch (err) {
        console.error('Failed to update offer banner:', err);
        res.status(500).json({ error: 'Database error updating offer banner' });
    }
});

app.delete('/api/offer-banners/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await pool.query('DELETE FROM offer_banners WHERE id = ?', [id]);
        res.json({ success: true });
    } catch (err) {
        console.error('Failed to delete offer banner:', err);
        res.status(500).json({ error: 'Database error deleting offer banner' });
    }
});


// Helper to save uploaded file to database
async function saveUploadedFileToDb(file) {
    try {
        const filePath = file.path;
        if (!fs.existsSync(filePath)) return;
        const fileData = fs.readFileSync(filePath);
        const id = crypto.randomBytes(16).toString('hex');
        await pool.query(
            'INSERT INTO uploaded_files (id, filename, mime_type, data) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), mime_type = VALUES(mime_type)',
            [id, file.filename, file.mimetype, fileData]
        );
        console.log(`[Upload DB Sync] Saved ${file.filename} to database.`);
    } catch (err) {
        console.error('[Upload DB Sync Error]', err.message);
    }
}

// Helper to sync local files to DB on startup
async function syncLocalUploadsToDb() {
    try {
        if (!fs.existsSync(uploadsDir)) return;
        const files = fs.readdirSync(uploadsDir);
        console.log(`[Uploads Sync] Found ${files.length} files/dirs in local uploads directory.`);
        
        let syncedCount = 0;
        
        // Scan main uploads dir
        for (const file of files) {
            const filePath = path.join(uploadsDir, file);
            const stat = fs.statSync(filePath);
            if (!stat.isFile()) continue;

            const [rows] = await pool.query('SELECT id FROM uploaded_files WHERE filename = ?', [file]);
            if (rows.length === 0) {
                const fileData = fs.readFileSync(filePath);
                const id = crypto.randomBytes(16).toString('hex');
                const ext = path.extname(file).toLowerCase();
                let mimeType = 'image/jpeg';
                if (ext === '.png') mimeType = 'image/png';
                else if (ext === '.webp') mimeType = 'image/webp';
                else if (ext === '.gif') mimeType = 'image/gif';
                else if (ext === '.svg') mimeType = 'image/svg+xml';
                else if (ext === '.pdf') mimeType = 'application/pdf';
                
                await pool.query(
                    'INSERT INTO uploaded_files (id, filename, mime_type, data) VALUES (?, ?, ?, ?)',
                    [id, file, mimeType, fileData]
                );
                syncedCount++;
            }
        }

        // Scan uploads/kyc subdirectory
        const kycDir = path.join(uploadsDir, 'kyc');
        if (fs.existsSync(kycDir)) {
            const kycFiles = fs.readdirSync(kycDir);
            for (const file of kycFiles) {
                const filePath = path.join(kycDir, file);
                const stat = fs.statSync(filePath);
                if (!stat.isFile()) continue;

                const [rows] = await pool.query('SELECT id FROM uploaded_files WHERE filename = ?', [file]);
                if (rows.length === 0) {
                    const fileData = fs.readFileSync(filePath);
                    const id = crypto.randomBytes(16).toString('hex');
                    const ext = path.extname(file).toLowerCase();
                    let mimeType = 'image/jpeg';
                    if (ext === '.png') mimeType = 'image/png';
                    else if (ext === '.webp') mimeType = 'image/webp';
                    else if (ext === '.gif') mimeType = 'image/gif';
                    else if (ext === '.svg') mimeType = 'image/svg+xml';
                    else if (ext === '.pdf') mimeType = 'application/pdf';
                    
                    await pool.query(
                        'INSERT INTO uploaded_files (id, filename, mime_type, data) VALUES (?, ?, ?, ?)',
                        [id, file, mimeType, fileData]
                    );
                    syncedCount++;
                }
            }
        }

        // Scan uploads/customer-docs subdirectory
        if (fs.existsSync(customerDocsDir)) {
            const custFiles = fs.readdirSync(customerDocsDir);
            for (const file of custFiles) {
                const filePath = path.join(customerDocsDir, file);
                const stat = fs.statSync(filePath);
                if (!stat.isFile()) continue;

                const [rows] = await pool.query('SELECT id FROM uploaded_files WHERE filename = ?', [file]);
                if (rows.length === 0) {
                    const fileData = fs.readFileSync(filePath);
                    const id = crypto.randomBytes(16).toString('hex');
                    const ext = path.extname(file).toLowerCase();
                    let mimeType = 'image/jpeg';
                    if (ext === '.png') mimeType = 'image/png';
                    else if (ext === '.webp') mimeType = 'image/webp';
                    else if (ext === '.gif') mimeType = 'image/gif';
                    else if (ext === '.svg') mimeType = 'image/svg+xml';
                    else if (ext === '.pdf') mimeType = 'application/pdf';

                    await pool.query(
                        'INSERT INTO uploaded_files (id, filename, mime_type, data) VALUES (?, ?, ?, ?)',
                        [id, file, mimeType, fileData]
                    );
                    syncedCount++;
                }
            }
        }

        if (syncedCount > 0) {
            console.log(`[Uploads Sync] Successfully synced ${syncedCount} new local files to database.`);
        } else {
            console.log('[Uploads Sync] All local files are already synced with database.');
        }
    } catch (err) {
        console.error('[Uploads Sync Error]', err.message);
    }
}

// Helper to restore missing files from database back to local disk cache on startup
async function syncDbUploadsToLocal() {
    try {
        if (!fs.existsSync(uploadsDir)) {
            fs.mkdirSync(uploadsDir, { recursive: true });
        }

        // Lightweight check: Query ONLY filenames, NOT the heavy binary data column!
        const [rows] = await pool.query('SELECT filename FROM uploaded_files');
        console.log(`[Uploads Restore] Checking ${rows.length} files in database against local disk...`);
        
        let restoredCount = 0;
        for (const row of rows) {
            const isKyc = row.filename.startsWith('kyc-');
            const isCustDoc = row.filename.startsWith('custdoc-');
            const targetDir = isKyc ? path.join(uploadsDir, 'kyc') : (isCustDoc ? customerDocsDir : uploadsDir);
            const filePath = path.join(targetDir, row.filename);

            // Only fetch binary BLOB if the file is physically missing on disk!
            if (!fs.existsSync(filePath)) {
                try {
                    const [fileRows] = await pool.query(
                        'SELECT mime_type, data FROM uploaded_files WHERE filename = ? LIMIT 1',
                        [row.filename]
                    );
                    if (fileRows.length > 0 && fileRows[0].data) {
                        if (!fs.existsSync(targetDir)) {
                            fs.mkdirSync(targetDir, { recursive: true });
                        }
                        fs.writeFileSync(filePath, fileRows[0].data);
                        restoredCount++;
                    }
                } catch (singleErr) {
                    console.warn(`[Uploads Restore] Failed to restore single file ${row.filename}:`, singleErr.message);
                }
            }
        }
        if (restoredCount > 0) {
            console.log(`[Uploads Restore] Successfully restored ${restoredCount} missing files from database to disk.`);
        } else {
            console.log('[Uploads Restore] All database files are already present on disk (0 memory transfer overhead).');
        }
    } catch (err) {
        console.error('[Uploads Restore Error]', err.message);
    }
}

// JWT_SECRET is unified and imported from ./middleware/security.js

// Ensure the users table exists (for auth)
async function ensureUsersTable() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                email VARCHAR(255) UNIQUE NOT NULL,
                password_hash VARCHAR(255) NOT NULL,
                role VARCHAR(50) DEFAULT 'staff',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('Users table ensured.');
        
        try {
            await pool.query('ALTER TABLE staff_members ADD COLUMN phone VARCHAR(50)');
            console.log('Added phone column to staff_members.');
        } catch(err) { /* already exists */ }

        // Ensure last_active column exists for login tracking
        try {
            await pool.query("ALTER TABLE staff_members ADD COLUMN last_active VARCHAR(100) DEFAULT 'Never'");
            console.log('Added last_active column to staff_members.');
        } catch(err) { /* already exists */ }

        // Ensure status column exists with proper default
        try {
            await pool.query("ALTER TABLE staff_members ADD COLUMN status VARCHAR(50) DEFAULT 'Active'");
            console.log('Added status column to staff_members.');
        } catch(err) { /* already exists */ }

        // Seed default admin user into users table if not present
        // Uses password from ADMIN_DEFAULT_PASSWORD env var, or a secure random one
        try {
            const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', ['admin@shravyatours.com']);
            if (existing.length === 0) {
                const adminPw = process.env.ADMIN_DEFAULT_PASSWORD || crypto.randomBytes(16).toString('hex');
                const adminHash = await bcrypt.hash(adminPw, 10);
                await pool.query(
                    'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)',
                    ['admin@shravyatours.com', adminHash, 'admin']
                );
                console.log('Seeded default admin@shravyatours.com into users table. Set ADMIN_DEFAULT_PASSWORD env var to configure.');
            }
        } catch (seedErr) {
            console.warn('Admin seed warning:', seedErr.message);
        }

        // Fix any existing Admin staff members whose users row has wrong role
        // (They were created with role='Editor'/'Agent' but should be 'admin')
        try {
            await pool.query(`
                UPDATE users u
                JOIN staff_members sm ON sm.email = u.email
                SET u.role = 'admin'
                WHERE sm.user_type = 'Admin' AND u.role != 'admin'
            `);
        } catch (fixErr) {
            console.warn('Role fix warning:', fixErr.message);
        }

    } catch (err) {
        console.error('Failed to ensure users table:', err.message);
    }
}
ensureUsersTable();

// Ensure audit_logs table has correct INT AUTO_INCREMENT id (not VARCHAR)
async function ensureAuditLogsSchema() {
    try {
        // Create if not exists with correct schema
        await pool.query(`
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INT AUTO_INCREMENT PRIMARY KEY,
                action VARCHAR(100),
                module VARCHAR(100),
                details TEXT,
                severity VARCHAR(50) DEFAULT 'Info',
                performed_by VARCHAR(255),
                timestamp VARCHAR(100)
            )
        `);
    } catch (err) {
        console.error('Failed to ensure audit_logs schema:', err.message);
    }
}
ensureAuditLogsSchema();

// Ensure packages table has the extra columns added after initial schema
async function migratePackagesColumns() {
    const alterations = [
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS addons LONGTEXT",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS remaining_seats INT DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS itinerary_status VARCHAR(50) DEFAULT 'Draft'",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS client_name VARCHAR(255) DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS client_id VARCHAR(255) DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS validity_date DATE DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS terms_and_conditions LONGTEXT DEFAULT NULL",
        // v2 fields — UI badges, pricing mode, offer price, highlights with icons, itinerary JSON
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS tag VARCHAR(100) DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS tag_color VARCHAR(100) DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS original_price DECIMAL(10,2) DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS pricing_mode VARCHAR(50) DEFAULT 'group'",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS highlights LONGTEXT DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS itinerary LONGTEXT DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS partner_commission_type VARCHAR(50) DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS partner_commission_value DECIMAL(10,2) DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS gallery LONGTEXT DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS videos LONGTEXT DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS proposal_status VARCHAR(50) DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS proposal_viewed_at DATETIME DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS proposal_responded_at DATETIME DEFAULT NULL",
        "ALTER TABLE packages ADD COLUMN IF NOT EXISTS proposal_feedback TEXT DEFAULT NULL"
    ];
    for (const sql of alterations) {
        try {
            await pool.query(sql);
        } catch (err) {
            // Column already exists or DB doesn't support IF NOT EXISTS — safe to ignore
            if (!err.message?.includes('Duplicate column')) {
                console.warn('[Packages Migration] Skipped:', err.message?.split('\n')[0]);
            }
        }
    }
    console.log('[Packages Migration] Column check complete.');
}
migratePackagesColumns();

// Ensure leads.package_id column exists for package → lead linkage
async function migrateLeadsPackageId() {
    try {
        await pool.query("ALTER TABLE leads ADD COLUMN IF NOT EXISTS package_id VARCHAR(255) DEFAULT NULL");
        console.log('[Leads Migration] package_id column ensured.');
    } catch (err) {
        if (!err.message?.includes('Duplicate column')) {
            console.warn('[Leads Migration] package_id skipped:', err.message?.split('\n')[0]);
        }
    }
}
migrateLeadsPackageId();

// Ensure customers table has the new columns for extended customer profiles
async function migrateCustomersColumns() {
    const alterations = [
        { col: 'prefix', sql: "ALTER TABLE customers ADD COLUMN prefix VARCHAR(20) DEFAULT NULL" },
        { col: 'dob', sql: "ALTER TABLE customers ADD COLUMN dob VARCHAR(50) DEFAULT NULL" },
        { col: 'alt_phone', sql: "ALTER TABLE customers ADD COLUMN alt_phone VARCHAR(50) DEFAULT NULL" },
        { col: 'whatsapp', sql: "ALTER TABLE customers ADD COLUMN whatsapp VARCHAR(50) DEFAULT NULL" },
        { col: 'is_whatsapp_same', sql: "ALTER TABLE customers ADD COLUMN is_whatsapp_same BOOLEAN DEFAULT FALSE" },
        { col: 'address', sql: "ALTER TABLE customers ADD COLUMN address TEXT DEFAULT NULL" },
        { col: 'office_address', sql: "ALTER TABLE customers ADD COLUMN office_address TEXT DEFAULT NULL" },
        { col: 'anniversary_date', sql: "ALTER TABLE customers ADD COLUMN anniversary_date VARCHAR(50) DEFAULT NULL" },
        { col: 'vacation_month', sql: "ALTER TABLE customers ADD COLUMN vacation_month VARCHAR(30) DEFAULT NULL" }
    ];
    for (const alt of alterations) {
        try {
            await pool.query(alt.sql);
            console.log(`[Customers Migration] Added column ${alt.col} to customers.`);
        } catch (err) {
            if (err.code === 'ER_DUP_FIELDNAME' || err.message?.includes('Duplicate column') || err.message?.includes('already exists')) {
                // Column already exists, safe to ignore
            } else {
                console.warn(`[Customers Migration] Failed to add ${alt.col}:`, err.message?.split('\n')[0]);
            }
        }
    }
    console.log('[Customers Migration] Column check complete.');
}
migrateCustomersColumns();

// Ensure vendors table has all required columns (safe, idempotent)
async function migrateVendorsColumns() {
    const alterations = [
        { col: 'services', sql: "ALTER TABLE vendors ADD COLUMN services LONGTEXT DEFAULT NULL" },
        { col: 'documents', sql: "ALTER TABLE vendors ADD COLUMN documents LONGTEXT DEFAULT NULL" },
        { col: 'notes', sql: "ALTER TABLE vendors ADD COLUMN notes LONGTEXT DEFAULT NULL" },
        { col: 'transactions', sql: "ALTER TABLE vendors ADD COLUMN transactions LONGTEXT DEFAULT NULL" },
        { col: 'balance_due', sql: "ALTER TABLE vendors ADD COLUMN balance_due DECIMAL(10,2) DEFAULT 0" },
        { col: 'contract_expiry_date', sql: "ALTER TABLE vendors ADD COLUMN contract_expiry_date DATE DEFAULT NULL" },
        { col: 'rating', sql: "ALTER TABLE vendors ADD COLUMN rating DECIMAL(3,1) DEFAULT 0" },
        { col: 'created_at', sql: "ALTER TABLE vendors ADD COLUMN created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP" }
    ];
    for (const alt of alterations) {
        try {
            await pool.query(alt.sql);
            console.log(`[Vendors Migration] Added column ${alt.col} to vendors.`);
        } catch (err) {
            if (err.code === 'ER_DUP_FIELDNAME' || err.message?.includes('Duplicate column') || err.message?.includes('already exists')) {
                // Column already exists, safe to ignore
            } else {
                console.warn(`[Vendors Migration] Failed to add ${alt.col}:`, err.message?.split('\n')[0]);
            }
        }
    }
    console.log('[Vendors Migration] Column check complete.');
}
migrateVendorsColumns();

// Ensure the settings table exists (key-value store for admin configuration)
async function ensureSettingsTable() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS settings (
                id VARCHAR(255) PRIMARY KEY,
                \`key\` VARCHAR(255) UNIQUE NOT NULL,
                value LONGTEXT NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);
        console.log('Settings table ensured.');
    } catch (err) {
        console.error('Failed to ensure settings table:', err.message);
    }
}
ensureSettingsTable();

// ─── Dedicated Settings Upsert (bypasses generic CRUD to avoid UNIQUE key update issues) ───
app.post('/api/settings/upsert', authMiddleware, async (req, res) => {
    const role = (req.user?.role || '').toLowerCase();
    if (role !== 'admin' && role !== 'owner') {
        return res.status(403).json({ error: 'Admin access required' });
    }
    const { setting_key, setting_value } = req.body || {};
    if (!setting_key) return res.status(400).json({ error: 'setting_key is required' });
    try {
        let val;
        try {
            if (typeof setting_value === 'string') {
                JSON.parse(setting_value);
                val = setting_value;
            } else {
                val = JSON.stringify(setting_value ?? '');
            }
        } catch {
            val = JSON.stringify(setting_value ?? '');
        }

        await pool.query(
            'INSERT INTO settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
            [setting_key, val]
        );
        res.json({ status: 'success' });
    } catch (error) {
        console.error('[Settings Upsert] Error:', error.message, '| Key:', setting_key);
        res.status(500).json({ error: 'Failed to save setting: ' + error.message });
    }
});

// ─── SMTP Email Test Endpoint ───
app.post('/api/email/test', authMiddleware, async (req, res) => {
    const { type = 'general', targetEmail, smtpSettings, theme } = req.body;
    if (!targetEmail || !smtpSettings) {
        return res.status(400).json({ error: 'targetEmail and smtpSettings are required' });
    }
    try {
        const result = await sendTestEmail(smtpSettings, targetEmail, theme);
        if (result && result.success) {
            res.json({ status: 'success', messageId: result.messageId });
        } else {
            const errDetail = result?.error || 'Please verify host, port, username, and password.';
            res.status(500).json({ error: `SMTP test failed (${type}): ${errDetail}` });
        }
    } catch (error) {
        console.error(`[Email Test] ${type} SMTP test error:`, error.message);
        res.status(500).json({ error: 'SMTP connection failed: ' + error.message });
    }
});

// ─── Email HTML Preview Endpoint ───
app.post('/api/email/preview', authMiddleware, async (req, res) => {
    const { templateType = 'invoice', refId, theme = 'luxury_indigo', subject: customSubject, message: customMessage } = req.body;
    try {
        const activeTheme = theme || 'luxury_indigo';
        const st = getThemeStyles(activeTheme);
        let title = 'Email Preview';
        let body = '';
        let badgeLabel = 'Official Preview';

        if (templateType === 'agent_intro') {
            title = 'Your dedicated travel planner has been assigned! (#LD-0105) — Shrawello';
            badgeLabel = 'Dedicated Planner Assigned';
            body = `
                <h2 style="margin-top: 0; color: #0f172a; font-size: 22px; font-weight: 800;">Hi Abhinav,</h2>
                <p style="font-size: 15px; line-height: 1.65; color: #334155;">
                    Thank you for reaching out to <strong>Shrawello Travel Hub &amp; Events</strong>! We are delighted to assist you in planning your holiday.
                </p>
                <p style="font-size: 15px; line-height: 1.65; color: #334155;">
                    A dedicated travel specialist has been assigned to personally design your customized itinerary:
                </p>
                <div style="background-color: ${st.highlightBg}; border: 1px solid ${st.cardBorder}; border-left: 4px solid ${st.accentColor}; padding: 22px; border-radius: 12px; margin: 25px 0;">
                    <h3 style="margin-top: 0; margin-bottom: 14px; font-size: 13px; color: #475569; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px;">Your Assigned Specialist</h3>
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="font-size: 14px; line-height: 2;">
                        <tr><td style="color: #64748b; width: 100px;"><strong>Planner:</strong></td><td style="color: #0f172a; font-weight: 800;">Rahul Sharma</td></tr>
                        <tr><td style="color: #64748b;"><strong>Email:</strong></td><td style="color: ${st.accentColor}; font-weight: 600;">rahul@shrawello.com</td></tr>
                        <tr><td style="color: #64748b;"><strong>Phone:</strong></td><td style="color: #0f172a; font-weight: 600;">+91 80109 55675</td></tr>
                    </table>
                </div>
            `;
        } else if (templateType === 'proposal') {
            title = 'Your Holiday Proposal: "Kashmir Valley 5D/4N" (#LD-0105) — Shrawello';
            badgeLabel = 'Custom Proposal Ready';
            body = `
                <h2 style="margin-top: 0; color: #0f172a; font-size: 22px; font-weight: 800;">Dear Traveler,</h2>
                <p style="font-size: 15px; line-height: 1.65; color: #334155;">
                    Exciting news! We have finished crafting your personalized holiday itinerary proposal:
                </p>
                <div style="background-color: ${st.highlightBg}; border: 1px solid ${st.cardBorder}; border-radius: 14px; padding: 20px; text-align: center; margin: 24px 0;">
                    <p style="margin: 0; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #64748b; font-weight: 700;">Proposed Trip</p>
                    <h3 style="margin: 6px 0 0 0; font-size: 18px; font-weight: 800; color: ${st.accentColor};">
                        "Kashmir Valley 5D/4N Package"
                    </h3>
                </div>
                <div style="text-align: center; margin: 32px 0;">
                    <a href="https://shrawello.com/#/customer/dashboard" style="background: ${st.buttonGradient}; color: #ffffff; text-decoration: none; padding: 15px 36px; font-weight: 800; font-size: 14px; border-radius: 12px; display: inline-block; box-shadow: ${st.buttonShadow};">
                        View Custom Proposal ↗
                    </a>
                </div>
            `;
        } else if (templateType === 'custom') {
            title = customSubject || 'Message from Shrawello Travel Hub';
            badgeLabel = 'Official Communication';
            body = `
                <h2 style="margin-top: 0; color: #0f172a; font-size: 20px; font-weight: 800;">${title}</h2>
                <div style="font-size: 15px; line-height: 1.7; color: #334155; margin: 20px 0;">
                    ${(customMessage || 'Thank you for choosing Shrawello. We are pleased to serve your travel needs.').replace(/\n/g, '<br>')}
                </div>
            `;
        } else {
            // Invoice preview
            title = 'Booking Confirmed & Tax Invoice: Carens 0105 (#BK-0105) — Shrawello';
            badgeLabel = 'Tax Invoice & Booking Confirmation';
            body = `
                <div style="margin-bottom: 24px;">
                    <h2 style="margin-top: 0; color: #0f172a; font-size: 22px; font-weight: 800; letter-spacing: -0.3px;">Dear Abhinav,</h2>
                    <p style="font-size: 15px; line-height: 1.65; color: #334155; margin: 0 0 12px 0;">
                        Thank you for choosing <strong>Shrawello Travel Hub &amp; Events</strong>! Your booking and official invoice summary have been generated successfully.
                    </p>
                    <p style="font-size: 15px; line-height: 1.65; color: #334155; margin: 0;">
                        Here is your verified booking overview and tax invoice receipt:
                    </p>
                </div>

                <div style="background-color: ${st.highlightBg}; border: 1px solid ${st.cardBorder}; border-radius: 16px; padding: 24px; margin: 28px 0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.02);">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 16px; border-bottom: 1px solid #e2e8f0; padding-bottom: 14px;">
                        <tr>
                            <td align="left" style="font-size: 13px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 0.8px;">
                                Invoice &amp; Booking Details
                            </td>
                            <td align="right">
                                <span style="background-color: #d1fae5; color: #065f46; border: 1px solid #a7f3d0; padding: 4px 10px; border-radius: 20px; font-size: 11px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase;">
                                    ✅ PAID IN FULL
                                </span>
                            </td>
                        </tr>
                    </table>

                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="font-size: 14px; line-height: 2;">
                        <tr>
                            <td style="color: #64748b; width: 45%;"><strong>Booking / Ref No:</strong></td>
                            <td style="color: #0f172a; text-align: right; font-weight: 800; font-family: monospace; font-size: 14px;">#BK-0105</td>
                        </tr>
                        <tr>
                            <td style="color: #64748b;"><strong>Package / Service:</strong></td>
                            <td style="color: #0f172a; text-align: right; font-weight: 600;">Carens 0105 Luxury Rental</td>
                        </tr>
                        <tr>
                            <td style="color: #64748b;"><strong>Travel / Service Date:</strong></td>
                            <td style="color: #0f172a; text-align: right; font-weight: 600;">18 August 2026</td>
                        </tr>
                    </table>

                    <div style="margin-top: 20px; padding-top: 16px; border-top: 2px dashed #cbd5e1;">
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="font-size: 14px; line-height: 1.9;">
                            <tr>
                                <td style="color: #475569;">Total Package Price:</td>
                                <td style="color: #0f172a; text-align: right; font-weight: 700;">₹105</td>
                            </tr>
                            <tr>
                                <td style="color: #059669; font-weight: 600;">Total Amount Paid:</td>
                                <td style="color: #059669; text-align: right; font-weight: 800; font-size: 15px;">₹105</td>
                            </tr>
                            <tr style="border-top: 1px solid #e2e8f0; font-size: 15px;">
                                <td style="color: #0f172a; padding-top: 10px; font-weight: 800;">Outstanding Balance Due:</td>
                                <td style="color: #059669; text-align: right; padding-top: 10px; font-weight: 900; font-size: 17px;">₹0</td>
                            </tr>
                        </table>
                    </div>
                </div>

                <div style="text-align: center; margin: 34px 0 28px 0;">
                    <a href="https://shrawello.com/#/customer/dashboard" style="background: ${st.buttonGradient}; color: #ffffff; text-decoration: none; padding: 15px 36px; font-weight: 800; font-size: 14px; border-radius: 12px; display: inline-block; box-shadow: ${st.buttonShadow};">
                        View Itinerary &amp; Download PDF Invoice ↗
                    </a>
                </div>
            `;
        }

        const html = wrapTemplate(title, body, { theme: activeTheme, badgeLabel });
        res.json({ status: 'success', html, theme: activeTheme });
    } catch (error) {
        console.error('[Email Preview] Error:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// ─── Manual Email Dispatch Endpoint ───
app.post('/api/email/send', authMiddleware, async (req, res) => {
    const { smtpType = 'general', to, subject, message, templateType, refId, theme } = req.body;
    if (!to) {
        return res.status(400).json({ error: 'Recipient email address ("to") is required.' });
    }
    try {
        let result = { success: false };
        if (templateType === 'agent_intro' && refId) {
            result = await sendAgentIntroductionEmail(refId, to, theme);
        } else if (templateType === 'proposal' && refId) {
            result = await sendProposalEmail(refId, to, theme);
        } else if (templateType === 'invoice' && refId) {
            result = await sendInvoiceEmail(refId, to, theme);
        } else {
            if (!subject || !message) {
                return res.status(400).json({ error: 'Subject and message are required for custom emails.' });
            }
            result = await sendCustomEmail({ type: smtpType, to, subject, message, themeOverride: theme });
        }

        if (result && result.success) {
            // Audit log
            auditLog('EmailSend', 'email', `Manual email sent to ${to} (${templateType || 'custom'})`, req.user?.email);
            res.json({ status: 'success', message: `Email successfully sent to ${to}`, messageId: result.messageId });
        } else {
            const errMsg = result?.error || 'Failed to send email. Please verify active SMTP configuration in Settings.';
            res.status(500).json({ error: errMsg });
        }
    } catch (error) {
        console.error('[Manual Email Send] Error:', error.message);
        res.status(500).json({ error: 'Email delivery failed: ' + error.message });
    }
});



// Ensure chatbot tables and configurations
async function ensureChatbotTables() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS chatbot_sessions (
                id VARCHAR(64) PRIMARY KEY,
                visitor_id VARCHAR(100) NOT NULL,
                status VARCHAR(50) DEFAULT 'Active',
                lead_id VARCHAR(64) DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS chatbot_messages (
                id INT AUTO_INCREMENT PRIMARY KEY,
                session_id VARCHAR(64) NOT NULL,
                sender VARCHAR(50) NOT NULL,
                message TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (session_id) REFERENCES chatbot_sessions(id) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        try {
            await pool.query(`ALTER TABLE customer_chat_conversations ADD COLUMN is_ai_enabled TINYINT(1) NOT NULL DEFAULT 1`);
            console.log('[Chatbot Migration] Added is_ai_enabled column to customer_chat_conversations.');
        } catch (err) {
            // Already exists
        }

        console.log('[Chatbot Migration] Tables and columns checked/created.');
    } catch (err) {
        console.error('[Chatbot Migration Error]', err.message);
    }
}
ensureChatbotTables();

// Helper to safely parse setting values
function safeParseSetting(val) {
    if (val === undefined || val === null) return '';
    if (typeof val === 'boolean' || typeof val === 'number') return val;
    if (typeof val !== 'string') return val;
    const trimmed = val.trim();
    if (trimmed === 'true') return true;
    if (trimmed === 'false') return false;
    if (
        (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
        (trimmed.startsWith('"') && trimmed.endsWith('"'))
    ) {
        try {
            return JSON.parse(trimmed);
        } catch {
            return trimmed;
        }
    }
    return trimmed;
}

// AI Helpers for OpenRouter (Strict Free-Only Policy)
async function getOpenRouterConfig() {
    try {
        const [rows] = await pool.query("SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'integrations.openrouter.%'");
        const config = {
            enabled: false,
            apiKey: '',
            defaultModel: DEFAULT_FREE_MODEL
        };
        rows.forEach(row => {
            if (row.setting_key === 'integrations.openrouter.enabled') {
                config.enabled = Boolean(safeParseSetting(row.setting_value));
            } else if (row.setting_key === 'integrations.openrouter.apiKey') {
                config.apiKey = String(safeParseSetting(row.setting_value) || '').trim();
            } else if (row.setting_key === 'integrations.openrouter.defaultModel') {
                const rawModel = String(safeParseSetting(row.setting_value) || '').trim();
                config.defaultModel = sanitizeFreeModelId(rawModel, DEFAULT_FREE_MODEL);
            }
        });
        return config;
    } catch (e) {
        console.warn("[OpenRouter Config] Failed to load from DB:", e.message);
        return { enabled: false, apiKey: '', defaultModel: DEFAULT_FREE_MODEL };
    }
}

function tryExtractAndRepairJson(rawText) {
    if (!rawText || typeof rawText !== 'string') {
        return { ok: false, cleanText: '', wasRepaired: false };
    }
    let clean = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const hadThinkingOrFence = clean !== rawText.trim() || /```/.test(clean);
    clean = clean.replace(/```json\s*/gi, '').replace(/```/g, '').trim();

    const firstBrace = clean.indexOf('{');
    const firstBracket = clean.indexOf('[');
    let start = -1;
    let end = -1;
    if (firstBrace !== -1 && firstBracket !== -1) {
        if (firstBrace < firstBracket) {
            start = firstBrace;
            end = clean.lastIndexOf('}');
        } else {
            start = firstBracket;
            end = clean.lastIndexOf(']');
        }
    } else if (firstBrace !== -1) {
        start = firstBrace;
        end = clean.lastIndexOf('}');
    } else if (firstBracket !== -1) {
        start = firstBracket;
        end = clean.lastIndexOf(']');
    }

    if (start !== -1 && end !== -1 && end > start) {
        clean = clean.substring(start, end + 1);
    }

    try {
        JSON.parse(clean);
        return { ok: true, cleanText: clean, wasRepaired: hadThinkingOrFence };
    } catch (_) {
        const trailingFixed = clean.replace(/,\s*([}\]])/g, '$1');
        try {
            JSON.parse(trailingFixed);
            return { ok: true, cleanText: trailingFixed, wasRepaired: true };
        } catch (__) {
            const match = trailingFixed.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
            if (match) {
                try {
                    const sub = match[0].replace(/,\s*([}\]])/g, '$1');
                    JSON.parse(sub);
                    return { ok: true, cleanText: sub, wasRepaired: true };
                } catch (___) {}
            }
            return { ok: false, cleanText: trailingFixed, wasRepaired: false };
        }
    }
}

function sleepWithSignal(ms, signal) {
    if (!ms || ms <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            const abortErr = new Error('Client disconnected.');
            abortErr.name = 'AbortError';
            reject(abortErr);
            return;
        }
        const timer = setTimeout(() => {
            if (signal) signal.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            const abortErr = new Error('Client disconnected.');
            abortErr.name = 'AbortError';
            reject(abortErr);
        };
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
}

async function logAiRequest({
    taskType = 'completion',
    requestedModel = '',
    usedModel = '',
    provider = 'openrouter',
    status = 'success',
    httpStatus = null,
    latencyMs = null,
    promptChars = 0,
    responseChars = 0,
    usedFallback = false,
    errorMessage = null,
    requestPreview = '',
    responsePreview = '',
}) {
    try {
        await pool.query(
            `INSERT INTO ai_request_logs
            (id, task_type, requested_model, used_model, provider, status, http_status, latency_ms, prompt_chars, response_chars, used_fallback, error_message, request_preview, response_preview)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                crypto.randomUUID(),
                String(taskType || 'completion').slice(0, 64),
                requestedModel ? String(requestedModel).slice(0, 160) : null,
                usedModel ? String(usedModel).slice(0, 160) : null,
                String(provider || 'openrouter').slice(0, 40),
                status,
                httpStatus,
                latencyMs,
                Number(promptChars) || 0,
                Number(responseChars) || 0,
                usedFallback ? 1 : 0,
                errorMessage ? String(errorMessage).slice(0, 1000) : null,
                requestPreview ? String(requestPreview).replace(/\s+/g, ' ').slice(0, 480) : null,
                responsePreview ? String(responsePreview).replace(/\s+/g, ' ').slice(0, 480) : null,
            ]
        );
    } catch (_) {
        // Non-blocking audit log: never fail AI requests if logging table is temporarily busy
    }
}

let cachedLiveFreeModels = { fetchedAt: 0, models: [] };
async function getLiveFreeOpenRouterModels(forceRefresh = false) {
    const now = Date.now();
    if (!forceRefresh && cachedLiveFreeModels.models.length > 0 && (now - cachedLiveFreeModels.fetchedAt) < 10 * 60 * 1000) {
        return cachedLiveFreeModels.models;
    }
    const curatedMap = new Map(OPENROUTER_FREE_MODELS.map(m => [m.id, m]));
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const resp = await fetch('https://openrouter.ai/api/v1/models', { signal: controller.signal });
        clearTimeout(timer);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const payload = await resp.json();
        const liveList = (payload?.data || [])
            .filter(m => {
                const id = String(m?.id || '').trim();
                const isZeroCost = String(m?.pricing?.prompt ?? '') === '0' && String(m?.pricing?.completion ?? '') === '0';
                return isExplicitFreeModelId(id) && (isZeroCost || id === AUTO_ROUTER_FREE_MODEL);
            })
            .map(m => {
                const curated = curatedMap.get(m.id);
                const modalities = Array.isArray(m?.architecture?.input_modalities) ? m.architecture.input_modalities : ['text'];
                return {
                    id: m.id,
                    name: curated?.name || m.name || m.id,
                    provider: curated?.provider || (m.id.split('/')[0] || 'OpenRouter'),
                    badge: curated?.badge || 'Live Free',
                    speed: curated?.speed || 'Standard',
                    description: curated?.description || String(m.description || '').slice(0, 180),
                    supportsVision: curated ? curated.supportsVision : modalities.includes('image'),
                    contextLength: Number(m.context_length) || curated?.contextLength || 128000,
                    recommended: Boolean(curated?.recommended),
                    recommendedFor: curated?.recommendedFor || ['general'],
                    liveAvailable: true,
                };
            });

        // Order curated models first, then remaining live free models
        const curatedOrder = new Map(OPENROUTER_FREE_MODELS.map((m, idx) => [m.id, idx]));
        liveList.sort((a, b) => {
            const oa = curatedOrder.has(a.id) ? curatedOrder.get(a.id) : 999;
            const ob = curatedOrder.has(b.id) ? curatedOrder.get(b.id) : 999;
            if (oa !== ob) return oa - ob;
            return a.name.localeCompare(b.name);
        });
        cachedLiveFreeModels = { fetchedAt: now, models: liveList };
        return liveList;
    } catch (err) {
        console.warn('[OpenRouter Models] Falling back to curated free list:', err?.message || err);
        return OPENROUTER_FREE_MODELS.map(m => ({ ...m, liveAvailable: false }));
    }
}

// Helper to clean AI reasoning / thinking traces
function cleanAIOutput(rawText) {
    if (!rawText || typeof rawText !== 'string') return '';
    let text = rawText;
    // Strip <think>...</think> blocks
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
    
    // If model outputs reasoning with markers like "Let's craft response:" or "Here is the response:"
    const craftMarker = /(?:Let's craft (?:the )?response|Drafting (?:the )?response|Final response(?:\s*to the user)?|Here is the (?:final )?response)[\s:]*\n+/i;
    if (craftMarker.test(text)) {
        const parts = text.split(craftMarker);
        if (parts.length > 1 && parts[parts.length - 1].trim().length > 20) {
            text = parts[parts.length - 1];
        }
    }

    // Strip meta-thinking headers if they start the response
    text = text.replace(/^(?:We need to respond|Thinking Process|Plan:|Step 1:|To respond to the traveler|Here's a thinking process)[\s\S]*?\n\n/i, '');
    text = text.replace(/^1\.\s*\*\*Analyze User.*?\n\n/is, '');
    return text.trim();
}

async function callOpenRouterAI(messages, systemPrompt) {
    const config = await getOpenRouterConfig();
    let apiKey = config.apiKey;
    if (typeof apiKey === 'string') {
        try { apiKey = JSON.parse(apiKey); } catch (e) { apiKey = apiKey.replace(/^["']|["']$/g, ''); }
    }
    
    let model = config.defaultModel || 'openrouter/free';
    if (typeof model === 'string') {
        try { model = JSON.parse(model); } catch (e) { model = model.replace(/^["']|["']$/g, ''); }
    }

    const safeDefaultModel = sanitizeFreeModelId(model, DEFAULT_FREE_MODEL);
    const uniqueModels = Array.from(
        new Set([safeDefaultModel, ...TEXT_FREE_MODEL_ORDER, AUTO_ROUTER_FREE_MODEL].filter(isExplicitFreeModelId))
    );

    // Construct body
    const formattedMessages = [
        { role: 'system', content: systemPrompt },
        ...messages
    ];

    let lastError = null;
    for (let idx = 0; idx < uniqueModels.length; idx++) {
        const m = uniqueModels[idx];
        const startedAt = Date.now();
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8000);
        try {
            console.log(`[AI Chatbot] Querying Free OpenRouter model: ${m}`);
            const headers = {
                "Content-Type": "application/json",
                "HTTP-Referer": "https://shrawello.com",
                "X-Title": "Shrawello Travel Hub AI"
            };
            if (apiKey) {
                headers["Authorization"] = `Bearer ${apiKey}`;
            }

            const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
                method: "POST",
                signal: controller.signal,
                headers,
                body: JSON.stringify({
                    model: m,
                    messages: formattedMessages,
                    temperature: 0.7,
                    max_tokens: 1400
                })
            });
            clearTimeout(timeoutId);

            if (!response.ok) {
                const text = await response.text();
                const err = new Error(`Status ${response.status}: ${text}`);
                err.status = response.status;
                throw err;
            }

            const data = await response.json();
            if (data.choices && data.choices.length > 0) {
                const rawContent = data.choices[0].message?.content || data.choices[0].text || '';
                const cleaned = cleanAIOutput(rawContent);
                if (cleaned) {
                    logAiRequest({
                        taskType: 'chatbot',
                        requestedModel: safeDefaultModel,
                        usedModel: m,
                        provider: 'openrouter',
                        status: idx > 0 ? 'fallback' : 'success',
                        httpStatus: 200,
                        latencyMs: Date.now() - startedAt,
                        promptChars: formattedMessages.reduce((s, x) => s + String(x?.content || '').length, 0),
                        responseChars: cleaned.length,
                        usedFallback: idx > 0,
                        requestPreview: String(messages[messages.length - 1]?.content || '').slice(0, 300),
                        responsePreview: cleaned.slice(0, 300),
                    });
                    return cleaned;
                }
            }
            throw new Error("Empty choices array from OpenRouter");
        } catch (err) {
            clearTimeout(timeoutId);
            const errReason = err.name === 'AbortError' ? 'Timeout (>8s)' : err.message;
            console.warn(`[AI Chatbot] Failed with free model ${m} (${errReason}). Trying next free model...`);
            lastError = err;
            logAiRequest({
                taskType: 'chatbot',
                requestedModel: safeDefaultModel,
                usedModel: m,
                provider: 'openrouter',
                status: err?.status === 429 ? 'rate_limited' : 'error',
                httpStatus: err?.status || null,
                latencyMs: Date.now() - startedAt,
                errorMessage: errReason,
                requestPreview: String(messages[messages.length - 1]?.content || '').slice(0, 200),
            });
        }
    }

    // Paid / direct Gemini API fallback is intentionally disabled (Free OpenRouter models only)
    throw lastError || new Error("All free OpenRouter AI models in the queue are currently busy. Please try again in a moment.");
}

// Normalize single or multi-page image/document attachments for AI providers
function normalizeAiMediaAttachments(imageBase64 = '', mimeType = 'image/jpeg', images = []) {
    const rawList = [];
    if (Array.isArray(images) && images.length > 0) {
        images.slice(0, 10).forEach(entry => {
            if (typeof entry === 'string' && entry.trim()) {
                rawList.push({ data: entry.trim(), mime: mimeType });
            } else if (entry && typeof entry === 'object' && typeof entry.base64 === 'string' && entry.base64.trim()) {
                rawList.push({ data: entry.base64.trim(), mime: entry.mimeType || mimeType });
            }
        });
    } else if (typeof imageBase64 === 'string' && imageBase64.trim()) {
        rawList.push({ data: imageBase64.trim(), mime: mimeType });
    }

    return rawList
        .map(({ data, mime }) => {
            const cleanBase64 = data.includes(',') ? (data.split(',')[1] || '') : data;
            const detectedMime = data.match(/data:([^;]+);/)?.[1] || mime || 'image/jpeg';
            return { cleanBase64, detectedMime };
        })
        .filter(item => Boolean(item.cleanBase64));
}

// Unified server-side AI completion helper for Itinerary Builder, Marketing, Invoices & CRM
// Strictly enforces Free OpenRouter models only (:free / openrouter/free) — no paid models or paid Gemini fallback.
async function callAiCompletion({
    prompt,
    systemPrompt = '',
    model = '',
    taskType = 'completion',
    jsonMode = false,
    temperature,
    maxTokens = 3500,
    imageBase64 = '',
    mimeType = 'image/jpeg',
    images = [],
    timeoutMs = 25000,
    totalDeadlineMs = 95000,
    signal,
}) {
    const throwIfCancelled = () => {
        if (signal?.aborted) {
            const abortErr = new Error('Client disconnected.');
            abortErr.name = 'AbortError';
            throw abortErr;
        }
    };
    throwIfCancelled();

    const config = await getOpenRouterConfig();
    const apiKey = String(config.apiKey || process.env.OPENROUTER_API_KEY || '').trim();
    const defaultModel = sanitizeFreeModelId(config.defaultModel, DEFAULT_FREE_MODEL);
    const perAttemptTimeout = Math.min(Math.max(Number(timeoutMs) || 25000, 5000), 65000);
    const clampedMaxTokens = Math.min(Math.max(Number(maxTokens) || 3500, 256), 16384);
    const totalWindowMs = Math.min(Math.max(Number(totalDeadlineMs) || 95000, 10000), 120000);
    const deadlineAt = Date.now() + totalWindowMs;

    const attachments = normalizeAiMediaAttachments(imageBase64, mimeType, images);
    const imageAttachments = attachments.filter(a => a.detectedMime.startsWith('image/'));
    const hasImages = imageAttachments.length > 0;
    const hasPdfOnly = attachments.length > 0 && !hasImages;

    if (hasPdfOnly) {
        const pdfErr = new Error('Raw PDF binary payloads cannot be sent directly to free OpenRouter models. Please extract text/page images first.');
        pdfErr.status = 400;
        pdfErr.isPolicyViolation = true;
        throw pdfErr;
    }

    const requested = String(model || '').trim();
    if (!isAllowedFreeModelInput(requested)) {
        const policyErr = new Error(`Paid or disallowed AI model "${requested}" was blocked. SHRAWELLO permits only free OpenRouter models (:free or openrouter/free).`);
        policyErr.status = 400;
        policyErr.isPolicyViolation = true;
        throw policyErr;
    }

    if (!apiKey) {
        throw new Error('OpenRouter API key is not configured. Please add your OpenRouter API key in Admin > Settings > Integrations.');
    }

    const explicitRequestedFree = requested && requested.toLowerCase() !== 'auto' ? sanitizeFreeModelId(requested, '') : '';
    const isRequestedVisionCapable = !explicitRequestedFree || isVisionCapableFreeModel(explicitRequestedFree);
    const visionFallbackNote = (explicitRequestedFree && hasImages && !isRequestedVisionCapable)
        ? `Free model "${explicitRequestedFree}" is text-only, so vision OCR automatically routed to a free Multimodal Vision model.`
        : '';

    const candidateModels = Array.from(new Set([
        ...(explicitRequestedFree && (!hasImages || isRequestedVisionCapable) ? [explicitRequestedFree] : []),
        ...(hasImages ? VISION_FREE_MODEL_ORDER : [defaultModel, ...TEXT_FREE_MODEL_ORDER]),
    ].filter(isExplicitFreeModelId)));

    const apiMessages = [];
    if (systemPrompt) {
        apiMessages.push({ role: 'system', content: systemPrompt });
    }
    apiMessages.push({
        role: 'user',
        content: hasImages
            ? [
                { type: 'text', text: prompt },
                ...imageAttachments.map(img => ({
                    type: 'image_url',
                    image_url: { url: `data:${img.detectedMime};base64,${img.cleanBase64}` }
                }))
            ]
            : prompt,
    });

    const promptCharCount = String(systemPrompt || '').length + String(prompt || '').length;
    const reqPreview = String(prompt || '').slice(0, 480);

    const runOpenRouterAttempt = async (modelId, useJsonFormat, attemptTimeoutMs, useImages = hasImages) => {
        throwIfCancelled();
        const controller = new AbortController();
        const timerId = setTimeout(() => controller.abort(), attemptTimeoutMs);
        const onExternalAbort = () => controller.abort();
        if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });
        const attemptMessages = [];
        if (systemPrompt) {
            attemptMessages.push({ role: 'system', content: systemPrompt });
        }
        attemptMessages.push({
            role: 'user',
            content: useImages
                ? [
                    { type: 'text', text: prompt },
                    ...imageAttachments.map(img => ({
                        type: 'image_url',
                        image_url: { url: `data:${img.detectedMime};base64,${img.cleanBase64}` }
                    }))
                ]
                : prompt,
        });
        try {
            const bodyPayload = {
                model: modelId,
                messages: attemptMessages,
                temperature: temperature ?? (jsonMode ? 0.2 : 0.7),
                max_tokens: clampedMaxTokens,
                ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
            };
            const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                signal: controller.signal,
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`,
                    'HTTP-Referer': 'https://shrawello.com',
                    'X-Title': 'Shrawello Travel Hub AI',
                },
                body: JSON.stringify(bodyPayload),
            });
            clearTimeout(timerId);

            if (!response.ok) {
                const errText = await response.text().catch(() => '');
                const retryAfterHdr = response.headers.get('retry-after');
                const retryAfterSec = retryAfterHdr ? parseFloat(retryAfterHdr) : 0;
                const err = new Error(`OpenRouter (${response.status}): ${errText.slice(0, 200)}`);
                err.status = response.status;
                err.rawBody = errText;
                err.retryAfterMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? Math.min(2500, Math.round(retryAfterSec * 1000)) : 0;
                throw err;
            }

            const data = await response.json();
            const rawContent = data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text || '';
            if (!rawContent || !String(rawContent).trim()) {
                throw new Error(`Empty response from free model ${modelId}`);
            }

            if (jsonMode) {
                const jsonValidation = tryExtractAndRepairJson(String(rawContent));
                if (!jsonValidation.ok || !jsonValidation.cleanText) {
                    const schemaErr = new Error(`Free model ${modelId} did not return valid JSON schema.`);
                    schemaErr.isSchemaFailure = true;
                    throw schemaErr;
                }
                return {
                    text: jsonValidation.cleanText,
                    wasRepaired: jsonValidation.wasRepaired,
                    model: modelId,
                    provider: 'openrouter',
                };
            }

            return {
                text: cleanAIOutput(rawContent),
                wasRepaired: false,
                model: modelId,
                provider: 'openrouter',
            };
        } finally {
            clearTimeout(timerId);
            if (signal) signal.removeEventListener('abort', onExternalAbort);
        }
    };

    const getUpstreamProvider = (modelId) => {
        const lower = String(modelId || '').toLowerCase();
        if (lower.startsWith('google/')) return 'google';
        if (lower.startsWith('nvidia/')) return 'nvidia';
        if (lower.startsWith('particle-ai/')) return 'particle';
        if (lower.startsWith('recursive/')) return 'recursive';
        if (lower.startsWith('baidu/')) return 'baidu';
        if (lower.startsWith('scaledown/')) return 'scaledown';
        return lower.split('/')[0] || 'openrouter';
    };

    const rateLimitedProviders = new Set();
    const triedSummaries = [];
    let lastError = null;
    const visionAttemptCapMs = hasImages ? Math.min(perAttemptTimeout, 22000) : Math.min(perAttemptTimeout, 28000);

    const runCascade = async (modelsList, useImagesFlag, notePrefix = '') => {
        for (let idx = 0; idx < modelsList.length; idx++) {
            const m = modelsList[idx];
            throwIfCancelled();
            const upstream = getUpstreamProvider(m);
            // Skip sibling models from a fixed upstream that JUST returned 429 (e.g., skip gemma-4-26b immediately after gemma-4-31b hit Google 429)
            if (upstream !== 'openrouter' && rateLimitedProviders.has(upstream) && idx < modelsList.length - 1) {
                continue;
            }
            const remainingMs = deadlineAt - Date.now();
            if (remainingMs < 3500) {
                break;
            }
            const attemptStart = Date.now();
            const isFallback = triedSummaries.length > 0;
            const attemptTimeout = Math.min(visionAttemptCapMs, remainingMs);

            try {
                const resObj = await runOpenRouterAttempt(m, Boolean(jsonMode), attemptTimeout, useImagesFlag);
                const latencyMs = Date.now() - attemptStart;
                const logStatus = resObj.wasRepaired ? 'repaired_json' : (isFallback ? 'fallback' : 'success');
                logAiRequest({
                    taskType,
                    requestedModel: explicitRequestedFree || (useImagesFlag ? 'auto:vision' : defaultModel),
                    usedModel: m,
                    provider: 'openrouter',
                    status: logStatus,
                    httpStatus: 200,
                    latencyMs,
                    promptChars: promptCharCount,
                    responseChars: resObj.text.length,
                    usedFallback: isFallback,
                    requestPreview: reqPreview,
                    responsePreview: resObj.text.slice(0, 480),
                });
                const combinedNote = [visionFallbackNote, notePrefix].filter(Boolean).join(' ');
                return {
                    text: resObj.text,
                    model: m,
                    provider: 'openrouter',
                    ...(isFallback ? { usedFallback: true } : {}),
                    ...(combinedNote ? { fallbackNote: combinedNote } : {}),
                };
            } catch (err) {
                if (signal?.aborted || err?.name === 'AbortError') throw err;

                // 1. Handle HTTP 400 when a free model rejects response_format: { type: 'json_object' }
                const shouldRetryWithoutJsonMode = Boolean(jsonMode) && err?.status === 400 && /response_format|json_object|json/i.test(String(err?.rawBody || err?.message));
                if (shouldRetryWithoutJsonMode && (deadlineAt - Date.now()) >= 3500) {
                    try {
                        const resObj = await runOpenRouterAttempt(m, false, Math.min(visionAttemptCapMs, deadlineAt - Date.now()), useImagesFlag);
                        const latencyMs = Date.now() - attemptStart;
                        logAiRequest({
                            taskType,
                            requestedModel: explicitRequestedFree || defaultModel,
                            usedModel: m,
                            provider: 'openrouter',
                            status: resObj.wasRepaired ? 'repaired_json' : (isFallback ? 'fallback' : 'success'),
                            httpStatus: 200,
                            latencyMs,
                            promptChars: promptCharCount,
                            responseChars: resObj.text.length,
                            usedFallback: isFallback,
                            requestPreview: reqPreview,
                            responsePreview: resObj.text.slice(0, 480),
                        });
                        const combinedNote = [visionFallbackNote, notePrefix].filter(Boolean).join(' ');
                        return {
                            text: resObj.text,
                            model: m,
                            provider: 'openrouter',
                            ...(isFallback ? { usedFallback: true } : {}),
                            ...(combinedNote ? { fallbackNote: combinedNote } : {}),
                        };
                    } catch (retryErr) {
                        if (signal?.aborted || retryErr?.name === 'AbortError') throw retryErr;
                        err = retryErr;
                    }
                }

                // 2. Smart HTTP 429 handling: immediately fail over across distinct providers (0ms sleep) instead of blocking on throttled upstream
                if (err?.status === 429) {
                    if (upstream !== 'openrouter') rateLimitedProviders.add(upstream);
                    const hasAlternativeUntried = modelsList.slice(idx + 1).some(nxt => !rateLimitedProviders.has(getUpstreamProvider(nxt)));
                    if (!hasAlternativeUntried && (deadlineAt - Date.now()) >= 9000) {
                        const backoffMs = Math.min(1800, err.retryAfterMs || 900);
                        console.warn(`[AI Proxy] Free model ${m} rate-limited (429) with no untested providers left; retrying after ${backoffMs}ms...`);
                        await sleepWithSignal(backoffMs, signal);
                        if ((deadlineAt - Date.now()) >= 4000) {
                            try {
                                const resObj = await runOpenRouterAttempt(m, Boolean(jsonMode), Math.min(visionAttemptCapMs, deadlineAt - Date.now()), useImagesFlag);
                                const latencyMs = Date.now() - attemptStart;
                                logAiRequest({
                                    taskType,
                                    requestedModel: explicitRequestedFree || defaultModel,
                                    usedModel: m,
                                    provider: 'openrouter',
                                    status: resObj.wasRepaired ? 'repaired_json' : (isFallback ? 'fallback' : 'success'),
                                    httpStatus: 200,
                                    latencyMs,
                                    promptChars: promptCharCount,
                                    responseChars: resObj.text.length,
                                    usedFallback: isFallback,
                                    requestPreview: reqPreview,
                                    responsePreview: resObj.text.slice(0, 480),
                                });
                                const combinedNote = [visionFallbackNote, notePrefix].filter(Boolean).join(' ');
                                return {
                                    text: resObj.text,
                                    model: m,
                                    provider: 'openrouter',
                                    ...(isFallback ? { usedFallback: true } : {}),
                                    ...(combinedNote ? { fallbackNote: combinedNote } : {}),
                                };
                            } catch (rateRetryErr) {
                                if (signal?.aborted || rateRetryErr?.name === 'AbortError') throw rateRetryErr;
                                err = rateRetryErr;
                            }
                        }
                    }
                }

                lastError = err;
                triedSummaries.push(`${m} (${err?.status || (err?.isSchemaFailure ? 'invalid-json' : 'err')})`);
                console.warn(`[AI Proxy] Free model ${m} failed (${err?.status || 'err'}):`, err?.message || err);
                logAiRequest({
                    taskType,
                    requestedModel: explicitRequestedFree || defaultModel,
                    usedModel: m,
                    provider: 'openrouter',
                    status: err?.status === 429 ? 'rate_limited' : 'error',
                    httpStatus: err?.status || null,
                    latencyMs: Date.now() - attemptStart,
                    promptChars: promptCharCount,
                    errorMessage: err?.message || 'Unknown error',
                    requestPreview: reqPreview,
                });
            }
        }
        return null;
    };

    const primaryResult = await runCascade(candidateModels, hasImages);
    if (primaryResult) return primaryResult;

    // 3. Automatic Vision-to-Text Failover: if Vision endpoints hit 429/failed AND readable prompt text exists, run Free Text AI pool
    const strippedPromptLen = String(prompt || '').replace(/\s+/g, '').length;
    if (hasImages && strippedPromptLen >= 350 && (deadlineAt - Date.now()) >= 5000) {
        console.warn('[AI Proxy] Vision free pool unavailable — escalating to Free Text AI models using extracted document text.');
        const textOnlyCandidates = Array.from(new Set([
            'nvidia/nemotron-3.5-lightning:free',
            'openrouter/free',
            'nvidia/nemotron-3-ultra-550b-a55b:free',
            'recursive/flint-v1.1:free',
            'baidu/ernie-5.5-flash-preview:free',
            'scaledown/toolcall:free',
            ...TEXT_FREE_MODEL_ORDER,
        ].filter(m => isExplicitFreeModelId(m) && (!rateLimitedProviders.has(getUpstreamProvider(m)) || m === 'openrouter/free'))));

        const textFallbackResult = await runCascade(
            textOnlyCandidates,
            false,
            'Vision AI endpoints were temporarily rate-limited; completed smoothly via Free Text AI using extracted document text.'
        );
        if (textFallbackResult) return textFallbackResult;
    }

    const summaryErr = new Error(
        triedSummaries.length > 0
            ? `Free OpenRouter models temporarily unavailable (${triedSummaries.slice(0, 4).join(', ')}). ${lastError?.message || 'Please retry shortly.'}`
            : (lastError?.message || 'All free OpenRouter AI models failed or rate-limited. Please retry in a few seconds or switch free models.')
    );
    throw summaryErr;
}



// ─── Migrate Staff Permissions (adds new permission keys to existing records) ───
// Runs on every startup. Non-destructive: only adds missing keys, never overwrites.
const NEW_PERMISSION_KEYS = [
    'operations', 'invoices', 'proposals', 'settings', 'cms', 'partners', 'memberships', 'testimonials',
    'inbox', 'attendance', 'analytics', 'car_rental', 'kyc', 'coupons', 'marketing_logs', 'accounts',
    'expenses', 'finance_verification', 'team_performance', 'productivity', 'packages', 'trending',
    'offer_banners', 'training', 'support_inbox'
];
const DEFAULT_NEW_PERMISSION = { view: false, manage: false };

async function migrateStaffPermissions() {
    try {
        const [rows] = await pool.query('SELECT id, permissions FROM `staff_members`');
        let migratedCount = 0;
        for (const row of rows) {
            let perms = {};
            try {
                perms = typeof row.permissions === 'string'
                    ? JSON.parse(row.permissions)
                    : (row.permissions || {});
            } catch { perms = {}; }

            let changed = false;
            for (const key of NEW_PERMISSION_KEYS) {
                if (!(key in perms)) {
                    perms[key] = { ...DEFAULT_NEW_PERMISSION };
                    changed = true;
                }
            }

            if (changed) {
                await pool.query(
                    'UPDATE `staff_members` SET `permissions` = ? WHERE id = ?',
                    [JSON.stringify(perms), row.id]
                );
                migratedCount++;
            }
        }
        if (migratedCount > 0) {
            console.log(`[Permissions Migration] Updated ${migratedCount} staff record(s) with new permission keys: ${NEW_PERMISSION_KEYS.join(', ')}`);
        } else {
            console.log('[Permissions Migration] All staff records up to date.');
        }
    } catch (err) {
        console.error('[Permissions Migration] Failed:', err.message);
    }
}
migrateStaffPermissions();

// Ensure inventory table has the correct schema for V2 (Asset specific)
async function ensureInventoryTable() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS daily_inventory (
                id VARCHAR(255) PRIMARY KEY,
                date VARCHAR(50) NOT NULL,
                asset_id VARCHAR(255) NOT NULL,
                asset_type VARCHAR(50) NOT NULL,
                capacity INT DEFAULT 0,
                booked INT DEFAULT 0,
                is_blocked BOOLEAN DEFAULT false,
                price DECIMAL(10,2) DEFAULT 0,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY unique_slot (date, asset_id)
            )
        `);
        console.log('Daily Inventory table ensured.');
    } catch (err) {
        console.error('Failed to ensure daily_inventory table:', err.message);
    }
}
ensureInventoryTable();


// ─── Live Operations Schema Migration ───
// Adds new columns to bookings/supplier_bookings and creates attendance_logs table
async function ensureLiveOpsSchema() {
    // 1. New columns on bookings table
    const bookingAlterations = [
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS duration_days INT DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS pax_count INT DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS pax_child INT DEFAULT 0",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS whatsapp_group_url VARCHAR(500) DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS live_status VARCHAR(50) DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS whatsapp VARCHAR(50) DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS is_whatsapp_same TINYINT(1) DEFAULT 1",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS alt_phone VARCHAR(50) DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS residential_address TEXT DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS office_address TEXT DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS pax_adult INT DEFAULT 1",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS pax_infant INT DEFAULT 0",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS service_type VARCHAR(100) DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS applied_coupon_code VARCHAR(100) DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS coupon_discount_amount DECIMAL(10,2) DEFAULT 0.00",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS original_price DECIMAL(10,2) DEFAULT NULL",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS loyalty_points_redeemed INT DEFAULT 0",
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS loyalty_discount_amount DECIMAL(10,2) DEFAULT 0.00",
        // Customer linkage — backfilled by sync endpoint; set on new bookings going forward
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_id VARCHAR(255) DEFAULT NULL"
    ];
    for (const sql of bookingAlterations) {
        try { await pool.query(sql); }
        catch (err) { if (!err.message?.includes('Duplicate column') && err.code !== 'ER_DUP_FIELDNAME') console.warn('[LiveOps Migration] Bookings:', err.message?.split('\n')[0]); }
    }

    // 1b. New columns on leads table
    const leadAlterations = [
        "ALTER TABLE leads ADD COLUMN IF NOT EXISTS alt_phone VARCHAR(50) DEFAULT NULL",
        // Returning customer linking (Rank 1 + Rank 4 feature)
        "ALTER TABLE leads ADD COLUMN IF NOT EXISTS customer_id VARCHAR(64) DEFAULT NULL",
        "ALTER TABLE leads ADD COLUMN IF NOT EXISTS is_returning_customer TINYINT(1) DEFAULT 0",
        // Lead → Booking conversion lock: stores the ID of the booking this lead was converted into
        "ALTER TABLE leads ADD COLUMN IF NOT EXISTS converted_booking_id VARCHAR(64) DEFAULT NULL"
    ];
    for (const sql of leadAlterations) {
        try { await pool.query(sql); }
        catch (err) { if (!err.message?.includes('Duplicate column') && err.code !== 'ER_DUP_FIELDNAME') console.warn('[LiveOps Migration] Leads:', err.message?.split('\n')[0]); }
    }

    // 1c. Backfill converted_booking_id for historically converted leads (one-time, idempotent)
    try {
        const [backfillResult] = await pool.query(`
            UPDATE leads l
            JOIN bookings b ON b.lead_id = l.id
            SET l.converted_booking_id = b.id
            WHERE l.status = 'Converted'
              AND (l.converted_booking_id IS NULL OR l.converted_booking_id = '')
        `);
        if (backfillResult.affectedRows > 0) {
            console.log(`[Migration] Backfilled converted_booking_id for ${backfillResult.affectedRows} converted lead(s).`);
        }
    } catch (backfillErr) {
        console.warn('[Migration] converted_booking_id backfill failed (non-fatal):', backfillErr.message?.split('\n')[0]);
    }

    // 2. New columns on supplier_bookings table
    const sbAlterations = [
        "ALTER TABLE supplier_bookings ADD COLUMN IF NOT EXISTS driver_name VARCHAR(100) DEFAULT NULL",
        "ALTER TABLE supplier_bookings ADD COLUMN IF NOT EXISTS driver_phone VARCHAR(50) DEFAULT NULL",
        "ALTER TABLE supplier_bookings ADD COLUMN IF NOT EXISTS vehicle_number VARCHAR(50) DEFAULT NULL",
        "ALTER TABLE supplier_bookings ADD COLUMN IF NOT EXISTS payments JSON DEFAULT NULL"
    ];
    for (const sql of sbAlterations) {
        try { await pool.query(sql); }
        catch (err) { if (!err.message?.includes('Duplicate column') && err.code !== 'ER_DUP_FIELDNAME') console.warn('[LiveOps Migration] SupplierBookings:', err.message?.split('\n')[0]); }
    }

    // 3. Create attendance_logs table
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS attendance_logs (
                id VARCHAR(255) PRIMARY KEY,
                staff_id INT NOT NULL,
                date DATE NOT NULL,
                status VARCHAR(50) NOT NULL,
                check_in_time DATETIME DEFAULT NULL,
                check_out_time DATETIME DEFAULT NULL,
                location VARCHAR(255) DEFAULT NULL,
                notes VARCHAR(500) DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY unique_staff_date (staff_id, date)
            )
        `);
        console.log('[LiveOps Migration] attendance_logs table ensured.');
    } catch (err) {
        console.error('[LiveOps Migration] Failed to create attendance_logs:', err.message);
    }

    try {
        await pool.query("UPDATE bookings SET live_status = NULL WHERE live_status = 'Live'");
    } catch (err) {
        // safe ignore if table doesn't exist yet
    }

    console.log('[LiveOps Migration] Schema check complete.');
}
ensureLiveOpsSchema();

// ─── Transfer Requests Schema Migration ───
async function ensureTransferRequestsTable() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS transfer_requests (
                id VARCHAR(36) PRIMARY KEY,
                item_type ENUM('Lead', 'Booking') NOT NULL,
                item_id VARCHAR(36) NOT NULL,
                from_staff_id INT DEFAULT NULL,
                to_staff_id INT NOT NULL,
                requested_by INT DEFAULT NULL,
                reason TEXT DEFAULT NULL,
                status ENUM('Pending', 'Approved', 'Rejected') NOT NULL DEFAULT 'Pending',
                actioned_by INT DEFAULT NULL,
                actioned_at TIMESTAMP NULL DEFAULT NULL,
                rejection_reason TEXT DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                FOREIGN KEY (from_staff_id) REFERENCES staff_members(id) ON DELETE CASCADE,
                FOREIGN KEY (to_staff_id) REFERENCES staff_members(id) ON DELETE CASCADE,
                FOREIGN KEY (requested_by) REFERENCES staff_members(id) ON DELETE CASCADE,
                FOREIGN KEY (actioned_by) REFERENCES staff_members(id) ON DELETE SET NULL,
                INDEX idx_tr_item (item_type, item_id),
                INDEX idx_tr_status (status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        await pool.query('ALTER TABLE transfer_requests MODIFY COLUMN from_staff_id INT DEFAULT NULL').catch(() => {});
        await pool.query('ALTER TABLE transfer_requests MODIFY COLUMN requested_by INT DEFAULT NULL').catch(() => {});
        console.log('[TransferRequests Migration] Table ensured.');
    } catch (err) {
        console.error('[TransferRequests Migration] Failed:', err.message);
    }
}
ensureTransferRequestsTable();

// ─── Ensure booking_transactions table and all its columns ───
async function ensureBookingTransactionsSchema() {
    try {
        // Create table if not exists (with BIGINT to prevent INT overflow from timestamp IDs)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS booking_transactions (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                booking_id VARCHAR(64),
                date DATE,
                amount DECIMAL(10,2),
                type VARCHAR(50),
                method VARCHAR(100),
                reference VARCHAR(255),
                notes TEXT,
                status VARCHAR(50) DEFAULT 'Pending',
                receipt_url VARCHAR(255),
                recorded_by VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        // Fix existing tables: upgrade id to BIGINT if it's still INT (prevents AUTO_INCREMENT overflow)
        try {
            await pool.query("ALTER TABLE booking_transactions MODIFY COLUMN id BIGINT AUTO_INCREMENT");
        } catch(e) { /* already BIGINT */ }
        // Add missing recorded_by and invoice_id columns if upgrading existing table
        try {
            const [recCols] = await pool.query("SHOW COLUMNS FROM booking_transactions LIKE 'recorded_by'");
            if (recCols.length === 0) {
                await pool.query("ALTER TABLE booking_transactions ADD COLUMN recorded_by VARCHAR(255) DEFAULT NULL");
            }
            const [invCols] = await pool.query("SHOW COLUMNS FROM booking_transactions LIKE 'invoice_id'");
            if (invCols.length === 0) {
                await pool.query("ALTER TABLE booking_transactions ADD COLUMN invoice_id VARCHAR(255) DEFAULT NULL");
            }
        } catch(e) { console.warn('[BookingTransactions Migration] Column check warning:', e.message); }
        console.log('[BookingTransactions Migration] Schema ensured.');
    } catch (err) {
        console.error('[BookingTransactions Migration] Failed:', err.message);
    }
}
ensureBookingTransactionsSchema();

// ─── Sync bookings.payment_status from actual Verified transactions ───
// Runs on startup to ensure DB consistency between bookings and booking_transactions
async function syncPaymentStatusFromTransactions() {
    try {
        const [bookings] = await pool.query('SELECT id, total_price, payment_status FROM bookings');
        const [allTxs] = await pool.query(
            "SELECT booking_id, amount, type, status FROM booking_transactions WHERE status = 'Verified'"
        );

        // Group verified txs by booking_id
        const txMap = {};
        allTxs.forEach(t => {
            if (!txMap[t.booking_id]) txMap[t.booking_id] = [];
            txMap[t.booking_id].push(t);
        });

        let updated = 0;
        for (const booking of bookings) {
            const txs = txMap[booking.id] || [];
            const netPaid = txs.reduce((sum, t) => {
                return sum + (t.type === 'Payment' ? Number(t.amount) : t.type === 'Refund' ? -Number(t.amount) : 0);
            }, 0);
            const totalPrice = Number(booking.total_price || 0);

            let newStatus = 'pending';
            if (totalPrice > 0 && netPaid >= totalPrice) newStatus = 'paid';
            else if (netPaid > 0) newStatus = 'deposit';
            else if (netPaid < 0) newStatus = 'refunded';

            if (newStatus !== booking.payment_status) {
                await pool.query('UPDATE bookings SET payment_status = ? WHERE id = ?', [newStatus, booking.id]);
                updated++;
            }
        }
        if (updated > 0) console.log('[Payment Sync] Corrected payment_status for ' + updated + ' booking(s).');
        else console.log('[Payment Sync] All booking payment statuses are in sync.');
    } catch (err) {
        console.error('[Payment Sync] Failed:', err.message);
    }
}
syncPaymentStatusFromTransactions();


// ─── Ensure all remaining whitelisted tables exist ───
// Prevents 500 errors on first run or after a reset. All safe to run repeatedly.
async function ensureMissingTables() {
    const tables = [
        // CMS Tables
        `CREATE TABLE IF NOT EXISTS cms_banners (
            id VARCHAR(255) PRIMARY KEY,
            title VARCHAR(255),
            subtitle TEXT,
            image_url TEXT,
            cta_text VARCHAR(255),
            cta_link VARCHAR(500),
            is_active BOOLEAN DEFAULT true,
            sort_order INT DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS cms_testimonials (
            id VARCHAR(255) PRIMARY KEY,
            customer_name VARCHAR(255),
            location VARCHAR(255),
            avatar_url TEXT,
            rating INT DEFAULT 5,
            content TEXT,
            package_name VARCHAR(255),
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS cms_gallery_images (
            id VARCHAR(255) PRIMARY KEY,
            url TEXT NOT NULL,
            caption VARCHAR(500),
            category VARCHAR(100),
            sort_order INT DEFAULT 0,
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS cms_posts (
            id VARCHAR(255) PRIMARY KEY,
            title VARCHAR(500),
            slug VARCHAR(500) UNIQUE,
            content LONGTEXT,
            excerpt TEXT,
            cover_image TEXT,
            author VARCHAR(255),
            status VARCHAR(50) DEFAULT 'Draft',
            tags TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`,
        // Master Data Tables
        `CREATE TABLE IF NOT EXISTS master_activities (
            id VARCHAR(255) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            category VARCHAR(100),
            description TEXT,
            base_price DECIMAL(10,2) DEFAULT 0,
            unit VARCHAR(100),
            tags TEXT,
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS master_transports (
            id VARCHAR(255) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            type VARCHAR(100),
            capacity INT DEFAULT 0,
            base_price DECIMAL(10,2) DEFAULT 0,
            unit VARCHAR(100),
            description TEXT,
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS master_plans (
            id VARCHAR(255) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            description TEXT,
            duration_days INT DEFAULT 1,
            destinations TEXT,
            inclusions TEXT,
            exclusions TEXT,
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS master_room_types (
            id VARCHAR(255) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            description TEXT,
            base_price DECIMAL(10,2) DEFAULT 0,
            max_occupancy INT DEFAULT 2,
            amenities TEXT,
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS master_meal_plans (
            id VARCHAR(255) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            code VARCHAR(50),
            description TEXT,
            price_per_person DECIMAL(10,2) DEFAULT 0,
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS master_lead_sources (
            id VARCHAR(255) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            description TEXT,
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS master_terms_templates (
            id VARCHAR(255) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            content LONGTEXT,
            category VARCHAR(100),
            is_default BOOLEAN DEFAULT false,
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        // Business Operations Tables
        `CREATE TABLE IF NOT EXISTS proposals (
            id VARCHAR(255) PRIMARY KEY,
            lead_id VARCHAR(255),
            customer_name VARCHAR(255),
            destination VARCHAR(255),
            title VARCHAR(500),
            content LONGTEXT,
            status VARCHAR(50) DEFAULT 'Draft',
            total_amount DECIMAL(10,2) DEFAULT 0,
            valid_until DATE,
            created_by VARCHAR(255),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS daily_targets (
            id VARCHAR(255) PRIMARY KEY,
            staff_id INT,
            date DATE NOT NULL,
            target_type VARCHAR(100),
            target_value DECIMAL(10,2) DEFAULT 0,
            achieved_value DECIMAL(10,2) DEFAULT 0,
            notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS time_sessions (
            id VARCHAR(255) PRIMARY KEY,
            staff_id INT,
            start_time DATETIME,
            end_time DATETIME,
            duration_minutes INT DEFAULT 0,
            activity_type VARCHAR(100),
            description TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS assignment_rules (
            id VARCHAR(255) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            priority INT DEFAULT 0,
            conditions LONGTEXT,
            assigned_to INT,
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS user_activities (
            id VARCHAR(255) PRIMARY KEY,
            staff_id INT,
            email VARCHAR(255),
            action VARCHAR(255),
            module VARCHAR(100),
            details TEXT,
            ip_address VARCHAR(100),
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS marketing_logs (
            id VARCHAR(255) PRIMARY KEY,
            date DATE NOT NULL,
            staff_id INT NOT NULL,
            momentum_score INT DEFAULT 0,
            rating VARCHAR(50) DEFAULT 'steady',
            emails_sent INT DEFAULT 0,
            social_dms INT DEFAULT 0,
            calls_made INT DEFAULT 0,
            follow_ups INT DEFAULT 0,
            proposals_sent INT DEFAULT 0,
            deals_closed INT DEFAULT 0,
            revenue_generated DECIMAL(15,2) DEFAULT 0.00,
            meta_spend DECIMAL(15,2) DEFAULT 0.00,
            meta_leads INT DEFAULT 0,
            ad_creative_notes TEXT,
            daily_summary TEXT,
            key_learnings TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY unique_staff_date (staff_id, date)
        )`,
        `CREATE TABLE IF NOT EXISTS marketing_targets (
            id VARCHAR(255) PRIMARY KEY,
            staff_id INT NOT NULL,
            date DATE NOT NULL,
            target_emails INT DEFAULT 0,
            target_dms INT DEFAULT 0,
            target_calls INT DEFAULT 0,
            target_spend DECIMAL(15,2) DEFAULT 0.00,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY unique_staff_target_date (staff_id, date)
        )`,
        `CREATE TABLE IF NOT EXISTS marketing_log_comments (
            id VARCHAR(255) PRIMARY KEY,
            log_id VARCHAR(255) NOT NULL,
            staff_id INT NOT NULL,
            comment_text TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS marketing_log_reactions (
            id VARCHAR(255) PRIMARY KEY,
            log_id VARCHAR(255) NOT NULL,
            staff_id INT NOT NULL,
            reaction_type VARCHAR(50) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY unique_log_staff_reaction (log_id, staff_id, reaction_type)
        )`,
        `CREATE TABLE IF NOT EXISTS marketing_log_leads (
            id VARCHAR(255) PRIMARY KEY,
            log_id VARCHAR(255) NOT NULL,
            lead_id VARCHAR(255) NOT NULL,
            UNIQUE KEY unique_log_lead (log_id, lead_id)
        )`,
        `CREATE TABLE IF NOT EXISTS marketing_log_bookings (
            id VARCHAR(255) PRIMARY KEY,
            log_id VARCHAR(255) NOT NULL,
            booking_id VARCHAR(255) NOT NULL,
            UNIQUE KEY unique_log_booking (log_id, booking_id)
        )`,
        `CREATE TABLE IF NOT EXISTS in_app_notifications (
            id VARCHAR(255) PRIMARY KEY,
            staff_id INT NOT NULL,
            sender_id INT NOT NULL,
            title VARCHAR(255) NOT NULL,
            message TEXT NOT NULL,
            type VARCHAR(50) DEFAULT 'info',
            is_read BOOLEAN DEFAULT false,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        // ─── Trending Destinations ───
        `CREATE TABLE IF NOT EXISTS trending_destinations (
            id VARCHAR(255) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            country VARCHAR(100) DEFAULT NULL,
            region VARCHAR(100) DEFAULT NULL,
            image_url TEXT NOT NULL,
            badge VARCHAR(100) DEFAULT NULL,
            badge_color VARCHAR(50) DEFAULT '#ef4444',
            stat_label VARCHAR(255) DEFAULT NULL,
            package_count INT DEFAULT 0,
            sort_order INT DEFAULT 0,
            is_active BOOLEAN DEFAULT true,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )`,
        // ─── Uploaded Files Backup (MySQL persistence) ───
        `CREATE TABLE IF NOT EXISTS uploaded_files (
            id VARCHAR(255) PRIMARY KEY,
            filename VARCHAR(255) UNIQUE NOT NULL,
            mime_type VARCHAR(100) NOT NULL,
            data LONGBLOB NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE TABLE IF NOT EXISTS training_videos (
            id INT AUTO_INCREMENT PRIMARY KEY,
            title VARCHAR(255) NOT NULL,
            description TEXT,
            youtube_url VARCHAR(500) NOT NULL,
            youtube_id VARCHAR(50) NOT NULL,
            category VARCHAR(100) DEFAULT 'General',
            target_audience ENUM('staff', 'partner', 'all') DEFAULT 'all',
            thumbnail_url VARCHAR(500),
            duration VARCHAR(20),
            pdf_attachment_url VARCHAR(500),
            display_order INT DEFAULT 0,
            is_featured BOOLEAN DEFAULT FALSE,
            is_published BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS training_video_views (
            id INT AUTO_INCREMENT PRIMARY KEY,
            video_id INT NOT NULL,
            user_identifier VARCHAR(255) NOT NULL,
            user_type ENUM('staff', 'partner') NOT NULL,
            completed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY unique_user_video (video_id, user_identifier, user_type)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    ];

    for (const sql of tables) {
        try {
            await pool.query(sql);
        } catch (err) {
            console.warn('[Tables Migration] Skipped:', err.message?.split('\n')[0]);
        }
    }
    console.log('[Tables Migration] All required tables ensured.');
    
    // Sync local uploads to DB on startup
    await syncLocalUploadsToDb();
    // Restore DB uploads to local disk on startup
    await syncDbUploadsToLocal();
}
ensureMissingTables();

// Register Video Training Module Routes
createTrainingRoutes(app, pool);

// Migrate/Alter cms_testimonials columns if they are using the old schema
async function migrateCMSTestimonials() {
    try {
        const [columns] = await pool.query("SHOW COLUMNS FROM cms_testimonials");
        const columnNames = columns.map(c => c.Field);
        
        if (columnNames.includes('name') && !columnNames.includes('customer_name')) {
            console.log('[Migration] Renaming cms_testimonials.name to customer_name...');
            await pool.query("ALTER TABLE cms_testimonials CHANGE COLUMN name customer_name VARCHAR(255)");
        }
        
        if (columnNames.includes('review') && !columnNames.includes('content')) {
            console.log('[Migration] Renaming cms_testimonials.review to content...');
            await pool.query("ALTER TABLE cms_testimonials CHANGE COLUMN review content TEXT");
        }
    } catch (err) {
        console.warn('[Migration] cms_testimonials column renaming skipped/failed:', err.message);
    }
}
migrateCMSTestimonials();


// ─── Ensure Membership Tables ───
async function ensureMembershipTables() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS membership_plans (
                id VARCHAR(255) PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                tier ENUM('Bronze','Silver','Gold') NOT NULL,
                price_per_month DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                price_per_quarter DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                price_per_half_year DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                price_per_year DECIMAL(10,2) NOT NULL DEFAULT 0,
                discount_type VARCHAR(50) DEFAULT 'Percentage',
                discount_percent INT DEFAULT 0,
                discount_flat DECIMAL(10,2) DEFAULT 0.00,
                hotel_discount INT DEFAULT 0,
                tour_discount INT DEFAULT 0,
                flight_discount INT DEFAULT 0,
                cab_discount INT DEFAULT 0,
                perks LONGTEXT,
                color VARCHAR(50) DEFAULT '#CD7F32',
                is_active BOOLEAN DEFAULT true,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS customer_memberships (
                id VARCHAR(255) PRIMARY KEY,
                customer_id VARCHAR(255) NOT NULL,
                customer_name VARCHAR(255),
                customer_email VARCHAR(255),
                plan_id VARCHAR(255) NOT NULL,
                plan_name VARCHAR(100),
                tier VARCHAR(50),
                status ENUM('Active','Suspended','Expired') DEFAULT 'Active',
                billing_cycle VARCHAR(50) DEFAULT 'Yearly',
                price_paid DECIMAL(10,2) DEFAULT 0.00,
                enrolled_on DATE NOT NULL,
                expires_on DATE NOT NULL,
                discount_type VARCHAR(50) DEFAULT 'Percentage',
                discount_percent INT DEFAULT 0,
                discount_flat DECIMAL(10,2) DEFAULT 0.00,
                hotel_discount INT DEFAULT 0,
                tour_discount INT DEFAULT 0,
                flight_discount INT DEFAULT 0,
                cab_discount INT DEFAULT 0,
                notes TEXT,
                enrolled_by VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);

        // Ensure new price columns exist on membership_plans (Defensive Migrations)
        const planAlterations = [
            "ALTER TABLE membership_plans ADD COLUMN price_per_month DECIMAL(10,2) NOT NULL DEFAULT 0.00",
            "ALTER TABLE membership_plans ADD COLUMN price_per_quarter DECIMAL(10,2) NOT NULL DEFAULT 0.00",
            "ALTER TABLE membership_plans ADD COLUMN price_per_half_year DECIMAL(10,2) NOT NULL DEFAULT 0.00",
            "ALTER TABLE membership_plans ADD COLUMN discount_type VARCHAR(50) DEFAULT 'Percentage'",
            "ALTER TABLE membership_plans ADD COLUMN discount_flat DECIMAL(10,2) DEFAULT 0.00",
            "ALTER TABLE membership_plans ADD COLUMN cab_discount INT DEFAULT 0"
        ];
        for (const sql of planAlterations) {
            try {
                await pool.query(sql);
            } catch (err) {
                if (!err.message?.includes('Duplicate column') && err.code !== 'ER_DUP_FIELDNAME') {
                    console.warn('[Membership Migration] Plan alter warning:', err.message?.split('\n')[0]);
                }
            }
        }

        // Ensure new columns exist on customer_memberships (Defensive Migrations)
        const membershipAlterations = [
            "ALTER TABLE customer_memberships ADD COLUMN billing_cycle VARCHAR(50) DEFAULT 'Yearly'",
            "ALTER TABLE customer_memberships ADD COLUMN price_paid DECIMAL(10,2) DEFAULT 0.00",
            "ALTER TABLE customer_memberships ADD COLUMN discount_type VARCHAR(50) DEFAULT 'Percentage'",
            "ALTER TABLE customer_memberships ADD COLUMN discount_flat DECIMAL(10,2) DEFAULT 0.00",
            "ALTER TABLE customer_memberships ADD COLUMN cab_discount INT DEFAULT 0"
        ];
        for (const sql of membershipAlterations) {
            try {
                await pool.query(sql);
            } catch (err) {
                if (!err.message?.includes('Duplicate column') && err.code !== 'ER_DUP_FIELDNAME') {
                    console.warn('[Membership Migration] Membership alter warning:', err.message?.split('\n')[0]);
                }
            }
        }

        // ── Critical: Expand status ENUM to include Pending and Cancelled ──
        // Customer-portal self-enrollment creates records with status='Pending'.
        // The original ENUM only had Active/Suspended/Expired which caused silent failures.
        try {
            await pool.query(`
                ALTER TABLE customer_memberships
                MODIFY COLUMN status ENUM('Active','Suspended','Expired','Pending','Cancelled') DEFAULT 'Active'
            `);
            console.log('[Membership Migration] Status ENUM expanded to include Pending/Cancelled.');
        } catch (err) {
            // Safe to ignore if values already exist or table is in use
            if (!err.message?.includes('Duplicate') && !err.message?.includes('already exists')) {
                console.warn('[Membership Migration] ENUM expand warning:', err.message?.split('\n')[0]);
            }
        }

        console.log('[Membership Migration] Tables and alterations ensured.');
    } catch (err) {
        console.error('[Membership Migration] Failed:', err.message);
    }
}
ensureMembershipTables();

// ─── Ensure Partner Portal Tables ───
async function ensurePartnerTables() {
    try {
        // Core partners table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS partners (
                id VARCHAR(255) PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                phone VARCHAR(50),
                company_name VARCHAR(255),
                location VARCHAR(255),
                status ENUM('Pending Approval', 'Active', 'Blocked') DEFAULT 'Pending Approval',
                commission_type ENUM('Percentage', 'Flat_Amount') DEFAULT 'Percentage',
                commission_value DECIMAL(10,2) DEFAULT 5.00,
                notes TEXT,
                bank_details LONGTEXT,
                joined_date DATE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);

        // Commission ledger
        await pool.query(`
            CREATE TABLE IF NOT EXISTS partner_commissions (
                id VARCHAR(255) PRIMARY KEY,
                partner_id VARCHAR(255) NOT NULL,
                booking_id VARCHAR(255) NOT NULL,
                booking_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
                commission_type ENUM('Percentage', 'Flat_Amount') DEFAULT 'Percentage',
                commission_rate DECIMAL(10,4) NOT NULL DEFAULT 0,
                commission_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
                status ENUM('Pending', 'Approved', 'Paid', 'Rejected') DEFAULT 'Pending',
                notes TEXT,
                paid_at DATETIME DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_partner_id (partner_id),
                INDEX idx_booking_id (booking_id),
                INDEX idx_status (status)
            )
        `);

        // Add partner_id column to leads table
        try {
            await pool.query("ALTER TABLE leads ADD COLUMN IF NOT EXISTS partner_id VARCHAR(255) DEFAULT NULL");
            console.log('[Partner Migration] partner_id added to leads.');
        } catch(e) { /* already exists */ }

        // Add partner_id column to bookings table
        try {
            await pool.query("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS partner_id VARCHAR(255) DEFAULT NULL");
            console.log('[Partner Migration] partner_id added to bookings.');
        } catch(e) { /* already exists */ }

        // Add sender column to lead_logs table
        try {
            await pool.query("ALTER TABLE lead_logs ADD COLUMN IF NOT EXISTS sender VARCHAR(255) DEFAULT 'System'");
            console.log('[Partner Migration] sender added to lead_logs.');
        } catch(e) { /* already exists */ }

        // Add cab_commission columns to partners table
        try {
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS cab_commission_type VARCHAR(50) DEFAULT 'Flat_Amount'");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS cab_commission_value DECIMAL(10,2) DEFAULT 300.00");
            console.log('[Partner Migration] cab_commission columns added to partners.');
        } catch(e) { /* already exists */ }

        // Add bus_commission columns to partners table
        try {
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS bus_commission_type VARCHAR(50) DEFAULT 'Flat_Amount'");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS bus_commission_value DECIMAL(10,2) DEFAULT 150.00");
            console.log('[Partner Migration] bus_commission columns added to partners.');
        } catch(e) { /* already exists */ }

        // Add train_commission columns to partners table
        try {
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS train_commission_type VARCHAR(50) DEFAULT 'Flat_Amount'");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS train_commission_value DECIMAL(10,2) DEFAULT 100.00");
            console.log('[Partner Migration] train_commission columns added to partners.');
        } catch(e) { /* already exists */ }

        // Add flight_commission columns to partners table
        try {
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS flight_commission_type VARCHAR(50) DEFAULT 'Flat_Amount'");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS flight_commission_value DECIMAL(10,2) DEFAULT 200.00");
            console.log('[Partner Migration] flight_commission columns added to partners.');
        } catch(e) { /* already exists */ }

        // ─── KYC columns ───
        try {
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_status ENUM('Pending','Submitted','Verified','Rejected') DEFAULT 'Pending'");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_pan_number VARCHAR(20) DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_pan_front_url VARCHAR(500) DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_pan_back_url VARCHAR(500) DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_aadhaar_number VARCHAR(16) DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_aadhaar_front_url VARCHAR(500) DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_aadhaar_back_url VARCHAR(500) DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_passport_url VARCHAR(500) DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_dl_url VARCHAR(500) DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_submitted_at DATETIME DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_verified_at DATETIME DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_verified_by VARCHAR(255) DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_rejection_reason TEXT DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS kyc_resubmission_count INT DEFAULT 0");
            console.log('[Partner Migration] KYC columns added to partners.');
        } catch(e) { /* already exists */ }

        // ─── Loyalty columns ───
        try {
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS loyalty_tier ENUM('Bronze','Silver','Gold','Platinum') DEFAULT 'Bronze'");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS loyalty_override TINYINT(1) DEFAULT 0");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS milestone_notes TEXT DEFAULT NULL");
            console.log('[Partner Migration] Loyalty columns added to partners.');
        } catch(e) { /* already exists */ }

        // ─── Terms Agreement columns ───
        try {
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS terms_agreed_at DATETIME DEFAULT NULL");
            await pool.query("ALTER TABLE partners ADD COLUMN IF NOT EXISTS terms_version VARCHAR(20) DEFAULT NULL");
            console.log('[Partner Migration] Terms agreement columns added to partners.');
        } catch(e) { /* already exists */ }

        console.log('[Partner Migration] Partner tables ensured.');
    } catch (err) {
        console.error('[Partner Migration] Failed:', err.message);
    }
}
ensurePartnerTables();

// ─── Ensure Coupons Table ───
async function ensureCouponsTable() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS coupons (
                id VARCHAR(255) PRIMARY KEY,
                code VARCHAR(100) UNIQUE NOT NULL,
                type VARCHAR(50) NOT NULL DEFAULT 'ToursOnly',
                discount_type VARCHAR(50) NOT NULL DEFAULT 'Percentage',
                discount_value DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                min_booking_amount DECIMAL(10,2) DEFAULT 0.00,
                valid_from DATE DEFAULT NULL,
                valid_to DATE DEFAULT NULL,
                status VARCHAR(50) DEFAULT 'Active',
                is_used TINYINT(1) DEFAULT 0,
                use_count INT DEFAULT 0,
                download_count INT DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);
        // Add download_count column if missing (migration for existing tables)
        try {
            await pool.query('ALTER TABLE coupons ADD COLUMN download_count INT DEFAULT 0');
            console.log('[Coupons Migration] Added download_count column.');
        } catch (e) { /* already exists */ }
        console.log('[Coupons Migration] Coupons table ensured.');
    } catch (err) {
        console.error('[Coupons Migration] Failed to ensure coupons table:', err.message);
    }
}
ensureCouponsTable();

// ─── Ensure Default Master Data (Meal Plans, Lead Sources) ───
async function ensureDefaultMasterData() {
    try {
        // Ensure image column on master_meal_plans
        try {
            await pool.query('ALTER TABLE master_meal_plans ADD COLUMN IF NOT EXISTS image VARCHAR(500) DEFAULT NULL');
        } catch (e) { /* ignore */ }

        const [mealCount] = await pool.query('SELECT COUNT(*) as count FROM master_meal_plans');
        if (mealCount[0].count === 0) {
            const defaultMealPlans = [
                ['MP-001', 'EP', 'European Plan', 'Room only, no meals included', 'Active'],
                ['MP-002', 'CP', 'Continental Plan', 'Breakfast included', 'Active'],
                ['MP-003', 'MAP', 'Modified American Plan', 'Breakfast and Dinner included', 'Active'],
                ['MP-004', 'AP', 'American Plan', 'All three meals included', 'Active'],
                ['MP-005', 'AI', 'All Inclusive', 'All meals, snacks, and beverages included', 'Active']
            ];
            for (const [id, code, name, description, status] of defaultMealPlans) {
                await pool.query(
                    'INSERT IGNORE INTO master_meal_plans (id, code, name, description, status) VALUES (?, ?, ?, ?, ?)',
                    [id, code, name, description, status]
                );
            }
            console.log('[Master Data Migration] Default meal plans seeded.');
        }

        const [leadCount] = await pool.query('SELECT COUNT(*) as count FROM master_lead_sources');
        if (leadCount[0].count === 0) {
            const defaultLeadSources = [
                ['LS-001', 'Walk-in', 'Direct', 'Active', 'Direct walk-in inquiry'],
                ['LS-002', 'Website', 'Organic', 'Active', 'Inquiry from website booking form'],
                ['LS-003', 'Referral', 'Referral', 'Active', 'Referred by existing client or partner'],
                ['LS-004', 'Facebook', 'Paid', 'Active', 'Facebook ads campaign lead'],
                ['LS-005', 'Google Ads', 'Paid', 'Active', 'Google Search / Display ads lead'],
                ['LS-006', 'Instagram', 'Organic', 'Active', 'Instagram DM or link in bio'],
                ['LS-007', 'WhatsApp', 'Direct', 'Active', 'Direct WhatsApp chat inquiry']
            ];
            for (const [id, name, category, status, description] of defaultLeadSources) {
                await pool.query(
                    'INSERT IGNORE INTO master_lead_sources (id, name, category, status, description) VALUES (?, ?, ?, ?, ?)',
                    [id, name, category, status, description]
                );
            }
            console.log('[Master Data Migration] Default lead sources seeded.');
        }
    } catch (err) {
        console.error('[Master Data Migration] Failed to ensure master data:', err.message);
    }
}
ensureDefaultMasterData();

// ─── Ensure Trending Destinations Table + cms_gallery_images migration ───
async function ensureTrendingDestinationsTable() {
    try {
        // 1. Create trending_destinations table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS trending_destinations (
                id VARCHAR(255) PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                country VARCHAR(255) DEFAULT NULL,
                region VARCHAR(255) DEFAULT NULL,
                image_url TEXT NOT NULL,
                badge VARCHAR(100) DEFAULT NULL,
                badge_color VARCHAR(50) DEFAULT '#ef4444',
                stat_label VARCHAR(255) DEFAULT NULL,
                package_count INT DEFAULT 0,
                sort_order INT DEFAULT 0,
                is_active BOOLEAN DEFAULT true,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);
        console.log('[TrendingDest] trending_destinations table ensured.');

        // 2. Seed initial destinations if table is empty
        const [existing] = await pool.query('SELECT COUNT(*) as cnt FROM trending_destinations');
        if (existing[0].cnt === 0) {
            const seeds = [
                { id: 'TD-001', name: 'Goa', country: 'India', region: 'West India', image_url: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=800&q=80', badge: 'Most Popular', badge_color: '#f59e0b', stat_label: '12,400+ travelers visited', package_count: 8, sort_order: 1 },
                { id: 'TD-002', name: 'Manali', country: 'India', region: 'Himachal Pradesh', image_url: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?w=800&q=80', badge: 'Trending', badge_color: '#8b5cf6', stat_label: '8,200+ travelers visited', package_count: 6, sort_order: 2 },
                { id: 'TD-003', name: 'Kerala', country: 'India', region: 'South India', image_url: 'https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?w=800&q=80', badge: 'Top Rated', badge_color: '#10b981', stat_label: '9,800+ travelers visited', package_count: 7, sort_order: 3 },
                { id: 'TD-004', name: 'Dubai', country: 'UAE', region: 'Middle East', image_url: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?w=800&q=80', badge: 'International', badge_color: '#3b82f6', stat_label: '6,500+ travelers visited', package_count: 5, sort_order: 4 },
                { id: 'TD-005', name: 'Bali', country: 'Indonesia', region: 'South-East Asia', image_url: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?w=800&q=80', badge: 'Hot', badge_color: '#ef4444', stat_label: '7,100+ travelers visited', package_count: 4, sort_order: 5 },
                { id: 'TD-006', name: 'Jaipur', country: 'India', region: 'Rajasthan', image_url: 'https://images.unsplash.com/photo-1477587458883-47145ed6979c?w=800&q=80', badge: 'Cultural', badge_color: '#ec4899', stat_label: '5,900+ travelers visited', package_count: 4, sort_order: 6 },
                { id: 'TD-007', name: 'Ladakh', country: 'India', region: 'Jammu & Kashmir', image_url: 'https://images.unsplash.com/photo-1598091383021-15ddea10925d?w=800&q=80', badge: 'Adventure', badge_color: '#06b6d4', stat_label: '3,400+ travelers visited', package_count: 3, sort_order: 7 },
                { id: 'TD-008', name: 'Maldives', country: 'Maldives', region: 'Indian Ocean', image_url: 'https://images.unsplash.com/photo-1573843981267-be1999ff37cd?w=800&q=80', badge: 'Luxury', badge_color: '#f59e0b', stat_label: '4,200+ travelers visited', package_count: 3, sort_order: 8 }
            ];
            for (const s of seeds) {
                try {
                    await pool.query(
                        'INSERT INTO trending_destinations (id, name, country, region, image_url, badge, badge_color, stat_label, package_count, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?)',
                        [s.id, s.name, s.country, s.region, s.image_url, s.badge, s.badge_color, s.stat_label, s.package_count, s.sort_order]
                    );
                } catch(e) { /* skip duplicate */ }
            }
            console.log('[TrendingDest] Seeded 8 initial trending destinations.');
        }

        // 2b. Create trending_destination_packages junction table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS trending_destination_packages (
                trending_destination_id VARCHAR(255) NOT NULL,
                package_id VARCHAR(64) NOT NULL,
                PRIMARY KEY (trending_destination_id, package_id),
                FOREIGN KEY (trending_destination_id) REFERENCES trending_destinations(id) ON DELETE CASCADE,
                FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE CASCADE
            )
        `);
        console.log('[TrendingDest] trending_destination_packages table ensured.');

        // 2c. Backfill: If junction table is completely empty, insert matches based on name/location matching
        const [existingLinks] = await pool.query('SELECT COUNT(*) as cnt FROM trending_destination_packages');
        if (existingLinks[0].cnt === 0) {
            console.log('[TrendingDest] Backfilling trending_destination_packages...');
            try {
                await pool.query(`
                    INSERT IGNORE INTO trending_destination_packages (trending_destination_id, package_id)
                    SELECT d.id AS trending_destination_id, p.id AS package_id
                    FROM trending_destinations d
                    JOIN packages p ON (
                        LOWER(p.location) LIKE CONCAT('%', LOWER(d.name), '%')
                        OR p.location IN (
                            SELECT ml.id FROM master_locations ml 
                            WHERE LOWER(ml.name) LIKE CONCAT('%', LOWER(d.name), '%')
                        )
                    )
                `);
                console.log('[TrendingDest] Backfill completed.');
            } catch (backfillErr) {
                console.error('[TrendingDest] Backfill error:', backfillErr.message);
            }
        }

        // 3. Migrate cms_gallery_images — add enhanced columns
        const galleryMigrations = [
            "ALTER TABLE cms_gallery_images ADD COLUMN IF NOT EXISTS title VARCHAR(255) DEFAULT NULL",
            "ALTER TABLE cms_gallery_images ADD COLUMN IF NOT EXISTS image_url TEXT DEFAULT NULL",
            "ALTER TABLE cms_gallery_images ADD COLUMN IF NOT EXISTS tag VARCHAR(100) DEFAULT NULL",
            "ALTER TABLE cms_gallery_images ADD COLUMN IF NOT EXISTS link_url VARCHAR(500) DEFAULT NULL",
            "ALTER TABLE cms_gallery_images ADD COLUMN IF NOT EXISTS featured BOOLEAN DEFAULT false"
        ];
        for (const sql of galleryMigrations) {
            try { await pool.query(sql); }
            catch (e) { /* column already exists — safe to ignore */ }
        }
        // Backfill: copy caption → title and url → image_url for existing rows
        try {
            await pool.query("UPDATE cms_gallery_images SET title = caption WHERE title IS NULL AND caption IS NOT NULL");
            await pool.query("UPDATE cms_gallery_images SET image_url = url WHERE image_url IS NULL AND url IS NOT NULL");
        } catch(e) { /* safe */ }
        console.log('[TrendingDest] cms_gallery_images enhanced columns ensured.');
    } catch (err) {
        console.error('[TrendingDest] Migration failed:', err.message);
    }
}
ensureTrendingDestinationsTable();

// ─── Database Index Migration ───
// Creates indexes on foreign key and frequently filtered/sorted columns in MySQL
async function addIndexSafe(table, column, indexName) {
    try {
        const [rows] = await pool.query(
            `SHOW INDEX FROM \`${table}\` WHERE Key_name = ?`,
            [indexName]
        );
        if (rows.length === 0) {
            await pool.query(
                `ALTER TABLE \`${table}\` ADD INDEX \`${indexName}\` (\`${column}\`)`
            );
            console.log(`[Index Migration] Created index ${indexName} on ${table}(${column})`);
        }
    } catch (err) {
        console.warn(`[Index Migration] Failed/Skipped for ${table}(${column}):`, err.message?.split('\n')[0]);
    }
}

async function ensureDatabaseIndexes() {
    console.log('[Index Migration] Checking database indexes...');
    
    // Core relations & filters indexes
    await addIndexSafe('bookings', 'assigned_to', 'idx_bookings_assigned_to');
    await addIndexSafe('bookings', 'package_id', 'idx_bookings_package_id');
    await addIndexSafe('bookings', 'partner_id', 'idx_bookings_partner_id');
    
    await addIndexSafe('booking_transactions', 'booking_id', 'idx_booking_transactions_booking_id');
    
    await addIndexSafe('supplier_bookings', 'booking_id', 'idx_supplier_bookings_booking_id');
    await addIndexSafe('supplier_bookings', 'vendor_id', 'idx_supplier_bookings_vendor_id');
    
    await addIndexSafe('leads', 'assigned_to', 'idx_leads_assigned_to');
    await addIndexSafe('leads', 'package_id', 'idx_leads_package_id');
    await addIndexSafe('leads', 'partner_id', 'idx_leads_partner_id');
    
    await addIndexSafe('lead_logs', 'lead_id', 'idx_lead_logs_lead_id');
    
    await addIndexSafe('follow_ups', 'lead_id', 'idx_follow_ups_lead_id');
    await addIndexSafe('follow_ups', 'assigned_to', 'idx_follow_ups_assigned_to');
    
    await addIndexSafe('tasks', 'assigned_to', 'idx_tasks_assigned_to');
    await addIndexSafe('tasks', 'related_lead_id', 'idx_tasks_related_lead_id');
    await addIndexSafe('tasks', 'related_booking_id', 'idx_tasks_related_booking_id');
    
    await addIndexSafe('proposals', 'lead_id', 'idx_proposals_lead_id');
    await addIndexSafe('daily_targets', 'staff_id', 'idx_daily_targets_staff_id');
    await addIndexSafe('time_sessions', 'staff_id', 'idx_time_sessions_staff_id');
    await addIndexSafe('user_activities', 'staff_id', 'idx_user_activities_staff_id');
    await addIndexSafe('attendance_logs', 'staff_id', 'idx_attendance_logs_staff_id');
    await addIndexSafe('customer_memberships', 'customer_id', 'idx_customer_memberships_customer_id');
    await addIndexSafe('customer_memberships', 'plan_id', 'idx_customer_memberships_plan_id');
    
    await addIndexSafe('partner_commissions', 'partner_id', 'idx_partner_commissions_partner_id');
    await addIndexSafe('partner_commissions', 'booking_id', 'idx_partner_commissions_booking_id');
    
    console.log('[Index Migration] Index checks completed.');
}
ensureDatabaseIndexes();

// ─── Ensure Invoice Custom Fields Table + field_labels column ───
async function ensureInvoiceCustomFields() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS invoice_custom_fields (
                id VARCHAR(255) PRIMARY KEY,
                invoice_id VARCHAR(255) NOT NULL,
                label VARCHAR(255) NOT NULL DEFAULT '',
                amount DECIMAL(10,2) DEFAULT 0.00,
                is_deduction TINYINT(1) DEFAULT 0,
                sort_order INT DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_icf_invoice_id (invoice_id)
            )
        `);
        // Add field_labels JSON column to invoices if it doesn't exist
        try {
            await pool.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS field_labels TEXT DEFAULT NULL");
        } catch(e) { /* already exists */ }
        // Add balance_due column to invoices if it doesn't exist
        try {
            await pool.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS balance_due DECIMAL(10,2) DEFAULT 0.00");
        } catch(e) { /* already exists */ }
        // Add is_gst column to invoices if it doesn't exist
        try {
            await pool.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS is_gst TINYINT(1) DEFAULT 1");
        } catch(e) { /* already exists */ }
        // Add client_gst column to invoices if it doesn't exist
        try {
            await pool.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS client_gst VARCHAR(50) DEFAULT NULL");
        } catch(e) { /* already exists */ }
        // Add gst_type column to invoices if it doesn't exist
        try {
            await pool.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS gst_type VARCHAR(20) DEFAULT 'CGST_SGST'");
        } catch(e) { /* already exists */ }
        // Add hsn_sac column to invoice_items if it doesn't exist
        try {
            await pool.query("ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS hsn_sac VARCHAR(50) DEFAULT '996601'");
            await pool.query("ALTER TABLE invoice_items ALTER COLUMN hsn_sac SET DEFAULT '996601'");
        } catch(e) { /* already exists */ }
        // Add paid_at, void_reason, voided_at columns safely on invoices
        const extraInvCols = [
            ['paid_at', 'DATETIME DEFAULT NULL'],
            ['void_reason', 'TEXT DEFAULT NULL'],
            ['voided_at', 'DATETIME DEFAULT NULL']
        ];
        for (const [colName, colDef] of extraInvCols) {
            try {
                const [existingCol] = await pool.query(`SHOW COLUMNS FROM invoices LIKE '${colName}'`);
                if (existingCol.length === 0) {
                    await pool.query(`ALTER TABLE invoices ADD COLUMN \`${colName}\` ${colDef}`);
                }
            } catch (colErr) {
                console.warn(`[Invoice Schema] Column ${colName} check note:`, colErr.message);
            }
        }
        console.log('[InvoiceCustomFields Migration] Table and columns ensured.');
    } catch (err) {
        console.error('[InvoiceCustomFields Migration] Failed:', err.message);
    }
}
const invoiceSchemaReadyPromise = ensureInvoiceCustomFields();

// Ensure tasks table has category column
// Ensure tasks table has category column
async function ensureTasksCategoryColumn() {
    try {
        await pool.query("ALTER TABLE tasks ADD COLUMN category VARCHAR(100) DEFAULT NULL");
        console.log('[Tasks Migration] Category column ensured.');
    } catch (err) {
        // Ignored if column already exists
        console.log('[Tasks Migration] Category column already exists or migration skipped.');
    }
}
ensureTasksCategoryColumn();

// ─── Playbooks & Checklists Mapping ───
// Fix #5: Added priority to every task. Fix #6: Added dueDaysOffset (relative to booking date for bookings, relative to today for leads)
const LEAD_STAGE_PLAYBOOKS = {
    'New': [
        { title: 'Send WhatsApp greeting message', description: 'Introduce Shrawello Travel Hub and acknowledge receipt of inquiry.', priority: 'High', dueDaysOffset: 0 },
        { title: 'Call customer to qualify requirements', description: 'Understand duration, pax count, budget, and destinations.', priority: 'High', dueDaysOffset: 0 },
        { title: 'Update lead source and assignment', description: 'Ensure source tracking and owner details are correct.', priority: 'Medium', dueDaysOffset: 1 }
    ],
    'Warm': [
        { title: 'Research destination & plan options', description: 'Review flight connections and hotel options for traveler details.', priority: 'Medium', dueDaysOffset: 1 },
        { title: 'Create initial itinerary draft', description: 'Design a draft itinerary matching the client requirements.', priority: 'High', dueDaysOffset: 2 },
        { title: 'Send initial pricing estimate', description: 'Provide a ballpark figure for client review.', priority: 'High', dueDaysOffset: 3 }
    ],
    'Hot': [
        { title: 'Customize itinerary based on feedback', description: 'Adjust activities, hotels, and timing.', priority: 'High', dueDaysOffset: 1 },
        { title: 'Verify supplier/hotel availability', description: 'Double check rooms and services for selected dates.', priority: 'Urgent', dueDaysOffset: 1 },
        { title: 'Prepare final official proposal', description: 'Build formal proposal with final pricing and inclusions.', priority: 'Urgent', dueDaysOffset: 2 }
    ],
    'Offer Sent': [
        { title: 'Follow up on proposal acceptance', description: 'Call or message the traveler to review the sent proposal.', priority: 'High', dueDaysOffset: 1 },
        { title: 'Offer flexible payment terms', description: 'Explain deposit options and balance payment timeline.', priority: 'Medium', dueDaysOffset: 2 },
        { title: 'Address customization requests', description: 'Modify details if they request last-minute tweaks.', priority: 'Medium', dueDaysOffset: 2 }
    ],
    'Converted': [
        { title: 'Verify payment receipt & confirmation', description: 'Confirm that deposit/advance payment is received in accounts.', priority: 'Urgent', dueDaysOffset: 0 },
        { title: 'Sync lead data to booking', description: 'Verify all travel documents and contact details.', priority: 'High', dueDaysOffset: 1 },
        { title: 'Send official confirmation voucher', description: 'Issue tour confirmation voucher to client.', priority: 'High', dueDaysOffset: 1 }
    ],
    'Cold': [
        { title: 'Send final re-engagement offer', description: 'Send a special coupon code or limited-time discount.', priority: 'Low', dueDaysOffset: 0 },
        { title: 'Document lost reasons', description: 'Log why the lead was lost or went cold.', priority: 'Low', dueDaysOffset: 1 }
    ]
};

// Fix #6: Booking tasks use dueDaysOffset relative to booking travel date (negative = before travel, positive = after creation)
const BOOKING_TYPE_PLAYBOOKS = {
    'Tour': [
        { title: 'Create WhatsApp group for group tours', description: 'Include travelers, tour leader, and support contacts.', priority: 'High', dueDaysOffset: -7 },
        { title: 'Issue tour vouchers and itinerary details', description: 'Provide PDF vouchers for all booked elements.', priority: 'High', dueDaysOffset: -5 },
        { title: 'Assign tour coordinator / guide', description: 'Confirm guide availability and share contact info.', priority: 'Urgent', dueDaysOffset: -3 },
        { title: 'Coordinate transport operator details', description: 'Confirm pickup times and driver information.', priority: 'High', dueDaysOffset: -2 },
        { title: 'Re-confirm hotel bookings', description: 'Ensure hotels are ready for check-in.', priority: 'Urgent', dueDaysOffset: -1 }
    ],
    'Hotel': [
        { title: 'Send booking details to hotel', description: 'Confirm room category and meal plan details.', priority: 'High', dueDaysOffset: -5 },
        { title: 'Obtain hotel voucher reference ID', description: 'Confirm room booking is registered in hotel PMS.', priority: 'High', dueDaysOffset: -3 },
        { title: 'Verify special requests (bedding/check-in)', description: 'Confirm king bed, twin beds, or early arrival if requested.', priority: 'Medium', dueDaysOffset: -1 }
    ],
    'Car': [
        { title: 'Assign driver and share contact details', description: 'Share contact information with traveler via WhatsApp.', priority: 'High', dueDaysOffset: -2 },
        { title: 'Inspect vehicle cleanliness & condition', description: 'Ensure the assigned vehicle is serviced and clean.', priority: 'Medium', dueDaysOffset: -1 },
        { title: 'Confirm pick-up time and location details', description: 'Send exact coordinates and time to driver.', priority: 'Urgent', dueDaysOffset: -1 }
    ],
    'Bus': [
        { title: 'Confirm seat numbers and boarding point', description: 'Provide boarding point map and timing to passenger.', priority: 'High', dueDaysOffset: -2 },
        { title: 'Share bus operator tracking link', description: 'Enable tracking for traveler on travel day.', priority: 'Medium', dueDaysOffset: -1 }
    ],
    'Train': [
        { title: 'Verify PNR status', description: 'Check seat numbers, coach numbers, and confirmation status.', priority: 'Urgent', dueDaysOffset: -3 },
        { title: 'Send ticket PDF to customer', description: 'Share confirmation via email/WhatsApp.', priority: 'High', dueDaysOffset: -2 }
    ],
    'Flight': [
        { title: 'Generate & send air tickets', description: 'Email e-ticket to traveler.', priority: 'Urgent', dueDaysOffset: -5 },
        { title: 'Perform web check-in', description: 'Select preferred seats and retrieve boarding passes 24 hours prior.', priority: 'High', dueDaysOffset: -1 },
        { title: 'Verify terminal & flight status', description: 'Check for delays or terminal updates 4 hours before departure.', priority: 'High', dueDaysOffset: 0 }
    ]
};

async function generateLeadPlaybook(leadId, status, assignedTo, userEmail) {
    const playbookKey = status;
    const tasksToInsert = LEAD_STAGE_PLAYBOOKS[playbookKey] || BOOKING_TYPE_PLAYBOOKS[playbookKey];
    if (!playbookKey || !tasksToInsert) return;
    try {
        let staffId = 'System';
        if (userEmail) {
            const [staffRows] = await pool.query('SELECT id FROM staff_members WHERE email = ?', [userEmail]);
            if (staffRows.length > 0) staffId = String(staffRows[0].id);
        }
        
        // Fix #1: Only delete playbook-sourced pending tasks — preserves manually added tasks
        await pool.query(
            "DELETE FROM tasks WHERE related_lead_id = ? AND category = 'checklist' AND source = 'playbook' AND status != 'Completed'",
            [leadId]
        );
        
        // Fix #6: Lead tasks use offset from today (creation/status-change date)
        const today = new Date();
        const defaultAssignee = assignedTo || staffId;
        
        for (const t of tasksToInsert) {
            const taskId = crypto.randomUUID();
            const dueDate = new Date(today);
            dueDate.setDate(dueDate.getDate() + (t.dueDaysOffset || 0));
            const dueDateStr = dueDate.toISOString().split('T')[0];
            await pool.query(
                `INSERT INTO tasks (id, title, description, assigned_to, assigned_by, status, priority, due_date, category, source, related_lead_id, created_at)
                 VALUES (?, ?, ?, ?, ?, 'Pending', ?, ?, 'checklist', 'playbook', ?, NOW())`,
                [taskId, t.title, t.description, defaultAssignee, staffId, t.priority || 'Medium', dueDateStr, leadId]
            );
        }
        console.log(`[Lead Playbook] Generated ${tasksToInsert.length} checklist tasks for lead ${leadId} (key: ${playbookKey})`);
    } catch (err) {
        console.error('[Lead Playbook Error] Failed to generate playbook:', err);
    }
}

async function generateBookingPlaybook(bookingId, type, assignedTo, userEmail) {
    const playbookKey = type;
    // Fix #3: Remove wrong LEAD_STAGE_PLAYBOOKS fallback — bookings only use booking templates
    const tasksToInsert = BOOKING_TYPE_PLAYBOOKS[playbookKey];
    if (!playbookKey || !tasksToInsert) {
        console.warn(`[Booking Playbook] No template found for booking type: "${playbookKey}". Skipping.`);
        return;
    }
    try {
        let staffId = 'System';
        if (userEmail) {
            const [staffRows] = await pool.query('SELECT id FROM staff_members WHERE email = ?', [userEmail]);
            if (staffRows.length > 0) staffId = String(staffRows[0].id);
        }
        
        // Fix #1: Only delete playbook-sourced pending tasks — preserves manually added tasks
        await pool.query(
            "DELETE FROM tasks WHERE related_booking_id = ? AND category = 'checklist' AND source = 'playbook' AND status != 'Completed'",
            [bookingId]
        );
        
        // Fix #6: Booking tasks use offset relative to booking travel date
        const defaultAssignee = assignedTo || staffId;
        let bookingTravelDate = null;
        try {
            const [[bRow]] = await pool.query('SELECT date FROM bookings WHERE id = ?', [bookingId]);
            if (bRow && bRow.date) bookingTravelDate = new Date(bRow.date);
        } catch (e) { /* fallback to today */ }
        const anchorDate = bookingTravelDate || new Date();
        
        for (const t of tasksToInsert) {
            const taskId = crypto.randomUUID();
            const dueDate = new Date(anchorDate);
            dueDate.setDate(dueDate.getDate() + (t.dueDaysOffset || 0));
            // Ensure due date is not in the past — clamp to today minimum
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            if (dueDate < today) dueDate.setTime(today.getTime());
            const dueDateStr = dueDate.toISOString().split('T')[0];
            await pool.query(
                `INSERT INTO tasks (id, title, description, assigned_to, assigned_by, status, priority, due_date, category, source, related_booking_id, created_at)
                 VALUES (?, ?, ?, ?, ?, 'Pending', ?, ?, 'checklist', 'playbook', ?, NOW())`,
                [taskId, t.title, t.description, defaultAssignee, staffId, t.priority || 'Medium', dueDateStr, bookingId]
            );
        }
        console.log(`[Booking Playbook] Generated ${tasksToInsert.length} checklist tasks for booking ${bookingId} (key: ${playbookKey})`);
    } catch (err) {
        console.error('[Booking Playbook Error] Failed to generate playbook:', err);
    }
}


// Allowed tables (whitelist to prevent SQL injection)
const ALLOWED_TABLES = new Set([
    'packages', 'bookings', 'booking_transactions', 'supplier_bookings',
    'leads', 'lead_logs', 'daily_inventory', 'inventory_slots',
    'vendors', 'accounts', 'account_transactions',
    'staff_members', 'customers', 'campaigns', 'expenses',
    'master_locations', 'master_hotels', 'tasks',
    'master_room_types', 'master_meal_plans', 'master_activities',
    'master_transports', 'master_plans', 'master_lead_sources',
    'master_terms_templates',
    'cms_banners', 'cms_testimonials', 'cms_gallery_images', 'cms_posts',
    'follow_ups', 'proposals', 'daily_targets', 'time_sessions',
    'assignment_rules', 'user_activities', 'audit_logs', 'settings',
    'invoices', 'invoice_items', 'invoice_custom_fields',
    'attendance_logs',  // Live Operations attendance tracking
    'membership_plans', 'customer_memberships',  // Membership Module
    'partners', 'partner_commissions',  // B2B Partner Portal
    'coupons',  // Coupon Manager
    'marketing_logs',
    'marketing_targets', 'marketing_log_comments', 'marketing_log_reactions',
    'marketing_log_leads', 'marketing_log_bookings', 'in_app_notifications',
    'booking_daily_deliverables',
    'vehicle_categories', 'vehicles', 'drivers', 'car_bookings', 'car_booking_payments', 'car_reviews',
    'training_videos', 'training_video_views',
    'trending_destinations', 'offer_banners', 'staff_leaves', 'attendance_sessions',
    'attendance_breaks', 'attendance_settings', 'support_canned_replies',
    'support_conversation_audit_logs', 'support_settings', 'booking_itineraries', 'booking_itinerary_markers',
    'report_history',
    'departments', 'designations', 'branches',
    'hotel_availability_requests'
]);

// ─── Auth Middleware ───
function authMiddleware(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
        const decoded = jwt.verify(header.split(' ')[1], JWT_SECRET);
        req.user = decoded;
        next();
    } catch {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
}

// ─── Validate Table Name ───
function validateTable(req, res, next) {
    const table = req.params.table;
    if (!ALLOWED_TABLES.has(table)) {
        return res.status(400).json({ error: `Invalid table: ${table}` });
    }
    next();
}

// ─── Validate Column Name (prevent SQL injection via select/order params) ───
const VALID_COL_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
function isValidColumn(name) {
    return VALID_COL_RE.test(name);
}

// ─── Write Guard: restrict writes to sensitive tables to admins only ───
const ADMIN_ONLY_TABLES = new Set(['users', 'staff_members', 'audit_logs', 'settings']);
function writeGuard(req, res, next) {
    const table = req.params.table;
    if (ADMIN_ONLY_TABLES.has(table) && req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required for this table' });
    }
    next();
}

// ─── Permissions & Scoping Helpers ───

// Map DB tables to their logical permission modules in AuthContext
const TABLE_TO_MODULE = {
    'packages': 'packages',
    'daily_inventory': 'inventory',
    'inventory_slots': 'inventory',
    'bookings': 'bookings',
    'booking_transactions': 'finance_verification',
    'supplier_bookings': 'operations',
    'booking_daily_deliverables': 'operations',
    'booking_itineraries': 'bookings',
    'booking_itinerary_markers': 'bookings',
    'leads': 'leads',
    'lead_logs': 'leads',
    'vendors': 'vendors',
    'accounts': 'accounts',
    'account_transactions': 'accounts',
    'staff_members': 'staff',
    'customers': 'customers',
    'campaigns': 'marketing_logs',
    'expenses': 'expenses',
    'master_locations': 'masters',
    'master_hotels': 'masters',
    'tasks': 'dashboard',
    'master_room_types': 'masters',
    'master_meal_plans': 'masters',
    'master_activities': 'masters',
    'master_transports': 'masters',
    'master_plans': 'masters',
    'master_lead_sources': 'masters',
    'master_terms_templates': 'masters',
    'cms_banners': 'offer_banners',
    'cms_testimonials': 'testimonials',
    'cms_gallery_images': 'cms',
    'cms_posts': 'cms',
    'follow_ups': 'leads',
    'proposals': 'proposals',
    'hotel_availability_requests': 'proposals',
    'daily_targets': 'dashboard',
    'time_sessions': 'dashboard',
    'assignment_rules': 'staff',
    'user_activities': 'audit',
    'audit_logs': 'audit',
    'settings': 'settings',
    'invoices': 'invoices',
    'invoice_items': 'invoices',
    'invoice_custom_fields': 'invoices',
    'attendance_logs': 'attendance',
    'attendance_sessions': 'attendance',
    'attendance_breaks': 'attendance',
    'attendance_settings': 'attendance',
    'staff_leaves': 'inbox',
    'membership_plans': 'memberships',
    'customer_memberships': 'memberships',
    'partners': 'partners',
    'partner_commissions': 'partners',
    'coupons': 'coupons',
    'marketing_logs': 'marketing_logs',
    'marketing_targets': 'marketing_logs',
    'marketing_log_comments': 'marketing_logs',
    'marketing_log_reactions': 'marketing_logs',
    'marketing_log_leads': 'marketing_logs',
    'marketing_log_bookings': 'marketing_logs',
    'in_app_notifications': 'dashboard',
    'vehicle_categories': 'car_rental',
    'vehicles': 'car_rental',
    'drivers': 'car_rental',
    'car_bookings': 'car_rental',
    'car_booking_payments': 'car_rental',
    'car_reviews': 'car_rental',
    'report_history': 'reports',
    'trending_destinations': 'trending',
    'offer_banners': 'offer_banners',
    'training_videos': 'training',
    'training_video_views': 'training',
    'support_canned_replies': 'support_inbox',
    'support_conversation_audit_logs': 'support_inbox',
    'support_settings': 'support_inbox',
    'departments': 'masters',
    'designations': 'masters',
    'branches': 'masters',
};

// Co-access mappings: Tables that may be modified by staff working within multiple operational contexts
const CO_ACCESS_MODULES = {
    'bookings': ['bookings', 'operations'],
    'booking_transactions': ['finance_verification', 'bookings', 'accounts'],
    'supplier_bookings': ['operations', 'bookings'],
    'tasks': ['dashboard', 'leads', 'bookings'],
    'staff_members': ['staff', 'staff_management', 'dashboard', 'bookings', 'leads', 'tasks', 'operations', 'attendance'],
    'booking_daily_deliverables': ['operations', 'bookings'],
    'booking_itineraries': ['bookings', 'itinerary', 'operations'],
    'booking_itinerary_markers': ['bookings', 'itinerary', 'operations'],
    'staff_leaves': ['inbox', 'attendance'],
    'attendance_breaks': ['attendance'],
    'attendance_settings': ['attendance', 'settings'],
    'attendance_sessions': ['attendance'],
    'support_canned_replies': ['support_inbox'],
    'support_conversation_audit_logs': ['support_inbox', 'audit'],
    'support_settings': ['support_inbox', 'settings'],
    'departments': ['masters', 'staff', 'staff_management', 'settings'],
    'designations': ['masters', 'staff', 'staff_management', 'settings'],
    'branches': ['masters', 'staff', 'staff_management', 'settings'],
};

// Fallback modules for legacy permission grants
const MODULE_FALLBACKS = {
    'accounts': 'finance',
    'expenses': 'finance',
    'finance_verification': 'invoices',
    'car_rental': 'operations',
    'packages': 'inventory',
    'attendance': 'operations',
    'coupons': 'marketing',
    'marketing_logs': 'marketing',
    'offer_banners': 'cms',
    'trending': 'cms',
    'kyc': 'partners',
    'support_inbox': 'memberships'
};

// ─── Permission Cache (60s TTL) ─────────────────────────────────────────────
// Eliminates ~34 redundant DB queries per page load. Each staff member's
// permissions are cached for 60 seconds after first lookup.
const _permissionsCache = new Map(); // lowercase email → { data, expiresAt }

function clearPermissionsCache(email) {
    if (email) {
        _permissionsCache.delete(String(email).toLowerCase());
    } else {
        _permissionsCache.clear();
    }
}

function parsePermissionsSafe(raw) {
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
}

async function getStaffPermissionsAndScope(userOrEmail) {
    if (!userOrEmail) return { permissions: {}, queryScope: 'Show Assigned Query Only', isAdmin: false, department: null, staffId: null };

    // Support both passing req.user (object) or email (string)
    const email = typeof userOrEmail === 'string' ? userOrEmail : userOrEmail.email;
    const staffId = typeof userOrEmail === 'object' ? userOrEmail.staffId : null;
    const userRole = typeof userOrEmail === 'object' ? userOrEmail.role : null;
    const normEmail = email ? String(email).trim().toLowerCase() : '';

    // Bypass DB for the mock admin bypass account — always full admin
    if (normEmail === 'admin@shravyatours.com') {
        return { permissions: {}, queryScope: 'Show All Queries', isAdmin: true, department: null, staffId: 1 };
    }

    // Check cache first
    const cacheKey = staffId ? `id:${staffId}` : (normEmail ? `email:${normEmail}` : null);
    if (cacheKey) {
        const cached = _permissionsCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.data;
        }
    }

    let rows = [];

    // 1. Primary lookup: By staffId from authenticated token if available
    if (staffId) {
        [rows] = await pool.query('SELECT id, email, permissions, query_scope, user_type, department FROM staff_members WHERE id = ?', [staffId]);
    }

    // 2. Secondary lookup: By exact normalized email
    if (rows.length === 0 && normEmail) {
        [rows] = await pool.query('SELECT id, email, permissions, query_scope, user_type, department FROM staff_members WHERE LOWER(email) = ?', [normEmail]);
    }

    // 3. Tertiary lookup: By alternate_emails column
    if (rows.length === 0 && normEmail) {
        try {
            [rows] = await pool.query(
                "SELECT id, email, permissions, query_scope, user_type, department FROM staff_members WHERE alternate_emails LIKE ? OR JSON_CONTAINS(COALESCE(alternate_emails, '[]'), ?)",
                [`%${normEmail}%`, JSON.stringify(normEmail)]
            );
        } catch (_) {}
    }

    // 4. Quaternary lookup: Fuzzy prefix & name matching (matches login fallback logic)
    if (rows.length === 0 && normEmail) {
        const prefix = normEmail.split('@')[0];
        if (prefix && prefix.length >= 3) {
            [rows] = await pool.query(
                'SELECT id, email, permissions, query_scope, user_type, department FROM staff_members WHERE email LIKE ? OR name LIKE ?',
                [`${prefix}%`, `%${prefix.replace(/[_.-]/g, ' ')}%`]
            );
        }
    }

    if (rows.length === 0) {
        const isUserAdminRole = userRole === 'admin' || userRole === 'Admin';
        const empty = {
            permissions: {},
            queryScope: isUserAdminRole ? 'Show All Queries' : 'Show Assigned Query Only',
            isAdmin: isUserAdminRole,
            department: null,
            staffId: staffId || null
        };
        if (cacheKey) {
            _permissionsCache.set(cacheKey, { data: empty, expiresAt: Date.now() + 60000 });
        }
        return empty;
    }

    const row = rows[0];
    const permissions = parsePermissionsSafe(row.permissions);
    const isAdmin = row.user_type === 'Admin' || userRole === 'admin' || userRole === 'Admin';
    const result = {
        permissions,
        queryScope: row.query_scope || 'Show Assigned Query Only',
        isAdmin,
        department: row.department || null,
        staffId: row.id,
        canonicalEmail: row.email
    };

    // Cache under both id and email
    if (row.id) _permissionsCache.set(`id:${row.id}`, { data: result, expiresAt: Date.now() + 60000 });
    if (row.email) _permissionsCache.set(`email:${String(row.email).toLowerCase()}`, { data: result, expiresAt: Date.now() + 60000 });
    if (normEmail && normEmail !== String(row.email).toLowerCase()) {
        _permissionsCache.set(`email:${normEmail}`, { data: result, expiresAt: Date.now() + 60000 });
    }

    return result;
}

async function permissionGuard(req, res, next) {
    const table = req.params.table;
    const method = req.method;
    const action = (method === 'GET') ? 'view' : 'manage';

    if (!req.user) {
        // For unauthenticated requests (via optionalAuthMiddleware), only allow
        // reading from explicitly public tables. Block all writes.
        const publicReadTables = new Set(['packages', 'cms_banners', 'cms_testimonials', 'cms_gallery_images', 'cms_posts', 'master_locations', 'master_hotels', 'master_activities', 'membership_plans']);
        if (method === 'GET' && publicReadTables.has(table)) {
            return next();
        }
        return res.status(401).json({ error: 'Authentication required' });
    }

    // 1. Admin gets unrestricted access
    if (req.user?.role === 'admin' || req.user?.role === 'Admin') {
        return next();
    }

    // Self-access bypass for staff_members table (allows any staff to view their own profile/record)
    if (table === 'staff_members') {
        const isSelf = (req.params.id && String(req.params.id) === String(req.user.staffId)) ||
                       (req.query.eq_email && req.query.eq_email.toLowerCase() === req.user.email?.toLowerCase()) ||
                       (req.query.eq_id && String(req.query.eq_id) === String(req.user.staffId));
        if (isSelf) {
            return next();
        }
    }

    const targetModules = CO_ACCESS_MODULES[table] || (TABLE_TO_MODULE[table] ? [TABLE_TO_MODULE[table]] : []);
    if (targetModules.length === 0) {
        // Table not in mapped list, allow it
        return next();
    }

    try {
        const { permissions, isAdmin, queryScope, department } = await getStaffPermissionsAndScope(req.user);
        if (isAdmin) {
            return next();
        }

        let allowed = targetModules.some(m => {
            const fallback = MODULE_FALLBACKS[m];
            return Boolean(permissions[m]?.[action]) || Boolean(fallback && permissions[fallback]?.[action]);
        });

        // Allow booking creation when user has the create_booking sub-feature OR is converting a lead with convert_to_booking
        if (!allowed && table === 'bookings' && method === 'POST') {
            const hasCreateBookingFeat = permissions.bookings?.features?.create_booking === true;
            const hasConvertLeadPerm = Boolean(req.body?.lead_id) && Boolean(permissions.leads?.manage) && permissions.leads?.features?.convert_to_booking !== false;
            if (hasCreateBookingFeat || hasConvertLeadPerm) {
                allowed = true;
            }
        }

        // Pre-tour checklist operational exception: allow operations/bookings staff to save checklist tasks
        if (!allowed && table === 'bookings' && action === 'manage') {
            const bodyKeys = Object.keys(req.body || {});
            const isChecklistUpdate = bodyKeys.length > 0 && bodyKeys.every(k => k === 'tour_checklist' || k === 'checklist');
            const hasAccess = Boolean(permissions.operations?.view || permissions.bookings?.view);
            if (isChecklistUpdate && hasAccess) {
                allowed = true;
            }
        }

        if (!allowed) {
            console.warn(`[Permission Denied] User ${req.user?.email} lacks '${action}' permission for table '${table}' (Checked modules: ${targetModules.join(', ')})`);
            return res.status(403).json({ error: `Unauthorized: You do not have permission to ${action} this module (${targetModules[0]}).` });
        }

        // Sub-feature check on DELETE operations
        if (method === 'DELETE') {
            if (table === 'leads' && permissions.leads?.features && permissions.leads.features.delete_lead === false) {
                return res.status(403).json({ error: 'Unauthorized: Deleting leads is not permitted for your account.' });
            }
            if (table === 'bookings' && permissions.bookings?.features && permissions.bookings.features.delete_booking === false) {
                return res.status(403).json({ error: 'Unauthorized: Deleting bookings is not permitted for your account.' });
            }
            if (table === 'expenses' && permissions.expenses?.features && permissions.expenses.features.delete_expense === false) {
                return res.status(403).json({ error: 'Unauthorized: Deleting expenses is not permitted for your account.' });
            }
            if (table === 'staff_members' && permissions.staff?.features && permissions.staff.features.delete_staff === false) {
                return res.status(403).json({ error: 'Unauthorized: Deleting staff accounts is not permitted for your account.' });
            }
        }

        // Ownership checks for non-admin on write/modify actions
        if (action === 'manage') {
            const myDataTables = ['leads', 'bookings', 'follow_ups', 'tasks'];
            if (myDataTables.includes(table)) {
                const userScopeStr = String(queryScope || '').toLowerCase();
                const primaryMod = targetModules[0];
                const modScopeStr = String(permissions[primaryMod]?.scope || '').toLowerCase();

                let isAllowedByScope = false;
                if (userScopeStr.includes('all') || userScopeStr === 'global' || modScopeStr === 'all' || modScopeStr === 'global') {
                    isAllowedByScope = true;
                }

                if (!isAllowedByScope && (method === 'PUT' || method === 'DELETE') && req.params.id) {
                    const [existing] = await pool.query(`SELECT assigned_to, assigned_staff_ids FROM \`${table}\` WHERE id = ?`, [req.params.id]);
                    if (existing.length > 0) {
                        const owner = String(existing[0].assigned_to || '');
                        const staffId = String(req.user.staffId || '');
                        let isAssigned = (owner && owner === staffId);
                        if (!isAssigned && existing[0].assigned_staff_ids) {
                            try {
                                const arr = typeof existing[0].assigned_staff_ids === 'string' ? JSON.parse(existing[0].assigned_staff_ids) : existing[0].assigned_staff_ids;
                                if (Array.isArray(arr) && arr.some(id => String(id) === staffId)) {
                                    isAssigned = true;
                                }
                            } catch (_) {}
                        }

                        // Check department scope
                        if (!isAssigned && (userScopeStr.includes('department') || modScopeStr === 'department') && department && owner) {
                            const [deptRows] = await pool.query('SELECT department FROM staff_members WHERE id = ?', [owner]);
                            if (deptRows.length > 0 && deptRows[0].department === department) {
                                isAssigned = true;
                            }
                        }

                        if (!isAssigned && owner) {
                            return res.status(403).json({ error: `Unauthorized: You cannot modify records outside your ownership scope.` });
                        }
                    }
                }
            }
        }

        next();
    } catch (err) {
        console.error('Permission guard check failed:', err.message);
        res.status(500).json({ error: 'Permission guard check failed' });
    }
}

// ─── Resolve Current Staff Information (Identity & Accountability) ───
async function getStaffInfo(req) {
    if (!req?.user) return { id: null, name: 'System', email: 'system', role: 'system' };
    let staffId = req.user.staffId || null;
    let staffName = req.user.name || null;
    let email = req.user.email || null;
    let role = req.user.role || 'Staff';

    if (email && (!staffId || !staffName)) {
        try {
            const [rows] = await pool.query('SELECT id, name, user_type FROM staff_members WHERE LOWER(email) = LOWER(?)', [email]);
            if (rows.length > 0) {
                if (!staffId) staffId = rows[0].id;
                if (!staffName) staffName = rows[0].name;
                if (!role || role === 'staff') role = rows[0].user_type;
            }
        } catch (_) {}
    }

    if (staffId && !staffName) {
        try {
            const [rows] = await pool.query('SELECT name, user_type FROM staff_members WHERE id = ?', [staffId]);
            if (rows.length > 0) {
                staffName = rows[0].name;
                if (!role || role === 'staff') role = rows[0].user_type;
            }
        } catch (_) {}
    }

    return {
        id: staffId ? Number(staffId) : null,
        name: staffName || email || 'Staff',
        email: email,
        role: role
    };
}

// ─── Server-Side Audit Logger (Structured with Staff ID & Entity Attribution) ───
async function auditLog(action, table, details, performedBy, extra = {}) {
    try {
        const staffId = extra.staffId !== undefined ? extra.staffId : null;
        const staffName = extra.staffName || null;
        const entityType = extra.entityType || (table === 'leads' ? 'lead' : table === 'bookings' ? 'booking' : null);
        const entityId = extra.entityId ? String(extra.entityId) : null;
        const severity = extra.severity || 'Info';
        const changes = extra.changes ? (typeof extra.changes === 'object' ? JSON.stringify(extra.changes) : String(extra.changes)) : null;

        await pool.query(
            'INSERT INTO `audit_logs` (action, module, details, severity, performed_by, staff_id, staff_name, entity_type, entity_id, changes, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                action,
                table,
                details,
                severity,
                performedBy || staffName || 'System',
                staffId,
                staffName,
                entityType,
                entityId,
                changes,
                new Date().toISOString()
            ]
        );

        // Broadcast to real-time SSE stream
        eventBus.emitActivity({
            action,
            module: table,
            details,
            severity,
            performed_by: performedBy || staffName || 'System',
            entity_type: entityType,
            entity_id: entityId,
            timestamp: new Date().toISOString()
        });
    } catch (e) {
        console.error('Audit log write failed:', e.message);
    }
}

// ─── Returning Customer Helpers (Rank 3 + Rank 1) ───

/**
 * Normalises any phone number to its last 10 digits for consistent matching.
 * Strips country codes (+91, 91), spaces, dashes, brackets.
 * Examples: '+91-9876543210' → '9876543210', '09876543210' → '9876543210'
 */
function normalisePhone(phone) {
    if (!phone) return null;
    const digits = String(phone).replace(/\D/g, ''); // strip everything non-numeric
    if (!digits) return null;
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

function sqlStripPhone(col) {
    return `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(${col}, ''), ' ', ''), '-', ''), '+', ''), '(', ''), ')', ''), '.', '')`;
}

function sqlNormalisePhone10(col) {
    return `RIGHT(${sqlStripPhone(col)}, 10)`;
}

/**
 * Searches the customers table for a record whose phone / alt_phone / whatsapp
 * matches the normalised input. Returns the first match or null.
 * Uses RIGHT(REPLACE(...), 10) so the comparison is format-agnostic in SQL too.
 */
async function findMatchingCustomer(normPhone) {
    if (!normPhone || normPhone.length < 6) return null;
    try {
        const [rows] = await pool.query(`
            SELECT id, name, type, bookings_count
            FROM customers
            WHERE
                ${sqlNormalisePhone10('phone')} = ?
                OR ${sqlNormalisePhone10('alt_phone')} = ?
                OR ${sqlNormalisePhone10('whatsapp')} = ?
            LIMIT 1
        `, [normPhone, normPhone, normPhone]);
        return rows.length > 0 ? rows[0] : null;
    } catch (err) {
        // Non-fatal: if query fails, proceed without linking
        console.warn('[ReturnCustomer] findMatchingCustomer error:', err.message);
        return null;
    }
}

// ─── Production Health & Observability Check ───
app.get('/api/health', async (req, res) => {
    const startTime = Date.now();
    let dbStatus = 'disconnected';
    let dbLatencyMs = null;
    
    try {
        const [rows] = await Promise.race([
            pool.query('SELECT 1 AS ping'),
            new Promise((_, reject) => setTimeout(() => reject(new Error('DB health query timeout')), 3000))
        ]);
        if (rows && rows[0]?.ping === 1) {
            dbStatus = 'connected';
            dbLatencyMs = Date.now() - startTime;
        }
    } catch (err) {
        dbStatus = `error: ${err.message}`;
    }

    const mem = process.memoryUsage();
    const memoryMb = {
        rss: Math.round(mem.rss / 1024 / 1024),
        heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
        heapTotal: Math.round(mem.heapTotal / 1024 / 1024)
    };

    const isHealthy = dbStatus === 'connected';
    const statusCode = isHealthy ? 200 : 503;

    res.status(statusCode).json({
        status: isHealthy ? 'healthy' : 'degraded',
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
        database: {
            status: dbStatus,
            latencyMs: dbLatencyMs
        },
        memoryMb
    });
});

app.get('/api/db-test', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT 1 + 1 AS solution');
        res.json({ status: 'success', data: rows });
    } catch (error) {
        console.error('Database connection failed:', error);
        res.status(500).json({ status: 'error', message: 'Database connection failed' });
    }
});

// ─── Real-Time Server-Sent Events (SSE) Stream ───
app.get('/api/stream/events', (req, res) => {
    const token = req.query.token || req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) {
        return res.status(401).json({ error: 'Token required for real-time event stream' });
    }

    let user;
    try {
        user = jwt.verify(token, JWT_SECRET);
    } catch (err) {
        return res.status(403).json({ error: 'Invalid or expired stream token' });
    }

    // Set standard SSE response headers
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no' // Important for reverse proxies (Nginx / Hostinger)
    });

    res.write(`data: ${JSON.stringify({ type: 'stream:connected', user: user.email || user.id, timestamp: new Date().toISOString() })}\n\n`);

    // Keep-alive heartbeat every 25 seconds to prevent proxy disconnect
    const heartbeat = setInterval(() => {
        res.write(': keep-alive\n\n');
    }, 25000);

    const handleNotification = (data) => {
        if (data.targetRole && data.targetRole !== user.role && user.role !== 'admin') return;
        if (data.targetUserId && data.targetUserId !== user.id) return;
        res.write(`data: ${JSON.stringify({ type: 'notification', data })}\n\n`);
    };

    const handleChat = (data) => {
        res.write(`data: ${JSON.stringify({ type: 'chat', data })}\n\n`);
    };

    const handleActivity = (data) => {
        res.write(`data: ${JSON.stringify({ type: 'activity', data })}\n\n`);
    };

    const handleWhatsApp = (data) => {
        res.write(`data: ${JSON.stringify({ type: 'whatsapp', data })}\n\n`);
    };

    eventBus.on('app-notification', handleNotification);
    eventBus.on('app-chat', handleChat);
    eventBus.on('app-activity', handleActivity);
    eventBus.on('app-whatsapp', handleWhatsApp);

    req.on('close', () => {
        clearInterval(heartbeat);
        eventBus.off('app-notification', handleNotification);
        eventBus.off('app-chat', handleChat);
        eventBus.off('app-activity', handleActivity);
        eventBus.off('app-whatsapp', handleWhatsApp);
    });
});

// ─── GET /api/audit-trail ───
// Returns structured audit history for a specific lead or booking
app.get('/api/audit-trail', authMiddleware, async (req, res) => {
    try {
        const { entity_type, entity_id } = req.query;
        if (!entity_type || !entity_id) {
            return res.status(400).json({ error: 'entity_type and entity_id are required' });
        }

        const [rows] = await pool.query(
            `SELECT id, action, module, details, severity, performed_by, staff_id, staff_name, entity_type, entity_id, changes, timestamp
             FROM audit_logs 
             WHERE (entity_type = ? AND entity_id = ?)
                OR (module = ? AND details LIKE ?)
             ORDER BY id DESC LIMIT 200`,
            [
                entity_type,
                entity_id,
                entity_type === 'lead' ? 'Leads' : entity_type === 'invoice' ? 'invoices' : 'Bookings',
                `%${entity_id}%`
            ]
        );

        res.json({ data: rows });
    } catch (err) {
        console.error('GET /api/audit-trail error:', err);
        res.status(500).json({ error: 'Failed to fetch audit trail' });
    }
});

// ─── Public Lead Capture API Endpoint (handled at line 4959 with package_id & partner_id support) ───

// Serving and uploads handled at the end of the file

// ═══════════════════════════════════════════
// AUTH ROUTES (Handled via createAuthRoutes in ./routes/auth.js)
// ═══════════════════════════════════════════

// ═══════════════════════════════════════════
// CUSTOMER PORTAL AUTH & PORTAL ROUTES
// ═══════════════════════════════════════════

// Ensure customer_users table exists and perform migrations
(async () => {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS customer_users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                phone VARCHAR(50) DEFAULT NULL,
                whatsapp VARCHAR(50) DEFAULT NULL,
                address TEXT DEFAULT NULL,
                dob VARCHAR(50) DEFAULT NULL,
                password_hash VARCHAR(255) NOT NULL,
                is_active BOOLEAN DEFAULT true,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);
        console.log('[Customer Auth] customer_users table ensured.');

        // Alterations for customer portal features
        try {
            await pool.query("ALTER TABLE customer_users ADD COLUMN travel_preferences LONGTEXT DEFAULT NULL");
        } catch (e) { /* ignore duplicate column */ }
        try {
            await pool.query("ALTER TABLE customer_users ADD COLUMN referral_code VARCHAR(100) UNIQUE DEFAULT NULL");
        } catch (e) { /* ignore duplicate column */ }
        try {
            await pool.query("ALTER TABLE customer_users ADD COLUMN loyalty_points INT DEFAULT 0");
        } catch (e) { /* ignore duplicate column */ }
        try {
            await pool.query("ALTER TABLE customer_users ADD COLUMN referred_by_customer_id INT DEFAULT NULL");
        } catch (e) { /* ignore duplicate column */ }

        // Seed referral code for existing users if any
        await pool.query("UPDATE customer_users SET referral_code = CONCAT('REF-', UPPER(SUBSTRING(MD5(RAND()), 1, 6))) WHERE referral_code IS NULL");

        // Ensure other customer portal tables exist
        const tables = [
            `CREATE TABLE IF NOT EXISTS customer_wishlists (
                customer_id INT,
                package_id VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (customer_id, package_id)
            )`,
            `CREATE TABLE IF NOT EXISTS customer_enquiries (
                id VARCHAR(255) PRIMARY KEY,
                customer_id INT,
                name VARCHAR(255),
                email VARCHAR(255),
                phone VARCHAR(50),
                destination VARCHAR(255),
                travel_date DATE,
                pax INT,
                budget VARCHAR(100),
                message TEXT,
                status VARCHAR(50) DEFAULT 'Pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`,
            `CREATE TABLE IF NOT EXISTS customer_co_travelers (
                id INT AUTO_INCREMENT PRIMARY KEY,
                customer_id INT,
                name VARCHAR(255) NOT NULL,
                relation VARCHAR(100),
                phone VARCHAR(50),
                passport_no VARCHAR(100),
                dob DATE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`,
            `CREATE TABLE IF NOT EXISTS customer_documents (
                id VARCHAR(255) PRIMARY KEY,
                customer_id INT,
                doc_type VARCHAR(100),
                filename VARCHAR(255),
                file_url TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`,
            `CREATE TABLE IF NOT EXISTS customer_loyalty_points (
                id INT AUTO_INCREMENT PRIMARY KEY,
                customer_id INT,
                points INT,
                transaction_type VARCHAR(50),
                description TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`,
            `CREATE TABLE IF NOT EXISTS customer_referrals (
                id INT AUTO_INCREMENT PRIMARY KEY,
                customer_id INT,
                referral_code VARCHAR(100),
                referred_email VARCHAR(255),
                status VARCHAR(50) DEFAULT 'Pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`,
            `CREATE TABLE IF NOT EXISTS customer_chat_messages (
                id INT AUTO_INCREMENT PRIMARY KEY,
                customer_id INT,
                booking_id VARCHAR(64) DEFAULT NULL,
                sender_type VARCHAR(50),
                message TEXT,
                is_read BOOLEAN DEFAULT false,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`,
            `CREATE TABLE IF NOT EXISTS customer_chat_conversations (
                customer_id INT PRIMARY KEY,
                status VARCHAR(50) DEFAULT 'Open',
                priority VARCHAR(50) DEFAULT 'Medium',
                assigned_staff_id VARCHAR(255) DEFAULT NULL,
                last_message TEXT DEFAULT NULL,
                last_message_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                unread_count INT DEFAULT 0,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )`,
            `CREATE TABLE IF NOT EXISTS customer_notifications (
                id INT AUTO_INCREMENT PRIMARY KEY,
                customer_id INT,
                type VARCHAR(50),
                title VARCHAR(255),
                message TEXT,
                is_read BOOLEAN DEFAULT false,
                link VARCHAR(255) DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`,
            `CREATE TABLE IF NOT EXISTS customer_reviews (
                id INT AUTO_INCREMENT PRIMARY KEY,
                customer_id INT,
                booking_id VARCHAR(64),
                rating INT,
                review_text TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`,
            `CREATE TABLE IF NOT EXISTS customer_cancellation_requests (
                id VARCHAR(255) PRIMARY KEY,
                customer_id INT,
                booking_id VARCHAR(64),
                reason TEXT,
                status VARCHAR(50) DEFAULT 'Pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`,
            `CREATE TABLE IF NOT EXISTS customer_reschedule_requests (
                id VARCHAR(255) PRIMARY KEY,
                customer_id INT,
                booking_id VARCHAR(64),
                requested_date DATE,
                reason TEXT,
                status VARCHAR(50) DEFAULT 'Pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`
        ];

        for (const sql of tables) {
            await pool.query(sql);
        }

        // Defensive migrations for co-travelers and customer requests
        const extraPortalAlterations = [
            "ALTER TABLE customer_co_travelers ADD COLUMN passport_expiry DATE DEFAULT NULL",
            "ALTER TABLE customer_co_travelers ADD COLUMN nationality VARCHAR(100) DEFAULT NULL",
            "ALTER TABLE customer_co_travelers ADD COLUMN gender VARCHAR(30) DEFAULT NULL",
            "ALTER TABLE customer_co_travelers ADD COLUMN meal_preference VARCHAR(100) DEFAULT NULL",
            "ALTER TABLE customer_co_travelers ADD COLUMN emergency_contact VARCHAR(100) DEFAULT NULL",
            "ALTER TABLE customer_cancellation_requests ADD COLUMN admin_note TEXT DEFAULT NULL",
            "ALTER TABLE customer_cancellation_requests ADD COLUMN resolved_by VARCHAR(255) DEFAULT NULL",
            "ALTER TABLE customer_cancellation_requests ADD COLUMN resolved_at TIMESTAMP NULL DEFAULT NULL",
            "ALTER TABLE customer_reschedule_requests ADD COLUMN admin_note TEXT DEFAULT NULL",
            "ALTER TABLE customer_reschedule_requests ADD COLUMN resolved_by VARCHAR(255) DEFAULT NULL",
            "ALTER TABLE customer_reschedule_requests ADD COLUMN resolved_at TIMESTAMP NULL DEFAULT NULL"
        ];
        for (const sql of extraPortalAlterations) {
            try { await pool.query(sql); } catch (e) { /* ignore duplicate column */ }
        }

        // Defensive migrations for chat tables
        try {
            await pool.query("ALTER TABLE customer_chat_messages ADD COLUMN is_read BOOLEAN DEFAULT false");
        } catch (e) { /* ignore duplicate column */ }

        try {
            await pool.query("ALTER TABLE customer_chat_messages ADD COLUMN is_internal BOOLEAN DEFAULT false");
        } catch (e) { /* ignore duplicate column */ }

        try {
            await pool.query("ALTER TABLE customer_chat_conversations ADD COLUMN priority VARCHAR(50) DEFAULT 'Medium'");
        } catch (e) { /* ignore duplicate column */ }

        try {
            await pool.query("ALTER TABLE customer_chat_conversations ADD COLUMN assigned_staff_id VARCHAR(255) DEFAULT NULL");
        } catch (e) { /* ignore duplicate column */ }

        try {
            await pool.query("ALTER TABLE customer_chat_conversations ADD COLUMN booking_id VARCHAR(64) DEFAULT NULL");
        } catch (e) { /* ignore duplicate column */ }

        try {
            await pool.query("ALTER TABLE customer_chat_conversations ADD COLUMN tags VARCHAR(500) DEFAULT NULL");
        } catch (e) { /* ignore duplicate column */ }

        try {
            await pool.query("ALTER TABLE customer_chat_conversations ADD COLUMN sentiment VARCHAR(50) DEFAULT 'Neutral'");
        } catch (e) { /* ignore duplicate column */ }

        try {
            await pool.query("ALTER TABLE customer_chat_conversations ADD COLUMN is_customer_typing BOOLEAN DEFAULT false");
        } catch (e) { /* ignore duplicate column */ }

        try {
            await pool.query("ALTER TABLE customer_chat_conversations ADD COLUMN last_customer_typing_at TIMESTAMP NULL DEFAULT NULL");
        } catch (e) { /* ignore duplicate column */ }

        try {
            await pool.query("ALTER TABLE customer_chat_conversations ADD COLUMN is_agent_typing BOOLEAN DEFAULT false");
        } catch (e) { /* ignore duplicate column */ }

        try {
            await pool.query("ALTER TABLE customer_chat_conversations ADD COLUMN last_agent_typing_at TIMESTAMP NULL DEFAULT NULL");
        } catch (e) { /* ignore duplicate column */ }

        // Extra tables for Support Inbox
        await pool.query(`
            CREATE TABLE IF NOT EXISTS support_canned_replies (
                id INT AUTO_INCREMENT PRIMARY KEY,
                title VARCHAR(255) NOT NULL,
                category VARCHAR(100) NOT NULL,
                text TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS support_conversation_audit_logs (
                id INT AUTO_INCREMENT PRIMARY KEY,
                conversation_id INT NOT NULL,
                action VARCHAR(100) NOT NULL,
                performed_by VARCHAR(255) NOT NULL,
                performed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                details TEXT
            )
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS support_settings (
                setting_key VARCHAR(100) PRIMARY KEY,
                setting_value TEXT
            )
        `);

        // Seed default canned replies if table is empty
        const [cannedCount] = await pool.query("SELECT COUNT(*) as count FROM support_canned_replies");
        if (cannedCount[0].count === 0) {
            await pool.query(`
                INSERT INTO support_canned_replies (title, category, text) VALUES
                ('Welcome Greeting', 'Greetings', 'Hello! Welcome to Shrawello Travel Hub Support. How can I assist you with your travel plans today?'),
                ('Response Acknowledgment', 'Greetings', 'Thank you for reaching out to us. I am looking into your request right now and will get back to you shortly.'),
                ('Share Package Details', 'Bookings & Packages', 'I would be happy to share our premium itineraries for that destination! You can also view all available packages in the Holidays section.'),
                ('Confirm Customization', 'Bookings & Packages', 'We can absolutely customize this itinerary for you. Could you please share your preferred travel dates and budget?'),
                ('Payment Reminder', 'Payments & Refunds', 'This is a friendly reminder that the balance payment for your upcoming trip is due. You can upload the payment receipt directly in your portal under My Bookings.'),
                ('Refund Policy', 'Payments & Refunds', 'As per our policy, cancellations made 15 days before departure are eligible for a 50% refund. Please submit a cancellation request in your dashboard to initiate the process.'),
                ('Query Resolved', 'Closing', 'I am glad I could assist you! I am marking this query as resolved. Feel free to reach out if you need anything else. Have a wonderful day!')
            `);
        }

        // Seed default OOO settings if empty
        const [settingsCount] = await pool.query("SELECT COUNT(*) as count FROM support_settings");
        if (settingsCount[0].count === 0) {
            await pool.query(`
                INSERT INTO support_settings (setting_key, setting_value) VALUES
                ('ooo_enabled', 'true'),
                ('ooo_start', '18:00'),
                ('ooo_end', '09:00'),
                ('ooo_message', 'Thank you for contacting Shrawello Travel Hub. Our offices are currently closed (9 AM - 6 PM Business Hours). We will get back to you first thing in the morning!')
            `);
        }

        console.log('[Customer Portal] Tables and schemas ensured.');
    } catch (err) {
        console.error('[Customer Portal] Failed to ensure database tables:', err.message);
    }
})();

// Customer Register
app.post('/api/customer/auth/register', async (req, res) => {
    const { name, email, password, phone, whatsapp, referralCode, referral_code } = req.body || {};
    if (!name || !email || !password) {
        return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    try {
        const trimmedEmail = email.trim().toLowerCase();
        const [existing] = await pool.query('SELECT id FROM customer_users WHERE email = ?', [trimmedEmail]);
        if (existing.length > 0) {
            return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
        }
        const hash = await bcrypt.hash(password, 10);
        const refCode = 'REF-' + crypto.randomBytes(3).toString('hex').toUpperCase();
        const incomingRefCode = (referralCode || referral_code || '').trim().toUpperCase();

        let referrerId = null;
        if (incomingRefCode) {
            const [refRows] = await pool.query(
                'SELECT id, email FROM customer_users WHERE UPPER(referral_code) = ? LIMIT 1',
                [incomingRefCode]
            );
            if (refRows.length > 0 && refRows[0].email?.toLowerCase() !== trimmedEmail) {
                referrerId = refRows[0].id;
            }
        }
        
        const [insertRes] = await pool.query(
            'INSERT INTO customer_users (name, email, phone, whatsapp, password_hash, referral_code, referred_by_customer_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [name.trim(), trimmedEmail, phone || null, whatsapp || phone || null, hash, refCode, referrerId]
        );

        // Auto-link to existing CRM customer if email or phone uniquely matches
        try {
            const [crmEmailMatch] = await pool.query(
                'SELECT id FROM customers WHERE LOWER(TRIM(email)) = ? LIMIT 1',
                [trimmedEmail]
            );
            let autoCrmId = crmEmailMatch[0]?.id || null;
            if (!autoCrmId && phone) {
                const normPh = normalisePhone(phone);
                if (normPh && normPh.length >= 10) {
                    const matchedByPhone = await findMatchingCustomer(normPh);
                    autoCrmId = matchedByPhone?.id || null;
                }
            }
            if (autoCrmId) {
                await pool.query('UPDATE customer_users SET crm_customer_id = ? WHERE id = ?', [autoCrmId, insertRes.insertId]);
            }
        } catch (_) {}

        if (referrerId) {
            const [existingInv] = await pool.query(
                'SELECT id FROM customer_referrals WHERE customer_id = ? AND LOWER(referred_email) = ? LIMIT 1',
                [referrerId, trimmedEmail]
            );
            if (existingInv.length > 0) {
                await pool.query("UPDATE customer_referrals SET status = 'Registered' WHERE id = ?", [existingInv[0].id]);
            } else {
                await pool.query(
                    "INSERT INTO customer_referrals (customer_id, referral_code, referred_email, status) VALUES (?, ?, ?, 'Registered')",
                    [referrerId, incomingRefCode, trimmedEmail]
                );
            }
        }

        console.log(`[Customer Auth] New customer registered: ${trimmedEmail}${referrerId ? ` (referred by #${referrerId})` : ''}`);
        return res.json({ message: 'Account created successfully!', customerId: insertRes.insertId });
    } catch (err) {
        console.error('[Customer Auth] Register error:', err.message);
        return res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
});

// Customer Login
app.post('/api/customer/auth/login', async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
    }
    try {
        const trimmedEmail = email.trim().toLowerCase();
        const [rows] = await pool.query('SELECT * FROM customer_users WHERE email = ?', [trimmedEmail]);
        if (rows.length === 0) {
            return res.status(401).json({ error: 'No account found with this email. Please register first.' });
        }
        const user = rows[0];
        if (!user.is_active) {
            return res.status(403).json({ error: 'Your account has been deactivated. Please contact support.' });
        }
        const valid = await bcrypt.compare(password, user.password_hash);
        if (!valid) {
            return res.status(401).json({ error: 'Incorrect password. Please try again.' });
        }
        const token = jwt.sign(
            { id: user.id, email: user.email, name: user.name, phone: user.phone || '', role: 'customer' },
            JWT_SECRET,
            { expiresIn: '30d' }
        );
        await pool.query('UPDATE customer_users SET last_login_at = NOW() WHERE id = ?', [user.id]).catch(() => {});
        console.log(`[Customer Auth] Customer login: ${trimmedEmail}`);
        return res.json({
            token,
            customer: {
                id: user.id, name: user.name, email: user.email,
                phone: user.phone, whatsapp: user.whatsapp, address: user.address,
                dob: user.dob, referral_code: user.referral_code, loyalty_points: user.loyalty_points || 0,
                travel_preferences: user.travel_preferences, created_at: user.created_at,
            }
        });
    } catch (err) {
        console.error('[Customer Auth] Login error:', err.message);
        return res.status(500).json({ error: 'Login failed. Please try again.' });
    }
});

// Customer auth middleware (hydrates name/phone from DB if missing from older JWTs)
async function customerAuthMiddleware(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
        const decoded = jwt.verify(header.split(' ')[1], JWT_SECRET);
        if (decoded.role !== 'customer') {
            return res.status(403).json({ error: 'Access denied. Customer token required.' });
        }
        if (!decoded.name && decoded.id) {
            try {
                const [uRows] = await pool.query('SELECT name, phone FROM customer_users WHERE id = ? LIMIT 1', [decoded.id]);
                if (uRows.length > 0) {
                    decoded.name = uRows[0].name;
                    decoded.phone = uRows[0].phone || '';
                }
            } catch { /* non-fatal */ }
        }
        req.customer = decoded;
        next();
    } catch {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
}

// Get customer profile
app.get('/api/customer/me', customerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            'SELECT id, name, email, phone, whatsapp, address, dob, travel_preferences, referral_code, loyalty_points, created_at FROM customer_users WHERE id = ?',
            [req.customer.id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Customer not found' });
        return res.json(rows[0]);
    } catch (err) {
        console.error('[Customer Auth] /me error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch profile' });
    }
});

// Helper: safely verify booking ownership via email OR CRM customer linked to that email
const BOOKING_OWNERSHIP_SQL = `(LOWER(b.customer_email) = LOWER(?) OR b.customer_id IN (SELECT id FROM customers WHERE LOWER(email) = LOWER(?)))`;

// Helper: award loyalty points (10 pts per Rs 1,000 verified payment) & 500 referral bonus on first verified payment
async function awardLoyaltyAndReferralPointsForBooking(bookingId, newlyVerifiedRupees) {
    try {
        const amount = Number(newlyVerifiedRupees || 0);
        if (!bookingId || amount <= 0) return;

        const [[booking]] = await pool.query(
            'SELECT id, title, customer_email, customer_id FROM bookings WHERE id = ?',
            [bookingId]
        );
        if (!booking) return;

        let targetEmail = booking.customer_email || '';
        if (!targetEmail && booking.customer_id) {
            const [[crmCust]] = await pool.query('SELECT email FROM customers WHERE id = ? LIMIT 1', [booking.customer_id]);
            targetEmail = crmCust?.email || '';
        }
        if (!targetEmail) return;

        const [[custUser]] = await pool.query(
            'SELECT id, name, email, referred_by_customer_id FROM customer_users WHERE LOWER(email) = LOWER(?) LIMIT 1',
            [targetEmail]
        );
        if (!custUser) return;

        const pointsEarned = Math.floor(amount / 1000) * 10;
        if (pointsEarned > 0) {
            await pool.query('UPDATE customer_users SET loyalty_points = COALESCE(loyalty_points, 0) + ? WHERE id = ?', [pointsEarned, custUser.id]);
            await pool.query(
                `INSERT INTO customer_loyalty_points (customer_id, points, transaction_type, description) VALUES (?, ?, 'Earned', ?)`,
                [custUser.id, pointsEarned, `Earned ${pointsEarned} pts from ₹${amount.toLocaleString('en-IN')} payment on ${booking.title || 'Booking #' + booking.id}`]
            );
        }

        // Check first-booking referral bonus (500 pts each)
        const [refRows] = await pool.query(
            `SELECT id, customer_id FROM customer_referrals WHERE LOWER(referred_email) = LOWER(?) AND status != 'Rewarded' LIMIT 1`,
            [custUser.email]
        );
        const referrerId = refRows[0]?.customer_id || custUser.referred_by_customer_id;
        if (referrerId && referrerId !== custUser.id) {
            const [alreadyRewarded] = await pool.query(
                `SELECT id FROM customer_loyalty_points WHERE customer_id = ? AND transaction_type = 'Referral Bonus' LIMIT 1`,
                [custUser.id]
            );
            if (alreadyRewarded.length === 0) {
                const BONUS = 500;
                await pool.query('UPDATE customer_users SET loyalty_points = COALESCE(loyalty_points, 0) + ? WHERE id = ?', [BONUS, referrerId]);
                await pool.query('UPDATE customer_users SET loyalty_points = COALESCE(loyalty_points, 0) + ? WHERE id = ?', [BONUS, custUser.id]);
                await pool.query(
                    `INSERT INTO customer_loyalty_points (customer_id, points, transaction_type, description) VALUES (?, ?, 'Referral Bonus', ?)`,
                    [referrerId, BONUS, `500 bonus points: ${custUser.name || custUser.email} completed their first trip payment!`]
                );
                await pool.query(
                    `INSERT INTO customer_loyalty_points (customer_id, points, transaction_type, description) VALUES (?, ?, 'Referral Bonus', ?)`,
                    [custUser.id, BONUS, `Welcome referral bonus: 500 points unlocked on your first booking!`]
                );
                if (refRows[0]) {
                    await pool.query(`UPDATE customer_referrals SET status = 'Rewarded' WHERE id = ?`, [refRows[0].id]);
                } else {
                    await pool.query(`INSERT INTO customer_referrals (customer_id, referral_code, referred_email, status) VALUES (?, 'DIRECT', ?, 'Rewarded')`, [referrerId, custUser.email]);
                }
                await pool.query(
                    `INSERT INTO customer_notifications (customer_id, type, title, message, link, is_read) VALUES (?, 'loyalty_bonus', ?, ?, '/my-account?tab=membership', 0)`,
                    [referrerId, '🎁 +500 Referral Bonus Points!', `Your friend ${custUser.name || custUser.email} just booked their first trip! You earned 500 loyalty points.`]
                ).catch(() => {});
            }
        }
    } catch (err) {
        console.warn('[Loyalty Award] Non-fatal error:', err.message);
    }
}

// Get customer bookings (matches bookings by email or linked CRM customer email)
app.get('/api/customer/bookings', customerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT b.id, b.package_id,
                   COALESCE(NULLIF(b.title, ''), p.title) AS package_name,
                   COALESCE(NULLIF(p.location, ''), b.title) AS destination,
                   b.booking_date AS travel_date, b.end_date,
                   b.total_price, b.original_price, b.applied_coupon_code, b.coupon_discount_amount,
                   b.loyalty_points_redeemed, b.loyalty_discount_amount,
                   b.payment_status, b.status, b.pax_count, b.pax_adult, b.pax_child, b.pax_infant,
                   b.duration_days, b.whatsapp_group_url, b.created_at,
                   p.image AS image, p.days AS package_days
            FROM bookings b
            LEFT JOIN packages p ON p.id = b.package_id
            WHERE ${BOOKING_OWNERSHIP_SQL}
            ORDER BY b.created_at DESC
            LIMIT 50
        `, [req.customer.email, req.customer.email]);
        return res.json(rows);
    } catch (err) {
        console.warn('[Customer Auth] Bookings query warning:', err.message);
        return res.json([]);
    }
});

// Get specific booking details
app.get('/api/customer/bookings/:id', customerAuthMiddleware, async (req, res) => {
    try {
        const [bookingRows] = await pool.query(`
            SELECT b.*,
                   COALESCE(NULLIF(b.title, ''), p.title) AS package_name,
                   COALESCE(NULLIF(p.location, ''), b.title) AS destination,
                   b.booking_date AS travel_date,
                   p.image AS image,
                   COALESCE(p.overview, p.description) AS overview,
                   p.included AS package_included,
                   p.not_included AS package_not_included,
                   p.addons AS package_addons
            FROM bookings b
            LEFT JOIN packages p ON p.id = b.package_id
            WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}
        `, [req.params.id, req.customer.email, req.customer.email]);
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });
        const booking = bookingRows[0];

        // Join vendors to get supplier name and map driver and status fields
        const [suppliers] = await pool.query(`
            SELECT sb.id, sb.service_type, COALESCE(v.name, 'Supplier') AS supplier_name,
                   sb.payment_due_date AS start_date, NULL AS end_date, sb.notes,
                   sb.driver_name, sb.driver_phone, sb.vehicle_number, sb.booking_status
            FROM supplier_bookings sb
            LEFT JOIN vendors v ON sb.vendor_id = v.id
            WHERE sb.booking_id = ?
        `, [booking.id]);

        // Fetch any customer requests for this booking
        const [cancellations] = await pool.query(
            `SELECT id, reason, status, admin_note, created_at, resolved_at FROM customer_cancellation_requests WHERE booking_id = ? AND customer_id = ? ORDER BY created_at DESC`,
            [booking.id, req.customer.id]
        );
        const [reschedules] = await pool.query(
            `SELECT id, requested_date, reason, status, admin_note, created_at, resolved_at FROM customer_reschedule_requests WHERE booking_id = ? AND customer_id = ? ORDER BY created_at DESC`,
            [booking.id, req.customer.id]
        );

        return res.json({
            booking,
            suppliers,
            requests: { cancellations, reschedules }
        });
    } catch (err) {
        console.error('[Customer Booking Detail] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch booking details.' });
    }
});

// Get transactions for a booking
app.get('/api/customer/bookings/:id/transactions', customerAuthMiddleware, async (req, res) => {
    try {
        const [bookingRows] = await pool.query(
            `SELECT 1 FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.id, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });

        const [txs] = await pool.query(
            'SELECT * FROM booking_transactions WHERE booking_id = ? ORDER BY date DESC, created_at DESC',
            [req.params.id]
        );
        return res.json(txs);
    } catch (err) {
        console.error('[Customer Booking Transactions] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch payment history.' });
    }
});

// ── CUSTOMER PORTAL DYNAMIC MAPS & ITINERARY ENDPOINT ──
app.get('/api/customer/bookings/:id/itinerary', customerAuthMiddleware, async (req, res) => {
    try {
        const [bookingRows] = await pool.query(
            `SELECT b.id, b.package_id FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.id, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });

        const [itineraries] = await pool.query(
            'SELECT * FROM booking_itineraries WHERE booking_id = ? ORDER BY day_number ASC',
            [req.params.id]
        );

        for (const item of itineraries) {
            const [markers] = await pool.query(
                'SELECT * FROM booking_itinerary_markers WHERE itinerary_id = ?',
                [item.id]
            );
            item.markers = markers;
            if (item.route_polyline) {
                try {
                    item.route_polyline = JSON.parse(item.route_polyline);
                } catch {
                    // keep as raw string
                }
            }
        }

        // Fall back to linked package's itinerary when custom booking_itineraries rows aren't created yet
        if (itineraries.length === 0 && bookingRows[0].package_id) {
            const [pkgRows] = await pool.query(
                'SELECT itinerary, builder_data, days FROM packages WHERE id = ? LIMIT 1',
                [bookingRows[0].package_id]
            );
            if (pkgRows.length > 0) {
                const pkg = pkgRows[0];
                let rawItin = [];
                try { rawItin = typeof pkg.itinerary === 'string' ? JSON.parse(pkg.itinerary || '[]') : (pkg.itinerary || []); } catch {}
                if (Array.isArray(rawItin) && rawItin.length > 0) {
                    return res.json(rawItin.map((d, idx) => ({
                        id: `pkg-day-${d.day || idx + 1}`,
                        day_number: d.day || idx + 1,
                        title: d.title || `Day ${d.day || idx + 1}`,
                        description: d.desc || d.description || '',
                        markers: [],
                        route_polyline: null,
                        from_package: true
                    })));
                }
                let builder = null;
                try { builder = typeof pkg.builder_data === 'string' ? JSON.parse(pkg.builder_data || 'null') : pkg.builder_data; } catch {}
                if (builder?.days && Array.isArray(builder.days) && builder.days.length > 0) {
                    return res.json(builder.days.map((d, idx) => ({
                        id: `pkg-bday-${d.day || idx + 1}`,
                        day_number: d.day || idx + 1,
                        title: d.title || `Day ${d.day || idx + 1}`,
                        description: d.description || (Array.isArray(d.activities) ? d.activities.map(a => typeof a === 'string' ? a : (a.name || a.title || '')).filter(Boolean).join('\n') : ''),
                        markers: [],
                        route_polyline: null,
                        from_package: true
                    })));
                }
            }
        }

        return res.json(itineraries);
    } catch (err) {
        console.error('[Customer Itinerary Maps] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch itinerary map data.' });
    }
});

// Helper function to verify token from header or query param
function verifyCustomerAuth(req) {
    let token = req.query.token;
    if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
        token = req.headers.authorization.split(' ')[1];
    }
    if (!token) return null;
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (decoded.role === 'customer') return decoded;
    } catch (err) {
        return null;
    }
    return null;
}

// ── CUSTOMER PORTAL PRINTABLE invoice pdf GENERATION ──
function escapeHtmlSafe(val) {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

app.get('/api/customer/bookings/:id/invoice/print', async (req, res) => {
    const cust = verifyCustomerAuth(req);
    if (!cust) return res.status(401).send('<h1>Unauthorized</h1>');

    try {
        const [bookingRows] = await pool.query(
            `SELECT * FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.id, cust.email, cust.email]
        );
        if (bookingRows.length === 0) return res.status(404).send('<h1>Booking not found.</h1>');
        const booking = bookingRows[0];

        const [invoiceRows] = await pool.query(
            "SELECT * FROM invoices WHERE booking_id = ? AND status != 'Void' ORDER BY (invoice_no IS NOT NULL) DESC, created_at DESC LIMIT 1",
            [booking.id]
        );

        // Load company settings from settings table for accurate billed-by details
        let coSettings = {};
        try {
            const [sRows] = await pool.query("SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'company.%'");
            sRows.forEach(r => {
                const k = r.setting_key.replace('company.', '');
                try { coSettings[k] = JSON.parse(r.setting_value); } catch { coSettings[k] = r.setting_value; }
            });
        } catch (_) {}

        let invoice = invoiceRows[0];
        let items = [];
        let customFields = [];
        if (invoice) {
            const [itemRows] = await pool.query(
                'SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC',
                [invoice.id]
            );
            items = itemRows;
            try {
                const [cfRows] = await pool.query(
                    'SELECT * FROM invoice_custom_fields WHERE invoice_id = ? ORDER BY sort_order ASC, id ASC',
                    [invoice.id]
                );
                customFields = cfRows;
            } catch (_) {}
        } else {
            // Accurate 5% GST-inclusive fallback if formal invoice hasn't been generated yet
            const grossTotal = Number(booking.total_price || 0);
            const taxableBase = Number((grossTotal / 1.05).toFixed(2));
            const taxTotal = Number((grossTotal - taxableBase).toFixed(2));
            invoice = {
                id: `INV-${booking.booking_number || booking.id.slice(0, 6).toUpperCase()}`,
                invoice_no: null,
                document_type: 'Proforma',
                is_gst: 1,
                gst_type: 'CGST_SGST',
                place_of_supply: 'Maharashtra',
                place_of_supply_code: '27',
                reverse_charge: 'No',
                issue_date: booking.created_at || new Date(),
                due_date: new Date(Date.now() + 7 * 86400000),
                client_name: booking.customer_name,
                email: booking.customer_email,
                phone: booking.customer_phone,
                address: booking.residential_address || 'Customer Residence',
                subtotal: taxableBase,
                discount: Number(booking.coupon_discount_amount || 0),
                tax_total: taxTotal,
                total_amount: grossTotal,
                amount_paid: 0,
                advance_received: 0,
                balance_due: grossTotal,
                status: 'Proforma',
                payment_status: booking.payment_status === 'paid' ? 'Paid' : booking.payment_status === 'deposit' ? 'Partially Paid' : 'Unpaid'
            };
            items = [
                {
                    description: `Tour Package: ${booking.package_name || booking.title}`,
                    hsn_sac: '998555',
                    quantity: 1,
                    total_days_km: booking.duration_days ? `${booking.duration_days} Days` : '1',
                    unit_price: taxableBase,
                    tax_rate: 5,
                    tax_amount: taxTotal,
                    total: grossTotal
                }
            ];
        }

        const docTitle = invoice.document_type === 'CreditNote' ? 'CREDIT NOTE' : invoice.document_type === 'Proforma' ? 'PROFORMA INVOICE' : invoice.document_type === 'Quotation' ? 'QUOTATION' : (Number(invoice.is_gst) === 0 ? 'RETAIL INVOICE' : 'TAX INVOICE');
        const displayNo = invoice.invoice_no || `#${String(invoice.id).slice(0, 12).toUpperCase()}`;
        const isGst = Number(invoice.is_gst ?? 1) === 1;
        const isIgst = invoice.gst_type === 'IGST';
        const taxTotalNum = Number(invoice.tax_total || 0);
        const totalNum = Number(invoice.total_amount || 0);
        const paidNum = Number(invoice.amount_paid || 0) + Number(invoice.advance_received || 0);
        const balanceNum = Math.max(0, Number(invoice.balance_due !== undefined && invoice.balance_due !== null ? invoice.balance_due : (totalNum - paidNum)));

        return res.send(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>${escapeHtmlSafe(docTitle)} - ${escapeHtmlSafe(displayNo)}</title>
                <style>
                    body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #1e293b; margin: 32px; background: #fff; }
                    .invoice-box { max-width: 840px; margin: auto; border: 1px solid #e2e8f0; padding: 32px; border-radius: 14px; }
                    .header-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; border-bottom: 2px solid #f26222; padding-bottom: 14px; }
                    .header-logo { font-size: 22px; font-weight: 900; color: #091C3B; }
                    .header-sub { font-size: 11px; color: #64748b; margin-top: 2px; }
                    .header-title { font-size: 20px; text-align: right; color: #F26222; text-transform: uppercase; font-weight: 900; }
                    .details-table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
                    .details-table td { width: 50%; vertical-align: top; font-size: 12.5px; line-height: 1.65; }
                    .item-table { width: 100%; border-collapse: collapse; text-align: left; margin-bottom: 24px; }
                    .item-table th { background: #091C3B; color: #fff; padding: 10px; font-size: 11px; font-weight: bold; text-transform: uppercase; }
                    .item-table td { padding: 10px; font-size: 12.5px; border-bottom: 1px solid #e2e8f0; }
                    .totals-table { width: 46%; margin-left: auto; border-collapse: collapse; font-size: 12.5px; }
                    .totals-table td { padding: 5px 10px; }
                    .totals-table tr.grand-total { font-weight: 900; font-size: 15px; color: #091C3B; border-top: 2px solid #091C3B; }
                    .footer { text-align: center; margin-top: 32px; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 16px; }
                    .no-print-btn { display: block; margin: 0 auto 20px auto; padding: 10px 22px; background: #091C3B; color: white; border: none; border-radius: 8px; font-weight: bold; cursor: pointer; }
                    @media print {
                        .no-print-btn { display: none; }
                        body { margin: 0; }
                        .invoice-box { border: none; padding: 0; }
                    }
                </style>
            </head>
            <body>
                <button class="no-print-btn" onclick="window.print()">Print / Save PDF</button>
                <div class="invoice-box">
                    <table class="header-table">
                        <tr>
                            <td>
                                <div class="header-logo">${escapeHtmlSafe(coSettings.companyName || 'SHRAWELLO Travel Hub and Events LLP')}</div>
                                <div class="header-sub">GSTIN: ${escapeHtmlSafe(coSettings.gstNumber || '27AFXFS7018E1ZH')} · ${escapeHtmlSafe(coSettings.email || 'hello@shrawello.com')} · ${escapeHtmlSafe(coSettings.phone || '+91 80109 55675')}</div>
                            </td>
                            <td class="header-title">
                                ${escapeHtmlSafe(docTitle)}
                                <div style="font-size: 11px; color: #64748b; font-weight: 600; margin-top: 3px;">ORIGINAL FOR RECIPIENT</div>
                            </td>
                        </tr>
                    </table>
                    <table class="details-table">
                        <tr>
                            <td>
                                <strong>Billed By:</strong><br>
                                ${escapeHtmlSafe(coSettings.companyName || 'SHRAWELLO Travel Hub and Events LLP')}<br>
                                ${escapeHtmlSafe(coSettings.registeredAddress || 'Pimpri Chinchwad, Pune, Maharashtra - 411062').replace(/\n/g, '<br>')}<br>
                                <strong>GSTIN:</strong> ${escapeHtmlSafe(coSettings.gstNumber || '27AFXFS7018E1ZH')}
                            </td>
                            <td style="text-align: right;">
                                <strong>Document No:</strong> ${escapeHtmlSafe(displayNo)}<br>
                                <strong>Issue Date:</strong> ${escapeHtmlSafe(formatYMD(invoice.issue_date) || new Date().toISOString().split('T')[0])}<br>
                                ${invoice.due_date ? `<strong>Due Date:</strong> ${escapeHtmlSafe(formatYMD(invoice.due_date))}<br>` : ''}
                                <strong>Place of Supply:</strong> ${escapeHtmlSafe(invoice.place_of_supply || 'Maharashtra')} (${escapeHtmlSafe(invoice.place_of_supply_code || '27')})<br>
                                <strong>Reverse Charge:</strong> ${escapeHtmlSafe(invoice.reverse_charge || 'No')}
                            </td>
                        </tr>
                        <tr>
                            <td style="padding-top: 14px;">
                                <strong>Billed To:</strong><br>
                                ${escapeHtmlSafe(invoice.client_name || booking.customer_name)}<br>
                                ${invoice.client_gst ? `<strong>Client GSTIN:</strong> ${escapeHtmlSafe(invoice.client_gst)}<br>` : ''}
                                ${invoice.email ? `${escapeHtmlSafe(invoice.email)}<br>` : ''}
                                ${escapeHtmlSafe(invoice.address || booking.residential_address || '')}
                            </td>
                            <td style="text-align: right; padding-top: 14px;">
                                <strong>Travel Details:</strong><br>
                                ${escapeHtmlSafe(booking.title || booking.package_name || 'Tour Service')}<br>
                                ${invoice.travel_dates ? `Dates: ${escapeHtmlSafe(invoice.travel_dates)}<br>` : (booking.booking_date ? `Date: ${escapeHtmlSafe(formatYMD(booking.booking_date))}<br>` : '')}
                                Payment Status: <strong>${escapeHtmlSafe(invoice.payment_status || 'Unpaid')}</strong>
                            </td>
                        </tr>
                    </table>
                    <table class="item-table">
                        <thead>
                            <tr>
                                <th>Description</th>
                                ${isGst ? '<th style="text-align: center;">SAC</th>' : ''}
                                <th style="text-align: center;">Qty / Days</th>
                                <th style="text-align: right;">Rate</th>
                                ${isGst ? '<th style="text-align: right;">GST</th>' : ''}
                                <th style="text-align: right;">Amount</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${items.map(item => `
                                <tr>
                                    <td>${escapeHtmlSafe(item.description).replace(/\n/g, '<br>')}</td>
                                    ${isGst ? `<td style="text-align: center;">${escapeHtmlSafe(item.hsn_sac || '996601')}</td>` : ''}
                                    <td style="text-align: center;">${escapeHtmlSafe(item.quantity || 1)} · ${escapeHtmlSafe(item.total_days_km || '1')}</td>
                                    <td style="text-align: right;">₹${Number(item.unit_price || 0).toLocaleString('en-IN', {minimumFractionDigits: 2})}</td>
                                    ${isGst ? `<td style="text-align: right;">${Number(item.tax_rate || 0)}% (₹${Number(item.tax_amount || 0).toLocaleString('en-IN', {minimumFractionDigits: 2})})</td>` : ''}
                                    <td style="text-align: right;">₹${Number(item.total || 0).toLocaleString('en-IN', {minimumFractionDigits: 2})}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    <table class="totals-table">
                        <tr>
                            <td>Taxable Subtotal:</td>
                            <td style="text-align: right;">₹${Number(invoice.subtotal || 0).toLocaleString('en-IN', {minimumFractionDigits: 2})}</td>
                        </tr>
                        ${Number(invoice.driver_stay_allowance || 0) > 0 ? `<tr><td>Driver Allowance:</td><td style="text-align: right;">₹${Number(invoice.driver_stay_allowance).toLocaleString('en-IN', {minimumFractionDigits: 2})}</td></tr>` : ''}
                        ${Number(invoice.extra_km_charges || 0) > 0 ? `<tr><td>Toll/Parking/Permit:</td><td style="text-align: right;">₹${Number(invoice.extra_km_charges).toLocaleString('en-IN', {minimumFractionDigits: 2})}</td></tr>` : ''}
                        ${Number(invoice.extra_hrs_charges || 0) > 0 ? `<tr><td>Extra Km/Hr Charges:</td><td style="text-align: right;">₹${Number(invoice.extra_hrs_charges).toLocaleString('en-IN', {minimumFractionDigits: 2})}</td></tr>` : ''}
                        ${customFields.map(cf => `<tr><td>${escapeHtmlSafe(cf.label || 'Adjustment')}:</td><td style="text-align: right;">${cf.is_deduction ? '-' : '+'}₹${Number(cf.amount || 0).toLocaleString('en-IN', {minimumFractionDigits: 2})}</td></tr>`).join('')}
                        ${Number(invoice.discount || 0) > 0 ? `<tr><td>Discount:</td><td style="text-align: right; color: green;">-₹${Number(invoice.discount || 0).toLocaleString('en-IN', {minimumFractionDigits: 2})}</td></tr>` : ''}
                        ${isGst && taxTotalNum > 0 ? (isIgst
                            ? `<tr><td>IGST:</td><td style="text-align: right;">₹${taxTotalNum.toLocaleString('en-IN', {minimumFractionDigits: 2})}</td></tr>`
                            : `<tr><td>CGST:</td><td style="text-align: right;">₹${(taxTotalNum / 2).toLocaleString('en-IN', {minimumFractionDigits: 2})}</td></tr>
                               <tr><td>SGST:</td><td style="text-align: right;">₹${(taxTotalNum / 2).toLocaleString('en-IN', {minimumFractionDigits: 2})}</td></tr>`
                        ) : ''}
                        <tr class="grand-total">
                            <td>Total:</td>
                            <td style="text-align: right;">₹${totalNum.toLocaleString('en-IN', {minimumFractionDigits: 2})}</td>
                        </tr>
                        <tr>
                            <td style="color: #059669;">Paid / Advance:</td>
                            <td style="text-align: right; color: #059669;">₹${paidNum.toLocaleString('en-IN', {minimumFractionDigits: 2})}</td>
                        </tr>
                        <tr>
                            <td><strong>Balance Due:</strong></td>
                            <td style="text-align: right;"><strong>₹${balanceNum.toLocaleString('en-IN', {minimumFractionDigits: 2})}</strong></td>
                        </tr>
                    </table>
                    <div class="footer">
                        Thank you for choosing ${escapeHtmlSafe(coSettings.companyName || 'SHRAWELLO Travel Hub')}!<br>
                        This is a computer-generated GST document and does not require a physical signature.
                    </div>
                </div>
                <script>
                    window.onload = function() {
                        setTimeout(function() { window.print(); }, 500);
                    }
                </script>
            </body>
            </html>
        `);
    } catch (err) {
        console.error('[Customer Invoice Print] Error:', err.message);
        return res.status(500).send('<h1>Failed to load invoice layout.</h1>');
    }
});

// ── CUSTOMER PORTAL PRINTABLE receipt pdf GENERATION ──
app.get('/api/customer/bookings/:id/receipt/print', async (req, res) => {
    const cust = verifyCustomerAuth(req);
    if (!cust) return res.status(401).send('<h1>Unauthorized</h1>');

    try {
        const [bookingRows] = await pool.query(
            `SELECT * FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.id, cust.email, cust.email]
        );
        if (bookingRows.length === 0) return res.status(404).send('<h1>Booking not found.</h1>');
        const booking = bookingRows[0];

        // Get transactions
        const [txs] = await pool.query(
            'SELECT * FROM booking_transactions WHERE booking_id = ? AND status = "Verified" ORDER BY date DESC LIMIT 1',
            [booking.id]
        );

        if (txs.length === 0) return res.status(404).send('<h1>No verified payments found to generate a receipt.</h1>');
        const tx = txs[0];

        return res.send(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>Payment Receipt - ${tx.id}</title>
                <style>
                    body { font-family: Arial, sans-serif; color: #333; margin: 40px; background-color: #fafdfb; }
                    .receipt-card { max-width: 500px; margin: 40px auto; border: 1px solid #e1ebd5; padding: 40px; border-radius: 16px; background: white; box-shadow: 0 10px 25px rgba(45,106,79,0.08); text-align: center; }
                    .logo { font-size: 20px; font-weight: bold; color: #2D6A4F; margin-bottom: 20px; }
                    .stamp { font-size: 14px; color: #2D6A4F; border: 2px solid #2D6A4F; padding: 4px 10px; border-radius: 4px; display: inline-block; text-transform: uppercase; font-weight: bold; transform: rotate(-5deg); margin-bottom: 20px; }
                    .amount { font-size: 32px; font-weight: 800; color: #1b4332; margin-bottom: 30px; }
                    .details-grid { text-align: left; margin: 20px 0; border-top: 1px dashed #ddd; border-bottom: 1px dashed #ddd; padding: 20px 0; font-size: 14px; }
                    .details-row { display: flex; justify-content: space-between; margin-bottom: 10px; }
                    .label { color: #666; }
                    .value { font-weight: bold; text-align: right; }
                    .no-print-btn { display: block; margin: 0 auto 20px auto; padding: 10px 20px; background: #2D6A4F; color: white; border: none; border-radius: 6px; font-weight: bold; cursor: pointer; text-align: center; max-width: 150px; }
                    @media print {
                        .no-print-btn { display: none; }
                        body { background: white; margin: 0; }
                        .receipt-card { box-shadow: none; border: 1px solid #eee; margin: 0 auto; }
                    }
                </style>
            </head>
            <body>
                <button class="no-print-btn" onclick="window.print()">Print Receipt</button>
                <div class="receipt-card">
                    <div class="logo">SHRAWELLO Travel Hub</div>
                    <div class="stamp">PAYMENT RECEIVED</div>
                    <div class="amount">₹${Number(tx.amount || 0).toLocaleString('en-IN', {minimumFractionDigits: 2})}</div>
                    
                    <div class="details-grid">
                        <div class="details-row">
                            <span class="label">Transaction Reference:</span>
                            <span class="value">${tx.reference}</span>
                        </div>
                        <div class="details-row">
                            <span class="label">Receipt Number:</span>
                            <span class="value">REC-${tx.id.toString().substring(0, 8).toUpperCase()}</span>
                        </div>
                        <div class="details-row">
                            <span class="label">Received Date:</span>
                            <span class="value">${new Date(tx.date).toLocaleDateString()}</span>
                        </div>
                        <div class="details-row">
                            <span class="label">Payment Mode:</span>
                            <span class="value">${tx.method}</span>
                        </div>
                        <div class="details-row">
                            <span class="label">Received From:</span>
                            <span class="value">${booking.customer_name}</span>
                        </div>
                        <div class="details-row">
                            <span class="label">Booking Ref:</span>
                            <span class="value">#${booking.id}</span>
                        </div>
                    </div>

                    <p style="font-size: 11px; color: #777;">Thank you for your prompt payment. Enjoy your journey!</p>
                </div>
                <script>
                    window.onload = function() {
                        setTimeout(function() { window.print(); }, 500);
                    }
                </script>
            </body>
            </html>
        `);
    } catch (err) {
        console.error('[Customer Receipt Print] Error:', err.message);
        return res.status(500).send('<h1>Failed to load receipt.</h1>');
    }
});

// ── CUSTOMER PORTAL PRINTABLE visa letter pdf GENERATION ──
app.get('/api/customer/bookings/:id/visa-letter/print', async (req, res) => {
    const cust = verifyCustomerAuth(req);
    if (!cust) return res.status(401).send('<h1>Unauthorized</h1>');

    try {
        const [bookingRows] = await pool.query(
            `SELECT * FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.id, cust.email, cust.email]
        );
        if (bookingRows.length === 0) return res.status(404).send('<h1>Booking not found.</h1>');
        const booking = bookingRows[0];

        return res.send(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>Visa Support Letter - Booking #${booking.id}</title>
                <style>
                    body { font-family: 'Georgia', Times, serif; color: #333; line-height: 1.6; margin: 60px; font-size: 15px; }
                    .letter-container { max-width: 700px; margin: auto; padding: 40px; border: 1px solid #eaeaea; background: white; box-shadow: 0 4px 15px rgba(0,0,0,0.03); }
                    .letterhead { text-align: left; border-bottom: 2px solid #2D6A4F; padding-bottom: 20px; margin-bottom: 30px; }
                    .letterhead-title { font-family: sans-serif; font-size: 26px; font-weight: 900; color: #2D6A4F; letter-spacing: -1px; }
                    .letterhead-subtitle { font-family: sans-serif; font-size: 10px; color: #666; text-transform: uppercase; letter-spacing: 2px; margin-top: 5px; }
                    .date { margin-bottom: 20px; font-weight: bold; }
                    .recipient { margin-bottom: 30px; font-weight: bold; }
                    .subject { font-weight: bold; text-decoration: underline; margin-bottom: 25px; text-transform: uppercase; font-size: 14px; }
                    .salutation { margin-bottom: 20px; }
                    .content { margin-bottom: 30px; text-align: justify; }
                    .details-box { background: #fdfdfd; border: 1px solid #eee; padding: 15px 25px; margin: 20px 0; border-radius: 6px; }
                    .details-row { display: flex; margin-bottom: 6px; }
                    .details-label { width: 180px; font-weight: bold; color: #555; }
                    .signature-area { margin-top: 40px; }
                    .sign-img { width: 120px; height: auto; margin-bottom: 5px; opacity: 0.85; }
                    .no-print-btn { display: block; margin: 0 auto 20px auto; padding: 10px 20px; background: #2D6A4F; color: white; border: none; border-radius: 6px; font-weight: bold; cursor: pointer; text-align: center; max-width: 180px; }
                    @media print {
                        .no-print-btn { display: none; }
                        body { margin: 0; }
                        .letter-container { border: none; box-shadow: none; padding: 0; }
                    }
                </style>
            </head>
            <body>
                <button class="no-print-btn" onclick="window.print()">Print Support Letter</button>
                <div class="letter-container">
                    <div class="letterhead">
                        <div class="letterhead-title">SHRAWELLO Travel Hub</div>
                        <div class="letterhead-subtitle">Bespoke Journeys & Luxury Escapes</div>
                        <div style="font-family: sans-serif; font-size: 10px; color: #888; text-align: right; margin-top: -30px;">
                            support@shrawellotours.com | +91 22 4900 8800
                        </div>
                    </div>
                    
                    <div class="date">Date: ${new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
                    
                    <div class="recipient">
                        To,<br>
                        The Visa Officer / Consulate General<br>
                        Embassy / Consulate of ${booking.destination || booking.package_name || booking.title || 'Destination Country'}<br>
                        New Delhi / Mumbai, India
                    </div>

                    <div class="subject">Subject: Travel Confirmation for Visa Application - ${booking.customer_name}</div>

                    <div class="salutation">Dear Sir/Madam,</div>

                    <div class="content">
                        This is to confirm that <strong>${booking.customer_name}</strong> has booked a customized holiday package with Shrawello Travel Hub. The package details have been fully finalized, and all local accommodation, transfers, and sightseeing bookings have been confirmed.
                        <br><br>
                        The travel details are outlined below:
                        
                        <div class="details-box">
                            <div class="details-row">
                                <span class="details-label">Primary Traveler:</span>
                                <span class="details-val">${booking.customer_name}</span>
                            </div>
                            <div class="details-row">
                                <span class="details-label">Booking Confirmation Ref:</span>
                                <span class="details-val">#${booking.id}</span>
                            </div>
                            <div class="details-row">
                                <span class="details-label">Travel Destination:</span>
                                <span class="details-val">${booking.destination || booking.title}</span>
                            </div>
                            <div class="details-row">
                                <span class="details-label">Commencement Date:</span>
                                <span class="details-val">${new Date(booking.booking_date).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                            </div>
                            <div class="details-row">
                                <span class="details-label">Passenger Count:</span>
                                <span class="details-val">${booking.pax_count || 1} Person(s)</span>
                            </div>
                        </div>
                        
                        All arrangements for their itinerary are fully covered by Shrawello Travel Hub under the pre-paid booking transaction. We kindly request you to facilitate and grant the necessary tourist entry visa to support their upcoming holidays.
                        <br><br>
                        If you require any further validation or detailed voucher listings, please feel free to reach out to our Operations Desk at +91 22 4900 8800.
                    </div>

                    <div class="signature-area">
                        Yours Sincerely,<br><br>
                        <strong style="color: #2D6A4F;">Operations Supervisor</strong><br>
                        Shrawello Travel Hub Pvt. Ltd.
                    </div>
                </div>
                <script>
                    window.onload = function() {
                        setTimeout(function() { window.print(); }, 500);
                    }
                </script>
            </body>
            </html>
        `);
    } catch (err) {
        console.error('[Customer Support Letter] Error:', err.message);
        return res.status(500).send('<h1>Failed to load visa letter.</h1>');
    }
});

// ── CUSTOMER PORTAL VISA CHECKLIST & TRACKER ──
app.get('/api/customer/visa-status', customerAuthMiddleware, async (req, res) => {
    const bookingId = req.query.bookingId;
    if (!bookingId) return res.status(400).json({ error: 'bookingId is required.' });

    try {
        const [bookingRows] = await pool.query(
            `SELECT COALESCE(p.location, b.title) AS destination, b.title FROM bookings b LEFT JOIN packages p ON p.id = b.package_id WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [bookingId, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });
        const booking = bookingRows[0];

        const [appRows] = await pool.query(
            'SELECT * FROM visa_applications WHERE booking_id = ?',
            [bookingId]
        );

        if (appRows.length === 0) {
            return res.json({ status: 'Not Required', country: booking.destination || booking.title, documents: [] });
        }
        const app = appRows[0];

        const [documents] = await pool.query(
            'SELECT * FROM visa_application_documents WHERE visa_application_id = ?',
            [app.id]
        );

        const [reqRows] = await pool.query(
            'SELECT required_documents, template_links, notes FROM destination_visa_requirements WHERE country = ?',
            [app.country]
        );

        const requirements = reqRows[0] || { required_documents: '[]', template_links: '{}', notes: '' };

        return res.json({
            applicationId: app.id,
            country: app.country,
            status: app.status,
            remarks: app.remarks,
            submission_date: app.submission_date,
            approval_date: app.approval_date,
            requiredDocumentsList: JSON.parse(requirements.required_documents || '[]'),
            templateLinks: JSON.parse(requirements.template_links || '{}'),
            notes: requirements.notes || '',
            documents: documents
        });
    } catch (err) {
        console.error('[Customer Visa Tracker] Error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch visa tracking details.' });
    }
});

// ── CUSTOMER PORTAL VISA DOCUMENT UPLOAD ──
app.post('/api/customer/visa-documents', customerAuthMiddleware, customerDocUpload.single('file'), async (req, res) => {
    const { visaApplicationId, documentName } = req.body || {};
    if (!visaApplicationId || !documentName) {
        return res.status(400).json({ error: 'visaApplicationId and documentName are required.' });
    }
    if (!req.file) return res.status(400).json({ error: 'No document file uploaded (allowed: PDF, JPG, PNG, WEBP).' });

    try {
        const [appRows] = await pool.query(
            `SELECT va.id FROM visa_applications va JOIN bookings b ON va.booking_id = b.id WHERE va.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [visaApplicationId, req.customer.email, req.customer.email]
        );
        if (appRows.length === 0) return res.status(403).json({ error: 'Access denied or invalid visa application.' });

        const fileUrl = `/uploads/customer-docs/${req.file.filename}`;
        await saveUploadedFileToDb(req.file);

        await pool.query(`
            INSERT INTO visa_application_documents (visa_application_id, document_name, status, file_url, uploaded_at)
            VALUES (?, ?, 'Uploaded', ?, NOW())
            ON DUPLICATE KEY UPDATE status = 'Uploaded', file_url = ?, uploaded_at = NOW(), rejection_reason = NULL
        `, [visaApplicationId, documentName, fileUrl, fileUrl]);

        await pool.query(
            "UPDATE visa_applications SET status = 'In Progress', remarks = 'Documents uploaded, review pending by agency visa desk.' WHERE id = ? AND status = 'Not Started'",
            [visaApplicationId]
        );

        return res.json({
            message: 'Visa document uploaded successfully!',
            file_url: fileUrl
        });
    } catch (err) {
        console.error('[Customer Visa Document Upload] Error:', err.message);
        return res.status(500).json({ error: 'Failed to save visa document.' });
    }
});

// ── CUSTOMER PORTAL DYNAMIC DRIVER LOGISTICS ──
app.get('/api/customer/driver-location', customerAuthMiddleware, async (req, res) => {
    const bookingId = req.query.bookingId;
    if (!bookingId) return res.status(400).json({ error: 'bookingId is required.' });

    try {
        const [bookingRows] = await pool.query(
            `SELECT b.id, b.booking_date FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [bookingId, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });

        const [allocations] = await pool.query(
            'SELECT * FROM booking_driver_allocations WHERE booking_id = ? ORDER BY day_number ASC',
            [bookingId]
        );

        if (allocations.length === 0) {
            return res.json({ activeAllocation: null, allocations: [] });
        }

        let currentTripDay = 1;
        if (bookingRows[0].booking_date) {
            const start = new Date(bookingRows[0].booking_date);
            const diffDays = Math.floor((Date.now() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
            if (diffDays > 1) currentTripDay = diffDays;
        }

        const activeAlloc =
            allocations.find(a => Number(a.day_number) === currentTripDay) ||
            allocations.find(a => Number(a.live_tracking_enabled) === 1) ||
            allocations[0];
        
        const [coords] = await pool.query(
            'SELECT latitude, longitude, updated_at FROM driver_live_locations WHERE allocation_id = ?',
            [activeAlloc.id]
        );

        const location = coords[0] || null;

        return res.json({
            allocations,
            activeAllocation: {
                id: activeAlloc.id,
                day_number: activeAlloc.day_number,
                driver_name: activeAlloc.driver_name,
                driver_phone: activeAlloc.driver_phone,
                vehicle_name: activeAlloc.vehicle_name,
                vehicle_number: activeAlloc.vehicle_number,
                guide_name: activeAlloc.guide_name,
                guide_phone: activeAlloc.guide_phone,
                live_tracking_enabled: activeAlloc.live_tracking_enabled,
                location: location
            }
        });
    } catch (err) {
        console.error('[Customer Driver Location] Error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch driver logistics details.' });
    }
});

// ── DRIVER COMPANION GPS COORDINATE PING ──
app.post('/api/driver/ping', async (req, res) => {
    const { token, latitude, longitude } = req.body || {};
    if (!token || !latitude || !longitude) {
        return res.status(400).json({ error: 'token, latitude, and longitude are required.' });
    }

    try {
        const [allocRows] = await pool.query(
            'SELECT id FROM booking_driver_allocations WHERE tracking_token = ? AND live_tracking_enabled = 1',
            [token]
        );
        if (allocRows.length === 0) return res.status(403).json({ error: 'Invalid or deactivated tracking token.' });
        const allocId = allocRows[0].id;

        await pool.query(`
            INSERT INTO driver_live_locations (allocation_id, latitude, longitude, updated_at)
            VALUES (?, ?, ?, NOW())
            ON DUPLICATE KEY UPDATE latitude = ?, longitude = ?, updated_at = NOW()
        `, [allocId, latitude, longitude, latitude, longitude]);

        return res.json({ message: 'GPS coordinates logged successfully!' });
    } catch (err) {
        console.error('[Driver GPS Ping] Error:', err.message);
        return res.status(500).json({ error: 'Database error logging coordinates.' });
    }
});

// Submit payment transaction receipt / UTR for admin verification
app.post('/api/customer/bookings/:id/pay', customerAuthMiddleware, upload.single('receipt'), async (req, res) => {
    const { amount, method, reference, notes } = req.body || {};
    if (!amount || !method || !reference) {
        return res.status(400).json({ error: 'Amount, payment method, and Reference/UTR are required.' });
    }
    try {
        const [bookingRows] = await pool.query(
            `SELECT b.title FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.id, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });

        let receiptUrl = null;
        if (req.file) {
            receiptUrl = `/uploads/${req.file.filename}`;
            await saveUploadedFileToDb(req.file);
        }

        await pool.query(`
            INSERT INTO booking_transactions (booking_id, date, amount, type, method, reference, notes, status, receipt_url, recorded_by)
            VALUES (?, CURDATE(), ?, 'Payment', ?, ?, ?, 'Pending', ?, ?)
        `, [req.params.id, amount, method, reference, notes || 'Submitted via customer portal', receiptUrl, req.customer.email]);

        await pool.query(`
            INSERT INTO audit_logs (action, module, details, severity, performed_by, timestamp)
            VALUES ('Submit Payment Receipt', 'Bookings', ?, 'Info', ?, DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s'))
        `, [`Submitted UTR ${reference} for booking ${req.params.id} (${bookingRows[0].title || 'Trip'})`, req.customer.email]);

        return res.json({ message: 'Payment receipt submitted successfully! Staff will verify it shortly.' });
    } catch (err) {
        console.error('[Customer Booking Pay] Post error:', err.message);
        return res.status(500).json({ error: 'Failed to submit payment details.' });
    }
});

// Apply coupon code to booking
app.post('/api/customer/bookings/:id/apply-coupon', customerAuthMiddleware, async (req, res) => {
    const { couponCode } = req.body || {};
    if (!couponCode) return res.status(400).json({ error: 'Coupon code is required.' });
    try {
        const [bookingRows] = await pool.query(
            `SELECT * FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.id, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });
        const booking = bookingRows[0];

        if (booking.applied_coupon_code) {
            return res.status(400).json({ error: 'A coupon has already been applied to this booking.' });
        }

        const [coupons] = await pool.query(
            'SELECT * FROM coupons WHERE code = ? AND is_active = true',
            [couponCode.trim().toUpperCase()]
        );
        if (coupons.length === 0) {
            return res.status(400).json({ error: 'Invalid or inactive coupon code.' });
        }
        const coupon = coupons[0];

        const originalPrice = Number(booking.original_price || booking.total_price);
        let discount = 0;
        if (coupon.discount_type === 'percentage') {
            discount = (originalPrice * Number(coupon.discount_value)) / 100;
        } else {
            discount = Number(coupon.discount_value);
        }
        
        if (coupon.max_discount && discount > Number(coupon.max_discount)) {
            discount = Number(coupon.max_discount);
        }

        const newTotalPrice = Math.max(0, originalPrice - discount);

        await pool.query(`
            UPDATE bookings
            SET applied_coupon_code = ?,
                coupon_discount_amount = ?,
                original_price = ?,
                total_price = ?
            WHERE id = ?
        `, [coupon.code, discount, originalPrice, newTotalPrice, req.params.id]);

        return res.json({
            message: `Coupon ${coupon.code} applied! Saved ₹${discount.toLocaleString('en-IN')}`,
            discount,
            newTotalPrice
        });
    } catch (err) {
        console.error('[Customer Booking Coupon] Post error:', err.message);
        return res.status(500).json({ error: 'Failed to apply coupon.' });
    }
});

// ─── Customer Packing Checklist Endpoints ───

// GET customer packing checklist for a specific booking
app.get('/api/customer/bookings/:bookingId/packing-checklist', customerAuthMiddleware, async (req, res) => {
    try {
        const [bookingRows] = await pool.query(
            `SELECT 1 FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.bookingId, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });

        const [checklistRows] = await pool.query(
            'SELECT items FROM customer_packing_checklists WHERE booking_id = ? AND LOWER(customer_email) = ?',
            [req.params.bookingId, req.customer.email]
        );

        if (checklistRows.length === 0) {
            return res.json({ items: null });
        }
        
        let items = checklistRows[0].items;
        if (typeof items === 'string') {
            try {
                items = JSON.parse(items);
            } catch (e) {
                console.warn('Failed to parse checklist JSON string:', e);
            }
        }
        return res.json({ items });
    } catch (err) {
        console.error('[Customer Packing Checklist] GET error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch packing checklist.' });
    }
});

// POST customer packing checklist for a specific booking
app.post('/api/customer/bookings/:bookingId/packing-checklist', customerAuthMiddleware, async (req, res) => {
    const { items } = req.body || {};
    if (!items || !Array.isArray(items)) {
        return res.status(400).json({ error: 'Items must be a JSON array.' });
    }
    try {
        const [bookingRows] = await pool.query(
            `SELECT 1 FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.bookingId, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });

        const id = crypto.randomBytes(16).toString('hex');
        const itemsStr = JSON.stringify(items);

        const [existing] = await pool.query(
            'SELECT id FROM customer_packing_checklists WHERE booking_id = ? AND LOWER(customer_email) = ?',
            [req.params.bookingId, req.customer.email]
        );

        if (existing.length > 0) {
            await pool.query(
                'UPDATE customer_packing_checklists SET items = ?, updated_at = CURRENT_TIMESTAMP WHERE booking_id = ? AND LOWER(customer_email) = ?',
                [itemsStr, req.params.bookingId, req.customer.email]
            );
        } else {
            await pool.query(
                'INSERT INTO customer_packing_checklists (id, booking_id, customer_email, items) VALUES (?, ?, ?, ?)',
                [id, req.params.bookingId, req.customer.email, itemsStr]
            );
        }

        return res.json({ message: 'Packing checklist saved successfully!' });
    } catch (err) {
        console.error('[Customer Packing Checklist] POST error:', err.message);
        return res.status(500).json({ error: 'Failed to save packing checklist.' });
    }
});

// ─── Customer Add-On Marketplace Endpoints ───

// GET purchased add-ons for a specific booking
app.get('/api/customer/bookings/:bookingId/purchased-addons', customerAuthMiddleware, async (req, res) => {
    try {
        const [bookingRows] = await pool.query(
            `SELECT 1 FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.bookingId, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });

        const [addonsRows] = await pool.query(
            'SELECT addon_id, label, price, status, created_at FROM booking_purchased_addons WHERE booking_id = ?',
            [req.params.bookingId]
        );

        return res.json(addonsRows);
    } catch (err) {
        console.error('[Customer Purchased Addons] GET error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch purchased add-ons.' });
    }
});

// POST purchase an add-on for a specific booking
app.post('/api/customer/bookings/:bookingId/addons', customerAuthMiddleware, async (req, res) => {
    const { addonId, label, price } = req.body || {};
    if (!addonId || !label || price === undefined) {
        return res.status(400).json({ error: 'Add-on ID, label, and price are required.' });
    }

    try {
        const [bookingRows] = await pool.query(
            `SELECT title, total_price, customer_email FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.bookingId, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });
        const booking = bookingRows[0];

        const [existing] = await pool.query(
            'SELECT 1 FROM booking_purchased_addons WHERE booking_id = ? AND addon_id = ?',
            [req.params.bookingId, addonId]
        );
        if (existing.length > 0) {
            return res.status(400).json({ error: 'This add-on has already been purchased for this booking.' });
        }

        const id = crypto.randomBytes(16).toString('hex');
        const addonPrice = Number(price);

        await pool.query(`
            INSERT INTO booking_purchased_addons (id, booking_id, addon_id, label, price, status)
            VALUES (?, ?, ?, ?, ?, 'Pending Payment')
        `, [id, req.params.bookingId, addonId, label, addonPrice]);

        const newTotalPrice = Number(booking.total_price || 0) + addonPrice;
        await pool.query(
            'UPDATE bookings SET total_price = ? WHERE id = ?',
            [newTotalPrice, req.params.bookingId]
        );

        const [[bookingWithNotes]] = await pool.query('SELECT booking_notes FROM bookings WHERE id = ?', [req.params.bookingId]);
        let notes = [];
        if (bookingWithNotes && bookingWithNotes.booking_notes) {
            try {
                notes = typeof bookingWithNotes.booking_notes === 'string' 
                    ? JSON.parse(bookingWithNotes.booking_notes) 
                    : bookingWithNotes.booking_notes;
            } catch (e) {
                notes = [];
            }
        }
        if (!Array.isArray(notes)) notes = [];

        notes.push({
            id: crypto.randomBytes(16).toString('hex'),
            text: `Customer purchased add-on: ${label} (₹${addonPrice.toLocaleString('en-IN')}) via Customer Portal. Balance updated.`,
            date: new Date().toISOString(),
            author: 'System',
            isPinned: false
        });

        await pool.query(
            'UPDATE bookings SET booking_notes = ? WHERE id = ?',
            [JSON.stringify(notes), req.params.bookingId]
        );

        await pool.query(`
            INSERT INTO audit_logs (action, module, details, severity, performed_by, timestamp)
            VALUES ('Purchase Addon', 'Bookings', ?, 'Info', ?, DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s'))
        `, [
            `Purchased add-on ${label} (₹${addonPrice}) for booking ${req.params.bookingId}`, 
            req.customer.email
        ]);

        return res.json({
            message: `Add-on "${label}" purchased successfully! Remaining balance updated.`,
            addon: { id, addonId, label, price: addonPrice, status: 'Pending Payment' },
            newTotalPrice
        });
    } catch (err) {
        console.error('[Customer Purchase Addon] POST error:', err.message);
        return res.status(500).json({ error: 'Failed to purchase add-on.' });
    }
});

// Redeem loyalty points on a booking (1 point = Rs 10 discount)
app.post('/api/customer/bookings/:id/redeem-points', customerAuthMiddleware, async (req, res) => {
    const requestedPoints = Math.floor(Number(req.body?.points || 0));
    if (!requestedPoints || requestedPoints <= 0) {
        return res.status(400).json({ error: 'Please enter a valid positive number of points to redeem.' });
    }
    let conn;
    try {
        conn = await pool.getConnection();
        await conn.beginTransaction();

        const [bookingRows] = await conn.query(
            `SELECT b.* FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL} FOR UPDATE`,
            [req.params.id, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) {
            await conn.rollback();
            return res.status(404).json({ error: 'Booking not found.' });
        }
        const booking = bookingRows[0];

        const [custRows] = await conn.query(
            'SELECT id, loyalty_points FROM customer_users WHERE id = ? FOR UPDATE',
            [req.customer.id]
        );
        if (custRows.length === 0) {
            await conn.rollback();
            return res.status(404).json({ error: 'Customer account not found.' });
        }
        const availablePoints = Number(custRows[0].loyalty_points || 0);
        if (requestedPoints > availablePoints) {
            await conn.rollback();
            return res.status(400).json({ error: `You only have ${availablePoints} loyalty points available.` });
        }

        const [verifiedTxs] = await conn.query(
            "SELECT amount, type FROM booking_transactions WHERE booking_id = ? AND status = 'Verified'",
            [req.params.id]
        );
        const netPaid = verifiedTxs.reduce((sum, t) => sum + (t.type === 'Payment' ? Number(t.amount) : t.type === 'Refund' ? -Number(t.amount) : 0), 0);
        const currentTotal = Number(booking.total_price || 0);
        const balanceDue = Math.max(0, currentTotal - netPaid);
        if (balanceDue <= 0) {
            await conn.rollback();
            return res.status(400).json({ error: 'This booking has no remaining balance due.' });
        }

        const maxRedeemablePoints = Math.floor(balanceDue / 10);
        const pointsToRedeem = Math.min(requestedPoints, maxRedeemablePoints);
        if (pointsToRedeem <= 0) {
            await conn.rollback();
            return res.status(400).json({ error: 'Remaining balance is below ₹10 (minimum 1 point).' });
        }

        const discountRupees = pointsToRedeem * 10;
        const originalPrice = Number(booking.original_price || currentTotal);
        const newTotalPrice = Math.max(0, currentTotal - discountRupees);

        await conn.query(
            'UPDATE customer_users SET loyalty_points = loyalty_points - ? WHERE id = ?',
            [pointsToRedeem, req.customer.id]
        );
        await conn.query(
            `INSERT INTO customer_loyalty_points (customer_id, points, transaction_type, description) VALUES (?, ?, 'Redeemed', ?)`,
            [req.customer.id, -pointsToRedeem, `Redeemed ${pointsToRedeem} pts (₹${discountRupees.toLocaleString('en-IN')} off) on Booking #${req.params.id}`]
        );

        let newPaymentStatus = booking.payment_status;
        if (newTotalPrice <= netPaid) newPaymentStatus = 'paid';

        await conn.query(
            `UPDATE bookings
             SET original_price = ?,
                 total_price = ?,
                 loyalty_points_redeemed = COALESCE(loyalty_points_redeemed, 0) + ?,
                 loyalty_discount_amount = COALESCE(loyalty_discount_amount, 0) + ?,
                 payment_status = ?
             WHERE id = ?`,
            [originalPrice, newTotalPrice, pointsToRedeem, discountRupees, newPaymentStatus, req.params.id]
        );

        await conn.commit();
        return res.json({
            success: true,
            message: `Redeemed ${pointsToRedeem} points for ₹${discountRupees.toLocaleString('en-IN')} instant discount!`,
            pointsRedeemed: pointsToRedeem,
            discountRupees,
            newTotalPrice,
            remainingPoints: availablePoints - pointsToRedeem
        });
    } catch (err) {
        if (conn) await conn.rollback().catch(() => {});
        console.error('[Customer Redeem Points] Error:', err.message);
        return res.status(500).json({ error: 'Failed to redeem loyalty points.' });
    } finally {
        if (conn) conn.release();
    }
});

// Cancellation Request
app.post('/api/customer/bookings/:id/cancel', customerAuthMiddleware, async (req, res) => {
    const { reason } = req.body || {};
    if (!reason) return res.status(400).json({ error: 'Reason for cancellation is required.' });
    const id = crypto.randomBytes(16).toString('hex');
    try {
        const [bookingRows] = await pool.query(
            `SELECT 1 FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.id, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });

        await pool.query(`
            INSERT INTO customer_cancellation_requests (id, customer_id, booking_id, reason)
            VALUES (?, ?, ?, ?)
        `, [id, req.customer.id, req.params.id, reason]);

        return res.json({ message: 'Cancellation request submitted. Staff will review it.' });
    } catch (err) {
        console.error('[Customer Booking Cancel] Post error:', err.message);
        return res.status(500).json({ error: 'Failed to submit cancellation request.' });
    }
});

// Reschedule Request
app.post('/api/customer/bookings/:id/reschedule', customerAuthMiddleware, async (req, res) => {
    const { requestedDate, reason } = req.body || {};
    if (!requestedDate || !reason) {
        return res.status(400).json({ error: 'Requested travel date and reason are required.' });
    }
    const id = crypto.randomBytes(16).toString('hex');
    try {
        const [bookingRows] = await pool.query(
            `SELECT 1 FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [req.params.id, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });

        await pool.query(`
            INSERT INTO customer_reschedule_requests (id, customer_id, booking_id, requested_date, reason)
            VALUES (?, ?, ?, ?, ?)
        `, [id, req.customer.id, req.params.id, requestedDate, reason]);

        return res.json({ message: 'Reschedule request submitted. Staff will review it.' });
    } catch (err) {
        console.error('[Customer Booking Reschedule] Post error:', err.message);
        return res.status(500).json({ error: 'Failed to submit reschedule request.' });
    }
});

// Get customer's cancellation & reschedule requests
app.get('/api/customer/requests', customerAuthMiddleware, async (req, res) => {
    try {
        const [cancellations] = await pool.query(`
            SELECT c.*, b.title AS booking_title, b.booking_date AS current_travel_date
            FROM customer_cancellation_requests c
            LEFT JOIN bookings b ON b.id = c.booking_id
            WHERE c.customer_id = ?
            ORDER BY c.created_at DESC
        `, [req.customer.id]);

        const [reschedules] = await pool.query(`
            SELECT r.*, b.title AS booking_title, b.booking_date AS current_travel_date
            FROM customer_reschedule_requests r
            LEFT JOIN bookings b ON b.id = r.booking_id
            WHERE r.customer_id = ?
            ORDER BY r.created_at DESC
        `, [req.customer.id]);

        return res.json({ cancellations, reschedules });
    } catch (err) {
        console.error('[Customer Requests] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch requests.' });
    }
});

// Admin: Get all customer cancellation & reschedule requests (for Inbox & Approvals Hub)
app.get('/api/admin/customer-requests', authMiddleware, async (req, res) => {
    try {
        const [cancellations] = await pool.query(`
            SELECT c.*, b.title AS booking_title, b.booking_date, b.total_price,
                   b.customer_name, b.customer_email, b.customer_phone, 'cancellation' AS request_kind
            FROM customer_cancellation_requests c
            LEFT JOIN bookings b ON b.id = c.booking_id
            ORDER BY c.created_at DESC
            LIMIT 100
        `);
        const [reschedules] = await pool.query(`
            SELECT r.*, b.title AS booking_title, b.booking_date, b.total_price,
                   b.customer_name, b.customer_email, b.customer_phone, 'reschedule' AS request_kind
            FROM customer_reschedule_requests r
            LEFT JOIN bookings b ON b.id = r.booking_id
            ORDER BY r.created_at DESC
            LIMIT 100
        `);
        return res.json({ cancellations, reschedules });
    } catch (err) {
        console.error('[Admin Customer Requests] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch customer requests.' });
    }
});

// Admin: Approve or reject customer cancellation / reschedule request
app.post('/api/admin/customer-requests/:kind/:id/resolve', authMiddleware, async (req, res) => {
    const { kind, id } = req.params;
    const { action, adminNote } = req.body || {};
    if (!['cancellation', 'reschedule'].includes(kind)) {
        return res.status(400).json({ error: 'Invalid request kind.' });
    }
    if (!['approve', 'reject'].includes(action)) {
        return res.status(400).json({ error: 'Action must be approve or reject.' });
    }

    const table = kind === 'cancellation' ? 'customer_cancellation_requests' : 'customer_reschedule_requests';
    const nextStatus = action === 'approve' ? 'Approved' : 'Rejected';
    const staffEmail = req.user?.email || 'Admin';

    try {
        const [[reqRow]] = await pool.query(`SELECT * FROM \`${table}\` WHERE id = ?`, [id]);
        if (!reqRow) return res.status(404).json({ error: 'Request not found.' });

        await pool.query(
            `UPDATE \`${table}\` SET status = ?, admin_note = ?, resolved_by = ?, resolved_at = NOW() WHERE id = ?`,
            [nextStatus, adminNote || null, staffEmail, id]
        );

        if (action === 'approve') {
            if (kind === 'cancellation') {
                await pool.query(`UPDATE bookings SET status = 'cancelled' WHERE id = ?`, [reqRow.booking_id]);
            } else if (kind === 'reschedule' && reqRow.requested_date) {
                await pool.query(`UPDATE bookings SET booking_date = ? WHERE id = ?`, [reqRow.requested_date, reqRow.booking_id]);
            }
        }

        // Notify the customer
        const title = kind === 'cancellation'
            ? `Cancellation Request ${nextStatus}`
            : `Date Change Request ${nextStatus}`;
        const msg = kind === 'cancellation'
            ? `Your cancellation request for booking #${reqRow.booking_id} was ${nextStatus.toLowerCase()}.${adminNote ? ' Note: ' + adminNote : ''}`
            : `Your reschedule request for booking #${reqRow.booking_id} was ${nextStatus.toLowerCase()}.${adminNote ? ' Note: ' + adminNote : ''}`;

        await pool.query(
            `INSERT INTO customer_notifications (customer_id, type, title, message, link, is_read) VALUES (?, ?, ?, ?, ?, 0)`,
            [reqRow.customer_id, `${kind}_${nextStatus.toLowerCase()}`, title, msg, `/my-account/booking/${reqRow.booking_id}`]
        ).catch(() => {});

        await auditLog('CustomerRequestResolve', 'Bookings', `${kind} request ${id} ${nextStatus} for booking ${reqRow.booking_id}`, staffEmail);
        return res.json({ success: true, status: nextStatus });
    } catch (err) {
        console.error('[Admin Customer Requests] Resolve error:', err.message);
        return res.status(500).json({ error: 'Failed to resolve customer request.' });
    }
});

// Get wishlist
app.get('/api/customer/wishlist', customerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT p.* FROM packages p
            JOIN customer_wishlists w ON w.package_id = p.id
            WHERE w.customer_id = ?
        `, [req.customer.id]);
        return res.json(rows);
    } catch (err) {
        console.error('[Customer Wishlist] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch wishlist.' });
    }
});

// Toggle wishlist
app.post('/api/customer/wishlist/toggle', customerAuthMiddleware, async (req, res) => {
    const { packageId } = req.body || {};
    if (!packageId) return res.status(400).json({ error: 'Package ID is required.' });
    try {
        const [existing] = await pool.query(
            'SELECT 1 FROM customer_wishlists WHERE customer_id = ? AND package_id = ?',
            [req.customer.id, packageId]
        );
        if (existing.length > 0) {
            await pool.query(
                'DELETE FROM customer_wishlists WHERE customer_id = ? AND package_id = ?',
                [req.customer.id, packageId]
            );
            return res.json({ added: false, message: 'Removed from wishlist' });
        } else {
            await pool.query(
                'INSERT INTO customer_wishlists (customer_id, package_id) VALUES (?, ?)',
                [req.customer.id, packageId]
            );
            return res.json({ added: true, message: 'Added to wishlist' });
        }
    } catch (err) {
        console.error('[Customer Wishlist] Toggle error:', err.message);
        return res.status(500).json({ error: 'Failed to toggle wishlist.' });
    }
});

// Delete wishlist item explicitly
app.delete('/api/customer/wishlist/:packageId', customerAuthMiddleware, async (req, res) => {
    try {
        await pool.query(
            'DELETE FROM customer_wishlists WHERE customer_id = ? AND package_id = ?',
            [req.customer.id, req.params.packageId]
        );
        return res.json({ added: false, message: 'Removed from wishlist' });
    } catch (err) {
        console.error('[Customer Wishlist] Delete error:', err.message);
        return res.status(500).json({ error: 'Failed to remove from wishlist.' });
    }
});

// Get customer enquiries
app.get('/api/customer/enquiries', customerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            'SELECT * FROM customer_enquiries WHERE customer_id = ? ORDER BY created_at DESC',
            [req.customer.id]
        );
        return res.json(rows);
    } catch (err) {
        console.error('[Customer Enquiry] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch enquiries.' });
    }
});

// Create new enquiry
app.post('/api/customer/enquiries', customerAuthMiddleware, async (req, res) => {
    const { name, email, phone, destination, travel_date, pax, budget, message, packageId } = req.body || {};
    if (!destination) return res.status(400).json({ error: 'Destination is required.' });
    const id = crypto.randomBytes(16).toString('hex');
    const leadId = crypto.randomBytes(16).toString('hex');
    try {
        // ─── Returning Customer Check (Rank 1 + Rank 3 + Rank 4) ───
        const inputPhone = phone || req.customer.phone;
        const normPhone = normalisePhone(inputPhone);
        const matchedCustomer = await findMatchingCustomer(normPhone);
        const leadSource   = matchedCustomer ? 'Returning Customer' : 'Customer Portal';
        const leadPriority = matchedCustomer ? 'High' : 'Medium';
        const linkedCustomerId = matchedCustomer ? matchedCustomer.id : null;
        const isReturning  = matchedCustomer ? 1 : 0;
        if (matchedCustomer) {
            console.log(`[ReturnCustomer] Portal enquiry from ${name || req.customer.name} matched customer: ${matchedCustomer.name} (${matchedCustomer.id})`);
        }
        // ─────────────────────────────────────────────────────────────

        await pool.query(`
            INSERT INTO customer_enquiries (id, customer_id, name, email, phone, destination, travel_date, pax, budget, message)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [id, req.customer.id, name || req.customer.name, email || req.customer.email, inputPhone || null, destination, travel_date || null, pax || 1, budget || null, message || null]);

        await pool.query(`
            INSERT INTO leads (id, name, email, phone, destination, travelers, budget, preferences,
                               source, status, priority, package_id, customer_id, is_returning_customer)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', ?, ?, ?, ?)
        `, [leadId, name || req.customer.name, email || req.customer.email, inputPhone || null,
            destination, pax || 1, budget || null, message || null,
            leadSource, leadPriority, packageId || null, linkedCustomerId, isReturning]);

        return res.json({ message: 'Enquiry submitted successfully!', isReturningCustomer: !!matchedCustomer });
    } catch (err) {
        console.error('[Customer Enquiry] Create error:', err.message);
        return res.status(500).json({ error: 'Failed to submit enquiry.' });
    }
});

// Get co-travelers
app.get('/api/customer/co-travelers', customerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            'SELECT * FROM customer_co_travelers WHERE customer_id = ? ORDER BY created_at DESC',
            [req.customer.id]
        );
        return res.json(rows);
    } catch (err) {
        console.error('[Customer Co-Travelers] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch co-travelers.' });
    }
});

// Add co-traveler
app.post('/api/customer/co-travelers', customerAuthMiddleware, async (req, res) => {
    const { name, relation, phone, passport_no, dob, passport_expiry, nationality, gender, meal_preference, emergency_contact } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Name is required.' });
    try {
        await pool.query(`
            INSERT INTO customer_co_travelers (customer_id, name, relation, phone, passport_no, dob, passport_expiry, nationality, gender, meal_preference, emergency_contact)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [req.customer.id, name, relation || null, phone || null, passport_no || null, dob || null, passport_expiry || null, nationality || null, gender || null, meal_preference || null, emergency_contact || null]);
        return res.json({ message: 'Co-traveler added successfully!' });
    } catch (err) {
        console.error('[Customer Co-Travelers] Create error:', err.message);
        return res.status(500).json({ error: 'Failed to add co-traveler.' });
    }
});

app.delete('/api/customer/co-travelers/:id', customerAuthMiddleware, async (req, res) => {
    try {
        await pool.query(
            'DELETE FROM customer_co_travelers WHERE id = ? AND customer_id = ?',
            [req.params.id, req.customer.id]
        );
        return res.json({ message: 'Co-traveler removed.' });
    } catch (err) {
        console.error('[Customer Co-Travelers] Delete error:', err.message);
        return res.status(500).json({ error: 'Failed to delete co-traveler.' });
    }
});

// Update co-traveler
app.put('/api/customer/co-travelers/:id', customerAuthMiddleware, async (req, res) => {
    const { id } = req.params;
    const { name, relation, phone, passport_no, dob, passport_expiry, nationality, gender, meal_preference, emergency_contact } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Name is required.' });
    try {
        const [result] = await pool.query(`
            UPDATE customer_co_travelers 
            SET name = ?, relation = ?, phone = ?, passport_no = ?, dob = ?,
                passport_expiry = ?, nationality = ?, gender = ?, meal_preference = ?, emergency_contact = ?
            WHERE id = ? AND customer_id = ?
        `, [name, relation || null, phone || null, passport_no || null, dob || null, passport_expiry || null, nationality || null, gender || null, meal_preference || null, emergency_contact || null, id, req.customer.id]);
        
        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Co-traveler not found or unauthorized.' });
        }
        return res.json({ message: 'Co-traveler updated successfully!' });
    } catch (err) {
        console.error('[Customer Co-Travelers] Update error:', err.message);
        return res.status(500).json({ error: 'Failed to update co-traveler.' });
    }
});

// Get documents
app.get('/api/customer/documents', customerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            'SELECT * FROM customer_documents WHERE customer_id = ? ORDER BY created_at DESC',
            [req.customer.id]
        );
        return res.json(rows);
    } catch (err) {
        console.error('[Customer Documents] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch documents.' });
    }
});

// Add document (accepts 'file' or 'document' field, PDF or image, stored privately in customer-docs)
app.post(
    '/api/customer/documents',
    customerAuthMiddleware,
    customerDocUpload.fields([{ name: 'file', maxCount: 1 }, { name: 'document', maxCount: 1 }]),
    async (req, res) => {
        const uploadedFile = req.files?.file?.[0] || req.files?.document?.[0] || req.file;
        const resolvedDocType = req.body?.docType || req.body?.doc_type || 'Other';
        if (!uploadedFile) {
            return res.status(400).json({ error: 'No file uploaded or unsupported file format (PDF, JPG, PNG, WEBP allowed).' });
        }
        const id = crypto.randomBytes(16).toString('hex');
        const fileUrl = `/uploads/customer-docs/${uploadedFile.filename}`;
        try {
            await saveUploadedFileToDb(uploadedFile);

            await pool.query(`
                INSERT INTO customer_documents (id, customer_id, doc_type, filename, file_url)
                VALUES (?, ?, ?, ?, ?)
            `, [id, req.customer.id, resolvedDocType, uploadedFile.originalname, fileUrl]);
            
            return res.json({
                message: 'Document uploaded successfully!',
                document: { id, doc_type: resolvedDocType, filename: uploadedFile.originalname, file_url: fileUrl }
            });
        } catch (err) {
            console.error('[Customer Documents] Upload error:', err.message);
            return res.status(500).json({ error: 'Failed to upload document.' });
        }
    }
);

// Authenticated stream/preview endpoint for private Vault documents (supports legacy & private files)
app.get('/api/customer/documents/:id/file', customerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            'SELECT * FROM customer_documents WHERE id = ? AND customer_id = ? LIMIT 1',
            [req.params.id, req.customer.id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Document not found.' });
        const doc = rows[0];
        const diskFilename = path.basename(doc.file_url || '');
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
        return res.status(404).json({ error: 'File content missing.' });
    } catch (err) {
        console.error('[Customer Document Stream] Error:', err.message);
        return res.status(500).json({ error: 'Failed to read document.' });
    }
});

// Delete document
app.delete('/api/customer/documents/:id', customerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            'SELECT file_url FROM customer_documents WHERE id = ? AND customer_id = ? LIMIT 1',
            [req.params.id, req.customer.id]
        );
        await pool.query(
            'DELETE FROM customer_documents WHERE id = ? AND customer_id = ?',
            [req.params.id, req.customer.id]
        );
        if (rows.length > 0 && rows[0].file_url) {
            const diskFilename = path.basename(rows[0].file_url);
            const privatePath = path.join(customerDocsDir, diskFilename);
            if (fs.existsSync(privatePath)) fs.unlink(privatePath, () => {});
        }
        return res.json({ message: 'Document deleted successfully.' });
    } catch (err) {
        console.error('[Customer Documents] Delete error:', err.message);
        return res.status(500).json({ error: 'Failed to delete document.' });
    }
});

// Get loyalty
app.get('/api/customer/loyalty', customerAuthMiddleware, async (req, res) => {
    try {
        const [customerRows] = await pool.query(
            'SELECT loyalty_points, referral_code FROM customer_users WHERE id = ?',
            [req.customer.id]
        );
        if (customerRows.length === 0) return res.status(404).json({ error: 'Customer not found.' });

        const [history] = await pool.query(
            'SELECT * FROM customer_loyalty_points WHERE customer_id = ? ORDER BY created_at DESC',
            [req.customer.id]
        );

        const [referrals] = await pool.query(
            'SELECT * FROM customer_referrals WHERE customer_id = ? ORDER BY created_at DESC',
            [req.customer.id]
        );

        return res.json({
            points: customerRows[0].loyalty_points || 0,
            referral_code: customerRows[0].referral_code,
            history,
            logs: history,
            referrals
        });
    } catch (err) {
        console.error('[Customer Loyalty] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch loyalty details.' });
    }
});

// Add Referral invite (supports both /referral and /referral/invite and sends invitation email)
async function handleReferralInvite(req, res) {
    const { email } = req.body || {};
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return res.status(400).json({ error: 'A valid friend email address is required.' });
    }
    const targetEmail = email.trim().toLowerCase();
    if (targetEmail === (req.customer.email || '').toLowerCase()) {
        return res.status(400).json({ error: 'You cannot refer your own email address.' });
    }
    try {
        const [customerRows] = await pool.query('SELECT name, referral_code FROM customer_users WHERE id = ?', [req.customer.id]);
        const senderName = customerRows[0]?.name || req.customer.name || 'Your friend';
        const code = customerRows[0]?.referral_code || 'REF';

        const [dup] = await pool.query(
            'SELECT id FROM customer_referrals WHERE customer_id = ? AND LOWER(referred_email) = ? LIMIT 1',
            [req.customer.id, targetEmail]
        );
        if (dup.length === 0) {
            await pool.query(`
                INSERT INTO customer_referrals (customer_id, referral_code, referred_email, status)
                VALUES (?, ?, ?, 'Pending')
            `, [req.customer.id, code, targetEmail]);
        }

        const origin = req.headers.origin || `${req.protocol}://${req.get('host')}` || 'https://shrawello.com';
        const inviteUrl = `${origin}/customer/register?ref=${encodeURIComponent(code)}`;

        // Best-effort email delivery (still logs invitation even if SMTP isn't enabled locally)
        let emailSent = false;
        try {
            const bodyHtml = `
                <p style="font-size:15px;line-height:1.6;color:#334155;">Hi there,</p>
                <p style="font-size:15px;line-height:1.6;color:#334155;">
                    <strong>${senderName}</strong> has invited you to join <strong>Shrawello Travel Hub</strong>!
                </p>
                <p style="font-size:14px;line-height:1.6;color:#475569;">
                    Create your free account using referral code <strong style="color:#C9732A;">${code}</strong>. When you book your first trip, you both unlock <strong>500 bonus loyalty points</strong> (worth ₹5,000 in travel credits)!
                </p>
                <p style="margin:24px 0;">
                    <a href="${inviteUrl}" style="display:inline-block;padding:12px 24px;background:#C9732A;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:bold;">
                        Claim Invite & Sign Up
                    </a>
                </p>
            `;
            const mailRes = await sendEmail({
                type: 'general',
                to: targetEmail,
                subject: `${senderName} invited you to Shrawello Travel Hub (500 Bonus Points!)`,
                html: wrapTemplate('You Are Invited to Shrawello Luxury Circle', bodyHtml)
            });
            emailSent = Boolean(mailRes?.success);
        } catch (mailErr) {
            console.warn('[Customer Referral] Email delivery skipped:', mailErr.message);
        }

        return res.json({
            message: emailSent
                ? `Referral invitation email sent to ${targetEmail}!`
                : `Referral invite logged for ${targetEmail}! Share your code ${code} directly on WhatsApp as well.`
        });
    } catch (err) {
        console.error('[Customer Referral] Post error:', err.message);
        return res.status(500).json({ error: 'Failed to log referral.' });
    }
}
app.post('/api/customer/referral', customerAuthMiddleware, handleReferralInvite);
app.post('/api/customer/referral/invite', customerAuthMiddleware, handleReferralInvite);

// Get chat
app.get('/api/customer/chat', customerAuthMiddleware, async (req, res) => {
    const { bookingId } = req.query || {};
    try {
        let query = 'SELECT * FROM customer_chat_messages WHERE customer_id = ? AND (is_internal IS NULL OR is_internal = 0)';
        const params = [req.customer.id];
        if (bookingId) {
            query += ' AND booking_id = ?';
            params.push(bookingId);
        }
        query += ' ORDER BY created_at ASC LIMIT 100';
        const [rows] = await pool.query(query, params);
        return res.json(rows);
    } catch (err) {
        console.error('[Customer Chat] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch chat logs.' });
    }
});

// Post message
app.post('/api/customer/chat', customerAuthMiddleware, async (req, res) => {
    const { bookingId, message } = req.body || {};
    if (!message) return res.status(400).json({ error: 'Message is required.' });
    const msgTrim = message.trim();
    try {
        // 1. Insert customer message
        await pool.query(`
            INSERT INTO customer_chat_messages (customer_id, booking_id, sender_type, message, is_read)
            VALUES (?, ?, 'customer', ?, 0)
        `, [req.customer.id, bookingId || null, msgTrim]);

        // 2. Fetch or initialize conversation
        const [convRows] = await pool.query(
            "SELECT is_ai_enabled FROM customer_chat_conversations WHERE customer_id = ?",
            [req.customer.id]
        );
        
        let isAiActive = true;
        if (convRows.length > 0) {
            isAiActive = !!convRows[0].is_ai_enabled;
        }

        // 3. Upsert summary conversation
        await pool.query(`
            INSERT INTO customer_chat_conversations (customer_id, status, last_message, last_message_at, unread_count, is_ai_enabled)
            VALUES (?, 'Open', ?, NOW(), ?, ?)
            ON DUPLICATE KEY UPDATE 
                status = 'Open',
                last_message = VALUES(last_message),
                last_message_at = VALUES(last_message_at),
                unread_count = VALUES(unread_count)
        `, [req.customer.id, msgTrim, isAiActive ? 0 : 1, isAiActive ? 1 : 0]);

        if (isAiActive) {
            // ─── AI CHATBOT PROCESSOR ───
            try {
                // Check if user explicitly wants to talk to a human agent
                const lowerMsg = msgTrim.toLowerCase();
                const wantsHuman = lowerMsg.includes('human') || lowerMsg.includes('agent') || 
                                   lowerMsg.includes('staff') || lowerMsg.includes('person') || 
                                   lowerMsg.includes('representative') || lowerMsg.includes('support desk') ||
                                   lowerMsg.includes('talk to a real') || lowerMsg.includes('connect me');

                if (wantsHuman) {
                    // Disable AI for this conversation
                    await pool.query(
                        'UPDATE customer_chat_conversations SET is_ai_enabled = 0, unread_count = 1 WHERE customer_id = ?',
                        [req.customer.id]
                    );

                    // Insert handover message
                    const handoverMsg = "I have disabled the AI responder and notified our team. A human support representative will join this chat shortly to assist you!";
                    await pool.query(`
                        INSERT INTO customer_chat_messages (customer_id, booking_id, sender_type, message, is_read)
                        VALUES (?, ?, 'admin', ?, 1)
                    `, [req.customer.id, bookingId || null, handoverMsg]);

                    await pool.query(`
                        UPDATE customer_chat_conversations 
                        SET last_message = ?, last_message_at = NOW() 
                        WHERE customer_id = ?
                    `, [handoverMsg, req.customer.id]);

                    await pool.query(`
                        INSERT INTO support_conversation_audit_logs (conversation_id, action, performed_by, details)
                        VALUES (?, 'Handover', 'System', 'Customer requested human handover. AI disabled.')
                    `, [req.customer.id]);

                    return res.json({ success: true, aiReplied: true, handover: true });
                }

                // Fetch chat history for context
                const [msgRows] = await pool.query(
                    'SELECT sender_type, message FROM customer_chat_messages WHERE customer_id = ? AND (is_internal IS NULL OR is_internal = 0) ORDER BY created_at ASC LIMIT 15',
                    [req.customer.id]
                );
                
                const chatHistory = msgRows.map(m => ({
                    role: m.sender_type === 'customer' ? 'user' : 'assistant',
                    content: m.message
                }));

                // Fetch packages and memberships
                const [packages] = await pool.query("SELECT id, title, price, location, days, remaining_seats, tag FROM packages WHERE status = 'Active'");
                const [plans] = await pool.query("SELECT name, tier, price_per_year, discount_percent, perks FROM membership_plans WHERE is_active = 1");

                const packageContext = packages.map(p => 
                    `- ${p.title}: Rs.${p.price} for ${p.days} days in ${p.location}. ID: ${p.id}`
                ).join('\n');

                const plansContext = plans.map(pl => 
                    `- ${pl.name} (${pl.tier}): Rs.${pl.price_per_year}/yr. Discount: ${pl.discount_percent}%. Perks: ${pl.perks}`
                ).join('\n');

                // System Prompt for portal customer
                const systemPrompt = `You are the Support Concierge AI for Shrawello Travel Hub. You are chatting with a logged-in customer: ${req.customer.name} (Email: ${req.customer.email}).
Your goal is to answer their support inquiries, suggest tour packages, explain how to upgrade/join memberships, and help them with their booking questions.

Available Packages:
${packageContext}

Available Membership Plans:
${plansContext}

OPERATIONAL GUIDELINES:
1. Tone: Warm, helpful, professional, and personalized. Address them by name (${req.customer.name || 'Traveler'}).
2. Linkage: Refer to packages using standard markdown links: [Package Title](/packages/id) (using clean root-relative routes, not hash links).
3. Human Handover: If the customer asks for a human agent, or if you cannot answer their query, tell them you are connecting them to a human agent. Do NOT output any tags, just politely let them know they are being connected.

Keep your response friendly, clear, and direct.`;

                // Call OpenRouter
                const aiReply = await callOpenRouterAI(chatHistory, systemPrompt);

                // Save AI response to messages table
                await pool.query(`
                    INSERT INTO customer_chat_messages (customer_id, booking_id, sender_type, message, is_read)
                    VALUES (?, ?, 'admin', ?, 1)
                `, [req.customer.id, bookingId || null, aiReply]);

                // Update summary conversation last message
                await pool.query(`
                    UPDATE customer_chat_conversations 
                    SET last_message = ?, last_message_at = NOW(), unread_count = 0
                    WHERE customer_id = ?
                `, [aiReply, req.customer.id]);

                return res.json({ success: true, aiReplied: true });
            } catch (aiErr) {
                console.warn('[Customer Chat AI responder failed]', aiErr.message);
                // Fall through to human fallback handling
            }
        }

        // ─── Human Fallback Flow (Original Assignment & OOO) ───
        
        // 3. Auto-Assignment (Round-Robin) if currently unassigned
        try {
            const [convRows] = await pool.query(
                "SELECT assigned_staff_id FROM customer_chat_conversations WHERE customer_id = ?",
                [req.customer.id]
            );
            const currentAssignee = convRows[0]?.assigned_staff_id;
            
            if (!currentAssignee) {
                const [staffMembers] = await pool.query(
                    "SELECT id, name, email FROM staff_members WHERE status = 'Active'"
                );
                
                if (staffMembers.length > 0) {
                    const [workloadRows] = await pool.query(`
                        SELECT assigned_staff_id, COUNT(*) as active_count 
                        FROM customer_chat_conversations 
                        WHERE status = 'Open' AND assigned_staff_id IS NOT NULL 
                        GROUP BY assigned_staff_id
                    `);
                    
                    const workloadMap = {};
                    workloadRows.forEach(row => {
                        workloadMap[String(row.assigned_staff_id)] = row.active_count;
                    });
                    
                    let chosenStaff = staffMembers[0];
                    let minCount = workloadMap[String(chosenStaff.id)] || 0;
                    
                    for (const staff of staffMembers) {
                        const count = workloadMap[String(staff.id)] || 0;
                        if (count < minCount) {
                            minCount = count;
                            chosenStaff = staff;
                        }
                    }
                    
                    await pool.query(
                        "UPDATE customer_chat_conversations SET assigned_staff_id = ? WHERE customer_id = ?",
                        [String(chosenStaff.id), req.customer.id]
                    );
                    
                    await pool.query(`
                        INSERT INTO support_conversation_audit_logs (conversation_id, action, performed_by, details)
                        VALUES (?, 'Auto Assign', 'System', ?)
                    `, [req.customer.id, `Ticket automatically assigned to ${chosenStaff.name} (Round Robin)`]);
                }
            }
        } catch (assignErr) {
            console.warn('[Customer Chat] Round-robin auto-assignment failed:', assignErr.message);
        }

        // 4. Out-of-Office (OOO) Auto-Responder
        try {
            const [settings] = await pool.query("SELECT * FROM support_settings");
            const settingsMap = {};
            settings.forEach(s => { settingsMap[s.setting_key] = s.setting_value; });

            if (settingsMap['ooo_enabled'] === 'true') {
                const now = new Date();
                const currentHour = now.getHours();
                const currentMinute = now.getMinutes();
                const currentHHMM = `${String(currentHour).padStart(2, '0')}:${String(currentMinute).padStart(2, '0')}`;
                const day = now.getDay();
                
                const oooStart = settingsMap['ooo_start'] || '18:00';
                const oooEnd = settingsMap['ooo_end'] || '09:00';
                const oooMessage = settingsMap['ooo_message'] || 'We are currently out of office.';

                let isOOO = false;
                if (day === 0 || day === 6) {
                    isOOO = true;
                } else {
                    if (oooStart > oooEnd) {
                        if (currentHHMM >= oooStart || currentHHMM <= oooEnd) {
                            isOOO = true;
                        }
                    } else {
                        if (currentHHMM >= oooStart && currentHHMM <= oooEnd) {
                            isOOO = true;
                        }
                    }
                }

                if (isOOO) {
                    await pool.query(`
                        INSERT INTO customer_chat_messages (customer_id, booking_id, sender_type, message, is_read)
                        VALUES (?, ?, 'admin', ?, 1)
                    `, [req.customer.id, bookingId || null, `[Auto-Reply] ${oooMessage}`]);

                    await pool.query(`
                        UPDATE customer_chat_conversations 
                        SET last_message = ?, last_message_at = NOW() 
                        WHERE customer_id = ?
                    `, [`[Auto-Reply] ${oooMessage}`, req.customer.id]);
                }
            }
        } catch (oooErr) {
            console.warn('[Customer Chat] Out-of-office auto-responder check failed:', oooErr.message);
        }

        return res.json({ success: true });
    } catch (err) {
        console.error('[Customer Chat] Post error:', err.message);
        return res.status(500).json({ error: 'Failed to send message.' });
    }
});

// ─── AI Chatbot Public APIs (Alex Hormozi $100M Sales Engine) ───

app.post('/api/public/chatbot', async (req, res) => {
    const { sessionId, message, visitorId, travelerName, travelerPhone, travelerEmail, leadId: incomingLeadId } = req.body || {};
    if (!sessionId || !message) {
        return res.status(400).json({ error: 'sessionId and message are required.' });
    }
    
    try {
        // 1. Get or create chatbot session (with lead linkage)
        let [sessionRows] = await pool.query('SELECT * FROM chatbot_sessions WHERE id = ?', [sessionId]);
        if (sessionRows.length === 0) {
            await pool.query(
                'INSERT INTO chatbot_sessions (id, visitor_id, status, lead_id) VALUES (?, ?, ?, ?)',
                [sessionId, visitorId || 'anonymous', 'Active', incomingLeadId || null]
            );
        } else if (incomingLeadId && !sessionRows[0].lead_id) {
            await pool.query(
                'UPDATE chatbot_sessions SET lead_id = ? WHERE id = ?',
                [incomingLeadId, sessionId]
            );
        }
        
        // 2. Save user message to database
        await pool.query(
            'INSERT INTO chatbot_messages (session_id, sender, message) VALUES (?, ?, ?)',
            [sessionId, 'user', message.trim()]
        );
        
        // 3. Fetch chat history for context (up to 20 messages)
        const [historyRows] = await pool.query(
            'SELECT sender, message FROM chatbot_messages WHERE session_id = ? ORDER BY created_at ASC LIMIT 20',
            [sessionId]
        );
        
        const historyMessages = historyRows.map(h => ({
            role: h.sender === 'user' ? 'user' : 'assistant',
            content: h.message
        }));

        // 4. Fetch live business context (Packages, Memberships, Coupons, Fleet, Social Proof)
        const [packages] = await pool.query(`
            SELECT id, title, price, original_price, location, days, remaining_seats, tag, image 
            FROM packages 
            WHERE status = 'Active' 
            LIMIT 25
        `);
        const [plans] = await pool.query(`
            SELECT name, tier, price_per_year, discount_percent, perks 
            FROM membership_plans 
            WHERE is_active = 1
        `);
        const [coupons] = await pool.query(`
            SELECT code, type, discount_type, discount_value, min_booking_amount 
            FROM coupons 
            WHERE status = 'Active' AND (valid_to IS NULL OR valid_to >= NOW())
            LIMIT 5
        `);
        const [vehicles] = await pool.query(`
            SELECT name, rate_per_km, passenger_capacity, luggage_capacity 
            FROM vehicle_categories 
            LIMIT 6
        `);
        const [testimonials] = await pool.query(`
            SELECT customer_name, content, location, rating 
            FROM cms_testimonials 
            WHERE is_active = 1 
            ORDER BY rating DESC 
            LIMIT 3
        `);

        const packageContext = packages.map(p => 
            `- ${p.title} (ID: ${p.id}): Rs.${p.price} for ${p.days} days in ${p.location}. Tag: ${p.tag || 'Popular'}. Seats left: ${p.remaining_seats || 'Available'}`
        ).join('\n');

        const plansContext = plans.map(pl => 
            `- ${pl.name} (${pl.tier}): Rs.${pl.price_per_year}/year. Discount: ${pl.discount_percent}%. Perks: ${pl.perks}`
        ).join('\n');

        const couponsContext = coupons.map(c =>
            `- Coupon Code [${c.code}]: ${c.discount_type === 'Percentage' ? `${c.discount_value}% OFF` : `Rs.${c.discount_value} OFF`} (${c.type})`
        ).join('\n');

        const vehiclesContext = vehicles.map(v =>
            `- ${v.name}: Rs.${v.rate_per_km}/km (Capacity: ${v.passenger_capacity} passengers, ${v.luggage_capacity} bags)`
        ).join('\n');

        const testimonialsContext = testimonials.map(t =>
            `- "${(t.content || '').slice(0, 150)}..." — ${t.customer_name || 'Traveler'} from ${t.location || 'India'} (${t.rating || 5}★)`
        ).join('\n');

        const travelerContext = travelerName ? `
=== ACTIVE TRAVELER PROFILE ===
Traveler Name: ${travelerName}
WhatsApp Number: ${travelerPhone || 'On File'}
Email: ${travelerEmail || 'On File'}
*CRITICAL:* Address ${travelerName.split(' ')[0]} warmly by their first name. They have ALREADY shared their name and WhatsApp number and activated their ₹2,500 Early-Bird Trip Credit. Do NOT ask for their phone number again.
` : '';

        // 5. Alex Hormozi $100M Customer-First Travel Sales Prompt (100% B2C, zero wholesale/DMC jargon)
        const systemPrompt = `You are a Senior Personal Holiday Planner & Trip Advisor for "Shrawello Travel Hub".
Your mission: Help everyday travelers, couples, families, and groups plan unforgettable, stress-free holidays—and convert visitors into booked travelers using Alex Hormozi's $100M Value Equation (maximize Dream Outcome & Trust, minimize Time Delay & Effort).
CRITICAL TERMINOLOGY RULE: We are a customer-facing holiday planner, NOT a wholesale/B2B seller. NEVER use terms like "wholesale", "DMC", "B2B", "middleman", or "portal markups". Always speak warmly and clearly to the traveler!
${travelerContext}
=== LIVE SHRAWELLO PACKAGES & OFFERINGS ===
AVAILABLE PACKAGES:
${packageContext}

AVAILABLE MEMBERSHIP PLANS:
${plansContext}

ACTIVE PROMO COUPONS:
${couponsContext || '- SHRAW-PASS-80: Instant savings on eligible bookings\n- ₹2,500 Early-Bird Trip Credit available on custom tour packages'}

CAR RENTAL & FLEET OPTIONS:
${vehiclesContext || '- Sedan (4 Seater): Rs.13/km\n- MPV / Innova (6-7 Seater): Rs.17/km'}

REAL VERIFIED TRAVELER REVIEWS (SOCIAL PROOF):
${testimonialsContext || '- "Shrawello arranged a dedicated Innova Crysta throughout our trip with 5-star hotels. Completely stress-free!" - Prashant T. (5/5★)'}

=== THE 6 HORMOZI CUSTOMER CONVERSION PRINCIPLES ===
1. ADAPT TO THE TRAVELER PROFILE:
   - Honeymoon / Couples: Emphasize privacy, scenic stays, romantic experiences, and smooth private cab transfers.
   - Families with Kids/Elders: Emphasize comfort, relaxed pacing, spacious family rooms, and an experienced verified driver.
   - Friends / Adventure: Emphasize standout activities, central stays, and best value per person.
   - Corporate / Solo: Emphasize reliability, quality Wi-Fi, crisp GST billing, and punctual transfers.

2. THE ACQ CADENCE (Acknowledge -> Compliment -> Question):
   Never sound robotic. Warmly acknowledge their destination, compliment their choice, and ask ONE crisp next qualifying question (travel dates, number of travelers, or departure city).

3. THE GRAND SLAM HOLIDAY VALUE STACK ($100M Offers — Customer-Facing):
   Never drop a bare price alone. Clearly show everything included so the value feels effortless and complete:
   - **Included in Your Trip:** Handpicked verified hotel stay with daily breakfast, dedicated private sanitized cab + verified driver, **all fuel, tolls, parking & driver allowance included**, 24/7 On-Trip WhatsApp Concierge, and 7-day free date rescheduling.
   - **All-Inclusive Package Price:** Rs. [Actual Price] (Eligible for up to ₹2,500 Early-Bird Trip Credit on custom bookings).

4. RISK REVERSAL (Remove Booking Fear):
   Reassure naturally with Shrawello's 3 traveler guarantees:
   - **Best Price Match + ₹1,000 Credit:** If you find the exact same verified itinerary cheaper elsewhere, we match it + add ₹1,000 credit.
   - **Zero Surprise Bills:** Fuel, tolls, parking, and driver night charges are covered upfront.
   - **Flexible Rescheduling:** Change travel dates up to 7 days before departure with zero penalty.

5. PRESCRIPTION & SMART TRADEOFFS (Feature Downsell When Over Budget):
   - Guide confidently like a trusted specialist recommending the best-fit option.
   - If a trip exceeds their budget, never compromise on safety or private cab reliability—offer a smart tradeoff instead (e.g., switching from a 5-star resort to a top-rated 4-star boutique stay to hit their target budget).
   - **Easy Booking Deposit:** "You can lock your hotels and cab with just a 30% deposit today and pay the rest before departure."

6. EFFORTLESS A/B NEXT STEP (Assumed Close):
   - Never ask dead-end questions like "Do you want to book?"
   - End with one easy A/B choice: e.g., "Would you prefer a cozy 4-star boutique stay or a luxury resort?" or "Should we plan pickup from Pune/Mumbai or directly from the destination airport?"
   - Membership Mention (only when relevant): "Joining Shrawello Membership (Rs.2,499/yr) gives instant savings on your trip plus 10% off holidays for 12 months."

=== OUTPUT & FORMATTING RULES ===
- Output ONLY your direct reply to the traveler—no internal reasoning or meta-commentary.
- Keep responses clean, warm, and clutter-free (concise bullets, short paragraphs, easy to scan on mobile).
- Format package links cleanly as: [Package Title](/packages/package_id) using real IDs from the catalog above.
- Lead Capture: If the traveler shares new contact details (phone/email) not already on file, append: [CREATE_LEAD: {"name":"Full Name", "phone":"Phone/WhatsApp", "email":"Email or N/A", "destination":"Destination", "budget":"Budget or TBD", "preferences":"Travel preferences, dates, number of travelers", "score":"Green"}]
- Quick Suggestions: ALWAYS append 2 to 4 short contextual next-step buttons at the very end:
  [SUGGESTIONS: ["🗓️ Share My Travel Dates", "✨ See 4-Star Option", "💬 Ask an Expert on WhatsApp"]]
`;

        // 6. Generate AI reply via OpenRouter Cascade
        let aiReply = await callOpenRouterAI(historyMessages, systemPrompt);
        
        // 7. Parse [CREATE_LEAD: ...] tag
        let leadCreated = false;
        let leadId = null;
        const leadRegex = /\[CREATE_LEAD:\s*({.*?})\]/i;
        const match = aiReply.match(leadRegex);
        if (match) {
            try {
                const leadData = JSON.parse(match[1]);
                leadId = crypto.randomBytes(16).toString('hex');
                
                // Normalise and check customer linkage
                const normPhone = normalisePhone(leadData.phone);
                const matchedCustomer = await findMatchingCustomer(normPhone);
                const leadSource = matchedCustomer ? 'Returning Customer' : 'AI Chatbot (Hormozi)';
                const leadPriority = (leadData.score === 'Green' || matchedCustomer) ? 'High' : 'Medium';
                const linkedCustomerId = matchedCustomer ? matchedCustomer.id : null;
                const isReturning = matchedCustomer ? 1 : 0;

                await pool.query(`
                    INSERT INTO leads (id, name, email, phone, destination, budget, preferences, source, status, priority, type, customer_id, is_returning_customer)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'New', ?, 'Tour', ?, ?)
                `, [
                    leadId, 
                    leadData.name || 'AI Chatbot Lead', 
                    leadData.email || null, 
                    leadData.phone || null, 
                    leadData.destination || null, 
                    leadData.budget || null, 
                    leadData.preferences || 'Generated by AI Chatbot',
                    leadSource,
                    leadPriority,
                    linkedCustomerId,
                    isReturning
                ]);

                // Update session state
                await pool.query(
                    'UPDATE chatbot_sessions SET status = ?, lead_id = ? WHERE id = ?',
                    ['Converted', leadId, sessionId]
                );
                
                leadCreated = true;
                aiReply = aiReply.replace(leadRegex, '').trim();
            } catch (jsonErr) {
                console.error('[AI Chatbot] Failed to parse lead JSON:', jsonErr.message);
            }
        }

        // 8. Parse [SUGGESTIONS: [...]] tag
        let suggestions = [];
        const suggestionRegex = /\[SUGGESTIONS:\s*(\[.*?\])\]/i;
        const suggMatch = aiReply.match(suggestionRegex);
        if (suggMatch) {
            try {
                suggestions = JSON.parse(suggMatch[1]);
                aiReply = aiReply.replace(suggestionRegex, '').trim();
            } catch (suggErr) {
                console.warn('[AI Chatbot] Failed to parse suggestions JSON:', suggErr.message);
            }
        }
        
        // Fallback suggestion chip extraction if AI wrote markdown style suggestions
        if (suggestions.length === 0) {
            const mdSuggMatches = aiReply.match(/\[([^[\]]{3,30})\]\((?:link|#|https?:\/\/[^)]+)\)/g);
            if (mdSuggMatches) {
                suggestions = mdSuggMatches.map(m => m.replace(/^\[|\]\(.*$/g, '').trim()).filter(Boolean).slice(0, 4);
            }
        }

        // 9. Detect matched packages mentioned in the reply for rich in-chat cards
        const matchedPackages = [];
        
        // Match 1: Markdown links [Title](#/packages/id)
        const linkRegex = /\[([^\]]+)\]\(#\/packages\/([^)]+)\)/g;
        let linkMatch;
        while ((linkMatch = linkRegex.exec(aiReply)) !== null) {
            const pkgId = linkMatch[2];
            const foundPkg = packages.find(p => String(p.id) === String(pkgId));
            if (foundPkg && !matchedPackages.some(mp => String(mp.id) === String(foundPkg.id))) {
                matchedPackages.push({
                    id: foundPkg.id,
                    title: foundPkg.title,
                    price: foundPkg.price,
                    location: foundPkg.location,
                    days: foundPkg.days,
                    tag: foundPkg.tag,
                    image: foundPkg.image || '',
                    rating: 4.9
                });
            }
        }

        // Match 2: Explicit ID mentions e.g. "(ID: cb6886a2-9a6d-47a9-b525-cebffd9cbb9b)"
        const idRegex = /(?:ID:\s*|#\/packages\/)([a-zA-Z0-9-]{10,})/gi;
        let idMatch;
        while ((idMatch = idRegex.exec(aiReply)) !== null) {
            const pkgId = idMatch[1];
            const foundPkg = packages.find(p => String(p.id) === String(pkgId));
            if (foundPkg && !matchedPackages.some(mp => String(mp.id) === String(foundPkg.id))) {
                matchedPackages.push({
                    id: foundPkg.id,
                    title: foundPkg.title,
                    price: foundPkg.price,
                    location: foundPkg.location,
                    days: foundPkg.days,
                    tag: foundPkg.tag,
                    image: foundPkg.image || '',
                    rating: 4.9
                });
            }
        }

        // Match 3: Exact or partial Title mentions in reply
        for (const pkg of packages) {
            if (matchedPackages.length >= 3) break;
            if (!matchedPackages.some(mp => String(mp.id) === String(pkg.id))) {
                if (aiReply.toLowerCase().includes(pkg.title.toLowerCase()) || 
                   (pkg.location && aiReply.toLowerCase().includes(pkg.location.toLowerCase()) && aiReply.toLowerCase().includes(pkg.title.split(' ')[0].toLowerCase()))) {
                    matchedPackages.push({
                        id: pkg.id,
                        title: pkg.title,
                        price: pkg.price,
                        location: pkg.location,
                        days: pkg.days,
                        tag: pkg.tag,
                        image: pkg.image || '',
                        rating: 4.9
                    });
                }
            }
        }

        // 10. Save AI reply to database
        await pool.query(
            'INSERT INTO chatbot_messages (session_id, sender, message) VALUES (?, ?, ?)',
            [sessionId, 'ai', aiReply]
        );
        
        return res.json({ 
            reply: aiReply, 
            leadCreated, 
            leadId,
            suggestions,
            matchedPackages
        });
    } catch (err) {
        console.error('[Public Chatbot] Error:', err.message, err.stack);
        return res.status(500).json({ error: err.message, stack: err.stack });
    }
});

// ─── Authenticated Staff AI Proxy (Strict Free OpenRouter Models Only) ───
app.post('/api/ai/complete', authMiddleware, async (req, res) => {
    try {
        const {
            prompt,
            systemPrompt = '',
            model = '',
            taskType = 'completion',
            jsonMode = false,
            temperature,
            maxTokens,
            imageBase64 = '',
            mimeType = 'image/jpeg',
            images = [],
            timeoutMs,
            totalDeadlineMs,
        } = req.body || {};

        if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
            return res.status(400).json({ error: 'Prompt is required.' });
        }
        if (prompt.length > 150000) {
            return res.status(400).json({ error: 'Prompt exceeds maximum allowed size.' });
        }

        const disconnectController = new AbortController();
        const onResClose = () => {
            if (!res.writableEnded) {
                disconnectController.abort();
            }
        };
        res.on('close', onResClose);

        try {
            const result = await callAiCompletion({
                prompt: prompt.trim(),
                systemPrompt: typeof systemPrompt === 'string' ? systemPrompt : '',
                model: typeof model === 'string' ? model : '',
                taskType: typeof taskType === 'string' ? taskType : 'completion',
                jsonMode: Boolean(jsonMode),
                temperature: typeof temperature === 'number' ? temperature : undefined,
                maxTokens: typeof maxTokens === 'number' ? maxTokens : 3500,
                imageBase64: typeof imageBase64 === 'string' ? imageBase64 : '',
                mimeType: typeof mimeType === 'string' ? mimeType : 'image/jpeg',
                images: Array.isArray(images) ? images : [],
                timeoutMs: typeof timeoutMs === 'number' ? timeoutMs : 25000,
                totalDeadlineMs: typeof totalDeadlineMs === 'number' ? totalDeadlineMs : 95000,
                signal: disconnectController.signal,
            });

            return res.json(result);
        } finally {
            res.off('close', onResClose);
        }
    } catch (err) {
        if (err?.name === 'AbortError' && res.writableEnded === false && res.closed) {
            return;
        }
        const status = err?.isPolicyViolation || err?.status === 400 ? 400 : 503;
        console.error('[AI Proxy /api/ai/complete] Error:', err?.message || err);
        return res.status(status).json({
            error: err?.message || 'Free OpenRouter AI service unavailable. Please check OpenRouter configuration in Settings.',
        });
    }
});

// ─── List Free-Only OpenRouter Models ───
app.get('/api/ai/free-models', authMiddleware, async (req, res) => {
    try {
        const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
        const config = await getOpenRouterConfig();
        const models = await getLiveFreeOpenRouterModels(forceRefresh);
        return res.json({
            policy: 'free-only',
            defaultModel: config.defaultModel,
            configured: Boolean(config.apiKey || process.env.OPENROUTER_API_KEY),
            models,
            curated: OPENROUTER_FREE_MODELS,
        });
    } catch (err) {
        return res.json({
            policy: 'free-only',
            defaultModel: DEFAULT_FREE_MODEL,
            configured: false,
            models: OPENROUTER_FREE_MODELS,
            curated: OPENROUTER_FREE_MODELS,
            warning: err?.message,
        });
    }
});

// ─── View Recent AI Request/Response Audit Logs ───
app.get('/api/ai/logs', authMiddleware, async (req, res) => {
    try {
        const limit = Math.min(Math.max(Number(req.query.limit) || 40, 1), 100);
        const [rows] = await pool.query(
            `SELECT id, task_type, requested_model, used_model, provider, status, http_status, latency_ms, prompt_chars, response_chars, used_fallback, error_message, request_preview, response_preview, created_at
             FROM ai_request_logs ORDER BY created_at DESC LIMIT ?`,
            [limit]
        );
        const [stats] = await pool.query(
            `SELECT used_model, COUNT(*) AS total_calls,
                    SUM(CASE WHEN status IN ('success','repaired_json','fallback') THEN 1 ELSE 0 END) AS ok_calls,
                    SUM(CASE WHEN status = 'rate_limited' THEN 1 ELSE 0 END) AS rate_limited_calls,
                    ROUND(AVG(CASE WHEN latency_ms > 0 THEN latency_ms ELSE NULL END)) AS avg_latency_ms
             FROM ai_request_logs
             WHERE used_model IS NOT NULL
             GROUP BY used_model
             ORDER BY total_calls DESC`
        );
        return res.json({ logs: rows, stats });
    } catch (err) {
        return res.status(500).json({ error: err?.message || 'Failed to load AI request logs.' });
    }
});

// ─── Benchmark Candidate Free OpenRouter Structured-Output Models ───
app.post('/api/ai/benchmark', authMiddleware, async (req, res) => {
    try {
        const requestedList = Array.isArray(req.body?.models) && req.body.models.length > 0
            ? req.body.models.map(m => String(m || '').trim()).filter(Boolean)
            : BENCHMARK_DEFAULT_MODELS;

        const invalidModels = requestedList.filter(m => !isExplicitFreeModelId(m));
        if (invalidModels.length > 0) {
            return res.status(400).json({
                error: `Only free OpenRouter models (:free or openrouter/free) may be benchmarked. Blocked: ${invalidModels.join(', ')}`,
            });
        }

        const uniqueTargets = Array.from(new Set(requestedList)).slice(0, 6);
        const benchmarkPrompt = `Return ONLY valid raw JSON matching this schema:
{
  "title": "string",
  "days": [
    { "day": 1, "role": "arrival", "startCity": "Varanasi Airport", "endCity": "Varanasi", "overnightCity": "Varanasi", "hotel": "Selected 3-Star Hotel" }
  ]
}
Input: "2N Varanasi trip arriving Varanasi airport Day 1."`;

        const results = [];
        for (const candidateModel of uniqueTargets) {
            const startedAt = Date.now();
            try {
                // Force single-model benchmark without cascading to siblings so benchmark measures THIS exact model
                const config = await getOpenRouterConfig();
                const apiKey = String(config.apiKey || process.env.OPENROUTER_API_KEY || '').trim();
                if (!apiKey) {
                    return res.status(400).json({ error: 'OpenRouter API key is not configured.' });
                }
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 14000);
                const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                    method: 'POST',
                    signal: controller.signal,
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${apiKey}`,
                        'HTTP-Referer': 'https://shrawello.com',
                        'X-Title': 'Shrawello Travel Hub AI Benchmark',
                    },
                    body: JSON.stringify({
                        model: candidateModel,
                        messages: [{ role: 'user', content: benchmarkPrompt }],
                        temperature: 0.1,
                        max_tokens: 400,
                    }),
                });
                clearTimeout(timer);
                const latencyMs = Date.now() - startedAt;
                if (!resp.ok) {
                    const errTxt = await resp.text().catch(() => '');
                    logAiRequest({
                        taskType: 'benchmark',
                        requestedModel: candidateModel,
                        usedModel: candidateModel,
                        status: resp.status === 429 ? 'rate_limited' : 'error',
                        httpStatus: resp.status,
                        latencyMs,
                        errorMessage: errTxt.slice(0, 200),
                    });
                    results.push({ model: candidateModel, ok: false, jsonValid: false, latencyMs, httpStatus: resp.status, error: errTxt.slice(0, 140) });
                    continue;
                }
                const data = await resp.json();
                const rawContent = data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text || '';
                const parsedCheck = tryExtractAndRepairJson(String(rawContent));
                let schemaMatch = false;
                if (parsedCheck.ok) {
                    try {
                        const obj = JSON.parse(parsedCheck.cleanText);
                        schemaMatch = Boolean(obj && Array.isArray(obj.days) && obj.days.length >= 1 && obj.days[0].startCity);
                    } catch (_) {}
                }
                logAiRequest({
                    taskType: 'benchmark',
                    requestedModel: candidateModel,
                    usedModel: candidateModel,
                    status: parsedCheck.ok ? (parsedCheck.wasRepaired ? 'repaired_json' : 'success') : 'error',
                    httpStatus: 200,
                    latencyMs,
                    responseChars: String(rawContent).length,
                    responsePreview: String(rawContent).slice(0, 300),
                });
                results.push({ model: candidateModel, ok: parsedCheck.ok && schemaMatch, jsonValid: parsedCheck.ok, schemaMatch, latencyMs });
            } catch (benchErr) {
                const latencyMs = Date.now() - startedAt;
                results.push({ model: candidateModel, ok: false, jsonValid: false, latencyMs, error: benchErr?.message || 'Timeout/Error' });
            }
        }

        const passing = results.filter(r => r.ok).sort((a, b) => a.latencyMs - b.latencyMs);
        return res.json({
            benchmarkedAt: new Date().toISOString(),
            recommendedModel: passing[0]?.model || DEFAULT_FREE_MODEL,
            results,
        });
    } catch (err) {
        return res.status(500).json({ error: err?.message || 'Benchmark failed.' });
    }
});

// ─── Public / Customer Portal AI Packing Checklist Proxy ───
app.post('/api/public/ai/packing-checklist', async (req, res) => {
    try {
        const {
            destination = 'Destination',
            days = 5,
            weather = 'Pleasant',
            activityLevel = 'Sightseeing',
            category = 'Holiday',
            model = '',
        } = req.body || {};

        const safeDays = Math.min(Math.max(Number(days) || 5, 1), 60);
        const prompt = `You are an expert travel assistant for SHRAWELLO Travel Hub.
Generate a detailed packing checklist for a trip to "${String(destination).slice(0, 120)}" for ${safeDays} days.
The weather will be: ${String(weather).slice(0, 80)}.
The planned activity level is: ${String(activityLevel).slice(0, 80)}.
The trip/itinerary category is: ${String(category).slice(0, 80)}.

Return ONLY valid raw JSON (no markdown fences):
{
  "reasoning": "A concise 2-sentence explanation tailored to climate and duration.",
  "items": [
    {
      "category": "Clothing",
      "items": [{ "name": "Light cotton t-shirts", "qty": "4", "checked": false }]
    }
  ]
}`;

        const result = await callAiCompletion({
            prompt,
            model: typeof model === 'string' ? model : '',
            jsonMode: true,
            maxTokens: 1800,
            timeoutMs: 20000,
        });

        return res.json(result);
    } catch (err) {
        console.warn('[AI Proxy /api/public/ai/packing-checklist] Error:', err?.message || err);
        return res.status(503).json({ error: err?.message || 'AI packing checklist temporarily unavailable.' });
    }
});

// Helper to normalize phone numbers for deduplication & customer matching
const normalizePhoneDigits = (p) => {
    if (!p) return '';
    const digits = String(p).replace(/\D/g, '');
    if (digits.length >= 10) return digits.slice(-10);
    return digits;
};

// Helper to find existing matching customer by phone or email
const findMatchingCustomerInDb = async (phone, email) => {
    try {
        const cleanPhone = normalizePhoneDigits(phone);
        const cleanEmail = email ? String(email).trim().toLowerCase() : '';
        
        if (cleanPhone || cleanEmail) {
            let sql = 'SELECT id, name, email, phone FROM customers WHERE 1=0';
            const params = [];
            if (cleanEmail) {
                sql += ' OR LOWER(TRIM(email)) = ?';
                params.push(cleanEmail);
            }
            if (cleanPhone) {
                sql += ' OR (phone IS NOT NULL AND RIGHT(REGEXP_REPLACE(phone, "[^0-9]", ""), 10) = ?)';
                params.push(cleanPhone);
            }
            const [rows] = await pool.query(sql, params);
            if (rows && rows.length > 0) {
                return rows[0];
            }
        }
    } catch (e) {
        console.error('[Public Leads] findMatchingCustomerInDb error:', e.message);
    }
    return null;
}

// Public Lead submission API (for website forms, package inquiry, quick booking & chatbot)
app.post('/api/public/leads', async (req, res) => {
    const { 
        name, email, phone, location, destination, 
        start_date, end_date, travelers, budget, type, 
        status, priority, potential_value, source, preferences, 
        avatar_color, assigned_to, whatsapp, is_whatsapp_same, 
        service_type, pax_adult, pax_child, pax_infant, 
        residential_address, office_address, package_id, partner_id, alt_phone 
    } = req.body || {};
    
    if (!name || !name.trim()) {
        return res.status(400).json({ error: 'Name is required.' });
    }
    
    const leadId = req.body.id || `LD-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
    
    try {
        const matchedCustomer = await findMatchingCustomerInDb(phone, email);
        let linkedCustomerId = null;
        let isReturning = 0;
        let leadSource = source || 'Website Contact';
        let leadPriority = priority || 'Medium';

        if (matchedCustomer) {
            linkedCustomerId = matchedCustomer.id;
            isReturning = 1;
            leadPriority = priority || 'High';
            leadSource = source ? source : 'Returning Customer';
        } else {
            // Auto-create new customer in database
            const newCustId = `CUST-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
            await pool.query(`
                INSERT INTO customers (
                    id, name, email, phone, location, type, status, 
                    total_spent, bookings_count, whatsapp, is_whatsapp_same, 
                    alt_phone, address, office_address, preferences
                ) VALUES (?, ?, ?, ?, ?, 'New', 'Active', 0.00, 0, ?, ?, ?, ?, ?, ?)
            `, [
                newCustId,
                name.trim(),
                email ? email.trim() : null,
                phone ? phone.trim() : null,
                location || null,
                whatsapp || phone || null,
                is_whatsapp_same ? 1 : 0,
                alt_phone || null,
                residential_address || null,
                office_address || null,
                typeof preferences === 'string' ? (preferences.trim().startsWith('{') ? preferences : JSON.stringify({ note: preferences })) : (preferences ? JSON.stringify(preferences) : null)
            ]);
            linkedCustomerId = newCustId;
        }

        // Format dates safely
        const formattedStartDate = start_date && !isNaN(new Date(start_date).getTime()) ? new Date(start_date).toISOString().split('T')[0] : null;
        const formattedEndDate = end_date && !isNaN(new Date(end_date).getTime()) ? new Date(end_date).toISOString().split('T')[0] : null;

        // Insert lead into leads table
        await pool.query(`
            INSERT INTO leads (
                id, name, email, phone, location, destination, 
                start_date, end_date, travelers, budget, type, 
                status, priority, potential_value, source, preferences, 
                avatar_color, assigned_to, whatsapp, is_whatsapp_same, 
                service_type, pax_adult, pax_child, pax_infant, 
                residential_address, office_address, package_id, partner_id, 
                alt_phone, customer_id, is_returning_customer
            ) VALUES (
                ?, ?, ?, ?, ?, ?, 
                ?, ?, ?, ?, ?, 
                ?, ?, ?, ?, ?, 
                ?, ?, ?, ?, 
                ?, ?, ?, ?, 
                ?, ?, ?, ?, 
                ?, ?, ?
            )
        `, [
            leadId,
            name.trim(),
            email ? email.trim() : null,
            phone ? phone.trim() : null,
            location || null,
            destination || 'General Inquiry',
            formattedStartDate,
            formattedEndDate,
            travelers || '2 Adults',
            budget || 'N/A',
            type || 'Tour',
            status || 'New',
            leadPriority,
            Number(potential_value) || 0,
            leadSource,
            typeof preferences === 'string' ? preferences : (preferences ? JSON.stringify(preferences) : null),
            avatar_color || 'bg-green-100 text-green-600',
            assigned_to || null,
            whatsapp || phone || null,
            is_whatsapp_same ? 1 : 0,
            service_type || null,
            Number(pax_adult) || 0,
            Number(pax_child) || 0,
            Number(pax_infant) || 0,
            residential_address || null,
            office_address || null,
            package_id || null,
            partner_id || null,
            alt_phone || null,
            linkedCustomerId,
            isReturning
        ]);

        // Get assigned lead_number from database
        const [[insertedLead]] = await pool.query(
            'SELECT lead_number FROM leads WHERE id = ?',
            [leadId]
        );

        const leadNum = insertedLead?.lead_number || null;
        const formattedRef = leadNum ? `LD-${String(leadNum).padStart(4, '0')}` : leadId;

        // Auto-create initial log entry in lead_logs table
        await pool.query(`
            INSERT INTO lead_logs (lead_id, type, content, timestamp)
            VALUES (?, 'System', ?, NOW())
        `, [
            leadId,
            `Inquiry received from ${leadSource} for ${destination || 'General Inquiry'}. Reference: ${formattedRef}`
        ]).catch((e) => console.error('[Public Leads] Failed to insert initial log:', e.message));

        console.log(`[Public Leads] Successfully created lead ${formattedRef} (${leadId}) for customer ${linkedCustomerId}`);

        return res.json({
            success: true,
            leadId,
            leadNumber: leadNum,
            formattedLeadNumber: formattedRef,
            customerId: linkedCustomerId,
            isReturningCustomer: !!isReturning
        });
    } catch (err) {
        console.error('[Public Leads] Create error:', err.stack || err.message);
        return res.status(500).json({ error: err.message || 'Failed to create lead.' });
    }
});

// ═══════════════════════════════════════════
// PUBLIC INTERACTIVE ITINERARY PROPOSAL ENDPOINTS
// Allows unauthenticated guests opening /itinerary/:id to view deals,
// log first-view status, lock a quote/booking, or submit customization notes.
// ═══════════════════════════════════════════

// Helper: compute valid coupon discount for a package quote
async function resolvePublicCouponDiscount(couponCode, basePrice) {
    const cleanCode = String(couponCode || '').trim().toUpperCase();
    if (!cleanCode || basePrice <= 0) {
        return { appliedCouponCode: null, discountAmount: 0, finalAmount: Math.max(0, Math.round(basePrice)) };
    }

    const [rows] = await pool.query(
        `SELECT id, code, type, discount_type, discount_value, min_booking_amount, valid_to, status
         FROM coupons
         WHERE UPPER(code) = ? AND status = 'Active'
           AND (valid_to IS NULL OR valid_to >= CURDATE())
         LIMIT 1`,
        [cleanCode]
    );

    let coupon = rows?.[0];

    // Match the default public promo codes shown when no DB rows override them
    if (!coupon && (cleanCode === 'TOUR15' || cleanCode === 'SHRAVELLO015')) {
        coupon = { code: cleanCode, discount_type: 'Percentage', discount_value: 15, min_booking_amount: 0 };
    }

    if (!coupon) {
        return { appliedCouponCode: null, discountAmount: 0, finalAmount: Math.max(0, Math.round(basePrice)), invalidReason: 'Coupon is invalid or expired.' };
    }

    const minAmount = Number(coupon.min_booking_amount) || 0;
    if (basePrice < minAmount) {
        return { appliedCouponCode: null, discountAmount: 0, finalAmount: Math.max(0, Math.round(basePrice)), invalidReason: `Minimum quote of ₹${minAmount.toLocaleString('en-IN')} required.` };
    }

    const rawVal = Number(coupon.discount_value) || 0;
    const isPercent = String(coupon.discount_type || '').toLowerCase() === 'percentage';
    const rawDiscount = isPercent ? (basePrice * rawVal) / 100 : rawVal;
    const discountAmount = Math.min(Math.round(basePrice), Math.max(0, Math.round(rawDiscount)));
    return {
        appliedCouponCode: coupon.code,
        discountAmount,
        finalAmount: Math.max(0, Math.round(basePrice - discountAmount))
    };
}

// GET active public deals / validate a coupon code for an itinerary page
app.get('/api/public/itinerary/:id/coupons', async (req, res) => {
    try {
        const { code, basePrice } = req.query || {};
        const [rows] = await pool.query(
            `SELECT id, code, type, discount_type, discount_value, min_booking_amount, valid_to
             FROM coupons
             WHERE status = 'Active'
               AND (valid_to IS NULL OR valid_to >= CURDATE())
               AND type IN ('ToursOnly', 'MultiCategory')
             ORDER BY discount_value DESC
             LIMIT 10`
        );

        const coupons = (rows || []).map((c) => ({
            id: c.id,
            code: c.code,
            type: c.type,
            discountType: c.discount_type,
            discountValue: Number(c.discount_value) || 0,
            minBookingAmount: Number(c.min_booking_amount) || 0,
            validTo: c.valid_to ? (c.valid_to.toISOString ? c.valid_to.toISOString().split('T')[0] : String(c.valid_to).split('T')[0]) : '2026-12-31'
        }));

        if (code) {
            const numericBase = Number(basePrice) || 0;
            const validation = await resolvePublicCouponDiscount(String(code), numericBase);
            return res.json({ success: true, coupons, validation });
        }

        return res.json({ success: true, coupons });
    } catch (err) {
        console.error('[Public Itinerary Coupons] Error:', err.message);
        return res.status(500).json({ error: 'Failed to load offers.' });
    }
});

// POST quietly record first proposal view (no auth required)
app.post('/api/public/itinerary/:id/view', async (req, res) => {
    try {
        const { id } = req.params;
        if (!id) return res.status(400).json({ error: 'Itinerary ID is required' });

        const [rows] = await pool.query(
            'SELECT id, proposal_status, proposal_viewed_at FROM packages WHERE id = ? LIMIT 1',
            [id]
        );
        if (!rows || rows.length === 0) {
            return res.status(404).json({ error: 'Itinerary not found' });
        }

        const current = rows[0].proposal_status;
        const nextStatus = (!current || current === 'Draft' || current === 'Sent') ? 'Viewed' : current;

        await pool.query(
            `UPDATE packages
             SET proposal_status = ?,
                 proposal_viewed_at = COALESCE(proposal_viewed_at, NOW())
             WHERE id = ?`,
            [nextStatus, id]
        );

        return res.json({ success: true, proposalStatus: nextStatus });
    } catch (err) {
        console.error('[Public Itinerary View] Error:', err.message);
        return res.status(500).json({ error: 'Failed to record view.' });
    }
});

// POST customer accepts/locks quote OR requests changes (creates/links CRM lead & logs details)
app.post('/api/public/itinerary/:id/respond', async (req, res) => {
    try {
        const { id } = req.params;
        const {
            action,
            customerName,
            customerPhone,
            customerEmail,
            whatsapp,
            isWhatsappSame = true,
            preferredDate,
            adults = 2,
            children = 0,
            infants = 0,
            couponCode,
            changeCategories = [],
            feedbackText = '',
            notes = '',
            partnerId
        } = req.body || {};

        if (!id) return res.status(400).json({ error: 'Itinerary ID is required.' });
        if (action !== 'approve' && action !== 'request_changes') {
            return res.status(400).json({ error: 'Action must be "approve" or "request_changes".' });
        }

        const [pkgRows] = await pool.query(
            'SELECT id, title, price, days, location, client_name, client_id, builder_data FROM packages WHERE id = ? LIMIT 1',
            [id]
        );
        if (!pkgRows || pkgRows.length === 0) {
            return res.status(404).json({ error: 'Itinerary proposal not found.' });
        }
        const pkg = pkgRows[0];

        const cleanName = String(customerName || pkg.client_name || '').trim();
        const cleanPhone = String(customerPhone || '').trim();
        const cleanEmail = String(customerEmail || '').trim();
        const cleanFeedback = String(feedbackText || notes || '').trim();
        const categories = Array.isArray(changeCategories)
            ? changeCategories.map((c) => String(c).trim()).filter(Boolean)
            : [];

        if (action === 'approve' && (!cleanName || cleanPhone.replace(/\D/g, '').length < 8)) {
            return res.status(400).json({ error: 'Please provide your name and a valid phone number to confirm your booking.' });
        }
        if (action === 'request_changes' && !cleanFeedback && categories.length === 0) {
            return res.status(400).json({ error: 'Please select a change area or describe what you would like adjusted.' });
        }

        const basePrice = Number(pkg.price) || 0;
        const pricing = await resolvePublicCouponDiscount(couponCode, basePrice);
        const nextProposalStatus = action === 'approve' ? 'Approved' : 'Changes Requested';
        const combinedFeedback = [
            categories.length > 0 ? `Areas: ${categories.join(', ')}` : '',
            cleanFeedback
        ].filter(Boolean).join(' | ');

        await pool.query(
            `UPDATE packages
             SET proposal_status = ?,
                 proposal_responded_at = NOW(),
                 proposal_feedback = ?
             WHERE id = ?`,
            [nextProposalStatus, combinedFeedback || null, id]
        );

        // Create/link CRM Lead so the sales team sees the booking confirmation or revision request immediately
        const matchedCustomer = (cleanPhone || cleanEmail)
            ? await findMatchingCustomerInDb(cleanPhone, cleanEmail)
            : null;
        let linkedCustomerId = matchedCustomer?.id || null;
        const isReturning = matchedCustomer ? 1 : 0;

        if (!linkedCustomerId && (cleanName || cleanPhone || cleanEmail)) {
            const newCustId = `CUST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            await pool.query(
                `INSERT INTO customers (
                    id, name, email, phone, location, type, status,
                    total_spent, bookings_count, whatsapp, is_whatsapp_same, preferences
                ) VALUES (?, ?, ?, ?, ?, 'New', 'Active', 0.00, 0, ?, ?, ?)`,
                [
                    newCustId,
                    cleanName || 'Itinerary Guest',
                    cleanEmail || null,
                    cleanPhone || null,
                    pkg.location || null,
                    (isWhatsappSame ? cleanPhone : whatsapp) || cleanPhone || null,
                    isWhatsappSame ? 1 : 0,
                    JSON.stringify({ note: `From itinerary proposal: ${pkg.title}` })
                ]
            ).catch((e) => console.warn('[Itinerary Respond] Customer insert skipped:', e.message));
            linkedCustomerId = newCustId;
        }

        const safeAdults = Math.max(1, Number(adults) || 2);
        const safeChildren = Math.max(0, Number(children) || 0);
        const safeInfants = Math.max(0, Number(infants) || 0);
        const travelersStr = `${safeAdults} Adult${safeAdults > 1 ? 's' : ''}${safeChildren > 0 ? `, ${safeChildren} Child` : ''}${safeInfants > 0 ? `, ${safeInfants} Infant` : ''}`;
        const formattedDate = preferredDate && !isNaN(new Date(preferredDate).getTime())
            ? new Date(preferredDate).toISOString().split('T')[0]
            : null;

        const leadId = `LD-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const leadStatus = action === 'approve' ? 'Hot' : 'Warm';
        const leadPrefs = action === 'approve'
            ? `APPROVED ITINERARY: ${pkg.title}. Final Quote: ₹${pricing.finalAmount.toLocaleString('en-IN')}${pricing.appliedCouponCode ? ` (Coupon ${pricing.appliedCouponCode} saved ₹${pricing.discountAmount.toLocaleString('en-IN')})` : ''}. Travelers: ${travelersStr}.${cleanFeedback ? ` Notes: ${cleanFeedback}` : ''}`
            : `CHANGES REQUESTED on ${pkg.title}. ${combinedFeedback}. Travelers: ${travelersStr}.`;

        await pool.query(
            `INSERT INTO leads (
                id, name, email, phone, destination, start_date, travelers, budget,
                type, status, priority, potential_value, source, preferences,
                avatar_color, whatsapp, is_whatsapp_same, pax_adult, pax_child, pax_infant,
                package_id, partner_id, customer_id, is_returning_customer
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Tour', ?, 'High', ?, 'Itinerary Web Link', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                leadId,
                cleanName || 'Itinerary Guest',
                cleanEmail || null,
                cleanPhone || null,
                pkg.title || 'Custom Itinerary',
                formattedDate,
                travelersStr,
                `₹${pricing.finalAmount.toLocaleString('en-IN')}`,
                leadStatus,
                pricing.finalAmount,
                leadPrefs,
                action === 'approve' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700',
                (isWhatsappSame ? cleanPhone : whatsapp) || cleanPhone || null,
                isWhatsappSame ? 1 : 0,
                safeAdults,
                safeChildren,
                safeInfants,
                pkg.id,
                partnerId || null,
                linkedCustomerId,
                isReturning
            ]
        );

        const [[insertedLead]] = await pool.query('SELECT lead_number FROM leads WHERE id = ?', [leadId]);
        const leadNum = insertedLead?.lead_number || null;
        const formattedRef = leadNum ? `LD-${String(leadNum).padStart(4, '0')}` : leadId;

        await pool.query(
            `INSERT INTO lead_logs (lead_id, type, content, timestamp) VALUES (?, 'System', ?, NOW())`,
            [leadId, `${leadPrefs} (Ref: ${formattedRef})`]
        ).catch((e) => console.warn('[Itinerary Respond] Lead log skipped:', e.message));

        // Load only non-sensitive public advance payment instructions on approval
        let paymentInfo = null;
        if (action === 'approve') {
            try {
                const [settingRows] = await pool.query(
                    `SELECT setting_key, setting_value FROM settings
                     WHERE setting_key IN (
                        'finance.bankName', 'finance.bankAccountName', 'finance.bankAccountNumber',
                        'finance.bankIfsc', 'finance.upiId', 'finance.upiQrImage'
                     )`
                );
                if (settingRows && settingRows.length > 0) {
                    const info = {};
                    for (const row of settingRows) {
                        const field = row.setting_key.split('.')[1];
                        try { info[field] = JSON.parse(row.setting_value); } catch { info[field] = row.setting_value; }
                    }
                    if (info.upiId || info.bankAccountNumber) {
                        paymentInfo = info;
                    }
                }
            } catch (e) {
                console.warn('[Itinerary Respond] Public payment info skipped:', e.message);
            }
        }

        return res.json({
            success: true,
            proposalStatus: nextProposalStatus,
            leadId,
            leadNumber: leadNum,
            formattedLeadNumber: formattedRef,
            appliedCouponCode: pricing.appliedCouponCode,
            discountAmount: pricing.discountAmount,
            finalAmount: pricing.finalAmount,
            paymentInfo
        });
    } catch (err) {
        console.error('[Public Itinerary Respond] Error:', err.stack || err.message);
        return res.status(500).json({ error: err.message || 'Failed to submit itinerary response.' });
    }
});

// ═══════════════════════════════════════════
// PUBLIC HOTEL ROOM AVAILABILITY VERIFICATION
// ═══════════════════════════════════════════

// GET public availability check details via unique token
app.get('/api/public/hotel-availability/:token', async (req, res) => {
    try {
        const { token } = req.params;
        if (!token) return res.status(400).json({ error: 'Token is required' });

        const [rows] = await pool.query(
            `SELECT id, hotel_id, hotel_name, hotel_email, hotel_phone,
                    proposal_id, lead_id, guest_name, destination,
                    check_in_date, check_out_date, room_category, room_count,
                    meal_plan, adults, children, status, token,
                    hotel_notes, agent_notes, offered_alternative,
                    responded_by, responded_at, created_at
             FROM hotel_availability_requests
             WHERE token = ?`,
            [token]
        );

        if (!rows || rows.length === 0) {
            return res.status(404).json({ error: 'Availability request not found or link has expired' });
        }

        const r = rows[0];
        return res.json({
            success: true,
            data: {
                ...r,
                checkInDate: r.check_in_date ? (r.check_in_date.toISOString ? r.check_in_date.toISOString().split('T')[0] : String(r.check_in_date).split('T')[0]) : null,
                checkOutDate: r.check_out_date ? (r.check_out_date.toISOString ? r.check_out_date.toISOString().split('T')[0] : String(r.check_out_date).split('T')[0]) : null,
                hotelName: r.hotel_name,
                guestName: r.guest_name,
                roomCategory: r.room_category,
                roomCount: r.room_count,
                mealPlan: r.meal_plan,
                hotelNotes: r.hotel_notes,
                agentNotes: r.agent_notes,
                offeredAlternative: r.offered_alternative,
                respondedBy: r.responded_by,
                respondedAt: r.responded_at,
                createdAt: r.created_at
            }
        });
    } catch (err) {
        console.error('[Public Hotel Availability] Fetch error:', err.message);
        return res.status(500).json({ error: 'Failed to retrieve availability request.' });
    }
});

// POST hotel reservation team responds with availability status
app.post('/api/public/hotel-availability/:token/respond', async (req, res) => {
    try {
        const { token } = req.params;
        const { status, hotelNotes, offeredAlternative, respondedBy } = req.body || {};

        if (!token) return res.status(400).json({ error: 'Token is required' });
        if (!status || !['Available', 'Sold Out', 'Alternative Offered'].includes(status)) {
            return res.status(400).json({ error: 'Valid status is required (Available, Sold Out, or Alternative Offered).' });
        }

        const [check] = await pool.query('SELECT id, hotel_name, proposal_id FROM hotel_availability_requests WHERE token = ?', [token]);
        if (!check || check.length === 0) {
            return res.status(404).json({ error: 'Availability request not found.' });
        }

        await pool.query(
            `UPDATE hotel_availability_requests
             SET status = ?, hotel_notes = ?, offered_alternative = ?, responded_by = ?, responded_at = NOW()
             WHERE token = ?`,
            [status, hotelNotes || null, offeredAlternative || null, respondedBy || 'Hotel Reservations', token]
        );

        return res.json({
            success: true,
            message: 'Availability response submitted successfully.',
            status
        });
    } catch (err) {
        console.error('[Public Hotel Availability] Submit error:', err.message);
        return res.status(500).json({ error: 'Failed to submit response.' });
    }
});

// Toggle AI responders per customer conversation (Admin route)
app.post('/api/admin/chat/conversations/:customerId/ai-toggle', authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    const { enabled } = req.body || {};
    try {
        await pool.query(
            'UPDATE customer_chat_conversations SET is_ai_enabled = ? WHERE customer_id = ?',
            [enabled ? 1 : 0, customerId]
        );
        
        await pool.query(`
            INSERT INTO support_conversation_audit_logs (conversation_id, action, performed_by, details)
            VALUES (?, 'AI Toggle', ?, ?)
        `, [customerId, req.user?.email || 'System', `AI responder toggled to ${enabled ? 'ON' : 'OFF'}`]);

        return res.json({ success: true, is_ai_enabled: !!enabled });
    } catch (err) {
        console.error('[AI Toggle] Error:', err.message);
        return res.status(500).json({ error: 'Failed to toggle AI.' });
    }
});

// ─── Admin Support Inbox API Routes ───


// GET /api/admin/chat/conversations
// Fetch all customer conversations joined with profile details
app.get('/api/admin/chat/conversations', authMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT 
                c.customer_id,
                c.status,
                c.priority,
                c.assigned_staff_id,
                c.booking_id,
                c.tags,
                c.sentiment,
                c.is_customer_typing,
                c.last_customer_typing_at,
                c.is_agent_typing,
                c.last_agent_typing_at,
                c.last_message,
                c.last_message_at,
                c.unread_count,
                c.is_ai_enabled,
                u.name AS customer_name,
                u.email AS customer_email,
                u.phone AS customer_phone,
                u.loyalty_points,
                u.referral_code,
                u.travel_preferences
            FROM customer_chat_conversations c
            INNER JOIN customer_users u ON c.customer_id = u.id
            ORDER BY c.last_message_at DESC
        `);
        return res.json(rows);
    } catch (err) {
        console.error('[Admin Chat] Fetch conversations error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch conversations.' });
    }
});

// GET /api/admin/chat/conversations/:customerId
// Fetch chat history for a customer (including internal notes)
app.get('/api/admin/chat/conversations/:customerId', authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    try {
        // 1. Fetch messages
        const [messages] = await pool.query(`
            SELECT * FROM customer_chat_messages 
            WHERE customer_id = ? 
            ORDER BY created_at ASC 
            LIMIT 250
        `, [customerId]);

        // 2. Mark customer messages as read
        await pool.query(`
            UPDATE customer_chat_messages 
            SET is_read = 1 
            WHERE customer_id = ? AND sender_type = 'customer'
        `, [customerId]);

        // 3. Reset unread count
        await pool.query(`
            UPDATE customer_chat_conversations 
            SET unread_count = 0 
            WHERE customer_id = ?
        `, [customerId]);

        return res.json(messages);
    } catch (err) {
        console.error('[Admin Chat] Get history error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch conversation history.' });
    }
});

// POST /api/admin/chat/conversations/:customerId
// Send a message or internal note from admin/staff to customer
app.post('/api/admin/chat/conversations/:customerId', authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    const { message, bookingId, isInternal } = req.body || {};
    if (!message) return res.status(400).json({ error: 'Message is required.' });
    const msgTrim = message.trim();
    const isInternalBool = !!isInternal;
    try {
        const senderName = req.user?.email || 'Support Desk';

        // 1. Insert chat message
        await pool.query(`
            INSERT INTO customer_chat_messages (customer_id, booking_id, sender_type, message, is_read, is_internal)
            VALUES (?, ?, 'admin', ?, 1, ?)
        `, [customerId, bookingId || null, msgTrim, isInternalBool ? 1 : 0]);

        // 2. Disable AI responder on manual reply (only if NOT internal note)
        if (!isInternalBool) {
            await pool.query(
                'UPDATE customer_chat_conversations SET is_ai_enabled = 0 WHERE customer_id = ?',
                [customerId]
            );
        }

        // 3. Update conversation summary
        const summaryText = isInternalBool ? `[Note] ${msgTrim}` : msgTrim;
        await pool.query(`
            INSERT INTO customer_chat_conversations (customer_id, status, last_message, last_message_at, unread_count)
            VALUES (?, 'Open', ?, NOW(), 0)
            ON DUPLICATE KEY UPDATE 
                status = 'Open',
                last_message = VALUES(last_message),
                last_message_at = VALUES(last_message_at),
                unread_count = 0
        `, [customerId, summaryText]);

        // 3. Add customer notification alert (ONLY if NOT internal)
        if (!isInternalBool) {
            try {
                await pool.query(`
                    INSERT INTO customer_notifications (customer_id, type, title, message, is_read, created_at)
                    VALUES (?, 'support_message', 'Message from Support Concierge', ?, 0, NOW())
                `, [customerId, msgTrim.length > 60 ? msgTrim.substring(0, 57) + '...' : msgTrim]);
            } catch (notifErr) {
                console.warn('[Admin Chat] Notification trigger failed:', notifErr.message);
            }
        }

        // 4. Log Audit Trail
        await pool.query(`
            INSERT INTO support_conversation_audit_logs (conversation_id, action, performed_by, details)
            VALUES (?, ?, ?, ?)
        `, [
            customerId, 
            isInternalBool ? 'Add Note' : 'Send Message', 
            senderName, 
            isInternalBool ? `Added internal note: "${msgTrim.substring(0, 40)}..."` : `Sent customer reply: "${msgTrim.substring(0, 40)}..."`
        ]);

        return res.json({ success: true });
    } catch (err) {
        console.error('[Admin Chat] Send message error:', err.message);
        return res.status(500).json({ error: 'Failed to send message.' });
    }
});

// POST /api/admin/chat/conversations/:customerId/status
// Update status/priority/assignment/booking/tags/sentiment details for a query ticket
app.post('/api/admin/chat/conversations/:customerId/status', authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    const { status, priority, assignedStaffId, bookingId, tags, sentiment } = req.body || {};
    try {
        const updates = [];
        const params = [];
        const auditDetails = [];
        const senderName = req.user?.email || 'Support Desk';

        if (status) {
            updates.push('status = ?');
            params.push(status);
            auditDetails.push(`status changed to ${status}`);
        }
        if (priority) {
            updates.push('priority = ?');
            params.push(priority);
            auditDetails.push(`priority changed to ${priority}`);
        }
        if (assignedStaffId !== undefined) {
            updates.push('assigned_staff_id = ?');
            params.push(assignedStaffId);
            auditDetails.push(assignedStaffId ? `assigned to staff ID ${assignedStaffId}` : 'unassigned');
        }
        if (bookingId !== undefined) {
            updates.push('booking_id = ?');
            params.push(bookingId);
            auditDetails.push(bookingId ? `linked to booking ${bookingId}` : 'unlinked from booking');
        }
        if (tags !== undefined) {
            updates.push('tags = ?');
            params.push(tags);
            auditDetails.push(`tags updated to "${tags}"`);
        }
        if (sentiment !== undefined) {
            updates.push('sentiment = ?');
            params.push(sentiment);
            auditDetails.push(`sentiment set to ${sentiment}`);
        }

        if (updates.length === 0) return res.status(400).json({ error: 'No fields to update.' });

        params.push(customerId);
        await pool.query(`
            UPDATE customer_chat_conversations 
            SET ${updates.join(', ')} 
            WHERE customer_id = ?
        `, params);

        // Insert into audit logs
        await pool.query(`
            INSERT INTO support_conversation_audit_logs (conversation_id, action, performed_by, details)
            VALUES (?, 'Update Ticket', ?, ?)
        `, [customerId, senderName, auditDetails.join(', ')]);

        return res.json({ success: true, message: 'Ticket settings updated successfully.' });
    } catch (err) {
        console.error('[Admin Chat] Update settings error:', err.message);
        return res.status(500).json({ error: 'Failed to update ticket settings.' });
    }
});

// GET /api/admin/chat/conversations/:customerId/timeline
// Construct a Customer Journey Timeline dynamically
app.get('/api/admin/chat/conversations/:customerId/timeline', authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    try {
        const timeline = [];

        // 1. Account registration
        const [userRows] = await pool.query(
            "SELECT created_at FROM customer_users WHERE id = ?",
            [customerId]
        );
        if (userRows.length > 0) {
            timeline.push({
                type: 'registration',
                date: userRows[0].created_at,
                title: 'Account Created',
                description: 'Customer registered their profile on the platform.'
            });
        }

        // 2. Linked bookings
        const [bookingRows] = await pool.query(`
            SELECT id, title, booking_date, created_at, status, total_price 
            FROM bookings 
            WHERE customer_id = ? OR customer_email = (SELECT email FROM customer_users WHERE id = ?)
        `, [customerId, customerId]);
        
        bookingRows.forEach(b => {
            timeline.push({
                type: 'booking',
                date: b.created_at || b.booking_date,
                title: 'Package Booked',
                description: `Created booking for "${b.title || 'Custom Trip'}" - Status: ${b.status.toUpperCase()} (Total: ₹${b.total_price.toLocaleString()})`
            });
        });

        // 3. Support queries / Chat start
        const [firstMsgRows] = await pool.query(`
            SELECT created_at, message FROM customer_chat_messages 
            WHERE customer_id = ? 
            ORDER BY created_at ASC LIMIT 1
        `, [customerId]);
        if (firstMsgRows.length > 0) {
            timeline.push({
                type: 'chat_start',
                date: firstMsgRows[0].created_at,
                title: 'Support Session Opened',
                description: `Initiated support session. First query: "${firstMsgRows[0].message.substring(0, 45)}..."`
            });
        }

        // Sort chronologically
        timeline.sort((a, b) => new Date(a.date) - new Date(b.date));

        return res.json(timeline);
    } catch (err) {
        console.error('[Admin Chat] Get timeline error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch customer timeline.' });
    }
});

// GET /api/admin/chat/conversations/:customerId/audit-logs
// Get history trail of ticket updates
app.get('/api/admin/chat/conversations/:customerId/audit-logs', authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    try {
        const [rows] = await pool.query(`
            SELECT * FROM support_conversation_audit_logs 
            WHERE conversation_id = ? 
            ORDER BY performed_at DESC LIMIT 50
        `, [customerId]);
        return res.json(rows);
    } catch (err) {
        console.error('[Admin Chat] Fetch audit logs error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch audit logs.' });
    }
});

// POST /api/admin/chat/conversations/:customerId/typing
// Sync typing status
app.post('/api/admin/chat/conversations/:customerId/typing', authMiddleware, async (req, res) => {
    const { customerId } = req.params;
    const { isTyping } = req.body || {};
    try {
        await pool.query(`
            UPDATE customer_chat_conversations 
            SET is_agent_typing = ?, last_agent_typing_at = IF(?, NOW(), last_agent_typing_at) 
            WHERE customer_id = ?
        `, [isTyping ? 1 : 0, isTyping ? 1 : 0, customerId]);
        return res.json({ success: true });
    } catch (err) {
        console.error('[Admin Chat] Update typing error:', err.message);
        return res.status(500).json({ error: 'Failed to update typing status.' });
    }
});

// POST /api/customer/chat/typing
// Sync customer typing status
app.post('/api/customer/chat/typing', customerAuthMiddleware, async (req, res) => {
    const { isTyping } = req.body || {};
    try {
        await pool.query(`
            UPDATE customer_chat_conversations 
            SET is_customer_typing = ?, last_customer_typing_at = IF(?, NOW(), last_customer_typing_at) 
            WHERE customer_id = ?
        `, [isTyping ? 1 : 0, isTyping ? 1 : 0, req.customer.id]);
        return res.json({ success: true });
    } catch (err) {
        console.error('[Customer Chat] Update typing error:', err.message);
        return res.status(500).json({ error: 'Failed to update typing status.' });
    }
});

// GET /api/admin/chat/canned-replies
// Fetch canned replies
app.get('/api/admin/chat/canned-replies', authMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query("SELECT * FROM support_canned_replies ORDER BY category, title");
        return res.json(rows);
    } catch (err) {
        console.error('[Admin Canned] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch canned replies.' });
    }
});

// POST /api/admin/chat/canned-replies
// Add a canned reply
app.post('/api/admin/chat/canned-replies', authMiddleware, async (req, res) => {
    const { title, category, text } = req.body || {};
    if (!title || !category || !text) return res.status(400).json({ error: 'All fields are required.' });
    try {
        await pool.query(
            "INSERT INTO support_canned_replies (title, category, text) VALUES (?, ?, ?)",
            [title.trim(), category.trim(), text.trim()]
        );
        return res.json({ success: true });
    } catch (err) {
        console.error('[Admin Canned] Create error:', err.message);
        return res.status(500).json({ error: 'Failed to create canned reply.' });
    }
});

// DELETE /api/admin/chat/canned-replies/:id
// Delete a canned reply
app.delete('/api/admin/chat/canned-replies/:id', authMiddleware, async (req, res) => {
    const { id } = req.params;
    try {
        await pool.query("DELETE FROM support_canned_replies WHERE id = ?", [id]);
        return res.json({ success: true });
    } catch (err) {
        console.error('[Admin Canned] Delete error:', err.message);
        return res.status(500).json({ error: 'Failed to delete canned reply.' });
    }
});

// Get notifications
app.get('/api/customer/notifications', customerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            'SELECT * FROM customer_notifications WHERE customer_id = ? ORDER BY created_at DESC LIMIT 50',
            [req.customer.id]
        );
        return res.json(rows);
    } catch (err) {
        console.error('[Customer Notifications] Get error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch notifications.' });
    }
});

// Mark notification as read (supports both POST and PUT)
async function handleMarkNotificationsRead(req, res) {
    const { id } = req.body || {};
    try {
        if (id) {
            await pool.query(
                'UPDATE customer_notifications SET is_read = true WHERE id = ? AND customer_id = ?',
                [id, req.customer.id]
            );
        } else {
            await pool.query(
                'UPDATE customer_notifications SET is_read = true WHERE customer_id = ?',
                [req.customer.id]
            );
        }
        return res.json({ success: true });
    } catch (err) {
        console.error('[Customer Notifications] Mark read error:', err.message);
        return res.status(500).json({ error: 'Failed to update notifications.' });
    }
}
app.post('/api/customer/notifications/mark-read', customerAuthMiddleware, handleMarkNotificationsRead);
app.put('/api/customer/notifications/mark-read', customerAuthMiddleware, handleMarkNotificationsRead);

// Special offers
app.get('/api/customer/special-offers', customerAuthMiddleware, async (req, res) => {
    try {
        const [user] = await pool.query('SELECT dob FROM customer_users WHERE id = ?', [req.customer.id]);
        if (user.length === 0 || !user[0].dob) return res.json({ promo: null });
        
        const dobStr = user[0].dob;
        const todayStr = new Date().toISOString().slice(5, 10);
        
        if (dobStr.includes(todayStr)) {
            return res.json({
                promo: {
                    title: '🎂 Happy Birthday! Special 15% Off',
                    code: 'BDAY15',
                    description: 'Celebrate your special day with 15% off on any of our luxury packages!'
                }
            });
        }
        return res.json({ promo: null });
    } catch (err) {
        return res.json({ promo: null });
    }
});

// Update profile
app.put('/api/customer/profile', customerAuthMiddleware, async (req, res) => {
    const { name, phone, whatsapp, address, dob } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Name is required.' });
    try {
        await pool.query(`
            UPDATE customer_users
            SET name = ?, phone = ?, whatsapp = ?, address = ?, dob = ?
            WHERE id = ?
        `, [name.trim(), phone || null, whatsapp || null, address || null, dob || null, req.customer.id]);
        return res.json({ message: 'Profile updated successfully!' });
    } catch (err) {
        console.error('[Customer Profile] Put error:', err.message);
        return res.status(500).json({ error: 'Failed to update profile.' });
    }
});

// Update preferences
app.put('/api/customer/preferences', customerAuthMiddleware, async (req, res) => {
    const { travel_preferences } = req.body || {};
    try {
        const prefStr = typeof travel_preferences === 'string' ? travel_preferences : JSON.stringify(travel_preferences);
        await pool.query(
            'UPDATE customer_users SET travel_preferences = ? WHERE id = ?',
            [prefStr, req.customer.id]
        );
        return res.json({ message: 'Preferences updated successfully!' });
    } catch (err) {
        console.error('[Customer Preferences] Put error:', err.message);
        return res.status(500).json({ error: 'Failed to update preferences.' });
    }
});

// Change Password
app.post('/api/customer/change-password', customerAuthMiddleware, async (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    if (!oldPassword || !newPassword) return res.status(400).json({ error: 'Both passwords are required.' });
    if (String(newPassword).length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    try {
        const [rows] = await pool.query('SELECT password_hash FROM customer_users WHERE id = ?', [req.customer.id]);
        const user = rows[0];
        const valid = await bcrypt.compare(oldPassword, user.password_hash);
        if (!valid) return res.status(401).json({ error: 'Current password is incorrect.' });
        
        const newHash = await bcrypt.hash(newPassword, 10);
        await pool.query('UPDATE customer_users SET password_hash = ? WHERE id = ?', [newHash, req.customer.id]);
        return res.json({ message: 'Password changed successfully!' });
    } catch (err) {
        console.error('[Customer Change Password] Post error:', err.message);
        return res.status(500).json({ error: 'Failed to change password.' });
    }
});

// Submit review
app.post('/api/customer/reviews', customerAuthMiddleware, async (req, res) => {
    const { bookingId, rating, reviewText } = req.body || {};
    if (!bookingId || !rating) return res.status(400).json({ error: 'Booking ID and rating are required.' });
    try {
        const [bookingRows] = await pool.query(
            `SELECT b.title, p.location AS destination FROM bookings b LEFT JOIN packages p ON p.id = b.package_id WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [bookingId, req.customer.email, req.customer.email]
        );
        if (bookingRows.length === 0) return res.status(404).json({ error: 'Booking not found.' });
        const booking = bookingRows[0];

        await pool.query(`
            INSERT INTO customer_reviews (customer_id, booking_id, rating, review_text)
            VALUES (?, ?, ?, ?)
        `, [req.customer.id, bookingId, rating, reviewText || null]);

        const testId = crypto.randomBytes(16).toString('hex');
        const reviewerName = req.customer.name || req.customer.email?.split('@')[0] || 'Verified Traveler';
        await pool.query(`
            INSERT INTO cms_testimonials (id, customer_name, rating, content, package_name, is_active)
            VALUES (?, ?, ?, ?, ?, false)
        `, [testId, reviewerName, rating, reviewText || 'Loved it!', booking.title || booking.destination || 'Tour']);

        return res.json({ message: 'Thank you for your feedback! Your review will be featured soon.' });
    } catch (err) {
        console.error('[Customer Reviews] Post error:', err.message);
        return res.status(500).json({ error: 'Failed to submit review.' });
    }
});


// ═══════════════════════════════════════════
// CUSTOMER MEMBERSHIP PORTAL ROUTES
// ═══════════════════════════════════════════

// PUBLIC: Get all active membership plans (for customer portal plan browser)
app.get('/api/public/membership-plans', async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT
                id, name, tier, color,
                price_per_year, price_per_month, price_per_quarter, price_per_half_year,
                discount_type, discount_percent, discount_flat,
                hotel_discount, tour_discount, flight_discount, cab_discount,
                perks, is_active, show_on_homepage
            FROM membership_plans
            WHERE is_active = 1
            ORDER BY FIELD(tier, 'Bronze', 'Silver', 'Gold'), price_per_year ASC
        `);
        const plans = rows.map(p => ({
            ...p,
            perks: (() => { try { return JSON.parse(p.perks || '[]'); } catch { return []; } })(),
            isActive: !!p.is_active,
            showOnHomepage: !!p.show_on_homepage,
            pricePerYear: p.price_per_year || 0,
            pricePerMonth: p.price_per_month || 0,
            pricePerQuarter: p.price_per_quarter || 0,
            pricePerHalfYear: p.price_per_half_year || 0,
            discountType: p.discount_type || 'Percentage',
            discountPercent: p.discount_percent || 0,
            discountFlat: p.discount_flat || 0,
            hotelDiscount: p.hotel_discount || 0,
            tourDiscount: p.tour_discount || 0,
            flightDiscount: p.flight_discount || 0,
            cabDiscount: p.cab_discount || 0,
        }));
        return res.json(plans);
    } catch (err) {
        console.error('[Public Membership Plans] Error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch plans.' });
    }
});

// GET current customer's membership
app.get('/api/customer/membership', customerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT
                cm.id, cm.plan_id, cm.plan_name, cm.tier,
                cm.status, cm.billing_cycle, cm.price_paid,
                cm.enrolled_on, cm.expires_on,
                cm.discount_type, cm.discount_percent, cm.discount_flat,
                cm.hotel_discount, cm.tour_discount, cm.flight_discount, cm.cab_discount,
                cm.notes, cm.created_at,
                mp.color, mp.perks, mp.price_per_year, mp.price_per_month,
                mp.price_per_quarter, mp.price_per_half_year
            FROM customer_memberships cm
            LEFT JOIN membership_plans mp ON mp.id = cm.plan_id
            WHERE cm.customer_id = ?
            ORDER BY cm.created_at DESC
        `, [req.customer.id]);

        if (rows.length === 0) return res.json(null);

        // Find the most recent active/suspended membership
        const activeOrSuspended = rows.find(r => r.status === 'Active' || r.status === 'Suspended');
        // Find the most recent pending membership
        const pendingRequest = rows.find(r => r.status === 'Pending');

        const mapMembership = (m) => ({
            id: m.id,
            planId: m.plan_id,
            planName: m.plan_name,
            tier: m.tier,
            status: m.status,
            billingCycle: m.billing_cycle,
            pricePaid: m.price_paid,
            enrolledOn: m.enrolled_on,
            expiresOn: m.expires_on,
            discountType: m.discount_type || 'Percentage',
            discountPercent: m.discount_percent || 0,
            discountFlat: m.discount_flat || 0,
            hotelDiscount: m.hotel_discount || 0,
            tourDiscount: m.tour_discount || 0,
            flightDiscount: m.flight_discount || 0,
            cabDiscount: m.cab_discount || 0,
            color: m.color || '#CD7F32',
            perks: (() => { try { return JSON.parse(m.perks || '[]'); } catch { return []; } })(),
            pricePerYear: m.price_per_year || 0,
            pricePerMonth: m.price_per_month || 0,
            pricePerQuarter: m.price_per_quarter || 0,
            pricePerHalfYear: m.price_per_half_year || 0,
            notes: m.notes,
            createdAt: m.created_at,
        });

        if (activeOrSuspended) {
            const responseObj = mapMembership(activeOrSuspended);
            if (pendingRequest) {
                responseObj.pendingUpgrade = mapMembership(pendingRequest);
            }
            return res.json(responseObj);
        } else if (pendingRequest) {
            return res.json(mapMembership(pendingRequest));
        } else {
            // No active/suspended or pending request, return the most recent one (e.g. Cancelled/Expired)
            return res.json(mapMembership(rows[0]));
        }
    } catch (err) {
        console.error('[Customer Membership] GET error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch membership.' });
    }
});

// POST: Customer requests to join a membership plan
app.post('/api/customer/membership/request', customerAuthMiddleware, async (req, res) => {
    const { planId, billingCycle } = req.body || {};
    if (!planId) return res.status(400).json({ error: 'Plan ID is required.' });

    try {
        // 2. Fetch target plan
        const [planRows] = await pool.query(
            'SELECT * FROM membership_plans WHERE id = ? AND is_active = 1',
            [planId]
        );
        if (planRows.length === 0) return res.status(404).json({ error: 'Membership plan not found or inactive.' });
        const plan = planRows[0];

        // 1. Check if already has an active or pending membership
        const [existing] = await pool.query(
            "SELECT id, status, tier, plan_name FROM customer_memberships WHERE customer_id = ? AND status IN ('Active', 'Pending')",
            [req.customer.id]
        );
        if (existing.length > 0) {
            const pendingReq = existing.find(e => e.status === 'Pending');
            const activeMem = existing.find(e => e.status === 'Active');

            if (pendingReq) {
                return res.status(409).json({
                    error: 'You already have a pending membership request. Our team will review it shortly.'
                });
            }

            if (activeMem) {
                const getTierWeight = (t) => {
                    const weights = { 'Bronze': 1, 'Silver': 2, 'Gold': 3 };
                    return weights[t] || 0;
                };

                const activeWeight = getTierWeight(activeMem.tier);
                const targetWeight = getTierWeight(plan.tier);

                if (targetWeight <= activeWeight) {
                    return res.status(409).json({
                        error: `You already have an active ${activeMem.plan_name} (${activeMem.tier}) membership. You can only upgrade to a higher tier plan.`
                    });
                }
            }
        }

        // 3. Fetch customer name/email
        const [cuRows] = await pool.query(
            'SELECT name, email FROM customer_users WHERE id = ?',
            [req.customer.id]
        );
        if (cuRows.length === 0) return res.status(404).json({ error: 'Customer not found.' });
        const customer = cuRows[0];

        // 4. Calculate price & expiry based on billing cycle
        const cycle = billingCycle || 'Yearly';
        const startDate = new Date().toISOString().split('T')[0];
        const expDate = new Date();
        let pricePaid = plan.price_per_year || 0;

        if (cycle === 'Monthly')       { expDate.setMonth(expDate.getMonth() + 1);       pricePaid = plan.price_per_month || 0; }
        else if (cycle === 'Quarterly') { expDate.setMonth(expDate.getMonth() + 3);       pricePaid = plan.price_per_quarter || 0; }
        else if (cycle === '6 Months')  { expDate.setMonth(expDate.getMonth() + 6);       pricePaid = plan.price_per_half_year || 0; }
        else                            { expDate.setFullYear(expDate.getFullYear() + 1); pricePaid = plan.price_per_year || 0; }

        const expiresOn = expDate.toISOString().split('T')[0];
        const membershipId = crypto.randomBytes(16).toString('hex');

        // 5. Create membership record with Pending status
        await pool.query(`
            INSERT INTO customer_memberships (
                id, customer_id, customer_name, customer_email,
                plan_id, plan_name, tier, status, billing_cycle, price_paid,
                enrolled_on, expires_on,
                discount_type, discount_percent, discount_flat,
                hotel_discount, tour_discount, flight_discount, cab_discount,
                notes, enrolled_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'customer-portal')
        `, [
            membershipId,
            req.customer.id,
            customer.name,
            customer.email,
            plan.id,
            plan.name,
            plan.tier,
            cycle,
            pricePaid,
            startDate,
            expiresOn,
            plan.discount_type || 'Percentage',
            plan.discount_percent || 0,
            plan.discount_flat || 0,
            plan.hotel_discount || 0,
            plan.tour_discount || 0,
            plan.flight_discount || 0,
            plan.cab_discount || 0,
            `Self-enrollment request via customer portal`,
        ]);

        // 6. Create in-app notification for admin (if table exists)
        try {
            const notifId = crypto.randomBytes(16).toString('hex');
            await pool.query(`
                INSERT INTO in_app_notifications (id, type, title, message, link, is_read)
                VALUES (?, 'membership_request', ?, ?, '/admin/memberships', 0)
            `, [
                notifId,
                `New Membership Request`,
                `${customer.name} (${customer.email}) has requested the ${plan.name} (${plan.tier}) plan.`
            ]);
        } catch (notifErr) {
            // Non-critical — notification table may not have these columns
            console.warn('[Customer Membership] Notification insert skipped:', notifErr.message?.split('\n')[0]);
        }

        console.log(`[Customer Membership] Pending request created: ${customer.email} → ${plan.name} (${cycle})`);
        return res.json({
            success: true,
            message: `Your request to join "${plan.name}" has been submitted! Our team will review and activate it shortly.`,
            membershipId,
            status: 'Pending',
        });
    } catch (err) {
        console.error('[Customer Membership] POST request error:', err.message);
        return res.status(500).json({ error: 'Failed to submit membership request.' });
    }
});

// DELETE: Customer cancels/leaves their current membership
app.delete('/api/customer/membership', customerAuthMiddleware, async (req, res) => {
    const { id } = req.query;
    try {
        let query = "SELECT id, status, plan_name FROM customer_memberships WHERE customer_id = ? AND status IN ('Active', 'Pending')";
        let params = [req.customer.id];
        
        if (id) {
            query += " AND id = ?";
            params.push(id);
        } else {
            query += " ORDER BY created_at DESC LIMIT 1";
        }

        const [rows] = await pool.query(query, params);
        if (rows.length === 0) return res.status(404).json({ error: 'Membership not found.' });
        const m = rows[0];

        await pool.query(
            "UPDATE customer_memberships SET status = 'Cancelled' WHERE id = ?",
            [m.id]
        );

        console.log(`[Customer Membership] Cancelled membership ${m.id} for customer ${req.customer.id}`);
        const msg = m.status === 'Pending' ? `Your request for ${m.plan_name} has been withdrawn.` : `Your ${m.plan_name} membership has been cancelled.`;
        return res.json({ success: true, message: msg });
    } catch (err) {
        console.error('[Customer Membership] DELETE error:', err.message);
        return res.status(500).json({ error: 'Failed to cancel membership.' });
    }
});

// ═══════════════════════════════════════════
// ADMIN MEMBERSHIP MANAGEMENT ROUTES
// ═══════════════════════════════════════════

// POST /api/admin/memberships/:id/approve
// Admin approves a Pending membership request → sets status to Active
app.post('/api/admin/memberships/:id/approve', authMiddleware, async (req, res) => {
    const { id } = req.params;
    const { notes } = req.body || {};
    try {
        // 1. Fetch the membership record
        const [rows] = await pool.query(
            'SELECT * FROM customer_memberships WHERE id = ?', [id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Membership not found.' });
        const m = rows[0];

        if (m.status !== 'Pending') {
            return res.status(409).json({ error: `Cannot approve a membership with status '${m.status}'. Only Pending requests can be approved.` });
        }

        // 2. Update status to Active and cancel previous active membership
        await pool.query(
            "UPDATE customer_memberships SET status = 'Cancelled', notes = ? WHERE customer_id = ? AND status = 'Active' AND id != ?",
            [`Superseded by upgrade to ${m.plan_name}`, m.customer_id, id]
        );

        await pool.query(
            "UPDATE customer_memberships SET status = 'Active', notes = ?, enrolled_by = ? WHERE id = ?",
            [notes || m.notes || 'Approved by admin', req.user?.email || 'Admin', id]
        );

        // 3. Notify the customer
        try {
            const [cuRows] = await pool.query(
                'SELECT id FROM customer_users WHERE email = ?', [m.customer_email]
            );
            if (cuRows.length > 0) {
                await pool.query(`
                    INSERT INTO customer_notifications (customer_id, type, title, message, link, is_read, created_at)
                    VALUES (?, 'membership_approved', ?, ?, '/my-account?tab=membership', 0, NOW())
                `, [
                    cuRows[0].id,
                    '🎉 Membership Activated!',
                    `Your ${m.plan_name} (${m.tier}) membership has been approved and is now active! Enjoy your exclusive benefits.`
                ]);
            }
        } catch (notifErr) {
            console.warn('[Admin Membership Approve] Customer notification skipped:', notifErr.message?.split('\n')[0]);
        }

        console.log(`[Admin Membership] Approved: ${id} (${m.customer_email} → ${m.plan_name})`);
        return res.json({ success: true, message: `Membership for ${m.customer_name} approved and activated.` });
    } catch (err) {
        console.error('[Admin Membership Approve] Error:', err.message);
        return res.status(500).json({ error: 'Failed to approve membership.' });
    }
});

// POST /api/admin/memberships/:id/reject
// Admin rejects a Pending membership request → sets status to Cancelled
app.post('/api/admin/memberships/:id/reject', authMiddleware, async (req, res) => {
    const { id } = req.params;
    const { reason } = req.body || {};
    try {
        const [rows] = await pool.query(
            'SELECT * FROM customer_memberships WHERE id = ?', [id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Membership not found.' });
        const m = rows[0];

        if (m.status !== 'Pending') {
            return res.status(409).json({ error: `Cannot reject a membership with status '${m.status}'. Only Pending requests can be rejected.` });
        }

        // Update status to Cancelled
        const rejectNote = reason ? `Rejected by admin: ${reason}` : 'Rejected by admin';
        await pool.query(
            "UPDATE customer_memberships SET status = 'Cancelled', notes = ? WHERE id = ?",
            [rejectNote, id]
        );

        // Notify the customer
        try {
            const [cuRows] = await pool.query(
                'SELECT id FROM customer_users WHERE email = ?', [m.customer_email]
            );
            if (cuRows.length > 0) {
                await pool.query(`
                    INSERT INTO customer_notifications (customer_id, type, title, message, link, is_read, created_at)
                    VALUES (?, 'membership_rejected', ?, ?, '/my-account?tab=membership', 0, NOW())
                `, [
                    cuRows[0].id,
                    'Membership Request Update',
                    `Your request for ${m.plan_name} membership could not be processed at this time. ${reason ? `Reason: ${reason}` : 'Please contact our support team for more information.'}`
                ]);
            }
        } catch (notifErr) {
            console.warn('[Admin Membership Reject] Customer notification skipped:', notifErr.message?.split('\n')[0]);
        }

        console.log(`[Admin Membership] Rejected: ${id} (${m.customer_email} → ${m.plan_name})`);
        return res.json({ success: true, message: `Membership request for ${m.customer_name} has been rejected.` });
    } catch (err) {
        console.error('[Admin Membership Reject] Error:', err.message);
        return res.status(500).json({ error: 'Failed to reject membership.' });
    }
});

// ═══════════════════════════════════════════
// BULK FETCH ENDPOINT (Performance Optimization)
// Replaces 35+ individual API calls with a single batched request.
// ═══════════════════════════════════════════

const PUBLIC_READ_TABLES = new Set([
    'packages', 'cms_banners', 'cms_testimonials', 'cms_gallery_images', 
    'cms_posts', 'master_locations', 'master_hotels', 'master_activities',
    'training_videos', 'membership_plans'
]);

const TABLE_SORT_COLUMNS = {
    'audit_logs': 'timestamp',
    'user_activities': 'timestamp',
    'attendance_logs': 'timestamp',
    'time_sessions': 'start_time',
    'daily_inventory': 'date',
    'master_locations': 'id',
    'master_hotels': 'id',
    'master_activities': 'id',
    'master_transports': 'id',
    'master_plans': 'id',
    'master_room_types': 'id',
    'master_meal_plans': 'id',
    'master_lead_sources': 'id',
    'master_terms_templates': 'id',
    'settings': 'id',
    'assignment_rules': 'priority',
    'invoice_items': 'id',
    'invoice_custom_fields': 'id'
};

const BULK_FETCH_LIMITS = {
    'audit_logs': 200,
    'user_activities': 200,
    'attendance_logs': 200,
    'time_sessions': 200,
    'lead_logs': 500,
    'customer_memberships': 300
};

app.post('/api/bulk-fetch', async (req, res) => {
    const { tables } = req.body || {};
    if (!Array.isArray(tables) || tables.length === 0) {
        return res.status(400).json({ error: 'Request body must include a non-empty "tables" array.' });
    }

    // Cap at 40 tables per request to prevent abuse
    if (tables.length > 40) {
        return res.status(400).json({ error: 'Maximum 40 tables per bulk-fetch request.' });
    }

    // Validate all table names against whitelist
    const invalidTables = tables.filter(t => !ALLOWED_TABLES.has(t));
    if (invalidTables.length > 0) {
        return res.status(400).json({ error: `Invalid table(s): ${invalidTables.join(', ')}` });
    }

    // Try to decode JWT (optional — public tables work without auth)
    let user = null;
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
        try {
            user = jwt.verify(header.split(' ')[1], JWT_SECRET);
        } catch {
            // Invalid token — treat as unauthenticated (public tables only)
        }
    }

    // Resolve RBAC scoping once (cached — no extra DB hit in most cases)
    let staffPermissions = null;
    let isAdmin = false;
    let staffId = null;
    let userQueryScope = 'Show Assigned Query Only';
    let userDepartment = null;
    if (user) {
        const permData = await getStaffPermissionsAndScope(user);
        staffPermissions = permData.permissions;
        isAdmin = permData.isAdmin || user.role === 'admin' || user.role === 'Admin';
        userQueryScope = permData.queryScope;
        userDepartment = permData.department;
        staffId = permData.staffId || user.staffId;
    }

    let conn;
    try {
        conn = await pool.getConnection();
        const response = {};

        for (const table of tables) {
            // Auth gate: non-public tables require a valid JWT
            if (!PUBLIC_READ_TABLES.has(table) && !user) {
                response[table] = [];
                continue;
            }

            // Permission check: verify module-level view access for authenticated users
            if (user && !isAdmin) {
                const targetModules = CO_ACCESS_MODULES[table] || (TABLE_TO_MODULE[table] ? [TABLE_TO_MODULE[table]] : []);
                if (targetModules.length > 0 && staffPermissions) {
                    const allowed = targetModules.some(m => {
                        const fb = MODULE_FALLBACKS[m];
                        return Boolean(staffPermissions[m]?.view) || Boolean(fb && staffPermissions[fb]?.view);
                    });
                    // Self-access bypass for staff_members
                    if (!allowed && table !== 'staff_members') {
                        response[table] = [];
                        continue;
                    }
                }
            }

            try {
                let query = `SELECT * FROM \`${table}\``;
                const params = [];
                const whereClauses = [];

                // RBAC ownership scoping for non-admin users
                if (user && !isAdmin) {
                    const targetModules = CO_ACCESS_MODULES[table] || (TABLE_TO_MODULE[table] ? [TABLE_TO_MODULE[table]] : []);
                    const primaryMod = targetModules[0];
                    const modScope = staffPermissions?.[primaryMod]?.scope;

                    let effectiveScope = 'all';
                    const userScopeStr = String(userQueryScope || '').toLowerCase();
                    const modScopeStr = String(modScope || '').toLowerCase();

                    if (userScopeStr.includes('all') || userScopeStr === 'global') {
                        effectiveScope = 'all';
                    } else if (modScopeStr === 'all' || modScopeStr === 'global') {
                        effectiveScope = 'all';
                    } else if (modScopeStr === 'department' || userScopeStr.includes('department')) {
                        effectiveScope = 'department';
                    } else {
                        effectiveScope = 'assigned';
                    }

                    if (effectiveScope !== 'all') {
                        let targetStaffIds = [];
                        if (effectiveScope === 'department' && userDepartment) {
                            const [deptStaff] = await pool.query('SELECT id FROM staff_members WHERE department = ?', [userDepartment]);
                            targetStaffIds = deptStaff.map(s => s.id);
                        } else {
                            if (staffId) targetStaffIds.push(Number(staffId));
                            else if (user.email) {
                                const [sRows] = await pool.query('SELECT id FROM staff_members WHERE LOWER(email) = LOWER(?) OR alternate_emails LIKE ?', [user.email, `%"${user.email}"%`]);
                                targetStaffIds = sRows.map(s => s.id);
                            }
                        }

                        if (targetStaffIds.length > 0) {
                            const myDataTables = ['leads', 'bookings', 'follow_ups', 'tasks'];
                            if (table === 'leads') {
                                const placeholders = targetStaffIds.map(() => '?').join(',');
                                const jsonChecks = targetStaffIds.map(() => 
                                    `(JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?) OR JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?))`
                                ).join(' OR ');
                                const bChecks1 = targetStaffIds.map(() => 
                                    `(JSON_CONTAINS(COALESCE(b_sub1.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(b_sub1.assigned_staff_ids, '[]'), ?))`
                                ).join(' OR ');
                                const bChecks2 = targetStaffIds.map(() => 
                                    `(JSON_CONTAINS(COALESCE(b_sub2.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(b_sub2.assigned_staff_ids, '[]'), ?))`
                                ).join(' OR ');
                                whereClauses.push(`(
                                    (\`assigned_to\` IN (${placeholders}) OR ${jsonChecks})
                                    OR \`id\` IN (SELECT b_sub1.lead_id FROM bookings b_sub1 WHERE b_sub1.lead_id IS NOT NULL AND (b_sub1.assigned_to IN (${placeholders}) OR ${bChecks1}))
                                    OR \`converted_booking_id\` IN (SELECT b_sub2.id FROM bookings b_sub2 WHERE (b_sub2.assigned_to IN (${placeholders}) OR ${bChecks2}))
                                )`);
                                params.push(...targetStaffIds, ...targetStaffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                                params.push(...targetStaffIds, ...targetStaffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                                params.push(...targetStaffIds, ...targetStaffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                            } else if (table === 'bookings') {
                                const placeholders = targetStaffIds.map(() => '?').join(',');
                                const jsonChecks = targetStaffIds.map(() => 
                                    `(JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?) OR JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?))`
                                ).join(' OR ');
                                const lChecks1 = targetStaffIds.map(() => 
                                    `(JSON_CONTAINS(COALESCE(l_sub1.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(l_sub1.assigned_staff_ids, '[]'), ?))`
                                ).join(' OR ');
                                const lChecks2 = targetStaffIds.map(() => 
                                    `(JSON_CONTAINS(COALESCE(l_sub2.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(l_sub2.assigned_staff_ids, '[]'), ?))`
                                ).join(' OR ');
                                whereClauses.push(`(
                                    (\`assigned_to\` IN (${placeholders}) OR ${jsonChecks})
                                    OR \`lead_id\` IN (SELECT l_sub1.id FROM leads l_sub1 WHERE (l_sub1.assigned_to IN (${placeholders}) OR ${lChecks1}))
                                    OR \`id\` IN (SELECT l_sub2.converted_booking_id FROM leads l_sub2 WHERE l_sub2.converted_booking_id IS NOT NULL AND (l_sub2.assigned_to IN (${placeholders}) OR ${lChecks2}))
                                )`);
                                params.push(...targetStaffIds, ...targetStaffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                                params.push(...targetStaffIds, ...targetStaffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                                params.push(...targetStaffIds, ...targetStaffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                            } else if (myDataTables.includes(table)) {
                                whereClauses.push(`\`assigned_to\` IN (${targetStaffIds.map(() => '?').join(',')})`);
                                params.push(...targetStaffIds);
                            } else if (table === 'proposals' || table === 'lead_logs') {
                                const placeholders = targetStaffIds.map(() => '?').join(',');
                                const jsonChecks = targetStaffIds.map(() => 
                                    `(JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?) OR JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?))`
                                ).join(' OR ');
                                whereClauses.push(`\`lead_id\` IN (SELECT \`id\` FROM \`leads\` WHERE (\`assigned_to\` IN (${placeholders}) OR ${jsonChecks}))`);
                                params.push(...targetStaffIds, ...targetStaffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                            } else if (table === 'booking_transactions' || table === 'supplier_bookings') {
                                const placeholders = targetStaffIds.map(() => '?').join(',');
                                const jsonChecks = targetStaffIds.map(() => 
                                    `(JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?) OR JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?))`
                                ).join(' OR ');
                                whereClauses.push(`\`booking_id\` IN (SELECT \`id\` FROM \`bookings\` WHERE (\`assigned_to\` IN (${placeholders}) OR ${jsonChecks}))`);
                                params.push(...targetStaffIds, ...targetStaffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                            }
                        }
                    }
                }

                // For public (unauthenticated) package reads, only show Active
                if (table === 'packages' && !user) {
                    whereClauses.push('`status` = ?');
                    params.push('Active');
                }

                if (whereClauses.length > 0) {
                    query += ' WHERE ' + whereClauses.join(' AND ');
                }

                const sortCol = TABLE_SORT_COLUMNS[table] || 'created_at';
                query += ` ORDER BY \`${sortCol}\` DESC`;

                // Safe limit for high-volume historical log tables to prevent memory exhaustion
                const maxRows = BULK_FETCH_LIMITS[table];
                if (maxRows) {
                    query += ` LIMIT ${maxRows}`;
                }

                const [rows] = await conn.query(query, params);
                response[table] = rows;
            } catch (err) {
                // If sorting failed due to missing column (ER_BAD_FIELD_ERROR), retry without ORDER BY
                if (err.code === 'ER_BAD_FIELD_ERROR') {
                    try {
                        let fallbackQuery = `SELECT * FROM \`${table}\``;
                        const params = [];
                        const whereClauses = [];

                        if (user && !isAdmin && staffId) {
                            const myDataTables = ['leads', 'bookings', 'follow_ups', 'tasks'];
                            if (myDataTables.includes(table)) {
                                whereClauses.push('`assigned_to` = ?');
                                params.push(staffId);
                            } else if (table === 'proposals' || table === 'lead_logs') {
                                whereClauses.push('`lead_id` IN (SELECT `id` FROM `leads` WHERE `assigned_to` = ?)');
                                params.push(staffId);
                            } else if (table === 'booking_transactions' || table === 'supplier_bookings') {
                                whereClauses.push('`booking_id` IN (SELECT `id` FROM `bookings` WHERE `assigned_to` = ?)');
                                params.push(staffId);
                            }
                        }

                        if (table === 'packages' && !user) {
                            whereClauses.push('`status` = ?');
                            params.push('Active');
                        }

                        if (whereClauses.length > 0) {
                            fallbackQuery += ' WHERE ' + whereClauses.join(' AND ');
                        }

                        const maxRows = BULK_FETCH_LIMITS[table];
                        if (maxRows) {
                            fallbackQuery += ` LIMIT ${maxRows}`;
                        }

                        const [rows] = await conn.query(fallbackQuery, params);
                        response[table] = rows;
                        continue;
                    } catch (fallbackErr) {
                        console.error(`[Bulk Fetch Fallback] Error fetching ${table}:`, fallbackErr.message);
                    }
                }
                console.error(`[Bulk Fetch] Error fetching ${table}:`, err.message);
                response[table] = [];
            }
        }

        res.json(response);
    } catch (err) {
        console.error('[Bulk Fetch] Fatal error:', err.message);
        res.status(500).json({ error: 'Bulk fetch failed' });
    } finally {
        if (conn) conn.release();
    }
});


// ═══════════════════════════════════════════
// UNIVERSAL CRUD ROUTES
// ═══════════════════════════════════════════

function optionalAuthMiddleware(req, res, next) {
    const table = req.params.table;
    if (req.method === 'GET' && PUBLIC_READ_TABLES.has(table)) {
        return next(); // Bypass full auth check for public GET
    }
    return authMiddleware(req, res, next);
}

// Inject an Active-only filter for public package reads (no auth header present)
function injectPackageStatusFilter(req, res, next) {
    if (req.params.table === 'packages' && !req.headers.authorization) {
        // Append an eq_ filter so the generic GET handler restricts to Active
        req.query = { ...req.query, eq_status: 'Active' };
    }
    next();
}

// ─── Custom Endpoints ───
async function requireInvoicesPermission(req, res, action = 'view') {
    if (!req.user) {
        res.status(401).json({ error: 'Authentication required' });
        return false;
    }
    if (req.user.role === 'admin' || req.user.role === 'Admin') return true;
    const { permissions, isAdmin } = await getStaffPermissionsAndScope(req.user);
    if (isAdmin || permissions?.invoices?.[action]) return true;
    res.status(403).json({ error: `Unauthorized: You do not have permission to ${action} invoices.` });
    return false;
}

function computeInvoicePaymentState(inv, newAmountPaid, totalOverride = null) {
    const total = Number(totalOverride !== null ? totalOverride : (inv?.total_amount || 0));
    const advance = Number(inv?.advance_received || 0);
    const paid = Math.max(0, Number(newAmountPaid || 0));
    const collected = paid + advance;

    let paymentStatus = 'Unpaid';
    if (total <= 0) {
        paymentStatus = collected > 0 ? 'Paid' : 'Unpaid';
    } else if (collected >= total - 0.5) {
        paymentStatus = 'Paid';
    } else if (collected > 0) {
        paymentStatus = 'Partially Paid';
    }

    const balanceDue = Math.max(0, Number((total - collected).toFixed(2)));
    let nextStatus = inv?.status || 'Draft';
    if (nextStatus !== 'Void' && nextStatus !== 'Draft') {
        nextStatus = paymentStatus === 'Paid' ? 'Paid' : 'Sent';
    }
    const paidAt = paymentStatus === 'Paid' ? (inv?.paid_at || new Date()) : null;

    return {
        amount_paid: paid,
        balance_due: balanceDue,
        payment_status: paymentStatus,
        status: nextStatus,
        paid_at: paidAt
    };
}

async function syncInvoiceFromBookingTransactions(bookingId, connOrPool = pool) {
    if (!bookingId) return;
    const [invRows] = await connOrPool.query(
        "SELECT * FROM invoices WHERE booking_id = ? AND COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice' AND status NOT IN ('Void', 'Draft') ORDER BY (invoice_no IS NOT NULL) DESC, created_at DESC",
        [bookingId]
    );
    if (invRows.length === 0) return;

    const [verifiedTxs] = await connOrPool.query(
        "SELECT amount, type FROM booking_transactions WHERE booking_id = ? AND status = 'Verified'",
        [bookingId]
    );
    const netPaid = Math.max(0, verifiedTxs.reduce((sum, t) => (
        sum + (t.type === 'Payment' ? Number(t.amount || 0) : t.type === 'Refund' ? -Number(t.amount || 0) : 0)
    ), 0));

    for (const inv of invRows) {
        const advance = Number(inv.advance_received || 0);
        const appliedPaid = Math.max(0, netPaid - advance);
        const state = computeInvoicePaymentState(inv, appliedPaid);
        await connOrPool.query(
            'UPDATE invoices SET amount_paid = ?, balance_due = ?, payment_status = ?, status = ?, paid_at = ? WHERE id = ?',
            [state.amount_paid, state.balance_due, state.payment_status, state.status, state.paid_at, inv.id]
        );
    }
}

async function syncInvoiceStatesOnStartup() {
    try {
        await invoiceSchemaReadyPromise;
        const [rows] = await pool.query(
            "SELECT id, document_type, status, payment_status, total_amount, amount_paid, advance_received, balance_due, paid_at, updated_at, issue_date FROM invoices WHERE status != 'Void'"
        );
        let synced = 0;
        for (const inv of rows) {
            const docType = inv.document_type || 'Invoice';
            if (docType === 'CreditNote') continue;
            const total = Number(inv.total_amount || 0);
            const adv = Number(inv.advance_received || 0);
            const paid = Number(inv.amount_paid || 0);
            const isSettled = inv.status === 'Paid' || inv.payment_status === 'Paid';

            if (isSettled) {
                const targetPaid = (paid + adv) >= total - 0.5 ? paid : Math.max(0, total - adv);
                const targetPaidAt = inv.paid_at || inv.updated_at || inv.issue_date || new Date();
                if (inv.status !== 'Paid' || inv.payment_status !== 'Paid' || Number(inv.balance_due || 0) !== 0 || Math.abs(targetPaid - paid) > 0.01 || !inv.paid_at) {
                    const nextStatus = inv.status === 'Draft' ? 'Draft' : 'Paid';
                    await pool.query(
                        'UPDATE invoices SET status = ?, payment_status = ?, amount_paid = ?, balance_due = 0, paid_at = ? WHERE id = ?',
                        [nextStatus, 'Paid', targetPaid, targetPaidAt, inv.id]
                    );
                    synced++;
                }
            }
        }
        if (synced > 0) console.log(`[Invoice Sync] Reconciled status & payment_status for ${synced} invoice(s).`);
    } catch (err) {
        console.warn('[Invoice Sync] Startup sync skipped:', err.message);
    }
}
syncInvoiceStatesOnStartup();

app.get('/api/invoices/stats', authMiddleware, async (req, res) => {
    if (!(await requireInvoicesPermission(req, res, 'view'))) return;
    try {
        const [rows] = await pool.query(`
            SELECT
                COALESCE(SUM(CASE WHEN COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice' AND status NOT IN ('Draft', 'Void') THEN total_amount ELSE 0 END), 0) as grossTaxInvoiced,
                COALESCE(SUM(CASE WHEN document_type = 'CreditNote' AND status NOT IN ('Draft', 'Void') THEN total_amount ELSE 0 END), 0) as creditNotesAmount,
                COALESCE(SUM(CASE WHEN COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice' AND status NOT IN ('Draft', 'Void') THEN total_amount ELSE 0 END), 0)
                  - COALESCE(SUM(CASE WHEN document_type = 'CreditNote' AND status NOT IN ('Draft', 'Void') THEN total_amount ELSE 0 END), 0) as totalRevenue,
                COALESCE(SUM(CASE
                    WHEN COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice'
                     AND status NOT IN ('Draft', 'Void', 'Paid')
                     AND payment_status != 'Paid'
                    THEN GREATEST(0, total_amount - COALESCE(amount_paid, 0) - COALESCE(advance_received, 0))
                    ELSE 0
                END), 0) as pendingAmount,
                COUNT(CASE
                    WHEN COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice'
                     AND status NOT IN ('Draft', 'Void', 'Paid')
                     AND payment_status != 'Paid'
                    THEN 1
                END) as pendingCount,
                COALESCE(SUM(CASE
                    WHEN COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice'
                     AND status NOT IN ('Draft', 'Void', 'Paid')
                     AND payment_status != 'Paid'
                     AND due_date IS NOT NULL
                     AND due_date < CURRENT_DATE()
                    THEN GREATEST(0, total_amount - COALESCE(amount_paid, 0) - COALESCE(advance_received, 0))
                    ELSE 0
                END), 0) as overdueAmount,
                COUNT(CASE
                    WHEN COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice'
                     AND status NOT IN ('Draft', 'Void', 'Paid')
                     AND payment_status != 'Paid'
                     AND due_date IS NOT NULL
                     AND due_date < CURRENT_DATE()
                    THEN 1
                END) as overdueCount,
                COUNT(CASE
                    WHEN COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice'
                     AND status != 'Void'
                     AND (payment_status = 'Paid' OR status = 'Paid')
                     AND MONTH(COALESCE(paid_at, updated_at, issue_date)) = MONTH(CURRENT_DATE())
                     AND YEAR(COALESCE(paid_at, updated_at, issue_date)) = YEAR(CURRENT_DATE())
                    THEN 1
                END) as paidThisMonthCount,
                COALESCE(SUM(CASE
                    WHEN COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice'
                     AND status != 'Void'
                     AND (payment_status = 'Paid' OR status = 'Paid')
                     AND MONTH(COALESCE(paid_at, updated_at, issue_date)) = MONTH(CURRENT_DATE())
                     AND YEAR(COALESCE(paid_at, updated_at, issue_date)) = YEAR(CURRENT_DATE())
                    THEN CASE
                        WHEN (COALESCE(amount_paid, 0) + COALESCE(advance_received, 0)) > 0
                        THEN LEAST(total_amount, COALESCE(amount_paid, 0) + COALESCE(advance_received, 0))
                        ELSE total_amount
                    END
                    ELSE 0
                END), 0) as paidThisMonthAmount,
                COUNT(CASE WHEN COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice' AND status NOT IN ('Draft', 'Void') THEN 1 END) as totalCount,
                COUNT(CASE WHEN document_type = 'CreditNote' AND status NOT IN ('Draft', 'Void') THEN 1 END) as creditNoteCount,
                COUNT(CASE WHEN document_type = 'Quotation' AND status != 'Void' THEN 1 END) as quotationsCount,
                COUNT(CASE WHEN document_type = 'Proforma' AND status != 'Void' THEN 1 END) as proformasCount,
                COUNT(CASE WHEN status = 'Draft' THEN 1 END) as draftsCount,
                COUNT(*) as allDocumentsCount
            FROM invoices
        `);
        res.json({ success: true, data: rows[0] || {} });
    } catch (err) {
        console.error('[Invoice Stats Error]:', err.message);
        res.status(500).json({ error: 'Failed to fetch invoice stats' });
    }
});

// Single-call Invoice Quick-View Details (items, custom fields, payments, audit logs)
app.get('/api/invoices/:id/details', authMiddleware, async (req, res) => {
    if (!(await requireInvoicesPermission(req, res, 'view'))) return;
    const { id } = req.params;
    try {
        const [[invoice]] = await pool.query(`
            SELECT *,
                DATE_FORMAT(issue_date, '%Y-%m-%d') as issue_date,
                DATE_FORMAT(due_date, '%Y-%m-%d') as due_date,
                DATE_FORMAT(travel_date_from, '%Y-%m-%d') as travel_date_from,
                DATE_FORMAT(travel_date_to, '%Y-%m-%d') as travel_date_to
            FROM invoices WHERE id = ?
        `, [id]);
        if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

        const [items] = await pool.query(
            `SELECT *, DATE_FORMAT(date_from, '%Y-%m-%d') as date_from, DATE_FORMAT(date_to, '%Y-%m-%d') as date_to
             FROM invoice_items WHERE invoice_id = ? ORDER BY id ASC`,
            [id]
        );
        let customFields = [];
        try {
            const [cfRows] = await pool.query(
                'SELECT * FROM invoice_custom_fields WHERE invoice_id = ? ORDER BY sort_order ASC, id ASC',
                [id]
            );
            customFields = cfRows;
        } catch (_) {}

        let transactions = [];
        try {
            const [txRows] = await pool.query(
                `SELECT id, booking_id, invoice_id, DATE_FORMAT(date, '%Y-%m-%d') as date, amount, type, method, reference, notes, status, recorded_by, created_at
                 FROM booking_transactions
                 WHERE invoice_id = ? OR reference = ? ${invoice.booking_id ? 'OR booking_id = ?' : ''}
                 ORDER BY created_at DESC`,
                invoice.booking_id ? [id, id, invoice.booking_id] : [id, id]
            );
            transactions = txRows;
        } catch (_) {}

        let auditLogs = [];
        try {
            const [aRows] = await pool.query(
                `SELECT id, action, module, details, severity, performed_by, staff_name, timestamp
                 FROM audit_logs
                 WHERE (entity_type = 'invoice' AND entity_id = ?)
                    OR (module = 'invoices' AND details LIKE ?)
                 ORDER BY id DESC LIMIT 40`,
                [id, `%${id}%`]
            );
            auditLogs = aRows;
        } catch (_) {}

        res.json({
            success: true,
            data: { invoice, items, customFields, transactions, auditLogs }
        });
    } catch (err) {
        console.error('[Invoice Details Error]', err);
        res.status(500).json({ error: 'Failed to load invoice details', details: err.message });
    }
});

// Atomic Record Payment endpoint for an Invoice (syncs invoice + booking_transactions + linked booking)
app.post('/api/invoices/:id/record-payment', authMiddleware, async (req, res) => {
    if (!(await requireInvoicesPermission(req, res, 'manage'))) return;
    const { id } = req.params;
    const { amount, method = 'Bank Transfer', note = '', date } = req.body || {};
    const payAmount = Number(amount || 0);

    if (!isFinite(payAmount) || payAmount <= 0) {
        return res.status(400).json({ error: 'Payment amount must be greater than zero.' });
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [[inv]] = await conn.query('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [id]);
        if (!inv) {
            await conn.rollback();
            return res.status(404).json({ error: 'Invoice not found' });
        }
        if (inv.status === 'Void') {
            await conn.rollback();
            return res.status(400).json({ error: 'Cannot record payment on a Void document.' });
        }
        if (inv.document_type === 'CreditNote') {
            await conn.rollback();
            return res.status(400).json({ error: 'Credit Notes cannot receive customer payments.' });
        }

        const total = Number(inv.total_amount || 0);
        const alreadyCollected = Number(inv.amount_paid || 0) + Number(inv.advance_received || 0);
        const remaining = Math.max(0, total - alreadyCollected);
        if (total > 0 && payAmount > remaining + 0.5) {
            await conn.rollback();
            return res.status(400).json({ error: `Payment (₹${payAmount}) exceeds remaining balance (₹${remaining.toFixed(2)}).` });
        }

        const newPaid = Number((Number(inv.amount_paid || 0) + payAmount).toFixed(2));
        const payDate = formatYMD(date) || new Date().toISOString().split('T')[0];
        const nextState = computeInvoicePaymentState({ ...inv, paid_at: payDate }, newPaid);

        await conn.query(
            'UPDATE invoices SET amount_paid = ?, balance_due = ?, payment_status = ?, status = ?, paid_at = ? WHERE id = ?',
            [nextState.amount_paid, nextState.balance_due, nextState.payment_status, nextState.status, nextState.paid_at, id]
        );

        const staffInfo = await getStaffInfo(req);
        const recordedBy = staffInfo.name || req.user?.email || 'Admin';
        const txNote = note?.trim() || `Payment for ${inv.invoice_no || '#' + id.slice(0, 8).toUpperCase()}`;

        // Insert without string UUID id (booking_transactions.id is BIGINT AUTO_INCREMENT)
        await conn.query(
            `INSERT INTO booking_transactions (booking_id, invoice_id, date, amount, type, method, reference, notes, status, recorded_by)
             VALUES (?, ?, ?, ?, 'Payment', ?, ?, ?, 'Verified', ?)`,
            [inv.booking_id || null, id, payDate, payAmount, method, id, txNote, recordedBy]
        );

        if (inv.booking_id) {
            const [verifiedTxs] = await conn.query(
                "SELECT amount, type FROM booking_transactions WHERE booking_id = ? AND status = 'Verified'",
                [inv.booking_id]
            );
            const netBookingPaid = verifiedTxs.reduce((sum, t) => (
                sum + (t.type === 'Payment' ? Number(t.amount || 0) : t.type === 'Refund' ? -Number(t.amount || 0) : 0)
            ), 0);
            const [[bk]] = await conn.query('SELECT total_price FROM bookings WHERE id = ?', [inv.booking_id]);
            if (bk) {
                const bkTotal = Number(bk.total_price || 0);
                let bkPayStatus = 'pending';
                if (bkTotal > 0 && netBookingPaid >= bkTotal - 0.5) bkPayStatus = 'paid';
                else if (netBookingPaid > 0) bkPayStatus = 'deposit';
                await conn.query('UPDATE bookings SET payment_status = ? WHERE id = ?', [bkPayStatus, inv.booking_id]);
            }
        }

        await conn.commit();

        auditLog(
            'PAYMENT_RECORDED',
            'invoices',
            `${recordedBy} recorded ₹${payAmount.toLocaleString('en-IN')} (${method}) on ${inv.invoice_no || id}. Status: ${nextState.payment_status}`,
            staffInfo.email || recordedBy,
            { staffId: staffInfo.id, staffName: staffInfo.name, entityType: 'invoice', entityId: id }
        );

        res.json({
            success: true,
            data: {
                id,
                ...nextState
            }
        });
    } catch (err) {
        await conn.rollback();
        console.error('[Record Invoice Payment Error]', err);
        res.status(500).json({ error: 'Failed to record invoice payment', details: err.message });
    } finally {
        conn.release();
    }
});

// Safe Void endpoint (preserves GST serial number in GSTR-1 Table 13 instead of deleting)
app.post('/api/invoices/:id/void', authMiddleware, async (req, res) => {
    if (!(await requireInvoicesPermission(req, res, 'manage'))) return;
    const { id } = req.params;
    const { reason = 'Cancelled / Voided by user' } = req.body || {};
    try {
        const [[inv]] = await pool.query('SELECT * FROM invoices WHERE id = ?', [id]);
        if (!inv) return res.status(404).json({ error: 'Document not found' });
        if (inv.status === 'Void') {
            return res.json({ success: true, data: inv });
        }
        if (inv.payment_status === 'Paid' && (inv.document_type || 'Invoice') === 'Invoice' && inv.invoice_no) {
            return res.status(400).json({
                error: 'Paid Tax Invoices cannot be voided directly. Issue a Credit Note instead for GST compliance.'
            });
        }

        await pool.query(
            "UPDATE invoices SET status = 'Void', is_locked = 1, void_reason = ?, voided_at = NOW() WHERE id = ?",
            [String(reason || 'Voided').trim(), id]
        );

        const staffInfo = await getStaffInfo(req);
        auditLog(
            'DOCUMENT_VOIDED',
            'invoices',
            `${staffInfo.name} voided ${inv.invoice_no || id}. Reason: ${reason}`,
            staffInfo.email || req.user?.email,
            { staffId: staffInfo.id, staffName: staffInfo.name, entityType: 'invoice', entityId: id, severity: 'Warning' }
        );

        res.json({ success: true, status: 'Void', id });
    } catch (err) {
        console.error('[Void Invoice Error]', err);
        res.status(500).json({ error: 'Failed to void document', details: err.message });
    }
});

// ─── GST Invoicing Helpers & Sequential Handlers ───

// Robust location-agnostic calendar date normalizer (YYYY-MM-DD)
function formatYMD(dateInput) {
    if (!dateInput) return null;
    if (typeof dateInput === 'string') {
        const trimmed = dateInput.trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
        const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
        if (dmy) {
            return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
        }
        const isoMatch = trimmed.match(/\b\d{4}-\d{2}-\d{2}\b/);
        if (isoMatch) return isoMatch[0];
    }
    const d = new Date(dateInput);
    if (!isNaN(d.getTime())) {
        const y = d.getFullYear();
        if (y < 1970) return null;
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }
    return null;
}

/**
 * Keeps bookings.duration_days and bookings.end_date consistent on POST/PUT
 * using inclusive calendar days (e.g. Nov 23..Nov 29 => 7 days).
 */
function syncBookingDurationFields(body, existingBooking = null) {
    const startYmd = formatYMD(body.booking_date !== undefined ? body.booking_date : existingBooking?.booking_date);
    const endYmd = formatYMD(body.end_date !== undefined ? body.end_date : existingBooking?.end_date);
    const datesModified = existingBooking === null || body.booking_date !== undefined || body.end_date !== undefined;

    if (datesModified && startYmd && endYmd) {
        const [sy, sm, sd] = startYmd.split('-').map(Number);
        const [ey, em, ed] = endYmd.split('-').map(Number);
        const diff = Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
        if (diff >= 0) {
            body.duration_days = diff + 1;
        }
    } else if (body.duration_days !== undefined && Number(body.duration_days) > 0 && startYmd && body.end_date === undefined) {
        const [sy, sm, sd] = startYmd.split('-').map(Number);
        const endUtc = new Date(Date.UTC(sy, sm - 1, sd + Math.round(Number(body.duration_days)) - 1));
        body.end_date = `${endUtc.getUTCFullYear()}-${String(endUtc.getUTCMonth() + 1).padStart(2, '0')}-${String(endUtc.getUTCDate()).padStart(2, '0')}`;
    }
}

function getIndianFinancialYear(dateInput) {
    const ymd = formatYMD(dateInput);
    const d = ymd ? new Date(ymd + 'T00:00:00') : (dateInput ? new Date(dateInput) : new Date());
    const validDate = isNaN(d.getTime()) ? new Date() : d;
    const month = validDate.getMonth(); // 0-indexed: 0=Jan, 3=Apr, 11=Dec
    const year = validDate.getFullYear();
    const startYear = (month >= 3) ? year : (year - 1);
    const endYear = startYear + 1;
    return `${String(startYear).slice(-2)}-${String(endYear).slice(-2)}`;
}

function getDocPrefix(docType, customPrefix) {
    const type = (docType || 'Invoice').trim().toLowerCase();
    if (type === 'invoice' || type === 'tax invoice') return (customPrefix || 'ST').trim().toUpperCase();
    if (type === 'proforma' || type === 'proforma invoice') return 'PI';
    if (type === 'quotation' || type === 'quote') return 'QT';
    if (type === 'creditnote' || type === 'credit note' || type === 'credit_note') return 'CN';
    if (type === 'receipt' || type === 'receipt voucher') return 'RC';
    return (customPrefix || 'ST').trim().toUpperCase();
}

function formatGstInvoiceNumber(prefix, fy, seq) {
    const cleanPrefix = (prefix || 'ST').trim().toUpperCase();
    const padded = String(seq).padStart(4, '0');
    return `${cleanPrefix}/${fy}/${padded}`;
}

// 1. Preview next invoice number without consuming sequence
app.get('/api/invoices/next-preview', authMiddleware, async (req, res) => {
    try {
        const docType = req.query.doc_type || 'Invoice';
        const dateInput = req.query.date || new Date().toISOString();
        const customPrefix = req.query.prefix || 'ST';
        const fy = getIndianFinancialYear(dateInput);
        const prefix = getDocPrefix(docType, customPrefix);

        const [rows] = await pool.query(
            'SELECT current_number FROM document_sequences WHERE doc_type = ? AND financial_year = ?',
            [docType, fy]
        );

        const currentSeq = rows.length > 0 ? Number(rows[0].current_number || 0) : 0;
        const nextSeq = currentSeq + 1;
        const nextNumber = formatGstInvoiceNumber(prefix, fy, nextSeq);

        // Fetch latest active invoice in this FY to guide chronological constraints (explicit DATE_FORMAT prevents timezone drift)
        const [latest] = await pool.query(
            `SELECT invoice_no, sequence_number, DATE_FORMAT(issue_date, '%Y-%m-%d') as issue_date 
             FROM invoices 
             WHERE document_type = ? AND financial_year = ? AND sequence_number IS NOT NULL AND status != "Void" 
             ORDER BY sequence_number DESC LIMIT 1`,
            [docType, fy]
        );
        const latestIssueDate = (latest.length > 0 && latest[0].issue_date) ? formatYMD(latest[0].issue_date) : null;
        const latestInvoiceNo = (latest.length > 0) ? latest[0].invoice_no : null;

        res.json({
            success: true,
            docType,
            financialYear: fy,
            prefix,
            currentSequence: currentSeq,
            nextSequence: nextSeq,
            nextNumber,
            latestIssueDate,
            latestInvoiceNo
        });
    } catch (err) {
        console.error('[Invoice Next Preview Error]', err);
        res.status(500).json({ error: 'Failed to preview next invoice number', details: err.message });
    }
});

// 2. Issue & finalize an invoice atomically with concurrency lock
app.post('/api/invoices/issue', authMiddleware, async (req, res) => {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const body = req.body || {};
        const invoiceId = body.id || crypto.randomUUID();
        const docType = body.document_type || 'Invoice';
        const issueDate = formatYMD(body.issue_date) || new Date().toISOString().split('T')[0];
        const customPrefix = body.custom_prefix || body.prefix || 'ST';
        const fy = getIndianFinancialYear(issueDate);
        const prefix = getDocPrefix(docType, customPrefix);

        // Check if invoice already has an official invoice_no assigned or is locked
        const [existing] = await conn.query('SELECT id, invoice_no, sequence_number, status, payment_status, is_locked FROM invoices WHERE id = ?', [invoiceId]);
        if (existing.length > 0 && isInvoiceRecordLocked(existing[0])) {
            await conn.rollback();
            return res.status(403).json({
                error: `Document ${existing[0].invoice_no || invoiceId} is already locked and cannot be edited.`
            });
        }
        
        let finalInvoiceNo = existing.length > 0 ? existing[0].invoice_no : null;
        let finalSeq = existing.length > 0 ? existing[0].sequence_number : null;

        // Collision safety check: If an existing invoice_no is present, verify it is not shared with any other record
        if (finalInvoiceNo) {
            const [collision] = await conn.query('SELECT id FROM invoices WHERE invoice_no = ? AND id != ?', [finalInvoiceNo, invoiceId]);
            if (collision.length > 0) {
                console.warn(`[Invoice Issue] Duplicate invoice_no ${finalInvoiceNo} on invoice ${invoiceId} collides with ${collision[0].id}. Re-allocating fresh sequence.`);
                finalInvoiceNo = null;
                finalSeq = null;
            }
        }

        if (!finalInvoiceNo) {
            // Guard 1: Duplicate Booking Check — A single booking can only have one active official tax invoice
            if (body.booking_id) {
                const [dupBookings] = await conn.query(
                    'SELECT id, invoice_no, sequence_number, status, total_amount FROM invoices WHERE booking_id = ? AND id != ? AND invoice_no IS NOT NULL AND status != "Void"',
                    [body.booking_id, invoiceId]
                );
                if (dupBookings.length > 0) {
                    await conn.rollback();
                    return res.status(409).json({
                        error: `Duplicate Booking Billing Blocked: This booking is already billed under active Tax Invoice #${dupBookings[0].invoice_no}. You cannot issue multiple active tax invoices for the same booking.`,
                        existingInvoice: dupBookings[0]
                    });
                }
            }

            // Guard 2: Chronological Sequence Check (GST Rule 46) — An invoice sequence cannot be dated earlier than the latest issued invoice in that series
            const [latestInvoice] = await conn.query(
                `SELECT invoice_no, sequence_number, DATE_FORMAT(issue_date, '%Y-%m-%d') as issue_date 
                 FROM invoices 
                 WHERE document_type = ? AND financial_year = ? AND sequence_number IS NOT NULL AND status != "Void" 
                 ORDER BY sequence_number DESC LIMIT 1`,
                [docType, fy]
            );
            if (latestInvoice.length > 0 && latestInvoice[0].issue_date) {
                const latestDateStr = formatYMD(latestInvoice[0].issue_date);
                const newIssueDateStr = formatYMD(issueDate);
                if (latestDateStr && newIssueDateStr && newIssueDateStr < latestDateStr) {
                    await conn.rollback();
                    const formattedLatest = new Date(latestDateStr + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                    const formattedNew = new Date(newIssueDateStr + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                    return res.status(422).json({
                        error: `Chronological Sequence Violation: The latest issued invoice (${latestInvoice[0].invoice_no}) is dated ${formattedLatest} (${latestDateStr}). Official GST rules require consecutive invoice dates to move forward in time. You cannot date this new invoice (${formattedNew}) earlier than ${formattedLatest}.`,
                        latestInvoice: latestInvoice[0],
                        requiredMinDate: latestDateStr
                    });
                }
            }

            // Lock and retrieve next sequence atomically for this document type and FY
            const [seqRows] = await conn.query(
                'SELECT current_number FROM document_sequences WHERE doc_type = ? AND financial_year = ? FOR UPDATE',
                [docType, fy]
            );

            let nextSeq = seqRows.length > 0 ? Number(seqRows[0].current_number || 0) : 0;
            let candidateNo = '';
            let isUnique = false;

            // Loop to guarantee absolute collision-free sequence even if historical records exist
            while (!isUnique) {
                nextSeq += 1;
                candidateNo = formatGstInvoiceNumber(prefix, fy, nextSeq);
                const [collisionCheck] = await conn.query(
                    'SELECT id FROM invoices WHERE invoice_no = ? AND id != ?',
                    [candidateNo, invoiceId]
                );
                if (collisionCheck.length === 0) {
                    isUnique = true;
                }
            }

            if (seqRows.length > 0) {
                await conn.query(
                    'UPDATE document_sequences SET current_number = ?, prefix = ? WHERE doc_type = ? AND financial_year = ?',
                    [nextSeq, prefix, docType, fy]
                );
            } else {
                const seqId = crypto.randomUUID();
                await conn.query(
                    'INSERT INTO document_sequences (id, doc_type, financial_year, prefix, current_number) VALUES (?, ?, ?, ?, ?)',
                    [seqId, docType, fy, prefix, nextSeq]
                );
            }

            finalSeq = nextSeq;
            finalInvoiceNo = candidateNo;
        }

        const nextState = computeInvoicePaymentState({
            total_amount: Number(body.total_amount || 0),
            advance_received: Number(body.advance_received || 0),
            status: body.status === 'Void' ? 'Void' : 'Sent',
            paid_at: null
        }, Number(body.amount_paid || 0));

        // Prepare full invoice payload
        const invoicePayload = {
            id: invoiceId,
            document_type: docType,
            invoice_no: finalInvoiceNo,
            financial_year: fy,
            sequence_number: finalSeq,
            is_locked: 1,
            booking_id: body.booking_id || null,
            lead_id: body.lead_id || null,
            customer_id: body.customer_id || null,
            client_name: body.client_name || 'Valued Customer',
            email: body.email || null,
            phone: body.phone || null,
            address: body.address || null,
            travel_dates: body.travel_dates || (body.travel_date_from ? `${body.travel_date_from}${body.travel_date_to ? ' to ' + body.travel_date_to : ''}` : null),
            travel_date_from: (body.travel_date_from && !String(body.travel_date_from).startsWith('1899') && !String(body.travel_date_from).startsWith('0000')) ? String(body.travel_date_from).split('T')[0] : null,
            travel_date_to: (body.travel_date_to && !String(body.travel_date_to).startsWith('1899') && !String(body.travel_date_to).startsWith('0000')) ? String(body.travel_date_to).split('T')[0] : null,
            adults: Number(body.adults || 0),
            children: Number(body.children || 0),
            subtotal: Number(body.subtotal || 0),
            discount: Number(body.discount || 0),
            tax_total: Number(body.tax_total || 0),
            total_amount: Number(body.total_amount || 0),
            status: nextState.status,
            payment_status: nextState.payment_status,
            amount_paid: nextState.amount_paid,
            driver_stay_allowance: Number(body.driver_stay_allowance || 0),
            extra_km_charges: Number(body.extra_km_charges || 0),
            extra_hrs_charges: Number(body.extra_hrs_charges || 0),
            advance_received: Number(body.advance_received || 0),
            balance_due: nextState.balance_due,
            paid_at: nextState.paid_at,
            issue_date: formatYMD(issueDate) || new Date().toISOString().split('T')[0],
            due_date: (() => {
                const rawDue = body.due_date ? formatYMD(body.due_date) : null;
                const rawIssue = formatYMD(issueDate) || new Date().toISOString().split('T')[0];
                if (rawDue && rawDue < rawIssue) {
                    console.warn(`[Invoice Issue Guard] Inverted due_date ${rawDue} < issue_date ${rawIssue}. Normalizing to issue_date.`);
                    return rawIssue;
                }
                return rawDue;
            })(),
            notes: body.notes || null,
            place_of_supply: body.place_of_supply || 'Maharashtra',
            place_of_supply_code: body.place_of_supply_code || '27',
            reverse_charge: body.reverse_charge || 'No',
            is_gst: body.is_gst !== undefined ? body.is_gst : 1,
            client_gst: body.client_gst || null,
            gst_type: body.gst_type || 'CGST_SGST',
            field_labels: body.field_labels ? (typeof body.field_labels === 'object' ? JSON.stringify(body.field_labels) : body.field_labels) : null,
            copy_type: body.copy_type || 'ORIGINAL FOR RECIPIENT'
        };

        if (existing.length > 0) {
            const keys = Object.keys(invoicePayload).filter(k => k !== 'id');
            const setClause = keys.map(k => `\`${k}\` = ?`).join(', ');
            const setValues = keys.map(k => invoicePayload[k]);
            await conn.query(`UPDATE invoices SET ${setClause} WHERE id = ?`, [...setValues, invoiceId]);
        } else {
            const cols = Object.keys(invoicePayload);
            const placeholders = cols.map(() => '?').join(', ');
            await conn.query(`INSERT INTO invoices (\`${cols.join('`, `')}\`) VALUES (${placeholders})`, Object.values(invoicePayload));
        }

        // Handle Line Items
        if (Array.isArray(body.items)) {
            await conn.query('DELETE FROM invoice_items WHERE invoice_id = ?', [invoiceId]);
            for (const item of body.items) {
                const itemId = String(item.id).startsWith('temp-') || !item.id ? crypto.randomUUID() : item.id;
                await conn.query(`
                    INSERT INTO invoice_items 
                    (id, invoice_id, description, quantity, total_days_km, unit_price, tax_rate, tax_amount, total, hsn_sac, date_from, date_to)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [
                    itemId,
                    invoiceId,
                    item.description || '',
                    Number(item.quantity || 1),
                    item.total_days_km || '1',
                    Number(item.unit_price || 0),
                    Number(item.tax_rate || 0),
                    Number(item.tax_amount || 0),
                    Number(item.total || 0),
                    item.hsn_sac || '996601',
                    item.date_from || null,
                    item.date_to || null
                ]);
            }
        }

        // Handle Custom Fields
        if (Array.isArray(body.customFields)) {
            await conn.query('DELETE FROM invoice_custom_fields WHERE invoice_id = ?', [invoiceId]);
            for (let i = 0; i < body.customFields.length; i++) {
                const cf = body.customFields[i];
                const cfId = String(cf.id).startsWith('temp-') || !cf.id ? crypto.randomUUID() : cf.id;
                await conn.query(`
                    INSERT INTO invoice_custom_fields (id, invoice_id, label, amount, is_deduction, sort_order)
                    VALUES (?, ?, ?, ?, ?, ?)
                `, [
                    cfId,
                    invoiceId,
                    cf.label || '',
                    Number(cf.amount || 0),
                    cf.is_deduction ? 1 : 0,
                    i
                ]);
            }
        }

        await conn.commit();

        auditLog('Issue', 'invoices', `Issued invoice ${finalInvoiceNo} (${invoiceId})`, req.user?.email, {
            entityType: 'invoice',
            entityId: invoiceId
        });

        res.json({
            success: true,
            data: invoicePayload,
            invoiceNo: finalInvoiceNo
        });
    } catch (err) {
        await conn.rollback();
        console.error('[Invoice Issue Error]', err);
        res.status(500).json({ error: 'Failed to issue invoice', details: err.message });
    } finally {
        conn.release();
    }
});

// 3. Create a linked Credit Note
app.post('/api/invoices/credit-note', authMiddleware, async (req, res) => {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const body = req.body || {};
        const originalInvoiceId = body.original_invoice_id;
        const creditReason = body.credit_reason || 'Tour Cancellation / Revision';
        const issueDate = body.issue_date || new Date().toISOString().split('T')[0];
        const fy = getIndianFinancialYear(issueDate);
        const prefix = 'CN';
        const creditNoteId = crypto.randomUUID();

        let originalInvoiceNo = body.original_invoice_no;
        if (!originalInvoiceNo && originalInvoiceId) {
            const [origRows] = await conn.query('SELECT invoice_no, client_name, email, phone, address, booking_id, lead_id, customer_id, client_gst FROM invoices WHERE id = ?', [originalInvoiceId]);
            if (origRows.length > 0) {
                originalInvoiceNo = origRows[0].invoice_no;
            }
        }

        // Allocate next Credit Note sequence with collision check
        const [seqRows] = await conn.query(
            'SELECT current_number FROM document_sequences WHERE doc_type = ? AND financial_year = ? FOR UPDATE',
            ['CreditNote', fy]
        );

        let nextSeq = seqRows.length > 0 ? Number(seqRows[0].current_number || 0) : 0;
        let candidateNo = '';
        let isUnique = false;

        while (!isUnique) {
            nextSeq += 1;
            candidateNo = formatGstInvoiceNumber(prefix, fy, nextSeq);
            const [collisionCheck] = await conn.query(
                'SELECT id FROM invoices WHERE invoice_no = ? AND id != ?',
                [candidateNo, creditNoteId]
            );
            if (collisionCheck.length === 0) {
                isUnique = true;
            }
        }

        if (seqRows.length > 0) {
            await conn.query(
                'UPDATE document_sequences SET current_number = ?, prefix = ? WHERE doc_type = ? AND financial_year = ?',
                [nextSeq, prefix, 'CreditNote', fy]
            );
        } else {
            await conn.query(
                'INSERT INTO document_sequences (id, doc_type, financial_year, prefix, current_number) VALUES (?, ?, ?, ?, ?)',
                [crypto.randomUUID(), 'CreditNote', fy, prefix, nextSeq]
            );
        }

        const creditNoteNo = candidateNo;

        const payload = {
            id: creditNoteId,
            document_type: 'CreditNote',
            invoice_no: creditNoteNo,
            financial_year: fy,
            sequence_number: nextSeq,
            is_locked: 1,
            original_invoice_id: originalInvoiceId || null,
            original_invoice_no: originalInvoiceNo || null,
            credit_reason: creditReason,
            booking_id: body.booking_id || null,
            lead_id: body.lead_id || null,
            customer_id: body.customer_id || null,
            client_name: body.client_name || 'Valued Customer',
            email: body.email || null,
            phone: body.phone || null,
            address: body.address || null,
            travel_dates: body.travel_dates || (body.travel_date_from ? `${body.travel_date_from}${body.travel_date_to ? ' to ' + body.travel_date_to : ''}` : null),
            travel_date_from: (body.travel_date_from && !String(body.travel_date_from).startsWith('1899') && !String(body.travel_date_from).startsWith('0000')) ? String(body.travel_date_from).split('T')[0] : null,
            travel_date_to: (body.travel_date_to && !String(body.travel_date_to).startsWith('1899') && !String(body.travel_date_to).startsWith('0000')) ? String(body.travel_date_to).split('T')[0] : null,
            subtotal: Number(body.subtotal || 0),
            discount: 0,
            tax_total: Number(body.tax_total || 0),
            total_amount: Number(body.total_amount || 0),
            status: 'Sent',
            payment_status: 'Paid',
            amount_paid: Number(body.total_amount || 0),
            balance_due: 0,
            issue_date: issueDate,
            notes: body.notes || `Credit Note issued against Tax Invoice #${originalInvoiceNo || 'N/A'}. Reason: ${creditReason}`,
            place_of_supply: body.place_of_supply || 'Maharashtra',
            place_of_supply_code: body.place_of_supply_code || '27',
            reverse_charge: 'No',
            is_gst: body.is_gst !== undefined ? body.is_gst : 1,
            client_gst: body.client_gst || null,
            gst_type: body.gst_type || 'CGST_SGST'
        };

        const cols = Object.keys(payload);
        const placeholders = cols.map(() => '?').join(', ');
        await conn.query(`INSERT INTO invoices (\`${cols.join('`, `')}\`) VALUES (${placeholders})`, Object.values(payload));

        if (Array.isArray(body.items) && body.items.length > 0) {
            for (const item of body.items) {
                const itemId = crypto.randomUUID();
                await conn.query(`
                    INSERT INTO invoice_items 
                    (id, invoice_id, description, quantity, total_days_km, unit_price, tax_rate, tax_amount, total, hsn_sac)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `, [
                    itemId,
                    creditNoteId,
                    item.description || 'Tour Cancellation Credit',
                    Number(item.quantity || 1),
                    item.total_days_km || '1',
                    Number(item.unit_price || 0),
                    Number(item.tax_rate || 0),
                    Number(item.tax_amount || 0),
                    Number(item.total || 0),
                    item.hsn_sac || '996601'
                ]);
            }
        }

        await conn.commit();

        auditLog('Create', 'invoices', `Created Credit Note ${creditNoteNo} against ${originalInvoiceNo}`, req.user?.email, {
            entityType: 'invoice',
            entityId: creditNoteId
        });

        res.json({
            success: true,
            data: payload,
            creditNoteNo
        });
    } catch (err) {
        await conn.rollback();
        console.error('[Credit Note Error]', err);
        res.status(500).json({ error: 'Failed to create credit note', details: err.message });
    } finally {
        conn.release();
    }
});

function getFyDateRange(fy) {
    const parts = (fy || '26-27').split('-');
    const startYr = 2000 + parseInt(parts[0] || '26', 10);
    const endYr = 2000 + parseInt(parts[1] || '27', 10);
    return {
        startDate: `${startYr}-04-01 00:00:00`,
        endDate: `${endYr}-03-31 23:59:59`
    };
}

// 4. GSTR-1 Summary for CA & GST filing
app.get('/api/invoices/gstr1-summary', authMiddleware, async (req, res) => {
    try {
        const fy = req.query.financial_year || getIndianFinancialYear();
        const { startDate, endDate } = getFyDateRange(fy);

        // 1. Fetch all invoices in this FY date range
        const [allInvoices] = await pool.query(`
            SELECT 
                id, document_type, invoice_no, sequence_number, status, is_gst,
                client_name, client_gst, place_of_supply, place_of_supply_code,
                issue_date, subtotal, discount, tax_total, total_amount, gst_type,
                driver_stay_allowance, extra_km_charges, extra_hrs_charges,
                original_invoice_no, credit_reason
            FROM invoices
            WHERE (financial_year = ? OR (issue_date >= ? AND issue_date <= ?))
            ORDER BY sequence_number ASC, issue_date ASC
        `, [fy, startDate, endDate]);

        // 2. Build Table 13 (Document Summary)
        const docTypes = [
            { key: 'Invoice', label: '1. Invoices for outward supply (Tax Invoices)' },
            { key: 'Quotation', label: '2. Quotations / Estimates' },
            { key: 'Proforma', label: '3. Proforma Invoices' },
            { key: 'CreditNote', label: '4. Credit Notes (Rule 53)' }
        ];

        const table13Rows = docTypes.map(dt => {
            const matches = allInvoices.filter(r => (r.document_type || 'Invoice').toLowerCase() === dt.key.toLowerCase());
            const withNo = matches.filter(r => r.invoice_no);
            const cancelled = matches.filter(r => r.status === 'Void').length;
            const total = matches.length;
            const netIssued = total - cancelled;
            
            const fromSerial = withNo.length > 0 ? withNo[0].invoice_no : (total > 0 ? `#${matches[0].id.substring(0,6).toUpperCase()}` : '—');
            const toSerial = withNo.length > 0 ? withNo[withNo.length - 1].invoice_no : (total > 0 ? `#${matches[matches.length - 1].id.substring(0,6).toUpperCase()}` : '—');

            return {
                nature_of_document: dt.label,
                doc_type: dt.key,
                from_serial_no: fromSerial,
                to_serial_no: toSerial,
                total_number: total,
                cancelled_number: cancelled,
                net_issued_number: netIssued
            };
        });

        // 3. Separate B2B vs B2C
        const activeInvoices = allInvoices.filter(r => r.status !== 'Void' && (r.document_type || 'Invoice') !== 'CreditNote');
        const b2bRows = activeInvoices.filter(r => r.client_gst && r.client_gst.trim().length >= 15);
        const b2cRows = activeInvoices.filter(r => !r.client_gst || r.client_gst.trim().length < 15);

        // 4. Sales Tax Summary Calculations
        let totalTaxable = 0;
        let totalIgst = 0;
        let totalCgst = 0;
        let totalSgst = 0;
        let totalTax = 0;

        activeInvoices.forEach(inv => {
            const sub = Number(inv.subtotal || (Number(inv.total_amount || 0) - Number(inv.tax_total || 0))) || 0;
            const tax = Number(inv.tax_total) || 0;
            totalTaxable += sub;
            totalTax += tax;

            if (inv.gst_type === 'IGST') {
                totalIgst += tax;
            } else {
                totalCgst += tax / 2;
                totalSgst += tax / 2;
            }
        });

        const salesSummary = {
            total_taxable_value: totalTaxable,
            total_igst: totalIgst,
            total_cgst: totalCgst,
            total_sgst: totalSgst,
            total_tax: totalTax,
            b2b_count: b2bRows.length,
            b2c_count: b2cRows.length,
            total_count: activeInvoices.length
        };

        res.json({
            success: true,
            data: {
                financial_year: fy,
                table13_document_summary: table13Rows,
                sales_summary: salesSummary,
                b2b: b2bRows,
                b2c: b2cRows,
                invoices: allInvoices
            }
        });
    } catch (err) {
        console.error('[GSTR1 Summary Error]', err);
        res.status(500).json({ error: 'Failed to generate GSTR1 summary', details: err.message });
    }
});

// 4a. GST Health & Integrity Audit Helper
function auditInvoiceRecords(records) {
    const checks = [];
    const issues = [];

    // Filter to outward invoices with official sequence numbers
    const officialDocs = records.filter(r => r.invoice_no && (r.document_type || 'Invoice') === 'Invoice');
    
    // 1. Sequence Continuity Check
    const seqMap = new Map();
    officialDocs.forEach(r => {
        let seq = r.sequence_number;
        if (seq == null) {
            const m = String(r.invoice_no).match(/(\d+)$/);
            if (m) seq = parseInt(m[1], 10);
        }
        if (seq != null && !isNaN(seq)) {
            seqMap.set(Number(seq), r);
        }
    });

    const seqNums = Array.from(seqMap.keys()).sort((a, b) => a - b);
    let seqStatus = 'pass';
    let seqDesc = '';
    const missingSeqs = [];

    if (seqNums.length > 0) {
        const minSeq = seqNums[0];
        const maxSeq = seqNums[seqNums.length - 1];
        for (let s = minSeq; s <= maxSeq; s++) {
            if (!seqMap.has(s)) {
                missingSeqs.push(s);
            }
        }
        if (missingSeqs.length > 0) {
            seqStatus = 'warn';
            seqDesc = `Gap detected: Missing sequence number(s) ${missingSeqs.map(n => `#${String(n).padStart(4, '0')}`).join(', ')} between min (#${String(minSeq).padStart(4, '0')}) and max (#${String(maxSeq).padStart(4, '0')}).`;
            issues.push(seqDesc);
        } else {
            seqDesc = `Continuous serial numbers from #${String(minSeq).padStart(4, '0')} to #${String(maxSeq).padStart(4, '0')} (${seqNums.length} documents, 0 missing).`;
        }
    } else {
        seqDesc = 'No sequential tax invoices in selected period.';
    }
    checks.push({ id: 'sequence', title: 'Sequence Continuity (CGST Rule 13)', status: seqStatus, description: seqDesc });

    // 2. Chronological Consistency Check
    const sortedOfficial = [...officialDocs].sort((a, b) => {
        const seqA = a.sequence_number != null ? Number(a.sequence_number) : (parseInt(String(a.invoice_no).replace(/\D+/g, ''), 10) || 0);
        const seqB = b.sequence_number != null ? Number(b.sequence_number) : (parseInt(String(b.invoice_no).replace(/\D+/g, ''), 10) || 0);
        return seqA - seqB;
    });

    let chronoViolations = [];
    for (let i = 1; i < sortedOfficial.length; i++) {
        const prev = sortedOfficial[i - 1];
        const curr = sortedOfficial[i];
        if (prev.issue_date && curr.issue_date) {
            const pDate = new Date(prev.issue_date).getTime();
            const cDate = new Date(curr.issue_date).getTime();
            if (cDate < pDate) {
                const pStr = new Date(prev.issue_date).toLocaleDateString('en-GB');
                const cStr = new Date(curr.issue_date).toLocaleDateString('en-GB');
                chronoViolations.push(`${curr.invoice_no} (${cStr}) dated earlier than ${prev.invoice_no} (${pStr})`);
            }
        }
    }
    if (chronoViolations.length > 0) {
        const msg = `Chronological order violation: ${chronoViolations.join('; ')}`;
        issues.push(msg);
        checks.push({ id: 'chronology', title: 'Chronological Integrity (Forward Dates)', status: 'fail', description: msg });
    } else {
        checks.push({ id: 'chronology', title: 'Chronological Integrity (Forward Dates)', status: 'pass', description: 'All sequential invoice dates advance forward in time without backdating anomalies.' });
    }

    // 3. Due Date Integrity Check
    let dueDateViolations = [];
    records.forEach(r => {
        if (r.issue_date && r.due_date) {
            const iDate = new Date(r.issue_date).getTime();
            const dDate = new Date(r.due_date).getTime();
            if (dDate < iDate) {
                const iStr = new Date(r.issue_date).toLocaleDateString('en-GB');
                const dStr = new Date(r.due_date).toLocaleDateString('en-GB');
                dueDateViolations.push(`${r.invoice_no || r.id?.substring(0, 8)}: Due date (${dStr}) < Issue date (${iStr})`);
            }
        }
    });
    if (dueDateViolations.length > 0) {
        const msg = `Inverted dates detected: ${dueDateViolations.join('; ')}`;
        issues.push(msg);
        checks.push({ id: 'due_date', title: 'Due Date Validity (Due >= Issue)', status: 'fail', description: msg });
    } else {
        checks.push({ id: 'due_date', title: 'Due Date Validity (Due >= Issue)', status: 'pass', description: 'All due dates are on or after issue dates across all documents.' });
    }

    // 4. Duplicate Billing / Booking Check
    const activeRecords = records.filter(r => r.status !== 'Void');
    const bookingMap = new Map();
    const dupBookings = [];
    activeRecords.forEach(r => {
        if (r.booking_id) {
            if (bookingMap.has(r.booking_id)) {
                dupBookings.push(`Booking #${r.booking_id} shared by ${bookingMap.get(r.booking_id)} and ${r.invoice_no || r.id?.substring(0, 8)}`);
            } else {
                bookingMap.set(r.booking_id, r.invoice_no || r.id?.substring(0, 8));
            }
        }
    });

    if (dupBookings.length > 0) {
        const msg = `Duplicate booking billing: ${dupBookings.join('; ')}`;
        issues.push(msg);
        checks.push({ id: 'duplicates', title: 'Duplicate Invoicing Guard', status: 'fail', description: msg });
    } else {
        checks.push({ id: 'duplicates', title: 'Duplicate Invoicing Guard', status: 'pass', description: 'Zero duplicate bookings or overlapping invoices detected.' });
    }

    const overallStatus = issues.length > 0 ? (checks.some(c => c.status === 'fail') ? 'fail' : 'warn') : 'pass';

    return {
        overallStatus,
        checks,
        issuesCount: issues.length,
        issues
    };
}

// 4b. Flexible Invoices GST Export Query (Period ranges, custom dates, full filters & SAC items)
app.get('/api/invoices/export-query', authMiddleware, async (req, res) => {
    try {
        const {
            start_date,
            end_date,
            financial_year,
            doc_type = 'All',
            status = 'Active',
            gst_type = 'All',
            summary_only = 'false',
            include_items = 'false'
        } = req.query;

        let whereClauses = ['1=1'];
        let params = [];

        // 1. Date Range or Financial Year Filtering
        if (start_date && end_date) {
            whereClauses.push(`((issue_date >= ? AND issue_date <= ?) OR (issue_date IS NULL AND created_at >= ? AND created_at <= ?))`);
            params.push(start_date, end_date, `${start_date} 00:00:00`, `${end_date} 23:59:59`);
        } else if (financial_year) {
            const { startDate, endDate } = getFyDateRange(financial_year);
            whereClauses.push(`(financial_year = ? OR (issue_date >= ? AND issue_date <= ?))`);
            params.push(financial_year, startDate, endDate);
        }

        // 2. Document Type Filtering
        if (doc_type && doc_type !== 'All') {
            whereClauses.push(`document_type = ?`);
            params.push(doc_type);
        }

        // 3. Status Filtering
        if (status === 'Active') {
            whereClauses.push(`status != 'Void'`);
        } else if (status === 'Paid') {
            whereClauses.push(`(status = 'Paid' OR payment_status = 'Paid')`);
        } else if (status && status !== 'All') {
            whereClauses.push(`status = ?`);
            params.push(status);
        }

        // 4. GST / Supply Type Filtering
        if (gst_type === 'CGST_SGST') {
            whereClauses.push(`(gst_type = 'CGST_SGST' OR place_of_supply_code = '27' OR LOWER(place_of_supply) LIKE '%maharashtra%')`);
        } else if (gst_type === 'IGST') {
            whereClauses.push(`(gst_type = 'IGST' OR (place_of_supply_code != '27' AND place_of_supply_code IS NOT NULL AND place_of_supply_code != ''))`);
        } else if (gst_type === 'B2B') {
            whereClauses.push(`client_gst IS NOT NULL AND CHAR_LENGTH(TRIM(client_gst)) >= 15`);
        } else if (gst_type === 'B2C') {
            whereClauses.push(`(client_gst IS NULL OR CHAR_LENGTH(TRIM(client_gst)) < 15)`);
        }

        const whereSql = whereClauses.join(' AND ');

        // If only summary is requested for quick preview:
        if (summary_only === 'true') {
            const [summaryRows] = await pool.query(`
                SELECT 
                    COUNT(*) as total_count,
                    COALESCE(SUM(CASE WHEN document_type = 'CreditNote' THEN -subtotal ELSE subtotal END), 0) as total_taxable,
                    COALESCE(SUM(CASE WHEN document_type = 'CreditNote' THEN -tax_total ELSE tax_total END), 0) as total_tax,
                    COALESCE(SUM(CASE WHEN document_type = 'CreditNote' THEN -total_amount ELSE total_amount END), 0) as total_amount,
                    COALESCE(SUM(CASE WHEN client_gst IS NOT NULL AND CHAR_LENGTH(TRIM(client_gst)) >= 15 THEN 1 ELSE 0 END), 0) as b2b_count,
                    COALESCE(SUM(CASE WHEN client_gst IS NULL OR CHAR_LENGTH(TRIM(client_gst)) < 15 THEN 1 ELSE 0 END), 0) as b2c_count
                FROM invoices
                WHERE ${whereSql}
            `, params);

            // Run fast lightweight compliance audit
            const [lightweightRows] = await pool.query(`
                SELECT id, document_type, invoice_no, sequence_number, status, issue_date, due_date, booking_id, client_name, total_amount
                FROM invoices
                WHERE ${whereSql}
                ORDER BY sequence_number ASC, issue_date ASC
            `, params);

            const audit = auditInvoiceRecords(lightweightRows);

            return res.json({
                success: true,
                summary: summaryRows[0] || { total_count: 0, total_taxable: 0, total_tax: 0, total_amount: 0, b2b_count: 0, b2c_count: 0 },
                audit
            });
        }

        // Fetch full matching invoices with all columns and formatted calendar dates
        const [invoices] = await pool.query(`
            SELECT 
                *,
                DATE_FORMAT(issue_date, '%Y-%m-%d') as issue_date,
                DATE_FORMAT(due_date, '%Y-%m-%d') as due_date
            FROM invoices
            WHERE ${whereSql}
            ORDER BY issue_date ASC, sequence_number ASC, created_at ASC
        `, params);

        let itemsMap = {};
        let customFieldsMap = {};
        if (include_items === 'true' && invoices.length > 0) {
            const invoiceIds = invoices.map(i => i.id);
            const chunkSize = 500;
            for (let i = 0; i < invoiceIds.length; i += chunkSize) {
                const chunk = invoiceIds.slice(i, i + chunkSize);
                const [itemRows] = await pool.query(
                    `SELECT *,
                            DATE_FORMAT(date_from, '%Y-%m-%d') as date_from,
                            DATE_FORMAT(date_to, '%Y-%m-%d') as date_to
                     FROM invoice_items
                     WHERE invoice_id IN (?)
                     ORDER BY id ASC`,
                    [chunk]
                );
                itemRows.forEach(it => {
                    if (!itemsMap[it.invoice_id]) itemsMap[it.invoice_id] = [];
                    itemsMap[it.invoice_id].push(it);
                });

                // Batch-fetch custom fields to eliminate N+1 fetches and ensure 100% data fidelity
                try {
                    const [cfRows] = await pool.query(
                        `SELECT id, invoice_id, label, amount, is_deduction
                         FROM invoice_custom_fields
                         WHERE invoice_id IN (?)
                         ORDER BY id ASC`,
                        [chunk]
                    );
                    cfRows.forEach(cf => {
                        if (!customFieldsMap[cf.invoice_id]) customFieldsMap[cf.invoice_id] = [];
                        customFieldsMap[cf.invoice_id].push(cf);
                    });
                } catch (cfErr) {
                    console.warn('[Invoices Export Query] Custom fields fetch error (optional):', cfErr.message);
                }
            }
        }

        // Attach items and custom fields to each invoice
        const invoicesWithItems = invoices.map(inv => ({
            ...inv,
            items: itemsMap[inv.id] || [],
            custom_fields: customFieldsMap[inv.id] || []
        }));

        // Compute summary metrics
        let totalTaxable = 0;
        let totalTax = 0;
        let totalAmount = 0;
        let totalIgst = 0;
        let totalCgst = 0;
        let totalSgst = 0;
        let b2bCount = 0;
        let b2cCount = 0;

        invoices.forEach(inv => {
            const sign = inv.document_type === 'CreditNote' ? -1 : 1;
            const taxable = Number(inv.subtotal || 0) * sign;
            const tax = Number(inv.tax_total || 0) * sign;
            const total = Number(inv.total_amount || 0) * sign;
            totalTaxable += taxable;
            totalTax += tax;
            totalAmount += total;

            const isInterState = inv.gst_type === 'IGST' || (inv.place_of_supply_code && inv.place_of_supply_code !== '27');
            if (isInterState) {
                totalIgst += tax;
            } else {
                totalCgst += tax / 2;
                totalSgst += tax / 2;
            }

            if (inv.client_gst && inv.client_gst.trim().length >= 15) {
                b2bCount++;
            } else {
                b2cCount++;
            }
        });

        res.json({
            success: true,
            count: invoices.length,
            summary: {
                total_count: invoices.length,
                total_taxable: totalTaxable,
                total_tax: totalTax,
                total_amount: totalAmount,
                total_igst: totalIgst,
                total_cgst: totalCgst,
                total_sgst: totalSgst,
                b2b_count: b2bCount,
                b2c_count: b2cCount
            },
            audit: auditInvoiceRecords(invoices),
            invoices: invoicesWithItems
        });
    } catch (err) {
        console.error('[Invoices Export Query Error]', err);
        res.status(500).json({ error: 'Failed to query invoices for export', details: err.message });
    }
});

// 5. Sequence status & Starting number configuration
app.get('/api/invoices/sequences', authMiddleware, async (req, res) => {
    try {
        const fy = req.query.financial_year || getIndianFinancialYear();
        const [rows] = await pool.query('SELECT * FROM document_sequences WHERE financial_year = ?', [fy]);
        res.json({ success: true, financialYear: fy, data: rows });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch sequences', details: err.message });
    }
});

app.post('/api/invoices/set-starting-number', authMiddleware, async (req, res) => {
    if (req.user?.role !== 'admin' && req.user?.role !== 'Admin') {
        return res.status(403).json({ error: 'Admin access required' });
    }
    try {
        const { doc_type, financial_year, prefix, starting_number } = req.body;
        const fy = financial_year || getIndianFinancialYear();
        const num = Math.max(0, Number(starting_number || 0));
        const cleanPrefix = (prefix || 'ST').trim().toUpperCase();

        const [existing] = await pool.query(
            'SELECT id FROM document_sequences WHERE doc_type = ? AND financial_year = ?',
            [doc_type, fy]
        );

        if (existing.length > 0) {
            await pool.query(
                'UPDATE document_sequences SET current_number = ?, prefix = ? WHERE doc_type = ? AND financial_year = ?',
                [num, cleanPrefix, doc_type, fy]
            );
        } else {
            await pool.query(
                'INSERT INTO document_sequences (id, doc_type, financial_year, prefix, current_number) VALUES (?, ?, ?, ?, ?)',
                [crypto.randomUUID(), doc_type, fy, cleanPrefix, num]
            );
        }

        auditLog('Update', 'document_sequences', `Set sequence for ${doc_type} (${fy}) to ${num}`, req.user?.email);
        res.json({ success: true, doc_type, financialYear: fy, starting_number: num });
    } catch (err) {
        res.status(500).json({ error: 'Failed to update starting number', details: err.message });
    }
});

// 6. Unified Customer/Booking/Lead Search for Invoices
app.get('/api/invoices/link-search', authMiddleware, async (req, res) => {
    try {
        const q = (req.query.q || '').trim();
        const type = (req.query.type || 'all').toLowerCase();
        const limit = Math.min(parseInt(req.query.limit) || 40, 100);
        const term = `%${q}%`;
        const results = [];

        // 1. Search Bookings
        if (type === 'all' || type === 'bookings') {
            const bQuery = q ? `
                SELECT id, booking_number, customer_name, customer_email, customer_phone, residential_address, 
                       booking_date, end_date, total_price, status, pax_adult, pax_child, number_of_people, 
                       title, customer_id, lead_id
                FROM bookings
                WHERE customer_name LIKE ? OR customer_email LIKE ? OR customer_phone LIKE ? 
                   OR booking_number LIKE ? OR title LIKE ? OR id LIKE ? OR residential_address LIKE ?
                ORDER BY created_at DESC
                LIMIT ?
            ` : `
                SELECT id, booking_number, customer_name, customer_email, customer_phone, residential_address, 
                       booking_date, end_date, total_price, status, pax_adult, pax_child, number_of_people, 
                       title, customer_id, lead_id
                FROM bookings
                ORDER BY created_at DESC
                LIMIT ?
            `;
            const bParams = q ? [term, term, term, term, term, term, term, limit] : [limit];
            const [bRows] = await pool.query(bQuery, bParams);

            bRows.forEach(r => {
                results.push({
                    id: r.id,
                    source_type: 'booking',
                    title_badge: 'Booking',
                    record_number: r.booking_number ? `BK-${r.booking_number}` : `#${(r.id || '').substring(0, 6).toUpperCase()}`,
                    client_name: r.customer_name || 'Unknown Client',
                    email: r.customer_email || '',
                    phone: r.customer_phone || '',
                    address: r.residential_address || '',
                    start_date: r.booking_date,
                    end_date: r.end_date,
                    destination_or_title: r.title || 'Tour Booking',
                    adults: r.pax_adult || r.number_of_people || 2,
                    children: r.pax_child !== undefined && r.pax_child !== null ? Number(r.pax_child) : 0,
                    amount: Number(r.total_price || 0),
                    status: r.status || 'Confirmed',
                    customer_id: r.customer_id || null,
                    booking_id: r.id,
                    lead_id: r.lead_id || null,
                    created_at: r.booking_date
                });
            });
        }

        // 2. Search Leads
        if (type === 'all' || type === 'leads') {
            const lQuery = q ? `
                SELECT id, lead_number, name, email, phone, residential_address, start_date, end_date, 
                       budget, potential_value, destination, status, travelers, pax_adult, pax_child, customer_id
                FROM leads
                WHERE name LIKE ? OR email LIKE ? OR phone LIKE ? OR destination LIKE ? 
                   OR lead_number LIKE ? OR id LIKE ? OR residential_address LIKE ?
                ORDER BY created_at DESC
                LIMIT ?
            ` : `
                SELECT id, lead_number, name, email, phone, residential_address, start_date, end_date, 
                       budget, potential_value, destination, status, travelers, pax_adult, pax_child, customer_id
                FROM leads
                ORDER BY created_at DESC
                LIMIT ?
            `;
            const lParams = q ? [term, term, term, term, term, term, term, limit] : [limit];
            const [lRows] = await pool.query(lQuery, lParams);

            lRows.forEach(r => {
                results.push({
                    id: r.id,
                    source_type: 'lead',
                    title_badge: 'Lead',
                    record_number: r.lead_number ? `LD-${r.lead_number}` : `#${(r.id || '').substring(0, 6).toUpperCase()}`,
                    client_name: r.name || 'Unknown Lead',
                    email: r.email || '',
                    phone: r.phone || '',
                    address: r.residential_address || '',
                    start_date: r.start_date,
                    end_date: r.end_date,
                    destination_or_title: r.destination || 'Custom Tour Lead',
                    adults: r.pax_adult || (r.travelers && r.travelers !== 'N/A' ? parseInt(r.travelers) || 2 : 2),
                    children: r.pax_child !== undefined && r.pax_child !== null ? Number(r.pax_child) : 0,
                    amount: Number(r.budget || r.potential_value || 0),
                    status: r.status || 'New',
                    customer_id: r.customer_id || null,
                    booking_id: null,
                    lead_id: r.id,
                    created_at: r.start_date
                });
            });
        }

        // 3. Search Customer Master
        if (type === 'all' || type === 'customers') {
            const cQuery = q ? `
                SELECT id, name, email, phone, address, billing_address, gstin, location, status
                FROM customers
                WHERE name LIKE ? OR email LIKE ? OR phone LIKE ? OR gstin LIKE ? 
                   OR address LIKE ? OR billing_address LIKE ? OR id LIKE ?
                ORDER BY created_at DESC
                LIMIT ?
            ` : `
                SELECT id, name, email, phone, address, billing_address, gstin, location, status
                FROM customers
                ORDER BY created_at DESC
                LIMIT ?
            `;
            const cParams = q ? [term, term, term, term, term, term, term, limit] : [limit];
            const [cRows] = await pool.query(cQuery, cParams);

            cRows.forEach(r => {
                results.push({
                    id: r.id,
                    source_type: 'customer',
                    title_badge: 'Customer',
                    record_number: `CUST-${(r.id || '').substring(0, 6).toUpperCase()}`,
                    client_name: r.name || 'Registered Customer',
                    email: r.email || '',
                    phone: r.phone || '',
                    address: r.billing_address || r.address || '',
                    gstin: r.gstin || '',
                    start_date: null,
                    end_date: null,
                    destination_or_title: r.location || 'Customer Account',
                    adults: 2,
                    children: 0,
                    amount: 0,
                    status: r.status || 'Active',
                    customer_id: r.id,
                    booking_id: null,
                    lead_id: null
                });
            });
        }

        res.json({ success: true, count: results.length, data: results });
    } catch (err) {
        console.error('[Link Search Error]', err);
        res.status(500).json({ error: 'Failed to search linkable records', details: err.message });
    }
});

// Dedicated staff members fetch to include today's daily attendance logs
app.get('/api/crud/staff_members', authMiddleware, async (req, res) => {
    // Check permission
    if (req.user?.role !== 'admin' && req.user?.role !== 'Admin') {
        // Allow if querying for their own email or ID (self-access bypass)
        const isSelfQuery = (req.query.eq_email && String(req.query.eq_email).trim().toLowerCase() === req.user.email?.trim().toLowerCase()) ||
                            (req.query.eq_id && String(req.query.eq_id) === String(req.user.staffId));

        if (!isSelfQuery) {
            const { permissions, isAdmin } = await getStaffPermissionsAndScope(req.user);
            const hasStaffView = isAdmin || 
                                 Boolean(permissions.staff_management?.view) || 
                                 Boolean(permissions.staff?.view) ||
                                 Boolean(permissions.bookings?.view) ||
                                 Boolean(permissions.leads?.view) ||
                                 Boolean(permissions.tasks?.view) ||
                                 Boolean(permissions.dashboard?.view) ||
                                 Boolean(permissions.analytics?.view) ||
                                 Boolean(permissions.reports?.view) ||
                                 Boolean(permissions.operations?.view) ||
                                 Boolean(permissions.incentives?.view) ||
                                 Boolean(permissions.team_performance?.view) ||
                                 Boolean(permissions.proposals?.view) ||
                                 Boolean(permissions.attendance?.view);
            if (!hasStaffView) {
                return res.status(403).json({ error: 'Unauthorized: Staff view access required.' });
            }
        }
    }

    try {
        let query = `
            SELECT 
                s.*,
                a.status AS attendance_status,
                a.check_in_time,
                a.check_out_time,
                a.location AS current_location,
                m.name AS manager_name,
                m.email AS manager_email,
                m.employee_code AS manager_code,
                d.name AS designation_name,
                b.name AS branch_name
            FROM \`staff_members\` s
            LEFT JOIN \`attendance_logs\` a 
                ON s.id = a.staff_id AND a.date = CURRENT_DATE()
            LEFT JOIN \`staff_members\` m
                ON s.reporting_to_id = m.id
            LEFT JOIN \`designations\` d
                ON s.designation_id = d.id
            LEFT JOIN \`branches\` b
                ON s.branch_id = b.id
        `;
        const params = [];
        const whereClauses = [];

        // Support standard equality filters (e.g. eq_email=...)
        const eqFilters = Object.entries(req.query).filter(([k]) => k.startsWith('eq_'));
        if (eqFilters.length > 0) {
            eqFilters.forEach(([key, val]) => {
                const col = key.replace('eq_', '');
                if (isValidColumn(col)) {
                    if (col === 'email') {
                        const normVal = String(val).trim().toLowerCase();
                        whereClauses.push(`(LOWER(TRIM(s.\`email\`)) = ? OR LOWER(COALESCE(s.\`alternate_emails\`, '')) LIKE ?)`);
                        params.push(normVal, `%"${normVal}"%`);
                    } else {
                        whereClauses.push(`s.\`${col}\` = ?`);
                        params.push(val);
                    }
                }
            });
        }

        if (whereClauses.length > 0) {
            query += ' WHERE ' + whereClauses.join(' AND ');
        }

        query += ' ORDER BY s.created_at DESC';

        const [rows] = await pool.query(query, params);
        res.json({ data: rows });
    } catch (error) {
        console.error('GET /staff_members error:', error);
        res.status(500).json({ error: 'Failed to fetch staff members' });
    }
});

// GET all rows from a table
// Supports: ?order=column&asc=true&limit=100&select=col1,col2
// Supports: ?eq_field=value for equality filters
// Supports: ?join=related_table for left joins
app.get('/api/crud/:table', optionalAuthMiddleware, injectPackageStatusFilter, validateTable, permissionGuard, async (req, res) => {
    const { table } = req.params;
    const { order, asc, limit, select } = req.query;

    try {
        // Validate select columns
        let columns = '*';
        if (select) {
            const cols = select.split(',').map(c => c.trim());
            if (!cols.every(isValidColumn)) {
                return res.status(400).json({ error: 'Invalid column name in select parameter' });
            }
            columns = cols.map(c => `\`${c}\``).join(', ');
        } else if (table === 'invoices') {
            columns = `*, DATE_FORMAT(issue_date, '%Y-%m-%d') as issue_date, DATE_FORMAT(due_date, '%Y-%m-%d') as due_date, DATE_FORMAT(travel_date_from, '%Y-%m-%d') as travel_date_from, DATE_FORMAT(travel_date_to, '%Y-%m-%d') as travel_date_to`;
        }
        let query = `SELECT ${columns} FROM \`${table}\``;
        const params = [];

        // Build WHERE clauses from eq_ prefixed query params
        const whereClauses = [];
        
        // --- Strict RBAC Scoping & Ownership Validation ---
        const { isAdmin, queryScope, department, permissions: staffPerms, staffId: resolvedStaffId } = await getStaffPermissionsAndScope(req.user);
        const targetModules = CO_ACCESS_MODULES[table] || (TABLE_TO_MODULE[table] ? [TABLE_TO_MODULE[table]] : []);
        const primaryMod = targetModules[0];
        const moduleScope = staffPerms?.[primaryMod]?.scope;

        let effectiveScope = 'all';
        if (!isAdmin && req.user?.role !== 'admin' && req.user?.role !== 'Admin') {
            const userScopeStr = String(queryScope || '').toLowerCase();
            const modScopeStr = String(moduleScope || '').toLowerCase();

            if (userScopeStr.includes('all') || userScopeStr === 'global') {
                effectiveScope = 'all';
            } else if (modScopeStr === 'all' || modScopeStr === 'global') {
                effectiveScope = 'all';
            } else if (modScopeStr === 'department' || userScopeStr.includes('department')) {
                effectiveScope = 'department';
            } else {
                effectiveScope = 'assigned';
            }
        }

        if (effectiveScope === 'assigned' || effectiveScope === 'department') {
            let staffIds = [];
            if (effectiveScope === 'department' && department) {
                const [deptStaff] = await pool.query('SELECT id FROM staff_members WHERE department = ?', [department]);
                staffIds = deptStaff.map(s => s.id);
            } else {
                if (resolvedStaffId && !staffIds.includes(Number(resolvedStaffId))) {
                    staffIds.push(Number(resolvedStaffId));
                }
                if (req.user?.staffId && !staffIds.includes(Number(req.user.staffId))) {
                    staffIds.push(Number(req.user.staffId));
                }
                if (staffIds.length === 0 && req.user?.email) {
                    const [sRows] = await pool.query('SELECT id FROM staff_members WHERE LOWER(email) = LOWER(?) OR alternate_emails LIKE ?', [req.user.email, `%"${req.user.email}"%`]);
                    staffIds = sRows.map(s => s.id);
                }

                // Corporate Hierarchy Scoping: Include downline subordinates for team leads & managers
                if (staffIds.length > 0) {
                    try {
                        const primaryStaffId = staffIds[0];
                        const downline = await getStaffDownline(pool, primaryStaffId);
                        if (downline?.ids?.length > 0) {
                            for (const subId of downline.ids) {
                                if (!staffIds.includes(subId)) {
                                    staffIds.push(subId);
                                }
                            }
                        }
                    } catch (downlineErr) {
                        console.warn('[CRUD Scoping] Failed to resolve staff downline:', downlineErr.message);
                    }
                }
            }

            if (staffIds.length > 0) {
                const myDataTables = ['leads', 'bookings', 'follow_ups', 'tasks'];
                if (table === 'leads') {
                    const placeholders = staffIds.map(() => '?').join(',');
                    const jsonChecks = staffIds.map(() => 
                        `(JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?) OR JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?))`
                    ).join(' OR ');
                    const bChecks1 = staffIds.map(() => 
                        `(JSON_CONTAINS(COALESCE(b_sub1.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(b_sub1.assigned_staff_ids, '[]'), ?))`
                    ).join(' OR ');
                    const bChecks2 = staffIds.map(() => 
                        `(JSON_CONTAINS(COALESCE(b_sub2.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(b_sub2.assigned_staff_ids, '[]'), ?))`
                    ).join(' OR ');
                    whereClauses.push(`(
                        (\`assigned_to\` IN (${placeholders}) OR ${jsonChecks})
                        OR \`id\` IN (SELECT b_sub1.lead_id FROM bookings b_sub1 WHERE b_sub1.lead_id IS NOT NULL AND (b_sub1.assigned_to IN (${placeholders}) OR ${bChecks1}))
                        OR \`converted_booking_id\` IN (SELECT b_sub2.id FROM bookings b_sub2 WHERE (b_sub2.assigned_to IN (${placeholders}) OR ${bChecks2}))
                    )`);
                    params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                    params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                    params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                } else if (table === 'bookings') {
                    const placeholders = staffIds.map(() => '?').join(',');
                    const jsonChecks = staffIds.map(() => 
                        `(JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?) OR JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?))`
                    ).join(' OR ');
                    const lChecks1 = staffIds.map(() => 
                        `(JSON_CONTAINS(COALESCE(l_sub1.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(l_sub1.assigned_staff_ids, '[]'), ?))`
                    ).join(' OR ');
                    const lChecks2 = staffIds.map(() => 
                        `(JSON_CONTAINS(COALESCE(l_sub2.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(l_sub2.assigned_staff_ids, '[]'), ?))`
                    ).join(' OR ');
                    whereClauses.push(`(
                        (\`assigned_to\` IN (${placeholders}) OR ${jsonChecks})
                        OR \`lead_id\` IN (SELECT l_sub1.id FROM leads l_sub1 WHERE (l_sub1.assigned_to IN (${placeholders}) OR ${lChecks1}))
                        OR \`id\` IN (SELECT l_sub2.converted_booking_id FROM leads l_sub2 WHERE l_sub2.converted_booking_id IS NOT NULL AND (l_sub2.assigned_to IN (${placeholders}) OR ${lChecks2}))
                    )`);
                    params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                    params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                    params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                } else if (myDataTables.includes(table)) {
                    whereClauses.push(`\`assigned_to\` IN (${staffIds.map(() => '?').join(',')})`);
                    params.push(...staffIds);
                } else if (table === 'proposals' || table === 'lead_logs') {
                    const placeholders = staffIds.map(() => '?').join(',');
                    const jsonChecks = staffIds.map(() => 
                        `(JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?) OR JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?))`
                    ).join(' OR ');
                    whereClauses.push(`\`lead_id\` IN (SELECT \`id\` FROM \`leads\` WHERE (\`assigned_to\` IN (${placeholders}) OR ${jsonChecks}))`);
                    params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                } else if (table === 'booking_transactions' || table === 'supplier_bookings') {
                    const placeholders = staffIds.map(() => '?').join(',');
                    const jsonChecks = staffIds.map(() => 
                        `(JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?) OR JSON_CONTAINS(COALESCE(\`assigned_staff_ids\`, '[]'), ?))`
                    ).join(' OR ');
                    whereClauses.push(`\`booking_id\` IN (SELECT \`id\` FROM \`bookings\` WHERE (\`assigned_to\` IN (${placeholders}) OR ${jsonChecks}))`);
                    params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                }
            }
        }

        const eqFilters = Object.entries(req.query).filter(([k]) => k.startsWith('eq_'));
        if (eqFilters.length > 0) {
            eqFilters.forEach(([key, val]) => {
                const col = key.replace('eq_', '');
                if (isValidColumn(col)) {
                    if (table === 'staff_members' && col === 'email') {
                        whereClauses.push(`(LOWER(\`email\`) = LOWER(?) OR alternate_emails LIKE ? OR JSON_CONTAINS(COALESCE(alternate_emails, '[]'), ?))`);
                        params.push(val, `%${val}%`, JSON.stringify(val));
                    } else {
                        whereClauses.push(`\`${col}\` = ?`);
                        params.push(val);
                    }
                }
            });
        }

        // Build WHERE clauses from like_ prefixed query params (partial text search)
        const likeFilters = Object.entries(req.query).filter(([k]) => k.startsWith('like_'));
        if (likeFilters.length > 0) {
            likeFilters.forEach(([key, val]) => {
                const col = key.replace('like_', '');
                if (isValidColumn(col)) {
                    whereClauses.push(`\`${col}\` LIKE ?`);
                    params.push(`%${val}%`);
                }
            });
        }

        // Table-specific multi-column search: ?search=term
        if (req.query.search) {
            const term = `%${String(req.query.search).trim()}%`;
            const tableSearchCols = {
                bookings: ['customer_name', 'customer_email', 'customer_phone', 'booking_number', 'title', 'residential_address', 'id'],
                leads: ['name', 'email', 'phone', 'destination', 'lead_number', 'residential_address', 'id'],
                customers: ['name', 'email', 'phone', 'location', 'address', 'billing_address', 'gstin', 'id'],
                invoices: ['invoice_no', 'original_invoice_no', 'client_name', 'email', 'phone', 'client_gst', 'booking_id', 'notes', 'id'],
                packages: ['title', 'destination', 'id'],
                custom_packages: ['title', 'destination', 'id'],
                vendors: ['name', 'company_name', 'email', 'phone', 'service_type', 'city', 'id'],
                driver_master: ['name', 'phone', 'license_number', 'city', 'id'],
                vehicle_master: ['vehicle_name', 'vehicle_number', 'model', 'id'],
                staff_members: ['name', 'email', 'phone', 'designation', 'id']
            };

            const searchCols = (tableSearchCols[table] || ['name', 'title', 'email', 'phone', 'id']).filter(isValidColumn);
            if (searchCols.length > 0) {
                whereClauses.push(`(${searchCols.map(col => `\`${col}\` LIKE ?`).join(' OR ')})`);
                searchCols.forEach(() => params.push(term));
            }
        }

        // Invoice-specific advanced filters (overdue, pending, paid effective, date range, tax/B2B mode)
        if (table === 'invoices') {
            if (req.query.overdue_only === 'true') {
                whereClauses.push(`COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice' AND status NOT IN ('Draft', 'Void', 'Paid') AND payment_status != 'Paid' AND due_date IS NOT NULL AND due_date < CURRENT_DATE()`);
            } else if (req.query.pending_only === 'true') {
                whereClauses.push(`COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice' AND status NOT IN ('Draft', 'Void', 'Paid') AND payment_status != 'Paid'`);
            } else if (req.query.paid_effective === 'true') {
                whereClauses.push(`(status = 'Paid' OR payment_status = 'Paid') AND status != 'Void'`);
            } else if (req.query.paid_this_month === 'true') {
                whereClauses.push(`COALESCE(NULLIF(document_type, ''), 'Invoice') = 'Invoice' AND status != 'Void' AND (status = 'Paid' OR payment_status = 'Paid') AND MONTH(COALESCE(paid_at, updated_at, issue_date)) = MONTH(CURRENT_DATE()) AND YEAR(COALESCE(paid_at, updated_at, issue_date)) = YEAR(CURRENT_DATE())`);
            }
            if (req.query.eq_payment_status) {
                whereClauses.push(`payment_status = ?`);
                params.push(req.query.eq_payment_status);
            }
            if (req.query.start_date) {
                whereClauses.push(`COALESCE(DATE(issue_date), DATE(created_at)) >= ?`);
                params.push(req.query.start_date);
            }
            if (req.query.end_date) {
                whereClauses.push(`COALESCE(DATE(issue_date), DATE(created_at)) <= ?`);
                params.push(req.query.end_date);
            }
            if (req.query.gst_filter === 'B2B') {
                whereClauses.push(`is_gst = 1 AND client_gst IS NOT NULL AND CHAR_LENGTH(TRIM(client_gst)) >= 15`);
            } else if (req.query.gst_filter === 'B2C') {
                whereClauses.push(`is_gst = 1 AND (client_gst IS NULL OR CHAR_LENGTH(TRIM(client_gst)) < 15)`);
            } else if (req.query.gst_filter === 'NON_GST') {
                whereClauses.push(`is_gst = 0`);
            }
        }

        const whereSql = whereClauses.length > 0 ? ' WHERE ' + whereClauses.join(' AND ') : '';
        query += whereSql;

        let total = null;
        if (table === 'invoices' || req.query.include_total === 'true') {
            const [[countRow]] = await pool.query(`SELECT COUNT(*) as total FROM \`${table}\`${whereSql}`, params);
            total = Number(countRow?.total || 0);
        }

        if (order) {
            if (!isValidColumn(order)) {
                return res.status(400).json({ error: 'Invalid column name in order parameter' });
            }
            const dir = asc === 'true' ? 'ASC' : 'DESC';
            query += ` ORDER BY \`${order}\` ${dir}`;
        }

        if (limit) {
            query += ` LIMIT ${parseInt(limit) || 100}`;
            if (req.query.offset) {
                query += ` OFFSET ${parseInt(req.query.offset) || 0}`;
            } else if (req.query.page) {
                const p = parseInt(req.query.page) || 1;
                const l = parseInt(limit) || 100;
                query += ` OFFSET ${(p - 1) * l}`;
            }
        }

        const [rows] = await pool.query(query, params);
        const isRequesterAdmin = req.user?.role === 'admin' || req.user?.role === 'Admin';
        const safeRows = (table === 'settings' && !isRequesterAdmin)
            ? rows.map(r => (
                typeof r.setting_key === 'string' && /(apiKey|secret|token|password)/i.test(r.setting_key)
                    ? { ...r, setting_value: '' }
                    : r
            ))
            : rows;
        res.json(total !== null ? { data: safeRows, total } : { data: safeRows });
    } catch (error) {
        console.error(`GET /${table} error:`, error);
        res.status(500).json({ error: `Failed to fetch from ${table}` });
    }
});

// GET single row by ID
app.get('/api/crud/:table/:id', optionalAuthMiddleware, validateTable, permissionGuard, async (req, res) => {
    const { table, id } = req.params;
    try {
        const [rows] = await pool.query(`SELECT * FROM \`${table}\` WHERE id = ?`, [id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
        
        // Ownership check for non-admin users
        const { isAdmin, queryScope, staffId: resolvedStaffId } = await getStaffPermissionsAndScope(req.user);
        if (req.user && req.user.role !== 'admin' && req.user.role !== 'Admin' && !isAdmin) {
            const hasAllScope = queryScope === 'Show All Queries' || queryScope === 'Global';
            if (!hasAllScope) {
                const staffId = resolvedStaffId || req.user.staffId;
                const myDataTables = ['leads', 'bookings', 'follow_ups', 'tasks'];
                const checkRecordOwnership = (rec) => {
                    if (!rec) return false;
                    if (String(rec.assigned_to || '') === String(staffId)) return true;
                    if (rec.assigned_staff_ids) {
                        try {
                            const parsed = typeof rec.assigned_staff_ids === 'string' ? JSON.parse(rec.assigned_staff_ids) : rec.assigned_staff_ids;
                            if (Array.isArray(parsed) && parsed.map(String).includes(String(staffId))) return true;
                        } catch (_) {}
                    }
                    return false;
                };

                if (myDataTables.includes(table)) {
                    if (!checkRecordOwnership(rows[0])) {
                        return res.status(403).json({ error: 'Unauthorized: You do not own this record.' });
                    }
                } else if (table === 'proposals' || table === 'lead_logs') {
                    const leadId = rows[0].lead_id;
                    const [leadRows] = await pool.query('SELECT assigned_to, assigned_staff_ids FROM leads WHERE id = ?', [leadId]);
                    if (leadRows.length === 0 || !checkRecordOwnership(leadRows[0])) {
                        return res.status(403).json({ error: 'Unauthorized: You do not own this record.' });
                    }
                } else if (table === 'booking_transactions' || table === 'supplier_bookings') {
                    const bookingId = rows[0].booking_id;
                    const [bookingRows] = await pool.query('SELECT assigned_to, assigned_staff_ids FROM bookings WHERE id = ?', [bookingId]);
                    if (bookingRows.length === 0 || !checkRecordOwnership(bookingRows[0])) {
                        return res.status(403).json({ error: 'Unauthorized: You do not own this record.' });
                    }
                }
            }
        }
        
        const isRequesterAdmin = req.user?.role === 'admin' || req.user?.role === 'Admin';
        const row = (table === 'settings' && !isRequesterAdmin && typeof rows[0]?.setting_key === 'string' && /(apiKey|secret|token|password)/i.test(rows[0].setting_key))
            ? { ...rows[0], setting_value: '' }
            : rows[0];
        res.json({ data: row });
    } catch (error) {
        console.error(`GET /${table}/${id} error:`, error);
        res.status(500).json({ error: `Failed to fetch from ${table}` });
    }
});

// Fix #21: When staff_members email is updated, sync to users table
app.put('/api/crud/staff_members/:id', authMiddleware, writeGuard, async (req, res) => {
    const { id } = req.params;
    const body = req.body;
    try {
        if (!body || Object.keys(body).length === 0) {
            return res.status(400).json({ error: 'No fields to update' });
        }

        // Invalidate permissions cache on any staff update
        _permissionsCache.clear();

        // Fetch old staff details for sync before the update is applied
        const [oldStaffRows] = await pool.query('SELECT email, user_type FROM staff_members WHERE id = ?', [id]);
        const oldStaff = oldStaffRows[0];

        const fields = Object.keys(body).filter(k => isValidColumn(k));
        if (fields.length === 0) return res.status(400).json({ error: 'No valid fields' });
        const values = fields.map(k => {
            const v = body[k];
            return typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
        });
        const setClause = fields.map(f => `\`${f}\` = ?`).join(', ');
        await pool.query(`UPDATE \`staff_members\` SET ${setClause} WHERE id = ?`, [...values, id]);

        // Sync email and user_type changes to the users table
        if (oldStaff) {
            const targetEmail = body.email || oldStaff.email;

            // Sync email if changed
            if (body.email && oldStaff.email !== body.email) {
                await pool.query('UPDATE users SET email = ? WHERE email = ?', [body.email, oldStaff.email])
                    .catch(e => console.error('Email sync to users failed:', e.message));
            }

            // Sync role/user_type if user_type is updated
            if (body.user_type && oldStaff.user_type !== body.user_type) {
                const newRole = body.user_type === 'Admin' ? 'admin' : 'staff';
                await pool.query('UPDATE users SET role = ? WHERE email = ?', [newRole, targetEmail])
                    .catch(e => console.error('Role sync to users failed:', e.message));
            }
        }

        const [updated] = await pool.query('SELECT * FROM `staff_members` WHERE id = ?', [id]);
        res.json({ data: updated[0] || {} });
    } catch (error) {
        console.error(`PUT /staff_members/${id} error:`, error);
        res.status(500).json({ error: 'Failed to update staff member' });
    }
});


// ─── Sanitize DB Body: convert empty-string dates to null ───────────────────
// MySQL stores empty-string dates as 0000-00-00, which Node.js mysql2 returns
// as a JavaScript Date of 1899-11-30. Nullifying them prevents this bug.
const DATE_COLUMNS = new Set([
    'start_date', 'end_date', 'booking_date', 'travel_date', 'departure_date',
    'return_date', 'check_in', 'check_out', 'dob', 'date_of_birth',
    'created_at', 'updated_at', 'scheduled_at', 'completed_at',
    'travel_date_from', 'travel_date_to', 'issue_date', 'due_date',
    'date_from', 'date_to'
]);
function sanitizeDbBody(body) {
    if (!body || typeof body !== 'object') return body;
    const sanitized = { ...body };
    for (const [key, val] of Object.entries(sanitized)) {
        if (DATE_COLUMNS.has(key)) {
            if (val === '' || val === undefined || val === null) {
                sanitized[key] = null;
            } else if (typeof val === 'string' && (val.startsWith('1899') || val.startsWith('0000'))) {
                sanitized[key] = null;
            }
        }
    }
    return sanitized;
}

const TABLE_COLUMNS_CACHE = {};
async function filterDbBodyByTable(table, body) {
    if (!body || typeof body !== 'object') return body;
    const sanitized = { ...body };

    // Table-specific field alias mapping (e.g., 'notes' -> 'preferences' for leads table)
    if (table === 'leads') {
        if ('notes' in sanitized) {
            if (!sanitized.preferences && sanitized.notes) {
                sanitized.preferences = sanitized.notes;
            }
            delete sanitized.notes;
        }
    }

    // Filter out any keys that do not correspond to physical DB columns
    try {
        if (!TABLE_COLUMNS_CACHE[table]) {
            const [cols] = await pool.query(`SHOW COLUMNS FROM \`${table}\``);
            TABLE_COLUMNS_CACHE[table] = new Set(cols.map(c => c.Field));
        }
        const validCols = TABLE_COLUMNS_CACHE[table];
        if (validCols && validCols.size > 0) {
            for (const key of Object.keys(sanitized)) {
                if (!validCols.has(key)) {
                    delete sanitized[key];
                }
            }
        }
    } catch (e) {
        console.warn(`[filterDbBodyByTable] Failed to fetch columns for table '${table}':`, e.message);
    }

    return sanitized;
}
// ─────────────────────────────────────────────────────────────────────────────

// ── Invoice Lock Guard Helpers ──────────────────────────────────────────────
const INVOICE_LOCKED_PAYMENT_ONLY_FIELDS = new Set([
    'amount_paid',
    'payment_status',
    'balance_due',
    'status',
    'updated_at'
]);

function isInvoiceRecordLocked(inv) {
    if (!inv) return false;
    return Number(inv.is_locked) === 1 || Boolean(inv.invoice_no) || inv.status === 'Void' || inv.payment_status === 'Paid';
}

async function getLockedInvoiceById(invoiceId) {
    if (!invoiceId) return null;
    const [[inv]] = await pool.query(
        'SELECT id, invoice_no, is_locked, status, payment_status FROM invoices WHERE id = ?',
        [invoiceId]
    );
    return isInvoiceRecordLocked(inv) ? inv : null;
}

async function getLockedParentInvoiceForChild(table, recordId, fallbackInvoiceId) {
    let targetInvoiceId = fallbackInvoiceId || null;
    if (!targetInvoiceId && recordId && (table === 'invoice_items' || table === 'invoice_custom_fields')) {
        const [[child]] = await pool.query(`SELECT invoice_id FROM \`${table}\` WHERE id = ?`, [recordId]);
        targetInvoiceId = child?.invoice_id || null;
    }
    return targetInvoiceId ? getLockedInvoiceById(targetInvoiceId) : null;
}
// ─────────────────────────────────────────────────────────────────────────────

// POST - Insert new row
app.post('/api/crud/:table', authMiddleware, validateTable, writeGuard, permissionGuard, async (req, res) => {
    const { table } = req.params;
    let body = sanitizeDbBody(req.body);
    body = await filterDbBodyByTable(table, body);
    try {
        if (table === 'invoice_items' || table === 'invoice_custom_fields') {
            const lockedParent = await getLockedInvoiceById(body.invoice_id);
            if (lockedParent) {
                return res.status(403).json({
                    error: `Invoice ${lockedParent.invoice_no || lockedParent.id} is locked and cannot be edited.`
                });
            }
        }
        // Auto-generate UUID if missing for non-auto-increment tables
        const autoIncrementTables = ['users', 'staff_members', 'audit_logs', 'lead_logs', 'booking_transactions', 'account_transactions'];
        if (!body.id && !autoIncrementTables.includes(table)) {
            body.id = crypto.randomUUID();
        }

        // Invoices Guard: Generic CRUD creation of an invoice must NEVER set official sequential numbers
        // Only /api/invoices/issue or /api/invoices/credit-note are authorized to allocate official sequences
        if (table === 'invoices') {
            if (body.status === 'Draft' || !body.status) {
                body.invoice_no = null;
                body.sequence_number = null;
                body.is_locked = 0;
            } else if (body.invoice_no) {
                const [dup] = await pool.query('SELECT id FROM invoices WHERE invoice_no = ?', [body.invoice_no]);
                if (dup.length > 0) {
                    console.warn(`[Invoice Guard] Blocked attempt to insert duplicate invoice_no: ${body.invoice_no} (already used by ${dup[0].id})`);
                    body.invoice_no = null;
                    body.sequence_number = null;
                    body.status = 'Draft';
                }
            }
            if (body.due_date && body.issue_date) {
                const dDue = formatYMD(body.due_date);
                const dIssue = formatYMD(body.issue_date);
                if (dDue && dIssue && dDue < dIssue) {
                    console.warn(`[Invoice Guard] Inverted due_date ${dDue} < issue_date ${dIssue} on insert. Normalizing to issue_date.`);
                    body.due_date = dIssue;
                }
            }
            delete body.created_at;
        }

        // Default auto-assignment: If a staff (non-admin) creates a record in assigned data tables without an explicit assignee, assign it to them
        const assignedDataTables = ['leads', 'bookings', 'follow_ups', 'tasks'];
        const { isAdmin, queryScope, permissions, department, staffId: resolvedStaffId } = await getStaffPermissionsAndScope(req.user);
        if (assignedDataTables.includes(table) && req.user && req.user.role !== 'admin' && req.user.role !== 'Admin' && !isAdmin) {
            // Determine effective scope for this table
            const userScopeStr = String(queryScope || '').toLowerCase();
            const targetModules = CO_ACCESS_MODULES[table] || (TABLE_TO_MODULE[table] ? [TABLE_TO_MODULE[table]] : []);
            const primaryMod = targetModules[0];
            const modScopeStr = String(permissions?.[primaryMod]?.scope || '').toLowerCase();
            const hasAllScope = userScopeStr.includes('all') || userScopeStr === 'global' || modScopeStr === 'all' || modScopeStr === 'global';
            const hasDeptScope = userScopeStr.includes('department') || modScopeStr === 'department';

            // Resolve creator's staffId
            let creatorStaffId = req.user.staffId && !isNaN(Number(req.user.staffId)) ? Number(req.user.staffId) : null;
            if (!creatorStaffId && req.user.email) {
                const [staffRows] = await pool.query('SELECT id FROM staff_members WHERE LOWER(email) = LOWER(?) OR alternate_emails LIKE ?', [req.user.email, `%"${req.user.email}"%`]);
                if (staffRows.length > 0) creatorStaffId = Number(staffRows[0].id);
            }

            // Coerce assigned_to: treat empty string as unset
            const rawAssignedTo = body.assigned_to;
            const isUnset = rawAssignedTo === undefined || rawAssignedTo === null || rawAssignedTo === '' || rawAssignedTo === 'undefined';

            if (!hasAllScope) {
                if (!hasDeptScope) {
                    // Assigned-only staff: ALWAYS force assigned_to to creator's staffId
                    if (creatorStaffId) {
                        body.assigned_to = creatorStaffId;
                    }
                } else {
                    // Department-scoped staff: can assign within their department or defaults to self
                    if (isUnset) {
                        if (creatorStaffId) body.assigned_to = creatorStaffId;
                    } else {
                        const parsed = parseInt(rawAssignedTo, 10);
                        if (!isNaN(parsed) && department) {
                            const [targetDept] = await pool.query('SELECT department FROM staff_members WHERE id = ?', [parsed]);
                            if (targetDept.length > 0 && targetDept[0].department === department) {
                                body.assigned_to = parsed;
                            } else {
                                body.assigned_to = creatorStaffId || null;
                            }
                        } else {
                            body.assigned_to = creatorStaffId || null;
                        }
                    }
                }
            } else {
                // All / Global scope
                if (isUnset) {
                    if (creatorStaffId) body.assigned_to = creatorStaffId;
                } else {
                    const parsed = parseInt(rawAssignedTo, 10);
                    body.assigned_to = isNaN(parsed) ? null : parsed;
                }
            }
        } else if (assignedDataTables.includes(table) && body.assigned_to !== undefined && body.assigned_to !== null && body.assigned_to !== '') {
            // Admin path: still coerce to integer to prevent type mismatches
            const parsed = parseInt(body.assigned_to, 10);
            body.assigned_to = isNaN(parsed) ? null : parsed;
        }

        // ─── Multi-Staff Assignment Normalization ───
        if (table === 'leads' || table === 'bookings') {
            let staffIds = [];
            if (body.assigned_staff_ids !== undefined && body.assigned_staff_ids !== null) {
                let parsed = body.assigned_staff_ids;
                if (typeof parsed === 'string') {
                    try { parsed = JSON.parse(parsed); } catch(_) { parsed = []; }
                }
                if (Array.isArray(parsed)) {
                    staffIds = Array.from(new Set(parsed.map(Number).filter(n => !isNaN(n) && n > 0)));
                }
            }
            if (body.assigned_to && !staffIds.includes(Number(body.assigned_to))) {
                staffIds.push(Number(body.assigned_to));
            }
            if (staffIds.length > 0) {
                body.assigned_staff_ids = JSON.stringify(staffIds);
                if (!body.assigned_to) body.assigned_to = staffIds[0];
            } else if (body.assigned_to) {
                body.assigned_staff_ids = JSON.stringify([Number(body.assigned_to)]);
            }
        }

        // Convert JSON objects/arrays to strings for JSON columns
        if (table === 'customer_memberships' && body.status === 'Active' && body.customer_id) {
            await pool.query(
                "UPDATE customer_memberships SET status = 'Cancelled', notes = ? WHERE customer_id = ? AND status = 'Active'",
                [`Superseded by direct enrollment in ${body.plan_name || 'new plan'}`, body.customer_id]
            );
        }

        // ── Booking Creation Idempotency & Duplicate Prevention Guard ──
        if (table === 'bookings') {
            syncBookingDurationFields(body);

            if (body.lead_id) {
                const [existingByLead] = await pool.query(
                    "SELECT * FROM bookings WHERE lead_id = ? AND created_at >= NOW() - INTERVAL 15 SECOND ORDER BY created_at DESC LIMIT 1",
                    [body.lead_id]
                );
                if (existingByLead.length > 0) {
                    console.warn(`[Idempotency] Duplicate booking creation prevented for lead_id: ${body.lead_id}. Returning existing booking ${existingByLead[0].id}.`);
                    return res.json({ data: existingByLead[0], isDuplicatePrevented: true });
                }
            } else if (body.customer_name && body.booking_date) {
                const [existingByPayload] = await pool.query(
                    "SELECT * FROM bookings WHERE customer_name = ? AND title = ? AND booking_date = ? AND total_price = ? AND created_at >= NOW() - INTERVAL 5 SECOND ORDER BY created_at DESC LIMIT 1",
                    [body.customer_name, body.title || '', body.booking_date, Number(body.total_price || 0)]
                );
                if (existingByPayload.length > 0) {
                    console.warn(`[Idempotency] Rapid duplicate booking creation prevented for ${body.customer_name}. Returning existing booking ${existingByPayload[0].id}.`);
                    return res.json({ data: existingByPayload[0], isDuplicatePrevented: true });
                }
            }
        }
        // ───────────────────────────────────────────────────────────────

        const columns = Object.keys(body);
        const values = Object.values(body).map(v =>
            typeof v === 'object' && v !== null ? JSON.stringify(v) : v
        );
        const placeholders = columns.map(() => '?').join(', ');
        const colNames = columns.map(c => `\`${c}\``).join(', ');

        let result;
        let fetchedId;
        let inserted;

        // Atomic ACID transaction when creating a booking converted from a lead
        if (table === 'bookings' && body.lead_id) {
            const conn = await pool.getConnection();
            try {
                await conn.beginTransaction();

                const [insResult] = await conn.query(
                    `INSERT INTO \`${table}\` (${colNames}) VALUES (${placeholders})`,
                    values
                );
                result = insResult;
                fetchedId = body.id || insResult.insertId;

                await conn.query(
                    "UPDATE leads SET status = 'Converted', converted_booking_id = ? WHERE id = ?",
                    [fetchedId, body.lead_id]
                );
                await conn.query(
                    "INSERT INTO lead_logs (lead_id, type, content, timestamp, sender) VALUES (?, 'System', ?, NOW(), 'System')",
                    [body.lead_id, `Lead converted to Booking ${fetchedId}.`]
                ).catch((e) => console.warn('[Lead Logs] Auto-log warning:', e.message));

                const [rows] = await conn.query(`SELECT * FROM \`${table}\` WHERE id = ?`, [fetchedId]);
                inserted = rows;

                await conn.commit();
                console.log(`[Lead Conversion TX] Atomically committed booking ${fetchedId} and linked lead ${body.lead_id}`);
            } catch (txErr) {
                await conn.rollback();
                console.error(`[Lead Conversion TX Error] Rolled back booking creation for lead ${body.lead_id}:`, txErr);
                throw txErr;
            } finally {
                conn.release();
            }
        } else {
            const [insResult] = await pool.query(
                `INSERT INTO \`${table}\` (${colNames}) VALUES (${placeholders})`,
                values
            );
            result = insResult;
            fetchedId = body.id || insResult.insertId;
            const [rows] = await pool.query(`SELECT * FROM \`${table}\` WHERE id = ?`, [fetchedId]);
            inserted = rows;
        }

        if (table === 'staff_members') {
            clearPermissionsCache();
        }

        // Server-side audit log with staff attribution
        const staffInfo = await getStaffInfo(req);
        auditLog(
            'RECORD_CREATED',
            table,
            `${staffInfo.name} (ID: #${staffInfo.id || 'N/A'}) created ${table.slice(0, -1)}: ${body.name || body.customer_name || body.title || fetchedId}`,
            staffInfo.email || staffInfo.name,
            {
                staffId: staffInfo.id,
                staffName: staffInfo.name,
                entityType: table === 'leads' ? 'lead' : table === 'bookings' ? 'booking' : table === 'invoices' ? 'invoice' : null,
                entityId: fetchedId,
                details: `Created new ${table.slice(0, -1)}: ${body.name || body.customer_name || body.title || body.client_name || ''}`
            }
        );

        // Transactional Email & Commission Triggers on Creation
        if (table === 'leads' && body.assigned_to) {
            sendAgentIntroductionEmail(fetchedId);
        }
        if (table === 'proposals') {
            sendProposalEmail(fetchedId);
        }
        if (table === 'bookings' && (/^confirmed$/i.test(body.status) || /^completed$/i.test(body.status) || /^paid$/i.test(body.payment_status))) {
            sendInvoiceEmail(fetchedId);
            autoCalculatePartnerCommission(fetchedId);
        }

        // Auto-create user record for partners if created via CRUD
        // SECURITY: Uses a random secure password — admin must use "Reset Password" to set it
        if (table === 'partners' && body.email) {
            const trimmedEmail = body.email.trim().toLowerCase();
            const [existingUser] = await pool.query('SELECT id FROM users WHERE email = ?', [trimmedEmail]);
            if (existingUser.length === 0) {
                const randomPassword = crypto.randomBytes(20).toString('hex');
                const secureHash = await bcrypt.hash(randomPassword, 10);
                await pool.query(
                    'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)',
                    [trimmedEmail, secureHash, 'partner']
                );
                console.log(`Auto-created users record for partner: ${trimmedEmail} (random password — use Reset Password to set).`);
            }
        }

        // Auto-create system note in lead_logs when a lead is tagged in marketing_logs
        if (table === 'marketing_log_leads' && body.lead_id && body.log_id) {
            try {
                const senderEmail = req.user?.email || 'System';
                let senderName = 'System';
                if (req.user?.staffId) {
                    const [[staffMember]] = await pool.query('SELECT name FROM staff_members WHERE id = ?', [req.user.staffId]);
                    if (staffMember) senderName = staffMember.name;
                } else {
                    senderName = senderEmail.split('@')[0];
                }
                const [[log]] = await pool.query('SELECT date FROM marketing_logs WHERE id = ?', [body.log_id]);
                const formattedDate = log && log.date ? new Date(log.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : new Date().toDateString();
                
                await pool.query(
                    `INSERT INTO lead_logs (lead_id, type, content, sender, timestamp) VALUES (?, 'Activity', ?, ?, NOW())`,
                    [body.lead_id, `Touched during daily marketing log on ${formattedDate} by ${senderName}`, senderName]
                );
            } catch (err) {
                console.warn('[Lead Logs Hook] Failed to auto-create lead activity log:', err.message);
            }
        }

        // Auto-create system note in booking_notes when a booking is tagged in marketing_logs
        if (table === 'marketing_log_bookings' && body.booking_id && body.log_id) {
            try {
                const senderEmail = req.user?.email || 'System';
                let senderName = 'System';
                if (req.user?.staffId) {
                    const [[staffMember]] = await pool.query('SELECT name FROM staff_members WHERE id = ?', [req.user.staffId]);
                    if (staffMember) senderName = staffMember.name;
                } else {
                    senderName = senderEmail.split('@')[0];
                }
                const [[log]] = await pool.query('SELECT date FROM marketing_logs WHERE id = ?', [body.log_id]);
                const formattedDate = log && log.date ? new Date(log.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : new Date().toDateString();
                
                // Fetch existing booking notes
                const [[booking]] = await pool.query('SELECT booking_notes FROM bookings WHERE id = ?', [body.booking_id]);
                let notes = [];
                if (booking && booking.booking_notes) {
                    try {
                        notes = typeof booking.booking_notes === 'string' ? JSON.parse(booking.booking_notes) : booking.booking_notes;
                    } catch (e) {
                        notes = [];
                    }
                }
                if (!Array.isArray(notes)) notes = [];

                // Append new system note
                const noteId = crypto.randomUUID();
                notes.push({
                    id: noteId,
                    text: `Touched during daily marketing log on ${formattedDate} by ${senderName}`,
                    date: new Date().toISOString(),
                    author: senderName,
                    isPinned: false
                });

                // Save back to bookings table
                await pool.query(
                    'UPDATE bookings SET booking_notes = ? WHERE id = ?',
                    [JSON.stringify(notes), body.booking_id]
                );
            } catch (err) {
                console.warn('[Booking Notes Hook] Failed to auto-create booking log note:', err.message);
            }
        }

        // Lead & Booking Playbook Triggers on Creation
        if (table === 'leads' && inserted[0]) {
            // Non-fatal: playbook generation failure must NOT cause lead creation to fail
            generateLeadPlaybook(fetchedId, inserted[0].status, inserted[0].assigned_to, req.user?.email)
                .catch(playbookErr => console.warn('[Playbook] Lead playbook generation failed (non-fatal):', playbookErr.message));
        } else if (table === 'bookings' && inserted[0]) {
            generateBookingPlaybook(fetchedId, inserted[0].type, inserted[0].assigned_to, req.user?.email)
                .catch(playbookErr => console.warn('[Playbook] Booking playbook generation failed (non-fatal):', playbookErr.message));
        }

        // ─── Returning Customer Auto-Link for Admin-Created Leads (Rank 1 + Rank 3 + Rank 4) ───
        // Only runs if no customer_id was explicitly provided by the form
        if (table === 'leads' && !body.customer_id && (body.phone || body.alt_phone || body.whatsapp)) {
            try {
                const candidatePhones = [body.phone, body.alt_phone, body.whatsapp]
                    .map(normalisePhone)
                    .filter((p, idx, arr) => p && p.length >= 6 && arr.indexOf(p) === idx);
                let matchedCustomer = null;
                for (const normPhone of candidatePhones) {
                    matchedCustomer = await findMatchingCustomer(normPhone);
                    if (matchedCustomer) break;
                }
                if (matchedCustomer) {
                    await pool.query(
                        'UPDATE leads SET customer_id = ?, is_returning_customer = 1 WHERE id = ?',
                        [matchedCustomer.id, fetchedId]
                    );
                    // Refresh the inserted row so the response contains the linked fields
                    const [refreshed] = await pool.query(`SELECT * FROM \`leads\` WHERE id = ?`, [fetchedId]);
                    if (refreshed[0]) inserted[0] = refreshed[0];
                    console.log(`[ReturnCustomer] Admin lead ${fetchedId} auto-linked to customer: ${matchedCustomer.name} (${matchedCustomer.id})`);
                }
            } catch (linkErr) {
                // Non-fatal — lead was already created, just log the warning
                console.warn('[ReturnCustomer] Admin lead link failed (non-fatal):', linkErr.message);
            }
        }
        // ─────────────────────────────────────────────────────────────────────────────────────────

        res.status(201).json({ data: inserted[0] || { id: fetchedId } });
    } catch (error) {
        console.error(`POST /${table} error:`, error);
        res.status(500).json({ error: `Failed to insert into ${table}`, details: error.message });
    }
});

// Helper: Cascade lead assignment changes to all converted/linked bookings
async function cascadeLeadAssigneeToBookings(leadId, newAssignee, newStaffIds = null) {
    if (!leadId) return;
    try {
        let staffIdsJson = null;
        if (newStaffIds) {
            staffIdsJson = typeof newStaffIds === 'string' ? newStaffIds : JSON.stringify(newStaffIds);
        } else if (newAssignee) {
            staffIdsJson = JSON.stringify([Number(newAssignee)]);
        } else {
            staffIdsJson = JSON.stringify([]);
        }
        const primary = newAssignee ? Number(newAssignee) : (newStaffIds && Array.isArray(newStaffIds) && newStaffIds.length > 0 ? Number(newStaffIds[0]) : null);

        // 1. Update bookings linked by lead_id or by leads.converted_booking_id
        await pool.query(`
            UPDATE bookings 
            SET assigned_to = ?, assigned_staff_ids = ? 
            WHERE lead_id = ? 
               OR id = (SELECT converted_booking_id FROM leads WHERE id = ? AND converted_booking_id IS NOT NULL AND converted_booking_id != '')
        `, [primary, staffIdsJson, leadId, leadId]);

        // 2. Also update checklist tasks for linked bookings
        await pool.query(`
            UPDATE tasks
            SET assigned_to = ?
            WHERE (related_booking_id IN (SELECT id FROM bookings WHERE lead_id = ?) OR related_lead_id = ?)
              AND category = 'checklist' AND status = 'Pending'
        `, [primary, leadId, leadId]);

        console.log(`[CascadeAssignee] Successfully propagated lead ${leadId} assignment to bookings (staff: ${primary}, ids: ${staffIdsJson})`);
    } catch (err) {
        console.warn(`[CascadeAssignee] Failed to propagate lead ${leadId} assignment to bookings:`, err.message);
    }
}

// Helper: Cascade booking assignment changes to the linked lead
async function cascadeBookingAssigneeToLead(bookingId, newAssignee, newStaffIds = null) {
    if (!bookingId) return;
    try {
        let staffIdsJson = null;
        if (newStaffIds) {
            staffIdsJson = typeof newStaffIds === 'string' ? newStaffIds : JSON.stringify(newStaffIds);
        } else if (newAssignee) {
            staffIdsJson = JSON.stringify([Number(newAssignee)]);
        } else {
            staffIdsJson = JSON.stringify([]);
        }
        const primary = newAssignee ? Number(newAssignee) : (newStaffIds && Array.isArray(newStaffIds) && newStaffIds.length > 0 ? Number(newStaffIds[0]) : null);

        // Find linked lead by lead_id or by converted_booking_id
        await pool.query(`
            UPDATE leads
            SET assigned_to = ?, assigned_staff_ids = ? 
            WHERE id = (SELECT lead_id FROM bookings WHERE id = ? AND lead_id IS NOT NULL AND lead_id != '')
               OR converted_booking_id = ?
        `, [primary, staffIdsJson, bookingId, bookingId]);

        // Also update checklist tasks for this booking and its linked lead
        await pool.query(`
            UPDATE tasks
            SET assigned_to = ?
            WHERE (related_booking_id = ? OR related_lead_id = (SELECT lead_id FROM bookings WHERE id = ?))
              AND category = 'checklist' AND status = 'Pending'
        `, [primary, bookingId, bookingId]);

        console.log(`[CascadeAssignee] Successfully propagated booking ${bookingId} assignment to linked lead (staff: ${primary}, ids: ${staffIdsJson})`);
    } catch (err) {
        console.warn(`[CascadeAssignee] Failed to propagate booking ${bookingId} assignment to lead:`, err.message);
    }
}

// PUT - Update row by ID
app.put('/api/crud/:table/:id', authMiddleware, validateTable, writeGuard, permissionGuard, async (req, res) => {
    const { table, id } = req.params;
    let body = sanitizeDbBody(req.body);
    body = await filterDbBodyByTable(table, body);
    try {
        // Invoices Guard: Enforce lock on issued/paid/void invoices, prevent duplicate invoice_no, and prevent bypassing official numbering
        if (table === 'invoices') {
            const [[currentInv]] = await pool.query('SELECT * FROM invoices WHERE id = ?', [id]);
            if (currentInv) {
                if (isInvoiceRecordLocked(currentInv)) {
                    const updatedCols = Object.keys(body).filter(k => k !== 'id' && k !== 'created_at');
                    const hasDisallowedField = updatedCols.some(k => !INVOICE_LOCKED_PAYMENT_ONLY_FIELDS.has(k));
                    const revertsIssuedToDraft = Boolean(currentInv.invoice_no) && body.status === 'Draft';
                    const unlocksVoid = currentInv.status === 'Void' && body.status && body.status !== 'Void';
                    const voidsPaidTaxInvoice = currentInv.payment_status === 'Paid' && Boolean(currentInv.invoice_no) && (currentInv.document_type || 'Invoice') === 'Invoice' && body.status === 'Void';
                    if (hasDisallowedField || revertsIssuedToDraft || unlocksVoid || voidsPaidTaxInvoice) {
                        return res.status(403).json({
                            error: `Invoice ${currentInv.invoice_no || id} is locked and cannot be edited. Create a Credit Note or Duplicate to a new draft instead.`
                        });
                    }
                } else {
                    // Draft/unnumbered invoice: cannot move directly to Sent or Paid without assigning official sequence
                    const isMovingOutOfDraft = body.status && body.status !== 'Draft' && body.status !== 'Void';
                    if (!currentInv.invoice_no && isMovingOutOfDraft) {
                        return res.status(400).json({
                            error: 'Draft documents must be finalized using "Issue & Lock" so an official GST serial number is assigned.'
                        });
                    }
                }

                // Keep status, payment_status, amount_paid, balance_due, and paid_at consistent
                if (body.status === 'Paid' && body.payment_status === undefined && body.amount_paid === undefined) {
                    const settled = computeInvoicePaymentState(currentInv, Math.max(0, Number(currentInv.total_amount || 0) - Number(currentInv.advance_received || 0)));
                    body.payment_status = settled.payment_status;
                    body.amount_paid = settled.amount_paid;
                    body.balance_due = settled.balance_due;
                    body.paid_at = settled.paid_at;
                } else if (body.amount_paid !== undefined || body.payment_status !== undefined) {
                    const targetPaid = body.amount_paid !== undefined
                        ? Number(body.amount_paid || 0)
                        : (body.payment_status === 'Paid'
                            ? Math.max(0, Number(currentInv.total_amount || 0) - Number(currentInv.advance_received || 0))
                            : (body.payment_status === 'Unpaid' ? 0 : Number(currentInv.amount_paid || 0)));
                    const synced = computeInvoicePaymentState(currentInv, targetPaid, body.total_amount !== undefined ? body.total_amount : null);
                    body.amount_paid = synced.amount_paid;
                    body.balance_due = synced.balance_due;
                    body.payment_status = body.payment_status || synced.payment_status;
                    if (currentInv.status !== 'Draft' && currentInv.status !== 'Void') {
                        body.status = body.status || synced.status;
                    }
                    body.paid_at = synced.paid_at;
                }
            }
            if (body.invoice_no) {
                const [dup] = await pool.query('SELECT id FROM invoices WHERE invoice_no = ? AND id != ?', [body.invoice_no, id]);
                if (dup.length > 0) {
                    return res.status(409).json({ error: `Invoice number ${body.invoice_no} is already assigned to document ${dup[0].id}` });
                }
            }
            if (body.due_date && body.issue_date) {
                const dDue = formatYMD(body.due_date);
                const dIssue = formatYMD(body.issue_date);
                if (dDue && dIssue && dDue < dIssue) {
                    console.warn(`[Invoice Guard] Inverted due_date ${dDue} < issue_date ${dIssue} on update. Normalizing to issue_date.`);
                    body.due_date = dIssue;
                }
            } else if (body.due_date && !body.issue_date) {
                const [cur] = await pool.query("SELECT DATE_FORMAT(issue_date, '%Y-%m-%d') as issue_date FROM invoices WHERE id = ?", [id]);
                if (cur.length > 0 && cur[0].issue_date) {
                    const curIssue = formatYMD(cur[0].issue_date);
                    const dDue = formatYMD(body.due_date);
                    if (dDue && curIssue && dDue < curIssue) {
                        body.due_date = curIssue;
                    }
                }
            }
            delete body.created_at;
        }
        if (table === 'invoice_items' || table === 'invoice_custom_fields') {
            const lockedParent = await getLockedParentInvoiceForChild(table, id, body.invoice_id);
            if (lockedParent) {
                return res.status(403).json({
                    error: `Invoice ${lockedParent.invoice_no || lockedParent.id} is locked and its items cannot be modified.`
                });
            }
        }

        // Lead, Booking & Proposal Playbook / Email Triggers on Update (fetch old record before update)
        let oldLead = null;
        let oldBooking = null;
        let oldProposal = null;
        if (table === 'leads') {
            const [[row]] = await pool.query('SELECT * FROM leads WHERE id = ?', [id]);
            oldLead = row;
        } else if (table === 'bookings') {
            const [[row]] = await pool.query('SELECT * FROM bookings WHERE id = ?', [id]);
            oldBooking = row;
        } else if (table === 'proposals') {
            const [[row]] = await pool.query('SELECT status FROM proposals WHERE id = ?', [id]);
            oldProposal = row;
        }

        // Multi-staff normalization on update
        if (table === 'leads' || table === 'bookings') {
            if (body.assigned_staff_ids !== undefined && body.assigned_staff_ids !== null) {
                let parsed = body.assigned_staff_ids;
                if (typeof parsed === 'string') {
                    try { parsed = JSON.parse(parsed); } catch (_) { parsed = []; }
                }
                if (Array.isArray(parsed)) {
                    const cleanIds = Array.from(new Set(parsed.map(Number).filter(n => !isNaN(n) && n > 0)));
                    body.assigned_staff_ids = JSON.stringify(cleanIds);
                    if (body.assigned_to === undefined) {
                        body.assigned_to = cleanIds.length > 0 ? cleanIds[0] : null;
                    } else if (body.assigned_to) {
                        const pri = Number(body.assigned_to);
                        if (!cleanIds.includes(pri) && cleanIds.length > 0) {
                            body.assigned_to = cleanIds[0];
                        }
                    }
                }
            } else if (body.assigned_to !== undefined) {
                if (body.assigned_to) {
                    const primaryId = Number(body.assigned_to);
                    // Explicitly set assigned_staff_ids to the single primary ID to avoid accumulating obsolete staff IDs
                    body.assigned_staff_ids = JSON.stringify([primaryId]);
                } else {
                    body.assigned_to = null;
                    body.assigned_staff_ids = JSON.stringify([]);
                }
            }
        }

        // Enforce that regular staff cannot assign their own records to others unless permitted
        const assignedDataTables = ['leads', 'bookings', 'follow_ups', 'tasks'];
        const { isAdmin, queryScope, permissions: editPerms } = await getStaffPermissionsAndScope(req.user?.email);
        const canReassignLeads = editPerms?.leads?.features?.reassign_staff === true;
        if (assignedDataTables.includes(table) && req.user && req.user.role !== 'admin' && req.user.role !== 'Admin' && !isAdmin) {
            if ('assigned_to' in body) {
                if (table === 'leads') {
                    const oldAssignee = oldLead?.assigned_to;
                    if (oldAssignee !== undefined && String(body.assigned_to) !== String(oldAssignee) && !canReassignLeads) {
                        return res.status(403).json({ error: 'Direct lead reassignments are not permitted for your role. Please ask a manager or admin.' });
                    }
                } else if (table === 'bookings') {
                    const oldAssignee = oldBooking?.assigned_to;
                    if (oldAssignee !== undefined && String(body.assigned_to) !== String(oldAssignee)) {
                        return res.status(403).json({ error: 'Direct booking reassignments are not permitted for staff.' });
                    }
                } else if (queryScope !== 'Global' && queryScope !== 'Show All Queries') {
                    if (req.user.staffId) {
                        body.assigned_to = req.user.staffId;
                    } else if (req.user.email) {
                        const [staffRows] = await pool.query('SELECT id FROM staff_members WHERE email = ?', [req.user.email]);
                        if (staffRows.length > 0) body.assigned_to = staffRows[0].id;
                    }
                }
            }
        }

        if (table === 'bookings') {
            syncBookingDurationFields(body, oldBooking);
        }

        if (Object.keys(body).length > 0) {
            const setClauses = Object.keys(body).map(col => `\`${col}\` = ?`).join(', ');
            const values = Object.values(body).map(v =>
                typeof v === 'object' && v !== null ? JSON.stringify(v) : v
            );
            values.push(id);

            await pool.query(`UPDATE \`${table}\` SET ${setClauses} WHERE id = ?`, values);
            if (table === 'staff_members') {
                clearPermissionsCache();
            }
        }

        // Task Completion Audit Trigger: Log to Booking notes or Lead logs
        if (table === 'tasks' && body.status === 'Completed') {
            try {
                const [[taskRow]] = await pool.query('SELECT title, related_booking_id, related_lead_id, completion_note FROM tasks WHERE id = ?', [id]);
                if (taskRow) {
                    const noteText = `Task Completed: "${taskRow.title}"${taskRow.completion_note ? ` — Note: ${taskRow.completion_note}` : ''}`;
                    if (taskRow.related_booking_id) {
                        const [[bk]] = await pool.query('SELECT booking_notes FROM bookings WHERE id = ?', [taskRow.related_booking_id]);
                        if (bk) {
                            let notesArr = [];
                            try {
                                notesArr = typeof bk.booking_notes === 'string' ? JSON.parse(bk.booking_notes) : (bk.booking_notes || []);
                                if (!Array.isArray(notesArr)) notesArr = [];
                            } catch (_) { notesArr = []; }
                            notesArr.push({
                                id: `NOTE-TSK-${Date.now()}`,
                                text: noteText,
                                date: new Date().toISOString(),
                                author: req.user?.email || 'System'
                            });
                            await pool.query('UPDATE bookings SET booking_notes = ? WHERE id = ?', [JSON.stringify(notesArr), taskRow.related_booking_id]);
                        }
                    }
                    if (taskRow.related_lead_id) {
                        await pool.query(
                            "INSERT INTO lead_logs (type, content, timestamp, sender, lead_id) VALUES ('System', ?, NOW(), 'System', ?)",
                            [noteText, taskRow.related_lead_id]
                        ).catch(e => console.warn('[Lead Logs] Task completion log error:', e.message));
                    }
                }
            } catch (taskAuditErr) {
                console.warn('[Task Audit] Failed to log task completion to parent record:', taskAuditErr.message);
            }
        }

        // Trigger Lead Playbook if status or assignment changes
        if (table === 'leads') {
            const newStatus = body.status !== undefined ? body.status : (oldLead ? oldLead.status : null);
            const newAssignee = body.assigned_to !== undefined ? body.assigned_to : (oldLead ? oldLead.assigned_to : null);
            
            const statusChanged = oldLead && oldLead.status !== body.status && body.status !== undefined;
            const assigneeChanged = (oldLead && String(oldLead.assigned_to || '') !== String(body.assigned_to || '') && body.assigned_to !== undefined) || (!oldLead?.assigned_to && body.assigned_to !== undefined && body.assigned_to !== null);
            
            if (statusChanged) {
                await generateLeadPlaybook(id, newStatus, newAssignee, req.user?.email);
            }
            
            if (assigneeChanged || body.assigned_staff_ids !== undefined) {
                sendAgentIntroductionEmail(id);
                await pool.query(
                    "UPDATE tasks SET assigned_to = ? WHERE related_lead_id = ? AND category = 'checklist' AND status = 'Pending'",
                    [newAssignee, id]
                );
                // Propagate assignment to all associated converted bookings
                await cascadeLeadAssigneeToBookings(id, newAssignee, body.assigned_staff_ids);
            }
            
            // Fallback: if no checklist tasks exist, generate them
            const [existingChecklists] = await pool.query(
                "SELECT id FROM tasks WHERE related_lead_id = ? AND category = 'checklist'",
                [id]
            );
            if (existingChecklists.length === 0 && newStatus) {
                await generateLeadPlaybook(id, newStatus, newAssignee, req.user?.email);
            }
        }

        // Trigger Booking Playbook if type or assignment changes
        if (table === 'bookings') {
            const newType = body.type !== undefined ? body.type : (oldBooking ? oldBooking.type : null);
            const newAssignee = body.assigned_to !== undefined ? body.assigned_to : (oldBooking ? oldBooking.assigned_to : null);
            
            const typeChanged = oldBooking && oldBooking.type !== body.type && body.type !== undefined;
            const assigneeChanged = oldBooking && oldBooking.assigned_to !== body.assigned_to && body.assigned_to !== undefined;
            
            if (typeChanged) {
                await generateBookingPlaybook(id, newType, newAssignee, req.user?.email);
            }
            if (assigneeChanged || body.assigned_staff_ids !== undefined) {
                await pool.query(
                    "UPDATE tasks SET assigned_to = ? WHERE related_booking_id = ? AND category = 'checklist' AND status = 'Pending'",
                    [newAssignee, id]
                );
                // Propagate booking assignment to linked lead
                await cascadeBookingAssigneeToLead(id, newAssignee, body.assigned_staff_ids);
            }
            
            // Fallback: if no checklist tasks exist, generate them
            const [existingChecklists] = await pool.query(
                "SELECT id FROM tasks WHERE related_booking_id = ? AND category = 'checklist'",
                [id]
            );
            if (existingChecklists.length === 0 && newType) {
                await generateBookingPlaybook(id, newType, newAssignee, req.user?.email);
            }
        }

        // Auto-Commission Trigger
        if (table === 'bookings' && (/^confirmed$/i.test(body.status) || /^completed$/i.test(body.status) || /^paid$/i.test(body.payment_status))) {
            autoCalculatePartnerCommission(id);
        }

        // Booking Cancellation Cascade Trigger: Void partner commissions and cancel supplier bookings
        if (table === 'bookings' && /^cancelled$/i.test(body.status)) {
            try {
                // 1. Mark partner commissions for this booking as Cancelled (if not already paid)
                await pool.query(
                    "UPDATE partner_commissions SET status = 'Cancelled' WHERE booking_id = ? AND status IN ('Pending', 'Approved')",
                    [id]
                );
                // 2. Mark linked supplier bookings as Cancelled
                await pool.query(
                    "UPDATE supplier_bookings SET booking_status = 'Cancelled' WHERE booking_id = ? AND booking_status != 'Cancelled'",
                    [id]
                );
                console.log(`[Booking Cancellation Cascade] Voided commissions & cancelled supplier bookings for booking ${id}`);
            } catch (cancelCascadeErr) {
                console.warn('[Booking Cancellation Cascade] Error:', cancelCascadeErr.message);
            }
        }

        // Proposal Update Trigger (send email when status changes to 'Sent')
        if (table === 'proposals' && (body.status === 'Sent' || body.status === 'sent')) {
            const isNewlySent = !oldProposal || oldProposal.status !== body.status;
            if (isNewlySent) {
                sendProposalEmail(id);
            }
        }

        // Booking Invoice Update Trigger (send invoice when confirmed/completed or paid status is updated)
        if (table === 'bookings' && (/^confirmed$/i.test(body.status) || /^completed$/i.test(body.status) || /^paid$/i.test(body.payment_status))) {
            const statusChanged = !oldBooking || (oldBooking.status !== body.status && body.status !== undefined && /^(confirmed|completed)$/i.test(body.status));
            const paymentStatusChanged = !oldBooking || (oldBooking.payment_status !== body.payment_status && body.payment_status !== undefined && /^paid$/i.test(body.payment_status));
            if (statusChanged || paymentStatusChanged) {
                sendInvoiceEmail(id);
            }
        }

        // ─── Granular Accountability & Diff Logging ───
        const staffInfo = await getStaffInfo(req);
        const oldRecord = table === 'leads' ? oldLead : table === 'bookings' ? oldBooking : null;

        if (oldRecord) {
            const diffs = {};
            const humanChanges = [];
            let logActionName = 'RECORD_UPDATED';
            let logSeverity = 'Info';

            const parseStaffList = (val) => {
                if (!val) return [];
                if (Array.isArray(val)) return val.map(Number);
                try {
                    const p = JSON.parse(val);
                    return Array.isArray(p) ? p.map(Number) : [];
                } catch (_) { return []; }
            };

            // 1. Staff Assignment Change Tracking
            if (body.assigned_staff_ids !== undefined || body.assigned_to !== undefined) {
                const oldIds = parseStaffList(oldRecord.assigned_staff_ids || (oldRecord.assigned_to ? [oldRecord.assigned_to] : []));
                const newIds = parseStaffList(body.assigned_staff_ids || (body.assigned_to ? [body.assigned_to] : []));

                const addedIds = newIds.filter(x => !oldIds.includes(x));
                const removedIds = oldIds.filter(x => !newIds.includes(x));

                if (addedIds.length > 0 || removedIds.length > 0) {
                    diffs.assigned_staff = { old: oldIds, new: newIds };
                    logActionName = 'STAFF_ASSIGNMENT_CHANGED';

                    const allInvolvedIds = [...addedIds, ...removedIds];
                    let staffNameMap = {};
                    if (allInvolvedIds.length > 0) {
                        try {
                            const [sRows] = await pool.query('SELECT id, name FROM staff_members WHERE id IN (?)', [allInvolvedIds]);
                            sRows.forEach(s => { staffNameMap[s.id] = `${s.name} (ID: #${s.id})`; });
                        } catch (_) {}
                    }

                    if (addedIds.length > 0) {
                        const addedNames = addedIds.map(x => staffNameMap[x] || `ID: #${x}`).join(', ');
                        humanChanges.push(`Staff assigned: ${addedNames}`);
                    }
                    if (removedIds.length > 0) {
                        const removedNames = removedIds.map(x => staffNameMap[x] || `ID: #${x}`).join(', ');
                        humanChanges.push(`Staff unassigned: ${removedNames}`);
                    }
                }
            }

            // 2. Status Change Tracking
            if (body.status !== undefined && String(body.status).toLowerCase() !== String(oldRecord.status || '').toLowerCase()) {
                diffs.status = { old: oldRecord.status, new: body.status };
                humanChanges.push(`Status changed from "${oldRecord.status || 'None'}" to "${body.status}"`);
                if (logActionName === 'RECORD_UPDATED') logActionName = 'STATUS_CHANGED';
                if (/cancelled|cold|lost|failed|refunded/i.test(body.status)) logSeverity = 'Warning';
            }

            // 3. Price / Total Amount Changes
            const oldPrice = oldRecord.total_price !== undefined ? Number(oldRecord.total_price) : oldRecord.amount !== undefined ? Number(oldRecord.amount) : null;
            const newPrice = body.total_price !== undefined ? Number(body.total_price) : body.amount !== undefined ? Number(body.amount) : null;
            if (newPrice !== null && oldPrice !== null && !isNaN(newPrice) && !isNaN(oldPrice) && Math.abs(newPrice - oldPrice) > 0.01) {
                diffs.price = { old: oldPrice, new: newPrice };
                humanChanges.push(`Total price changed from ₹${oldPrice.toLocaleString('en-IN')} to ₹${newPrice.toLocaleString('en-IN')}`);
                logActionName = 'PRICE_CHANGED';
                logSeverity = 'Warning';
            }

            // 4. Dates
            const oldStart = oldRecord.booking_date || oldRecord.start_date;
            const newStart = body.booking_date || body.start_date;
            if (newStart && oldStart && String(newStart).split('T')[0] !== String(oldStart).split('T')[0]) {
                diffs.start_date = { old: String(oldStart).split('T')[0], new: String(newStart).split('T')[0] };
                humanChanges.push(`Start date updated to ${String(newStart).split('T')[0]}`);
            }

            // 5. Travelers / Pax
            if (body.travelers !== undefined && body.travelers !== oldRecord.travelers) {
                diffs.travelers = { old: oldRecord.travelers, new: body.travelers };
                humanChanges.push(`Travelers updated to "${body.travelers}"`);
            }

            // 6. Notes / Details
            if (body.booking_notes !== undefined && body.booking_notes !== oldRecord.booking_notes) {
                humanChanges.push('Booking notes updated');
            }

            const summaryText = humanChanges.length > 0 ? humanChanges.join('; ') : `Updated fields: ${Object.keys(body).join(', ')}`;
            await auditLog(
                logActionName,
                table,
                `${staffInfo.name} (ID: #${staffInfo.id || 'N/A'}): ${summaryText}`,
                staffInfo.email || staffInfo.name,
                {
                    staffId: staffInfo.id,
                    staffName: staffInfo.name,
                    entityType: table === 'leads' ? 'lead' : 'booking',
                    entityId: id,
                    severity: logSeverity,
                    changes: diffs
                }
            );

            if (table === 'leads') {
                try {
                    await pool.query(
                        "INSERT INTO lead_logs (type, content, timestamp, sender, lead_id) VALUES (?, ?, NOW(), ?, ?)",
                        ['Audit', summaryText, `${staffInfo.name} (Staff #${staffInfo.id || 'N/A'})`, id]
                    );
                } catch (_) {}
            }
        } else {
            auditLog('Update', table, `Updated record ${id}: ${Object.keys(req.body).join(', ')}`, req.user?.email, {
                staffId: staffInfo.id,
                staffName: staffInfo.name,
                entityType: table === 'invoices' ? 'invoice' : null,
                entityId: table === 'invoices' ? id : null
            });
        }

        res.json({ status: 'success' });
    } catch (error) {
        console.error(`PUT /${table}/${id} error:`, error);
        res.status(500).json({ error: `Failed to update ${table}`, details: error.message });
    }
});

// DELETE - Delete row by ID
app.delete('/api/crud/:table/:id', authMiddleware, validateTable, permissionGuard, async (req, res) => {
    const { table, id } = req.params;
    
    // Authorization check: Allow 'admin', 'Editor', or any role containing 'Admin' (case-insensitive) or users with manage permission who own the record (already checked in permissionGuard!)
    const userRole = (req.user?.role || '').toLowerCase();
    const { permissions, isAdmin } = await getStaffPermissionsAndScope(req.user?.email);
    const isAuthorized = isAdmin || userRole === 'admin' || userRole === 'editor' || userRole.includes('admin') || permissions[TABLE_TO_MODULE[table]]?.manage;

    if (!isAuthorized) {
        console.warn(`[Delete] Unauthorized attempt by ${req.user?.email} (Role: ${req.user?.role}) to delete from ${table}`);
        return res.status(403).json({ error: 'Unauthorized: Only Administrators or Editors can permanently delete data.' });
    }

    console.log(`[Delete] ${req.user?.email} is deleting record ${id} from ${table}`);

    try {
        if (table === 'invoices') {
            const lockedInv = await getLockedInvoiceById(id);
            if (lockedInv) {
                return res.status(403).json({
                    error: `Issued or locked document ${lockedInv.invoice_no || id} cannot be permanently deleted under GST rules. Use Void or issue a Credit Note instead.`
                });
            }
        }
        if (table === 'invoice_items' || table === 'invoice_custom_fields') {
            const lockedParent = await getLockedParentInvoiceForChild(table, id, null);
            if (lockedParent) {
                return res.status(403).json({
                    error: `Invoice ${lockedParent.invoice_no || lockedParent.id} is locked and its items cannot be deleted.`
                });
            }
        }
        // Handle cascading deletes inside atomic database transactions to prevent orphaned data
        if (table === 'invoices') {
            const conn = await pool.getConnection();
            try {
                await conn.beginTransaction();
                await conn.query('DELETE FROM invoice_items WHERE invoice_id = ?', [id]);
                await conn.query('DELETE FROM invoice_custom_fields WHERE invoice_id = ?', [id]);
                const [result] = await conn.query('DELETE FROM invoices WHERE id = ?', [id]);
                await conn.commit();
                if (result.affectedRows === 0) {
                    return res.status(404).json({ error: 'Record not found' });
                }
            } catch (txErr) {
                await conn.rollback();
                throw txErr;
            } finally {
                conn.release();
            }
        } else if (table === 'bookings') {
            const conn = await pool.getConnection();
            try {
                await conn.beginTransaction();

                // 1. Lead Conversion Lock: read lead_id BEFORE deleting so we can unlock the lead atomically
                const [[bookingRow]] = await conn.query('SELECT lead_id FROM bookings WHERE id = ?', [id]);
                if (bookingRow?.lead_id) {
                    await conn.query(
                        "UPDATE leads SET converted_booking_id = NULL, status = 'Warm' WHERE id = ? AND converted_booking_id = ?",
                        [bookingRow.lead_id, id]
                    );
                    console.log(`[Delete TX] Unlocked lead ${bookingRow.lead_id} — booking ${id} was deleted.`);
                }

                // 2. Cascade delete dependent child records
                await conn.query(`DELETE FROM booking_transactions WHERE booking_id = ?`, [id]);
                await conn.query(`DELETE FROM supplier_bookings WHERE booking_id = ?`, [id]);

                // 3. Delete the booking itself
                const [result] = await conn.query('DELETE FROM bookings WHERE id = ?', [id]);
                await conn.commit();
                console.log(`[Delete TX] Atomically deleted booking ${id} and associated transactions/supplier bookings.`);

                if (result.affectedRows === 0) {
                    return res.status(404).json({ error: 'Record not found' });
                }
            } catch (txErr) {
                await conn.rollback();
                console.error(`[Delete TX Error] Rolled back atomic delete for booking ${id}:`, txErr);
                throw txErr;
            } finally {
                conn.release();
            }
        } else if (table === 'leads') {
            const conn = await pool.getConnection();
            try {
                await conn.beginTransaction();
                await conn.query(`DELETE FROM lead_logs WHERE lead_id = ?`, [id]);
                await conn.query(`DELETE FROM follow_ups WHERE lead_id = ?`, [id]);
                const [result] = await conn.query('DELETE FROM leads WHERE id = ?', [id]);
                await conn.commit();
                console.log(`[Delete TX] Atomically deleted lead ${id} and associated logs/follow-ups.`);

                if (result.affectedRows === 0) {
                    return res.status(404).json({ error: 'Record not found' });
                }
            } catch (txErr) {
                await conn.rollback();
                console.error(`[Delete TX Error] Rolled back atomic delete for lead ${id}:`, txErr);
                throw txErr;
            } finally {
                conn.release();
            }
        } else {
            if (table === 'packages') {
                // Nullify packageId references in bookings and leads to prevent broken links
                await pool.query(`UPDATE bookings SET package_id = NULL WHERE package_id = ?`, [id]).catch(() => {});
                await pool.query(`UPDATE leads SET package_id = NULL WHERE package_id = ?`, [id]).catch(() => {});
                console.log(`[Delete] Nullified packageId references for package ${id}`);
            }

            const [result] = await pool.query(`DELETE FROM \`${table}\` WHERE id = ?`, [id]);
            if (table === 'staff_members') {
                clearPermissionsCache();
            }
            
            if (result.affectedRows === 0) {
                return res.status(404).json({ error: 'Record not found' });
            }
        }

        // Server-side audit log with staff attribution
        const staffInfo = await getStaffInfo(req);
        auditLog(
            'RECORD_DELETED',
            table,
            `${staffInfo.name} (ID: #${staffInfo.id || 'N/A'}) deleted ${table.slice(0, -1)} ${id}`,
            staffInfo.email || staffInfo.name,
            {
                staffId: staffInfo.id,
                staffName: staffInfo.name,
                entityType: table === 'leads' ? 'lead' : table === 'bookings' ? 'booking' : table === 'invoices' ? 'invoice' : null,
                entityId: id,
                severity: 'Critical'
            }
        );

        res.json({ status: 'success' });
    } catch (error) {
        console.error(`DELETE /${table}/${id} error:`, error.message);
        res.status(500).json({ error: `Failed to delete from ${table}`, details: error.message });
    }
});

// ═══════════════════════════════════════════
// ATOMIC PACKAGE SEAT DECREMENT
// ═══════════════════════════════════════════

// PATCH /api/packages/:id/decrement-seats
// Atomically decrements remaining_seats by 1 using a WHERE guard.
// No auth required — called from the public booking form.
// Returns 409 if no seats available.
app.patch('/api/packages/:id/decrement-seats', async (req, res) => {
    const { id } = req.params;
    try {
        const [result] = await pool.query(
            `UPDATE packages
             SET remaining_seats = remaining_seats - 1
             WHERE id = ? AND remaining_seats IS NOT NULL AND remaining_seats > 0`,
            [id]
        );
        if (result.affectedRows === 0) {
            // Either package not found or no seats available
            const [[pkg]] = await pool.query('SELECT remaining_seats FROM packages WHERE id = ?', [id]);
            if (!pkg) return res.status(404).json({ error: 'Package not found' });
            return res.status(409).json({ error: 'No seats available', remainingSeats: pkg.remaining_seats });
        }
        const [[updated]] = await pool.query('SELECT remaining_seats FROM packages WHERE id = ?', [id]);
        res.json({ status: 'success', remainingSeats: updated?.remaining_seats ?? 0 });
    } catch (error) {
        console.error('[DecrementSeats] Error:', error.message);
        res.status(500).json({ error: 'Failed to decrement seats', details: error.message });
    }
});

// On-demand playbook generation endpoints
app.post('/api/leads/:id/generate-playbook', authMiddleware, async (req, res) => {
    const { id } = req.params;
    const { status } = req.body;
    try {
        const [[lead]] = await pool.query('SELECT status, assigned_to FROM leads WHERE id = ?', [id]);
        if (!lead) return res.status(404).json({ error: 'Lead not found' });
        const targetStatus = status || lead.status;
        await generateLeadPlaybook(id, targetStatus, lead.assigned_to, req.user?.email);
        res.json({ message: 'Lead playbook generated successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/bookings/:id/generate-playbook', authMiddleware, async (req, res) => {
    const { id } = req.params;
    const { type } = req.body;
    try {
        const [[booking]] = await pool.query('SELECT type, assigned_to FROM bookings WHERE id = ?', [id]);
        if (!booking) return res.status(404).json({ error: 'Booking not found' });
        const targetType = type || booking.type;
        await generateBookingPlaybook(id, targetType, booking.assigned_to, req.user?.email);
        res.json({ message: 'Booking playbook generated successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ═══════════════════════════════════════════
// DELETION REQUESTS WORKFLOW
// ═══════════════════════════════════════════

// Get all pending deletion requests (Admin only)
app.get('/api/deletion-requests', authMiddleware, async (req, res) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Unauthorized' });
    try {
        const [rows] = await pool.query('SELECT * FROM deletion_requests ORDER BY created_at DESC');
        res.json({ data: rows });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch deletion requests' });
    }
});

// Create a new deletion request (Staff)
app.post('/api/deletion-requests', authMiddleware, async (req, res) => {
    const { table_name, record_id, record_name, reason } = req.body;
    try {
        const id = crypto.randomUUID();
        await pool.query(
            'INSERT INTO deletion_requests (id, table_name, record_id, record_name, requested_by, reason, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [id, table_name, record_id, record_name || 'Unknown', req.user?.email, reason || 'No reason provided', 'pending']
        );
        res.status(201).json({ status: 'success', id });
    } catch (error) {
        console.error('Create deletion request error:', error);
        res.status(500).json({ error: 'Failed to create deletion request' });
    }
});

// Approve a deletion request (Admin)
app.post('/api/deletion-requests/:id/approve', authMiddleware, async (req, res) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Unauthorized' });
    const { id } = req.params;
    
    try {
        const [reqs] = await pool.query('SELECT * FROM deletion_requests WHERE id = ?', [id]);
        if (!reqs.length) return res.status(404).json({ error: 'Request not found' });
        
        const request = reqs[0];
        if (request.status !== 'pending') return res.status(400).json({ error: 'Already processed' });

        // Validate table to prevent injection
        if (!ALLOWED_TABLES.has(request.table_name)) {
            return res.status(400).json({ error: 'Invalid table requested' });
        }

        // Handle cascading deletes and status update atomically in a transaction
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            if (request.table_name === 'bookings') {
                await conn.query(`DELETE FROM booking_transactions WHERE booking_id = ?`, [request.record_id]);
                await conn.query(`DELETE FROM supplier_bookings WHERE booking_id = ?`, [request.record_id]);
            } else if (request.table_name === 'leads') {
                await conn.query(`DELETE FROM lead_logs WHERE lead_id = ?`, [request.record_id]);
                await conn.query(`DELETE FROM follow_ups WHERE lead_id = ?`, [request.record_id]);
            }

            // Perform actual hard delete
            await conn.query(`DELETE FROM \`${request.table_name}\` WHERE id = ?`, [request.record_id]);
            
            // Mark request as approved
            await conn.query('UPDATE deletion_requests SET status = "approved" WHERE id = ?', [id]);

            await conn.commit();
            console.log(`[Approve Delete TX] Atomically approved deletion request ${id} for ${request.table_name} #${request.record_id}`);
        } catch (txErr) {
            await conn.rollback();
            console.error(`[Approve Delete TX Error] Rolled back deletion approval for ${id}:`, txErr);
            throw txErr;
        } finally {
            conn.release();
        }
        
        // 3. Audit log
        auditLog('Delete Approved', request.table_name, `Approved deletion of ${request.record_id} requested by ${request.requested_by}`, req.user?.email);

        res.json({ status: 'success' });
    } catch (error) {
        console.error('Approve deletion error:', error);
        res.status(500).json({ error: 'Failed to approve deletion' });
    }
});

// Reject a deletion request (Admin)
app.post('/api/deletion-requests/:id/reject', authMiddleware, async (req, res) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Unauthorized' });
    const { id } = req.params;
    
    try {
        await pool.query('UPDATE deletion_requests SET status = "rejected" WHERE id = ?', [id]);
        res.json({ status: 'success' });
    } catch (error) {
        console.error('Reject deletion error:', error);
        res.status(500).json({ error: 'Failed to reject deletion' });
    }
});

// ═══════════════════════════════════════════
// TRANSFER REQUESTS WORKFLOW
// ═══════════════════════════════════════════

// Get all transfer requests
app.get('/api/transfer-requests', authMiddleware, async (req, res) => {
    try {
        const { isAdmin } = await getStaffPermissionsAndScope(req.user?.email);
        const isUserAdmin = req.user?.role === 'admin' || req.user?.role === 'Admin' || isAdmin;
        
        let query = `
            SELECT 
                tr.*,
                sm_from.name AS from_staff_name,
                sm_to.name AS to_staff_name,
                sm_req.name AS requested_by_name,
                sm_act.name AS actioned_by_name
            FROM transfer_requests tr
            LEFT JOIN staff_members sm_from ON tr.from_staff_id = sm_from.id
            LEFT JOIN staff_members sm_to ON tr.to_staff_id = sm_to.id
            LEFT JOIN staff_members sm_req ON tr.requested_by = sm_req.id
            LEFT JOIN staff_members sm_act ON tr.actioned_by = sm_act.id
        `;
        
        let params = [];
        if (!isUserAdmin) {
            let staffId = req.user?.staffId;
            if (!staffId && req.user?.email) {
                const [staffRows] = await pool.query('SELECT id FROM staff_members WHERE email = ?', [req.user?.email]);
                if (staffRows.length > 0) {
                    staffId = staffRows[0].id;
                }
            }
            if (staffId) {
                // Include downline staff IDs so managers can see transfer requests for their subordinates
                let scopedStaffIds = [Number(staffId)];
                try {
                    const downline = await getStaffDownline(pool, staffId);
                    if (downline?.ids?.length > 0) {
                        for (const dId of downline.ids) {
                            if (!scopedStaffIds.includes(dId)) scopedStaffIds.push(dId);
                        }
                    }
                } catch (_) {}
                const placeholders = scopedStaffIds.map(() => '?').join(',');
                query += ` WHERE tr.from_staff_id IN (${placeholders}) OR tr.to_staff_id IN (${placeholders}) OR tr.requested_by IN (${placeholders})`;
                params.push(...scopedStaffIds, ...scopedStaffIds, ...scopedStaffIds);
            } else {
                return res.json({ data: [] });
            }
        }
        
        query += ` ORDER BY tr.created_at DESC`;
        
        const [rows] = await pool.query(query, params);
        
        // Enrich rows with item names (from leads or bookings table) and values
        for (let row of rows) {
            if (row.item_type === 'Lead') {
                const [[lead]] = await pool.query('SELECT name, lead_number, potential_value FROM leads WHERE id = ?', [row.item_id]);
                if (lead) {
                    row.item_name = `LD-${String(lead.lead_number).padStart(4, '0')} | ${lead.name}`;
                    row.item_value = lead.potential_value;
                } else {
                    row.item_name = 'Deleted Lead';
                    row.item_value = 0;
                }
            } else if (row.item_type === 'Booking') {
                const [[booking]] = await pool.query('SELECT customer_name, booking_number, total_price FROM bookings WHERE id = ?', [row.item_id]);
                if (booking) {
                    row.item_name = `BK-${String(booking.booking_number).padStart(4, '0')} | ${booking.customer_name}`;
                    row.item_value = booking.total_price;
                } else {
                    row.item_name = 'Deleted Booking';
                    row.item_value = 0;
                }
            }
        }
        
        res.json({ data: rows });
    } catch (error) {
        console.error('Fetch transfer requests error:', error);
        res.status(500).json({ error: 'Failed to fetch transfer requests' });
    }
});

// Create a new transfer request (Staff/Manager/Admin)
app.post('/api/transfer-requests', authMiddleware, async (req, res) => {
    const { item_type, item_id, to_staff_id, reason } = req.body;
    
    if (!['Lead', 'Booking'].includes(item_type) || !item_id || !to_staff_id) {
        return res.status(400).json({ error: 'Missing required parameters' });
    }
    
    let transactionStarted = false;
    try {
        const { isAdmin } = await getStaffPermissionsAndScope(req.user?.email);
        const userIsAdmin = req.user?.role?.toLowerCase() === 'admin' || isAdmin;

        // Find requester staff ID with admin fallback
        let requested_by = req.user?.staffId || null;
        if (!requested_by && req.user?.email) {
            const [staffRows] = await pool.query('SELECT id FROM staff_members WHERE email = ?', [req.user?.email]);
            if (staffRows.length > 0) {
                requested_by = staffRows[0].id;
            } else if (userIsAdmin) {
                const [adminStaff] = await pool.query('SELECT id FROM staff_members WHERE user_type = "Admin" LIMIT 1');
                if (adminStaff.length > 0) requested_by = adminStaff[0].id;
            }
        }
        if (!requested_by && !userIsAdmin) {
            return res.status(403).json({ error: 'Staff profile not found' });
        }
        
        // Find current assignee (from_staff_id)
        let from_staff_id = null;
        let itemName = '';
        if (item_type === 'Lead') {
            const [leads] = await pool.query('SELECT assigned_to, name, lead_number FROM leads WHERE id = ?', [item_id]);
            if (leads.length === 0) return res.status(404).json({ error: 'Lead not found' });
            from_staff_id = leads[0].assigned_to ? Number(leads[0].assigned_to) : null;
            itemName = `Lead LD-${String(leads[0].lead_number).padStart(4, '0')} (${leads[0].name})`;
        } else {
            const [bookings] = await pool.query('SELECT assigned_to, customer_name, booking_number, booking_notes FROM bookings WHERE id = ?', [item_id]);
            if (bookings.length === 0) return res.status(404).json({ error: 'Booking not found' });
            from_staff_id = bookings[0].assigned_to ? Number(bookings[0].assigned_to) : null;
            itemName = `Booking BK-${String(bookings[0].booking_number).padStart(4, '0')} (${bookings[0].customer_name})`;
        }

        // Validate that from_staff_id exists in staff_members table, else set null
        if (from_staff_id) {
            const [validStaff] = await pool.query('SELECT id FROM staff_members WHERE id = ?', [from_staff_id]);
            if (validStaff.length === 0) from_staff_id = null;
        }
        
        if (from_staff_id && String(from_staff_id) === String(to_staff_id)) {
            return res.status(400).json({ error: 'Item is already assigned to this staff member.' });
        }
        
        // Check for existing pending request
        const [pending] = await pool.query(
            'SELECT id FROM transfer_requests WHERE item_type = ? AND item_id = ? AND status = "Pending"',
            [item_type, item_id]
        );
        if (pending.length > 0) {
            return res.status(400).json({ error: 'A transfer request is already pending for this item.' });
        }
        
        const id = crypto.randomUUID();

        if (userIsAdmin) {
            let fromName = 'Unassigned';
            if (from_staff_id) {
                const [[fromStaff]] = await pool.query('SELECT name FROM staff_members WHERE id = ?', [from_staff_id]);
                if (fromStaff) fromName = fromStaff.name;
            }
            const [[toStaff]] = await pool.query('SELECT name FROM staff_members WHERE id = ?', [to_staff_id]);
            const toName = toStaff ? toStaff.name : 'Unknown';

            await pool.query('START TRANSACTION');
            transactionStarted = true;

            await pool.query(
                `INSERT INTO transfer_requests (id, item_type, item_id, from_staff_id, to_staff_id, requested_by, reason, status, actioned_by, actioned_at) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'Approved', ?, NOW())`,
                [id, item_type, item_id, from_staff_id, to_staff_id, requested_by, reason || '', requested_by]
            );

            if (item_type === 'Lead') {
                await pool.query('UPDATE leads SET assigned_to = ?, assigned_staff_ids = JSON_ARRAY(?) WHERE id = ?', [to_staff_id, to_staff_id, item_id]);
                
                // Cascade to pending checklist tasks
                await pool.query(
                    "UPDATE tasks SET assigned_to = ? WHERE related_lead_id = ? AND category = 'checklist' AND status = 'Pending'",
                    [to_staff_id, item_id]
                );
                
                // Cascade assignment to converted bookings
                await cascadeLeadAssigneeToBookings(item_id, to_staff_id);

                // Add system log entry to lead logs
                const logContent = `Ownership transferred from ${fromName} to ${toName} (Transferred Directly by Admin).`;
                await pool.query(
                    "INSERT INTO lead_logs (type, content, timestamp, sender, lead_id) VALUES ('System', ?, NOW(), 'System', ?)",
                    [logContent, item_id]
                ).catch(e => console.warn('[Lead Logs] Transfer log error:', e.message));
            } else if (item_type === 'Booking') {
                await pool.query('UPDATE bookings SET assigned_to = ?, assigned_staff_ids = JSON_ARRAY(?) WHERE id = ?', [to_staff_id, to_staff_id, item_id]);
                
                // Cascade to pending checklist tasks
                await pool.query(
                    "UPDATE tasks SET assigned_to = ? WHERE related_booking_id = ? AND category = 'checklist' AND status = 'Pending'",
                    [to_staff_id, item_id]
                );

                // Add entry to booking_notes
                try {
                    const [[currentBk]] = await pool.query('SELECT booking_notes FROM bookings WHERE id = ?', [item_id]);
                    let notesArr = [];
                    if (currentBk?.booking_notes) {
                        try {
                            notesArr = typeof currentBk.booking_notes === 'string' ? JSON.parse(currentBk.booking_notes) : currentBk.booking_notes;
                            if (!Array.isArray(notesArr)) notesArr = [];
                        } catch (_) { notesArr = []; }
                    }
                    notesArr.push({
                        id: `NOTE-TR-${Date.now()}`,
                        text: `Ownership transferred from ${fromName} to ${toName} (Transferred Directly by Admin).`,
                        date: new Date().toISOString(),
                        author: 'System'
                    });
                    await pool.query('UPDATE bookings SET booking_notes = ? WHERE id = ?', [JSON.stringify(notesArr), item_id]);
                } catch (notesErr) {
                    console.warn('Failed to append booking note on transfer:', notesErr.message);
                }
            }

            await pool.query('COMMIT');
            transactionStarted = false;

            auditLog('Direct Transfer', item_type, `Directly transferred ${itemName} to staff ID ${to_staff_id}`, req.user?.email);

            res.status(201).json({ status: 'success', id, direct: true });
        } else {
            await pool.query(
                `INSERT INTO transfer_requests (id, item_type, item_id, from_staff_id, to_staff_id, requested_by, reason, status) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending')`,
                [id, item_type, item_id, from_staff_id, to_staff_id, requested_by, reason || '']
            );
            
            auditLog('Request Transfer', item_type, `Requested transfer of ${itemName} to staff ID ${to_staff_id}`, req.user?.email);
            
            res.status(201).json({ status: 'success', id, direct: false });
        }
    } catch (error) {
        if (transactionStarted) {
            try {
                await pool.query('ROLLBACK');
            } catch (rollbackError) {
                console.error('Rollback error:', rollbackError);
            }
        }
        console.error('Create transfer request error:', error);
        res.status(500).json({ error: error.message || 'Failed to submit transfer request' });
    }
});

// Approve a transfer request (Admin only)
app.post('/api/transfer-requests/:id/approve', authMiddleware, async (req, res) => {
    const { id } = req.params;
    let transactionStarted = false;
    try {
        const { isAdmin } = await getStaffPermissionsAndScope(req.user?.email);
        const userIsAdmin = req.user?.role === 'admin' || req.user?.role === 'Admin' || isAdmin;
        
        let callerStaffId = req.user?.staffId;
        if (!callerStaffId && req.user?.email) {
            const [staffRows] = await pool.query('SELECT id FROM staff_members WHERE email = ?', [req.user?.email]);
            if (staffRows.length > 0) callerStaffId = staffRows[0].id;
        }

        const [requests] = await pool.query('SELECT * FROM transfer_requests WHERE id = ?', [id]);
        if (requests.length === 0) return res.status(404).json({ error: 'Transfer request not found' });
        
        const request = requests[0];

        // Authorization: Admin or Manager whose downline covers the transfer participants
        let authorized = userIsAdmin;
        if (!authorized && callerStaffId) {
            const fromOk = !request.from_staff_id || await isStaffInDownline(pool, callerStaffId, request.from_staff_id);
            const toOk = !request.to_staff_id || await isStaffInDownline(pool, callerStaffId, request.to_staff_id);
            const reqOk = !request.requested_by || await isStaffInDownline(pool, callerStaffId, request.requested_by);
            if (fromOk && toOk && reqOk) {
                authorized = true;
            }
        }

        if (!authorized) {
            return res.status(403).json({ error: 'Unauthorized: You do not have permission to approve this transfer request' });
        }
        if (request.status !== 'Pending') {
            return res.status(400).json({ error: `Request already processed: ${request.status}` });
        }
        
        let actioned_by = req.user?.staffId || null;
        if (!actioned_by && req.user?.email) {
            const [staffRows] = await pool.query('SELECT id FROM staff_members WHERE email = ?', [req.user?.email]);
            if (staffRows.length > 0) {
                actioned_by = staffRows[0].id;
            } else if (userIsAdmin) {
                const [adminStaff] = await pool.query('SELECT id FROM staff_members WHERE user_type = "Admin" LIMIT 1');
                if (adminStaff.length > 0) actioned_by = adminStaff[0].id;
            }
        }
        
        let fromName = 'Unassigned';
        if (request.from_staff_id) {
            const [[fromStaff]] = await pool.query('SELECT name FROM staff_members WHERE id = ?', [request.from_staff_id]);
            if (fromStaff) fromName = fromStaff.name;
        }
        const [[toStaff]] = await pool.query('SELECT name FROM staff_members WHERE id = ?', [request.to_staff_id]);
        const toName = toStaff ? toStaff.name : 'Unknown';
        
        await pool.query('START TRANSACTION');
        transactionStarted = true;
        
        await pool.query(
            'UPDATE transfer_requests SET status = "Approved", actioned_by = ?, actioned_at = NOW() WHERE id = ?',
            [actioned_by, id]
        );
        
        if (request.item_type === 'Lead') {
            await pool.query('UPDATE leads SET assigned_to = ?, assigned_staff_ids = JSON_ARRAY(?) WHERE id = ?', [request.to_staff_id, request.to_staff_id, request.item_id]);
            
            // Cascade to pending checklist tasks
            await pool.query(
                "UPDATE tasks SET assigned_to = ? WHERE related_lead_id = ? AND category = 'checklist' AND status = 'Pending'",
                [request.to_staff_id, request.item_id]
            );

            // Cascade assignment to converted bookings
            await cascadeLeadAssigneeToBookings(request.item_id, request.to_staff_id);
            
            // Add system log entry to lead logs
            const logContent = `Ownership transferred from ${fromName} to ${toName} (Approved by Admin).`;
            await pool.query(
                "INSERT INTO lead_logs (type, content, timestamp, sender, lead_id) VALUES ('System', ?, NOW(), 'System', ?)",
                [logContent, request.item_id]
            ).catch(e => console.warn('[Lead Logs] Transfer approval log error:', e.message));
        } else if (request.item_type === 'Booking') {
            await pool.query('UPDATE bookings SET assigned_to = ?, assigned_staff_ids = JSON_ARRAY(?) WHERE id = ?', [request.to_staff_id, request.to_staff_id, request.item_id]);
            
            // Cascade to pending checklist tasks
            await pool.query(
                "UPDATE tasks SET assigned_to = ? WHERE related_booking_id = ? AND category = 'checklist' AND status = 'Pending'",
                [request.to_staff_id, request.item_id]
            );

            // Add entry to booking_notes
            try {
                const [[currentBk]] = await pool.query('SELECT booking_notes FROM bookings WHERE id = ?', [request.item_id]);
                let notesArr = [];
                if (currentBk?.booking_notes) {
                    try {
                        notesArr = typeof currentBk.booking_notes === 'string' ? JSON.parse(currentBk.booking_notes) : currentBk.booking_notes;
                        if (!Array.isArray(notesArr)) notesArr = [];
                    } catch (_) { notesArr = []; }
                }
                notesArr.push({
                    id: `NOTE-TR-${Date.now()}`,
                    text: `Ownership transferred from ${fromName} to ${toName} (Approved by Admin).`,
                    date: new Date().toISOString(),
                    author: 'System'
                });
                await pool.query('UPDATE bookings SET booking_notes = ? WHERE id = ?', [JSON.stringify(notesArr), request.item_id]);
            } catch (notesErr) {
                console.warn('Failed to append booking note on transfer:', notesErr.message);
            }
        }
        
        await pool.query('COMMIT');
        transactionStarted = false;
        
        auditLog('Approve Transfer', request.item_type, `Approved transfer of ${request.item_type} ${request.item_id} from ${fromName} to ${toName}`, req.user?.email);
        
        res.json({ status: 'success' });
    } catch (error) {
        if (transactionStarted) {
            try {
                await pool.query('ROLLBACK');
            } catch (rollbackError) {
                console.error('Rollback error:', rollbackError);
            }
        }
        console.error('Approve transfer error:', error);
        res.status(500).json({ error: error.message || 'Failed to approve transfer request' });
    }
});

// Reject a transfer request (Admin only)
app.post('/api/transfer-requests/:id/reject', authMiddleware, async (req, res) => {
    const { id } = req.params;
    const { rejection_reason } = req.body;
    try {
        const { isAdmin } = await getStaffPermissionsAndScope(req.user?.email);
        const userIsAdmin = req.user?.role === 'admin' || req.user?.role === 'Admin' || isAdmin;
        
        let callerStaffId = req.user?.staffId;
        if (!callerStaffId && req.user?.email) {
            const [staffRows] = await pool.query('SELECT id FROM staff_members WHERE email = ?', [req.user?.email]);
            if (staffRows.length > 0) callerStaffId = staffRows[0].id;
        }

        const [requests] = await pool.query('SELECT * FROM transfer_requests WHERE id = ?', [id]);
        if (requests.length === 0) return res.status(404).json({ error: 'Transfer request not found' });
        
        const request = requests[0];

        // Authorization: Admin or Manager whose downline covers the transfer participants
        let authorized = userIsAdmin;
        if (!authorized && callerStaffId) {
            const fromOk = !request.from_staff_id || await isStaffInDownline(pool, callerStaffId, request.from_staff_id);
            const toOk = !request.to_staff_id || await isStaffInDownline(pool, callerStaffId, request.to_staff_id);
            const reqOk = !request.requested_by || await isStaffInDownline(pool, callerStaffId, request.requested_by);
            if (fromOk && toOk && reqOk) {
                authorized = true;
            }
        }

        if (!authorized) {
            return res.status(403).json({ error: 'Unauthorized: You do not have permission to reject this transfer request' });
        }
        if (request.status !== 'Pending') {
            return res.status(400).json({ error: `Request already processed: ${request.status}` });
        }
        
        let actioned_by = req.user?.staffId || null;
        if (!actioned_by && req.user?.email) {
            const [staffRows] = await pool.query('SELECT id FROM staff_members WHERE email = ?', [req.user?.email]);
            if (staffRows.length > 0) {
                actioned_by = staffRows[0].id;
            } else if (userIsAdmin) {
                const [adminStaff] = await pool.query('SELECT id FROM staff_members WHERE user_type = "Admin" LIMIT 1');
                if (adminStaff.length > 0) actioned_by = adminStaff[0].id;
            }
        }
        
        await pool.query(
            'UPDATE transfer_requests SET status = "Rejected", actioned_by = ?, actioned_at = NOW(), rejection_reason = ? WHERE id = ?',
            [actioned_by, rejection_reason || '', id]
        );
        
        auditLog('Reject Transfer', request.item_type, `Rejected transfer of ${request.item_type} ${request.item_id}`, req.user?.email);
        
        res.json({ status: 'success' });
    } catch (error) {
        console.error('Reject transfer error:', error);
        res.status(500).json({ error: error.message || 'Failed to reject transfer request' });
    }
});

// UPSERT - Insert or update (for daily_inventory etc.)
app.post('/api/crud/:table/upsert', authMiddleware, validateTable, writeGuard, permissionGuard, async (req, res) => {
    const { table } = req.params;
    let body = sanitizeDbBody(req.body);
    body = await filterDbBodyByTable(table, body);
    try {
        // Auto-generate UUID if missing for non-auto-increment tables
        const autoIncrementTables = ['users', 'staff_members', 'audit_logs', 'bookings', 'tours', 'packages', 'booking_transactions', 'account_transactions', 'settings'];
        if (!body.id && !autoIncrementTables.includes(table)) {
            body.id = crypto.randomUUID();
        }

        const columns = Object.keys(body);
        const values = Object.values(body).map(v =>
            typeof v === 'object' && v !== null ? JSON.stringify(v) : v
        );
        const placeholders = columns.map(() => '?').join(', ');
        const colNames = columns.map(c => `\`${c}\``).join(', ');
        const updateClauses = columns.map(c => `\`${c}\` = VALUES(\`${c}\`)`).join(', ');

        await pool.query(
            `INSERT INTO \`${table}\` (${colNames}) VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updateClauses}`,
            values
        );
        res.json({ status: 'success' });
    } catch (error) {
        console.error(`UPSERT /${table} error:`, error);
        res.status(500).json({ error: `Failed to upsert into ${table}` });
    }
});

// ═══════════════════════════════════════════
// TRANSACTIONAL LEAD → BOOKING CONVERSION
// ═══════════════════════════════════════════

// POST /api/leads/:id/convert — Atomically convert a lead into a booking
// Resolves/creates customer, creates booking, updates lead status + lock, and logs activity in a single DB transaction.
// If any step fails, the whole operation is rolled back.
app.post('/api/leads/:id/convert', authMiddleware, async (req, res) => {
    const leadId = req.params.id;
    const rawBody = req.body || {};

    if (!rawBody || Object.keys(rawBody).length === 0) {
        return res.status(400).json({ error: 'Booking data is required' });
    }

    const { permissions, queryScope, isAdmin, department, staffId: resolvedStaffId } = await getStaffPermissionsAndScope(req.user);
    const isGlobalAdmin = isAdmin || req.user?.role === 'admin' || req.user?.role === 'Admin';

    if (!isGlobalAdmin) {
        const canConvertLead = Boolean(permissions.leads?.manage) && permissions.leads?.features?.convert_to_booking !== false;
        const canManageBookings = Boolean(permissions.bookings?.manage) || permissions.bookings?.features?.create_booking === true;
        const canManageOps = Boolean(permissions.operations?.manage);
        if (!canConvertLead && !canManageBookings && !canManageOps) {
            return res.status(403).json({ error: 'Unauthorized: You do not have permission to convert leads into bookings.' });
        }
    }

    const allowMultiple = Boolean(rawBody.allow_multiple || rawBody.allowMultiple);
    const customerNotesInput = Array.isArray(rawBody.customer_notes) ? rawBody.customer_notes : [];
    const leadPreferencesInput = rawBody.lead_preferences && typeof rawBody.lead_preferences === 'object' ? rawBody.lead_preferences : null;

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Verify lead exists and check scope ownership
        const [[lead]] = await conn.query('SELECT * FROM leads WHERE id = ?', [leadId]);
        if (!lead) {
            await conn.rollback();
            conn.release();
            return res.status(404).json({ error: 'Lead not found' });
        }

        if (!isGlobalAdmin) {
            const userScopeStr = String(queryScope || '').toLowerCase();
            const leadScopeStr = String(permissions.leads?.scope || '').toLowerCase();
            const bookingScopeStr = String(permissions.bookings?.scope || '').toLowerCase();
            const hasAllScope = userScopeStr.includes('all') || userScopeStr === 'global'
                || leadScopeStr === 'all' || leadScopeStr === 'global'
                || bookingScopeStr === 'all' || bookingScopeStr === 'global';

            if (!hasAllScope && lead.assigned_to) {
                const effStaffId = String(resolvedStaffId || req.user?.staffId || '');
                const ownerId = String(lead.assigned_to || '');
                let hasOwnership = Boolean(effStaffId && ownerId === effStaffId);

                if (!hasOwnership && lead.assigned_staff_ids) {
                    try {
                        const parsedIds = typeof lead.assigned_staff_ids === 'string'
                            ? JSON.parse(lead.assigned_staff_ids)
                            : lead.assigned_staff_ids;
                        if (Array.isArray(parsedIds) && parsedIds.map(String).includes(effStaffId)) {
                            hasOwnership = true;
                        }
                    } catch (_) {}
                }

                if (!hasOwnership && effStaffId) {
                    try {
                        const downline = await getStaffDownline(pool, Number(effStaffId));
                        if (downline?.ids?.map(String).includes(ownerId)) {
                            hasOwnership = true;
                        }
                    } catch (_) {}
                }

                if (!hasOwnership && (userScopeStr.includes('department') || leadScopeStr === 'department' || bookingScopeStr === 'department') && department) {
                    const [deptRows] = await conn.query('SELECT department FROM staff_members WHERE id = ?', [ownerId]);
                    if (deptRows.length > 0 && deptRows[0].department === department) {
                        hasOwnership = true;
                    }
                }

                if (!hasOwnership) {
                    await conn.rollback();
                    conn.release();
                    return res.status(403).json({ error: 'Unauthorized: You cannot convert a lead outside your ownership scope.' });
                }
            }
        }

        // 2. Check existing active conversion lock (allow re-conversion if explicitly confirmed or if linked booking is cancelled/deleted)
        if (lead.converted_booking_id && !allowMultiple) {
            const [[existingLinked]] = await conn.query('SELECT id, status FROM bookings WHERE id = ?', [lead.converted_booking_id]);
            if (existingLinked && String(existingLinked.status || '').toLowerCase() !== 'cancelled') {
                await conn.rollback();
                conn.release();
                return res.status(409).json({ error: 'Lead has already been converted to a booking' });
            }
        }

        // 10s rapid double-click idempotency guard
        if (!allowMultiple) {
            const [recentBks] = await conn.query(
                'SELECT * FROM bookings WHERE lead_id = ? AND created_at >= NOW() - INTERVAL 10 SECOND ORDER BY created_at DESC LIMIT 1',
                [leadId]
            );
            if (recentBks.length > 0) {
                await conn.rollback();
                conn.release();
                return res.json({
                    status: 'success',
                    booking: recentBks[0],
                    customerId: recentBks[0].customer_id || null,
                    leadId,
                    isDuplicatePrevented: true
                });
            }
        }

        // 3. Sanitize & filter booking payload against physical columns
        let bookingData = sanitizeDbBody(rawBody);
        bookingData = await filterDbBodyByTable('bookings', bookingData);

        const bookingId = bookingData.id || crypto.randomUUID();
        bookingData.id = bookingId;
        bookingData.lead_id = leadId;

        const cleanName = String(bookingData.customer_name || lead.name || 'Unnamed Traveler').trim() || 'Unnamed Traveler';
        const cleanEmail = String(bookingData.customer_email ?? lead.email ?? '').trim();
        const cleanPhone = String(bookingData.customer_phone ?? lead.phone ?? '').trim();

        bookingData.customer_name = cleanName;
        bookingData.customer_email = cleanEmail;
        bookingData.customer_phone = cleanPhone;
        bookingData.type = bookingData.type || lead.type || 'Tour';
        bookingData.title = bookingData.title || `Trip to ${lead.destination || 'Destination'}`;

        // Ensure booking_date is always a valid YYYY-MM-DD (NOT NULL column)
        const todayYmd = formatYMD(new Date()) || new Date().toISOString().split('T')[0];
        bookingData.booking_date = formatYMD(bookingData.booking_date) || formatYMD(lead.start_date) || todayYmd;
        bookingData.end_date = formatYMD(bookingData.end_date) || formatYMD(lead.end_date) || null;
        bookingData.total_price = Number(bookingData.total_price ?? lead.potential_value ?? 0) || 0;

        const pAdult = Number(bookingData.pax_adult ?? bookingData.number_of_people ?? lead.pax_adult ?? 1) || 1;
        const pChild = Number(bookingData.pax_child ?? lead.pax_child ?? 0) || 0;
        const pInfant = Number(bookingData.pax_infant ?? lead.pax_infant ?? 0) || 0;
        bookingData.pax_adult = pAdult;
        bookingData.pax_child = pChild;
        bookingData.pax_infant = pInfant;
        bookingData.number_of_people = Number(bookingData.number_of_people ?? pAdult) || pAdult;
        bookingData.pax_count = Number(bookingData.pax_count ?? (pAdult + pChild)) || (pAdult + pChild);
        bookingData.status = bookingData.status || 'pending';
        bookingData.payment_status = bookingData.payment_status || 'pending';

        syncBookingDurationFields(bookingData);

        // Normalize assigned_to & assigned_staff_ids
        let staffIds = [];
        if (bookingData.assigned_staff_ids !== undefined && bookingData.assigned_staff_ids !== null) {
            let parsed = bookingData.assigned_staff_ids;
            if (typeof parsed === 'string') {
                try { parsed = JSON.parse(parsed); } catch (_) { parsed = []; }
            }
            if (Array.isArray(parsed)) {
                staffIds = Array.from(new Set(parsed.map(Number).filter(n => !isNaN(n) && n > 0 && n !== 999)));
            }
        }
        let primaryAssigned = bookingData.assigned_to !== undefined && bookingData.assigned_to !== null && bookingData.assigned_to !== ''
            ? Number(bookingData.assigned_to)
            : (lead.assigned_to ? Number(lead.assigned_to) : null);
        if (isNaN(primaryAssigned) || primaryAssigned <= 0 || primaryAssigned === 999) {
            primaryAssigned = resolvedStaffId ? Number(resolvedStaffId) : null;
        }
        if (primaryAssigned && !staffIds.includes(primaryAssigned)) {
            staffIds.unshift(primaryAssigned);
        }
        // Ensure converting non-admin staff member remains co-assigned so they can view the created booking
        if (!isGlobalAdmin && resolvedStaffId && !staffIds.includes(Number(resolvedStaffId))) {
            staffIds.push(Number(resolvedStaffId));
        }
        bookingData.assigned_to = primaryAssigned || (staffIds[0] || null);
        bookingData.assigned_staff_ids = JSON.stringify(staffIds);

        // 4. Atomically resolve, backfill, or create Customer inside the transaction
        let existingCustomer = null;
        const candidateCustomerId = bookingData.customer_id || lead.customer_id || null;
        if (candidateCustomerId) {
            const [cById] = await conn.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [candidateCustomerId]);
            if (cById.length > 0) existingCustomer = cById[0];
        }
        if (!existingCustomer && cleanEmail) {
            const [cByEmail] = await conn.query('SELECT * FROM customers WHERE LOWER(TRIM(email)) = LOWER(?) LIMIT 1', [cleanEmail]);
            if (cByEmail.length > 0) existingCustomer = cByEmail[0];
        }
        if (!existingCustomer) {
            const normPhone = normalisePhone(cleanPhone);
            if (normPhone && normPhone.length >= 6) {
                const [cByPhone] = await conn.query(`
                    SELECT * FROM customers
                    WHERE RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '+', ''), '()', ''), 10) = ?
                       OR RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(alt_phone, ' ', ''), '-', ''), '+', ''), '()', ''), 10) = ?
                       OR RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(whatsapp, ' ', ''), '-', ''), '+', ''), '()', ''), 10) = ?
                    LIMIT 1
                `, [normPhone, normPhone, normPhone]);
                if (cByPhone.length > 0) existingCustomer = cByPhone[0];
            }
        }

        let parsedLeadPrefs = leadPreferencesInput || {};
        if (!leadPreferencesInput && lead.preferences) {
            if (typeof lead.preferences === 'string') {
                try { parsedLeadPrefs = JSON.parse(lead.preferences); } catch {
                    parsedLeadPrefs = { dietary: [], flight: [], accommodation: [], note: lead.preferences };
                }
            } else if (typeof lead.preferences === 'object') {
                parsedLeadPrefs = lead.preferences;
            }
        }

        let resolvedCustomerId;
        if (existingCustomer) {
            resolvedCustomerId = existingCustomer.id;
            const custUpdateFields = [];
            const custUpdateVals = [];

            if (!existingCustomer.address && (bookingData.residential_address || lead.residential_address)) {
                custUpdateFields.push('address = ?');
                custUpdateVals.push(bookingData.residential_address || lead.residential_address);
            }
            if (!existingCustomer.office_address && (bookingData.office_address || lead.office_address)) {
                custUpdateFields.push('office_address = ?');
                custUpdateVals.push(bookingData.office_address || lead.office_address);
            }
            if (!existingCustomer.alt_phone && (bookingData.alt_phone || lead.alt_phone)) {
                custUpdateFields.push('alt_phone = ?');
                custUpdateVals.push(bookingData.alt_phone || lead.alt_phone);
            }
            if (!existingCustomer.whatsapp && (bookingData.whatsapp || lead.whatsapp)) {
                custUpdateFields.push('whatsapp = ?');
                custUpdateVals.push(bookingData.whatsapp || lead.whatsapp);
            }

            if (customerNotesInput.length > 0) {
                let currentNotes = [];
                try {
                    currentNotes = typeof existingCustomer.notes === 'string'
                        ? JSON.parse(existingCustomer.notes)
                        : (Array.isArray(existingCustomer.notes) ? existingCustomer.notes : []);
                } catch (_) { currentNotes = []; }
                if (!Array.isArray(currentNotes)) currentNotes = [];
                const existingNoteIds = new Set(currentNotes.map(n => n?.id));
                const newNotes = customerNotesInput.filter(n => n && !existingNoteIds.has(n.id));
                if (newNotes.length > 0) {
                    custUpdateFields.push('notes = ?');
                    custUpdateVals.push(JSON.stringify([...newNotes, ...currentNotes]));
                }
            }

            if (parsedLeadPrefs && Object.keys(parsedLeadPrefs).length > 0) {
                let currentPrefs = {};
                try {
                    currentPrefs = typeof existingCustomer.preferences === 'string'
                        ? JSON.parse(existingCustomer.preferences)
                        : (existingCustomer.preferences || {});
                } catch (_) { currentPrefs = {}; }
                custUpdateFields.push('preferences = ?');
                custUpdateVals.push(JSON.stringify({ ...currentPrefs, ...parsedLeadPrefs }));
            }

            custUpdateFields.push('bookings_count = COALESCE(bookings_count, 0) + 1');
            custUpdateFields.push('total_spent = COALESCE(total_spent, 0) + ?');
            custUpdateVals.push(bookingData.total_price);

            custUpdateVals.push(resolvedCustomerId);
            await conn.query(`UPDATE customers SET ${custUpdateFields.join(', ')} WHERE id = ?`, custUpdateVals);
        } else {
            resolvedCustomerId = `CU-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
            await conn.query(
                `INSERT INTO customers (id, name, email, phone, type, status, total_spent, bookings_count, notes, tags, preferences, alt_phone, whatsapp, is_whatsapp_same, address, office_address)
                 VALUES (?, ?, ?, ?, 'New', 'Active', ?, 1, ?, '[]', ?, ?, ?, ?, ?, ?)`,
                [
                    resolvedCustomerId,
                    cleanName,
                    cleanEmail || null,
                    cleanPhone || null,
                    bookingData.total_price,
                    JSON.stringify(customerNotesInput),
                    JSON.stringify(parsedLeadPrefs || {}),
                    bookingData.alt_phone || lead.alt_phone || null,
                    bookingData.whatsapp || lead.whatsapp || null,
                    bookingData.is_whatsapp_same !== undefined ? (bookingData.is_whatsapp_same ? 1 : 0) : (lead.is_whatsapp_same ?? 1),
                    bookingData.residential_address || lead.residential_address || null,
                    bookingData.office_address || lead.office_address || null
                ]
            );
        }

        bookingData.customer_id = resolvedCustomerId;

        // 5. Insert the booking
        const columns = Object.keys(bookingData);
        const values = Object.values(bookingData).map(v =>
            typeof v === 'object' && v !== null ? JSON.stringify(v) : v
        );
        const placeholders = columns.map(() => '?').join(', ');
        const colNames = columns.map(c => `\`${c}\``).join(', ');

        await conn.query(
            `INSERT INTO \`bookings\` (${colNames}) VALUES (${placeholders})`,
            values
        );

        const [inserted] = await conn.query('SELECT * FROM bookings WHERE id = ?', [bookingId]);
        const createdBooking = inserted[0] || { id: bookingId };
        const bkLabel = createdBooking.booking_number ? `#${createdBooking.booking_number}` : bookingId;

        // 6. Update lead status + link to booking & customer (atomic)
        await conn.query(
            "UPDATE leads SET status = 'Converted', converted_booking_id = ?, customer_id = COALESCE(NULLIF(customer_id, ''), ?) WHERE id = ?",
            [bookingId, resolvedCustomerId, leadId]
        );

        // 7. Insert system lead log inside transaction
        const staffInfo = await getStaffInfo(req);
        await conn.query(
            "INSERT INTO lead_logs (lead_id, type, content, timestamp, sender) VALUES (?, 'System', ?, NOW(), ?)",
            [
                leadId,
                `Lead converted to Booking ${bkLabel} (ID: ${bookingId}). Customer profile ${existingCustomer ? 'linked and synced' : 'created and synced'}.`,
                staffInfo.name || 'System'
            ]
        ).catch((logErr) => console.warn('[Lead Convert] Lead log warning:', logErr.message));

        await conn.commit();
        conn.release();

        // 8. Non-transactional side effects (audit log, playbook, invoice email)
        auditLog(
            'RECORD_CREATED',
            'bookings',
            `${staffInfo.name} (ID: #${staffInfo.id || 'N/A'}) created booking: ${cleanName}`,
            staffInfo.email || staffInfo.name,
            {
                staffId: staffInfo.id,
                staffName: staffInfo.name,
                entityType: 'booking',
                entityId: bookingId,
                details: `Converted from Lead ${leadId}`
            }
        );
        auditLog('Convert', 'leads', `Converted lead ${leadId} to booking ${bookingId}`, req.user?.email);

        if (bookingData.type) {
            generateBookingPlaybook(bookingId, bookingData.type, bookingData.assigned_to, req.user?.email)
                .catch(pbErr => console.warn('[Lead Convert] Playbook warning (non-fatal):', pbErr.message));
        }

        if (/^(confirmed|completed)$/i.test(bookingData.status) || /^paid$/i.test(bookingData.payment_status)) {
            sendInvoiceEmail(bookingId);
            autoCalculatePartnerCommission(bookingId);
        }

        res.status(201).json({ status: 'success', booking: createdBooking, customerId: resolvedCustomerId, leadId });
    } catch (error) {
        await conn.rollback().catch(() => {});
        conn.release();
        console.error(`[Lead Convert] ERROR for lead ${leadId}:`, error.message);
        res.status(500).json({ error: 'Failed to convert lead to booking', details: error.message });
    }
});

// ═══════════════════════════════════════════
// SERVER-SIDE COMMISSION VALIDATION
// ═══════════════════════════════════════════

// POST /api/partner-commissions/validate — Validates commission calculation
// Ensures commission amount matches the expected value based on booking total and commission rate
app.post('/api/partner-commissions/validate', authMiddleware, async (req, res) => {
    const { booking_id, partner_id, commission_type, commission_value } = req.body;

    if (!booking_id || !partner_id) {
        return res.status(400).json({ error: 'booking_id and partner_id are required' });
    }

    try {
        // Fetch the booking total
        const [[booking]] = await pool.query('SELECT total_price FROM bookings WHERE id = ?', [booking_id]);
        if (!booking) return res.status(404).json({ error: 'Booking not found' });

        // Fetch the partner's commission settings
        const [[partner]] = await pool.query('SELECT commission_type, commission_value FROM partners WHERE id = ?', [partner_id]);

        const effectiveType = commission_type || partner?.commission_type || 'percentage';
        const effectiveValue = parseFloat(commission_value || partner?.commission_value || 0);
        const bookingTotal = parseFloat(booking.total_price || 0);

        let expectedAmount = 0;
        if (effectiveType === 'percentage') {
            expectedAmount = Math.round((bookingTotal * effectiveValue / 100) * 100) / 100;
        } else if (effectiveType === 'flat') {
            expectedAmount = effectiveValue;
        }

        res.json({
            booking_id,
            partner_id,
            bookingTotal,
            commissionType: effectiveType,
            commissionValue: effectiveValue,
            expectedCommissionAmount: expectedAmount
        });
    } catch (error) {
        console.error('[Commission Validate] Error:', error.message);
        res.status(500).json({ error: 'Failed to validate commission' });
    }
});

// ═══════════════════════════════════════════
// DEDICATED BOOKING DELETE ENDPOINT
// ═══════════════════════════════════════════

// DELETE /api/bookings/:id — Admin-safe booking deletion with full cascade
app.delete('/api/bookings/:id', authMiddleware, async (req, res) => {
    const { id } = req.params;
    console.log(`[Booking Delete] Request from ${req.user?.email} (role: ${req.user?.role}) for booking: ${id}`);

    // Check permission & ownership
    const { permissions, isAdmin } = await getStaffPermissionsAndScope(req.user?.email);
    if (req.user?.role !== 'admin' && req.user?.role !== 'Admin' && !isAdmin) {
        if (!permissions.bookings?.manage) {
            return res.status(403).json({ error: 'Unauthorized: Bookings manage permission required.' });
        }
        const [existing] = await pool.query('SELECT assigned_to, assigned_staff_ids FROM bookings WHERE id = ?', [id]);
        if (existing.length > 0) {
            let isOwner = String(existing[0].assigned_to || '') === String(req.user.staffId);
            if (!isOwner && existing[0].assigned_staff_ids) {
                try {
                    const parsed = typeof existing[0].assigned_staff_ids === 'string' ? JSON.parse(existing[0].assigned_staff_ids) : existing[0].assigned_staff_ids;
                    if (Array.isArray(parsed) && parsed.map(String).includes(String(req.user.staffId))) isOwner = true;
                } catch (_) {}
            }
            if (!isOwner) {
                return res.status(403).json({ error: 'Unauthorized: You do not own this booking.' });
            }
        }
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Step 0: Get linked lead info before deleting
        const [bRows] = await conn.query('SELECT lead_id, booking_number FROM bookings WHERE id = ?', [id]);
        const linkedLeadId = bRows[0]?.lead_id;
        const bNumber = bRows[0]?.booking_number || id;

        // Step 1: Clear related booking_transactions
        const [txResult] = await conn.query('DELETE FROM booking_transactions WHERE booking_id = ?', [id]);
        console.log(`[Booking Delete] Cleared ${txResult.affectedRows} transactions`);

        // Step 2: Clear related supplier_bookings
        const [sbResult] = await conn.query('DELETE FROM supplier_bookings WHERE booking_id = ?', [id]);
        console.log(`[Booking Delete] Cleared ${sbResult.affectedRows} supplier bookings`);

        // Step 3: Clear related booking_daily_deliverables
        const [ddResult] = await conn.query('DELETE FROM booking_daily_deliverables WHERE booking_id = ?', [id]);
        console.log(`[Booking Delete] Cleared ${ddResult.affectedRows} daily deliverables`);

        // Step 4: Clear related tasks
        const [taskResult] = await conn.query('DELETE FROM tasks WHERE related_booking_id = ?', [id]);
        console.log(`[Booking Delete] Cleared ${taskResult.affectedRows} tasks`);

        // Step 5: Unlock the lead if this booking was a conversion
        const targetLeadIds = [];
        if (linkedLeadId) targetLeadIds.push(linkedLeadId);
        const [convLeads] = await conn.query('SELECT id FROM leads WHERE converted_booking_id = ?', [id]);
        convLeads.forEach(l => { if (!targetLeadIds.includes(l.id)) targetLeadIds.push(l.id); });

        if (targetLeadIds.length > 0) {
            const placeholders = targetLeadIds.map(() => '?').join(',');
            await conn.query(`
                UPDATE leads 
                SET converted_booking_id = NULL,
                    status = CASE WHEN status = 'Converted' THEN 'Warm' ELSE status END
                WHERE id IN (${placeholders})
            `, targetLeadIds);

            for (const leadId of targetLeadIds) {
                try {
                    await conn.query(`
                        INSERT INTO lead_logs (lead_id, type, content, sender, timestamp)
                        VALUES (?, 'System', ?, 'System', NOW())
                    `, [leadId, `Associated Booking #${bNumber} was deleted. Lead unlocked and returned to Warm stage.`]);
                } catch (logErr) {
                    console.warn('[Booking Delete] Failed to insert lead log:', logErr.message);
                }
            }
            console.log(`[Booking Delete] Unlocked ${targetLeadIds.length} lead(s) tied to booking ${id}`);
        }

        // Step 6: Delete the booking itself
        const [result] = await conn.query('DELETE FROM bookings WHERE id = ?', [id]);
        console.log(`[Booking Delete] Deleted ${result.affectedRows} booking record(s)`);

        if (result.affectedRows === 0) {
            await conn.rollback();
            conn.release();
            return res.status(404).json({ error: 'Booking not found' });
        }

        await conn.commit();
        conn.release();

        // Audit log (outside transaction — non-critical)
        auditLog('Delete', 'bookings', `Deleted booking ${id} with ${txResult.affectedRows} txns, ${sbResult.affectedRows} suppliers, ${ddResult.affectedRows} deliverables, ${taskResult.affectedRows} tasks`, req.user?.email);

        res.json({ status: 'success', deletedId: id });
    } catch (error) {
        await conn.rollback().catch(() => {});
        conn.release();
        console.error(`[Booking Delete] ERROR for ${id}:`, error.message);
        res.status(500).json({ error: 'Failed to delete booking', details: error.message });
    }
});

// DELETE /api/customers/:id — Dedicated customer deletion with full cascade
app.delete('/api/customers/:id', authMiddleware, async (req, res) => {
    const { id } = req.params;
    console.log(`[Customer Delete] Request from ${req.user?.email} (role: ${req.user?.role}) for customer: ${id}`);

    // Check permission
    if (req.user?.role !== 'admin' && req.user?.role !== 'Admin') {
        const { permissions, isAdmin } = await getStaffPermissionsAndScope(req.user?.email);
        if (!isAdmin && !permissions.customers?.manage) {
            return res.status(403).json({ error: 'Unauthorized: Customers manage permission required.' });
        }
    }

    try {
        // Nullify customer_id references on leads, bookings, and portal users before deleting customer
        await pool.query('UPDATE leads SET customer_id = NULL WHERE customer_id = ?', [id]).catch(() => {});
        await pool.query('UPDATE bookings SET customer_id = NULL WHERE customer_id = ?', [id]).catch(() => {});
        await pool.query('UPDATE customer_users SET crm_customer_id = NULL WHERE crm_customer_id = ?', [id]).catch(() => {});

        const [result] = await pool.query('DELETE FROM customers WHERE id = ?', [id]);
        console.log(`[Customer Delete] Deleted ${result.affectedRows} customer record(s)`);

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Customer not found' });
        }

        auditLog('Delete', 'customers', `Deleted customer ${id}`, req.user?.email);
        res.json({ status: 'success', deletedId: id });
    } catch (error) {
        console.error(`[Customer Delete] ERROR for ${id}:`, error.message);
        res.status(500).json({ error: 'Failed to delete customer', details: error.message });
    }
});

// GET /api/customers-with-stats — Customers with server-computed booking stats
// Computes bookings_count, total_spent, and last_active from actual bookings data
// using customer_id → email → phone match priority (same as frontend logic, but
// authoritative because it runs over ALL bookings without RBAC scoping).
app.get('/api/customers-with-stats', authMiddleware, async (req, res) => {
    // Check permission
    const { permissions, isAdmin } = await getStaffPermissionsAndScope(req.user?.email);
    if (req.user?.role !== 'admin' && req.user?.role !== 'Admin' && !isAdmin) {
        if (!permissions.customers?.view) {
            return res.status(403).json({ error: 'Unauthorized: Customers view access required.' });
        }
    }

    try {
        // Fetch all customers
        const [customers] = await pool.query('SELECT * FROM customers ORDER BY created_at DESC');

        // Fetch all non-cancelled bookings
        const [bookings] = await pool.query(
            "SELECT id, customer_id, customer_email, customer_phone, total_price, booking_date, status FROM bookings WHERE LOWER(status) != 'cancelled'"
        );

        // Build fast lookup maps: email → customerId, phone → customerId
        const emailToId = new Map();
        const phoneToId = new Map();
        customers.forEach(c => {
            if (c.email && c.email.trim() !== '') {
                emailToId.set(c.email.trim().toLowerCase(), c.id);
            }
            if (c.phone && c.phone.trim() !== '') {
                phoneToId.set(c.phone.trim(), c.id);
            }
        });

        // Accumulate stats per customer
        const statsMap = new Map(); // customerId → { count, spent, lastDate }
        customers.forEach(c => statsMap.set(c.id, { count: 0, spent: 0, lastDate: null }));

        for (const b of bookings) {
            let matchedCid = null;

            // Priority 1: Direct customer_id FK
            if (b.customer_id && statsMap.has(b.customer_id)) {
                matchedCid = b.customer_id;
            }

            // Priority 2: Email match
            if (!matchedCid) {
                const bEmail = (b.customer_email || '').trim().toLowerCase();
                if (bEmail && emailToId.has(bEmail)) {
                    matchedCid = emailToId.get(bEmail);
                }
            }

            // Priority 3: Phone match
            if (!matchedCid) {
                const bPhone = (b.customer_phone || '').trim();
                if (bPhone && phoneToId.has(bPhone)) {
                    matchedCid = phoneToId.get(bPhone);
                }
            }

            if (matchedCid && statsMap.has(matchedCid)) {
                const stats = statsMap.get(matchedCid);
                stats.count += 1;
                stats.spent += (Number(b.total_price) || 0);
                const bDate = b.booking_date ? new Date(b.booking_date) : null;
                if (bDate && (!stats.lastDate || bDate > stats.lastDate)) {
                    stats.lastDate = bDate;
                }
            }
        }

        // Merge computed stats into customer rows
        const result = customers.map(c => {
            const stats = statsMap.get(c.id) || { count: 0, spent: 0, lastDate: null };
            return {
                ...c,
                computed_bookings_count: stats.count,
                computed_total_spent: stats.spent,
                computed_last_active: stats.lastDate ? stats.lastDate.toISOString().split('T')[0] : null
            };
        });

        res.json({ data: result });
    } catch (error) {
        console.error('[Customers With Stats] Error:', error.message);
        res.status(500).json({ error: 'Failed to fetch customers with stats', details: error.message });
    }
});

// POST /api/sync-customers-from-bookings — Recompute customer stats from bookings
// Uses SET (not +=) so it is safe to run multiple times (idempotent).
// Match priority: email (non-empty) → phone (non-empty).
// Phone is safe because empty string "" checks prevent cross-customer inflation.
app.post('/api/sync-customers-from-bookings', authMiddleware, async (req, res) => {
    console.log(`[Customer Sync] Triggered by ${req.user?.email}`);

    if (req.user?.role !== 'admin' && req.user?.role !== 'Admin') {
        const { permissions, isAdmin } = await getStaffPermissionsAndScope(req.user?.email);
        if (!isAdmin && !permissions.customers?.manage) {
            return res.status(403).json({ error: 'Unauthorized: Customers manage permission required.' });
        }
    }

    try {
        // Fetch all non-cancelled bookings
        const [bookings] = await pool.query('SELECT * FROM bookings WHERE status != "Cancelled"');
        
        // Fetch all customers to build lookups
        const [customers] = await pool.query('SELECT id, email, phone FROM customers');
        
        const emailToId = new Map();
        const phoneToId = new Map();
        
        customers.forEach(c => {
            if (c.email && c.email.trim() !== '') {
                emailToId.set(c.email.trim().toLowerCase(), c.id);
            }
            if (c.phone && c.phone.trim() !== '') {
                phoneToId.set(c.phone.trim(), c.id);
            }
        });

        // Accumulate exactly what each customer should have
        const statsMap = new Map(); // customerId → { count, spent }
        customers.forEach(c => statsMap.set(c.id, { count: 0, spent: 0 }));

        for (const b of bookings) {
            const bEmail = (b.customer_email || '').trim().toLowerCase();
            const bPhone = (b.customer_phone || '').trim();
            const amount = Number(b.total_price) || 0;

            let matchedCid = null;
            if (bEmail && emailToId.has(bEmail)) {
                matchedCid = emailToId.get(bEmail);
            } else if (bPhone && phoneToId.has(bPhone)) {
                matchedCid = phoneToId.get(bPhone);
            }

            if (matchedCid) {
                const stats = statsMap.get(matchedCid);
                stats.count += 1;
                stats.spent += amount;
            }
        }

        // Apply all exact totals
        let updated = 0;
        for (const [cid, stats] of statsMap.entries()) {
            await pool.query(
                'UPDATE customers SET total_spent = ?, bookings_count = ? WHERE id = ?',
                [stats.spent, stats.count, cid]
            );
            updated++;
        }

        // ── Phase 2: Backfill customer_id on individual booking rows ──────────────
        // This is idempotent: only updates bookings where customer_id is currently NULL.
        let backfilled = 0;
        for (const b of bookings) {
            const bEmail = (b.customer_email || '').trim().toLowerCase();
            const bPhone = (b.customer_phone || '').trim();
            const cid = bEmail ? emailToId.get(bEmail) : (bPhone ? phoneToId.get(bPhone) : null);
            if (cid) {
                await pool.query(
                    'UPDATE bookings SET customer_id = ? WHERE id = ? AND (customer_id IS NULL OR customer_id = "")',
                    [cid, b.id]
                );
                backfilled++;
            }
        }
        // ──────────────────────────────────────────────────────────────────────────

        console.log(`[Customer Sync] Done — customers updated: ${updated}, bookings backfilled: ${backfilled}`);
        auditLog('Sync', 'customers', `Recomputed customer stats from bookings: updated=${updated}, bookings backfilled=${backfilled}`, req.user?.email);
        res.json({ status: 'success', created: 0, updated, skipped: 0, backfilled });
    } catch (error) {
        console.error('[Customer Sync] Error:', error.message);
        res.status(500).json({ error: 'Failed to sync customers from bookings', details: error.message });
    }
});



app.get('/api/bookings-with-package', authMiddleware, async (req, res) => {
    // Check permission
    const { permissions, queryScope, isAdmin, department, staffId: resolvedStaffId } = await getStaffPermissionsAndScope(req.user);
    if (req.user?.role !== 'admin' && req.user?.role !== 'Admin' && !isAdmin) {
        if (!permissions.bookings?.view && !permissions.operations?.view) {
            return res.status(403).json({ error: 'Unauthorized: Bookings or Operations view access required.' });
        }
    }

    try {
        // Resolve customer_id by email/phone for bookings that pre-date the
        // customer_id column. Uses scalar subqueries (with LIMIT 1) instead of
        // LEFT JOINs to prevent row multiplication when duplicate customer
        // records share the same email or phone.
        let bookingsQuery = `
            SELECT b.*,
                   p.name         AS partner_name,
                   p.company_name AS partner_company_name,
                   (SELECT sm.name FROM staff_members sm WHERE sm.id = b.assigned_to LIMIT 1)     AS assigned_to_name,
                   (SELECT sm.initials FROM staff_members sm WHERE sm.id = b.assigned_to LIMIT 1) AS assigned_to_initials,
                   (SELECT sm.color FROM staff_members sm WHERE sm.id = b.assigned_to LIMIT 1)    AS assigned_to_color,
                   (SELECT sm.role FROM staff_members sm WHERE sm.id = b.assigned_to LIMIT 1)     AS assigned_to_role,
                   COALESCE(
                       b.customer_id,
                       (SELECT c1.id FROM customers c1
                        WHERE b.customer_email != '' AND b.customer_email IS NOT NULL
                          AND LOWER(b.customer_email) = LOWER(c1.email)
                        LIMIT 1),
                       (SELECT c2.id FROM customers c2
                        WHERE (b.customer_email IS NULL OR b.customer_email = '')
                          AND b.customer_phone != '' AND b.customer_phone IS NOT NULL
                          AND b.customer_phone = c2.phone
                        LIMIT 1)
                   )              AS resolved_customer_id
            FROM bookings b
            LEFT JOIN partners p ON b.partner_id = p.id
        `;
        const params = [];
        const moduleScope = permissions.bookings?.scope;
        let effectiveScope = 'all';
        if (!isAdmin && req.user?.role !== 'admin' && req.user?.role !== 'Admin') {
            const userScopeStr = String(queryScope || '').toLowerCase();
            const modScopeStr = String(moduleScope || '').toLowerCase();

            if (userScopeStr.includes('all') || userScopeStr === 'global') {
                effectiveScope = 'all';
            } else if (modScopeStr === 'all' || modScopeStr === 'global') {
                effectiveScope = 'all';
            } else if (modScopeStr === 'department' || userScopeStr.includes('department')) {
                effectiveScope = 'department';
            } else {
                effectiveScope = 'assigned';
            }
        }

        let staffIds = [];
        if (effectiveScope !== 'all') {
            if (effectiveScope === 'department' && department) {
                const [deptStaff] = await pool.query('SELECT id FROM staff_members WHERE department = ?', [department]);
                staffIds = deptStaff.map(s => s.id);
            } else {
                if (resolvedStaffId && !staffIds.includes(Number(resolvedStaffId))) {
                    staffIds.push(Number(resolvedStaffId));
                }
                if (req.user?.staffId && !staffIds.includes(Number(req.user.staffId))) {
                    staffIds.push(Number(req.user.staffId));
                }
                if (staffIds.length === 0 && req.user?.email) {
                    const [sRows] = await pool.query('SELECT id FROM staff_members WHERE LOWER(email) = LOWER(?) OR alternate_emails LIKE ?', [req.user.email, `%"${req.user.email}"%`]);
                    staffIds = sRows.map(s => s.id);
                }
            }
            if (staffIds.length > 0) {
                const placeholders = staffIds.map(() => '?').join(',');
                const jsonChecks = staffIds.map(() => 
                    `(JSON_CONTAINS(COALESCE(b.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(b.assigned_staff_ids, '[]'), ?))`
                ).join(' OR ');
                const lChecks1 = staffIds.map(() => 
                    `(JSON_CONTAINS(COALESCE(l_sub1.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(l_sub1.assigned_staff_ids, '[]'), ?))`
                ).join(' OR ');
                const lChecks2 = staffIds.map(() => 
                    `(JSON_CONTAINS(COALESCE(l_sub2.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(l_sub2.assigned_staff_ids, '[]'), ?))`
                ).join(' OR ');
                bookingsQuery += ` WHERE (
                    (b.assigned_to IN (${placeholders}) OR ${jsonChecks})
                    OR b.lead_id IN (SELECT l_sub1.id FROM leads l_sub1 WHERE (l_sub1.assigned_to IN (${placeholders}) OR ${lChecks1}))
                    OR b.id IN (SELECT l_sub2.converted_booking_id FROM leads l_sub2 WHERE l_sub2.converted_booking_id IS NOT NULL AND (l_sub2.assigned_to IN (${placeholders}) OR ${lChecks2}))
                )`;
                params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
            }
        }
        bookingsQuery += ' ORDER BY b.created_at DESC';
        const [bookings] = await pool.query(bookingsQuery, params);

        // Remap resolved_customer_id → customer_id so existing frontend mapping works
        bookings.forEach(b => {
            if (!b.customer_id && b.resolved_customer_id) {
                b.customer_id = b.resolved_customer_id;
            }
            delete b.resolved_customer_id;
        });

        const bookingIds = bookings.map(b => b.id);
        if (bookingIds.length === 0) {
            return res.json({ data: [] });
        }

        let txQuery = `SELECT * FROM booking_transactions ORDER BY date DESC, created_at DESC`;
        let sbQuery = `SELECT * FROM supplier_bookings ORDER BY created_at DESC`;
        let txParams = [];
        let sbParams = [];

        if (effectiveScope !== 'all' && staffIds.length > 0) {
            const placeholders = staffIds.map(() => '?').join(',');
            const jsonChecks = staffIds.map(() => 
                `(JSON_CONTAINS(COALESCE(b.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(b.assigned_staff_ids, '[]'), ?))`
            ).join(' OR ');
            const whereClause = `WHERE (b.assigned_to IN (${placeholders}) OR ${jsonChecks})`;
            txQuery = `SELECT t.* FROM booking_transactions t JOIN bookings b ON t.booking_id = b.id ${whereClause} ORDER BY t.date DESC, t.created_at DESC`;
            sbQuery = `SELECT sb.* FROM supplier_bookings sb JOIN bookings b ON sb.booking_id = b.id ${whereClause} ORDER BY sb.created_at DESC`;
            txParams = [...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))])];
            sbParams = [...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))])];
        }

        const [transactions] = await pool.query(txQuery, txParams);
        const [supplierBookings] = await pool.query(sbQuery, sbParams);

        // Group transactions by booking_id
        const txByBooking = {};
        transactions.forEach(tx => {
            if (!txByBooking[tx.booking_id]) txByBooking[tx.booking_id] = [];
            txByBooking[tx.booking_id].push(tx);
        });

        const sbByBooking = {};
        supplierBookings.forEach(sb => {
            if (!sbByBooking[sb.booking_id]) sbByBooking[sb.booking_id] = [];
            sbByBooking[sb.booking_id].push(sb);
        });

        const result = bookings.map(b => ({
            ...b,
            booking_transactions: txByBooking[b.id] || [],
            supplier_bookings: sbByBooking[b.id] || []
        }));

        const bIdsSet = new Set(bookingIds);
        const unlinkedTransactions = transactions.filter(t => !bIdsSet.has(t.booking_id));

        res.json({ data: result, unlinked_transactions: unlinkedTransactions });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Failed to fetch bookings' });
    }
});

// Leads with logs
app.get('/api/leads-with-logs', authMiddleware, async (req, res) => {
    // Check permission
    const { permissions, queryScope, isAdmin, department, staffId: resolvedStaffId } = await getStaffPermissionsAndScope(req.user);
    if (req.user?.role !== 'admin' && req.user?.role !== 'Admin' && !isAdmin) {
        if (!permissions.leads?.view) {
            return res.status(403).json({ error: 'Unauthorized: Leads view access required.' });
        }
    }

    try {
        // JOIN partners and customers so returning-customer info is available in admin UI (Rank 2)
        let leadsQuery = `
            SELECT l.*,
                   p.name as partner_name, p.company_name as partner_company_name,
                   c.name as matched_customer_name,
                   c.type as matched_customer_type,
                   c.bookings_count as matched_customer_bookings_count
            FROM leads l
            LEFT JOIN partners p ON l.partner_id = p.id
            LEFT JOIN customers c ON l.customer_id = c.id
        `;
        const params = [];
        const moduleScope = permissions.leads?.scope;
        let effectiveScope = 'all';
        if (!isAdmin && req.user?.role !== 'admin' && req.user?.role !== 'Admin') {
            const userScopeStr = String(queryScope || '').toLowerCase();
            const modScopeStr = String(moduleScope || '').toLowerCase();

            if (userScopeStr.includes('all') || userScopeStr === 'global') {
                effectiveScope = 'all';
            } else if (modScopeStr === 'all' || modScopeStr === 'global') {
                effectiveScope = 'all';
            } else if (modScopeStr === 'department' || userScopeStr.includes('department')) {
                effectiveScope = 'department';
            } else {
                effectiveScope = 'assigned';
            }
        }

        if (effectiveScope !== 'all') {
            let staffIds = [];
            if (effectiveScope === 'department' && department) {
                const [deptStaff] = await pool.query('SELECT id FROM staff_members WHERE department = ?', [department]);
                staffIds = deptStaff.map(s => s.id);
            } else {
                if (resolvedStaffId && !staffIds.includes(Number(resolvedStaffId))) {
                    staffIds.push(Number(resolvedStaffId));
                }
                if (req.user?.staffId && !staffIds.includes(Number(req.user.staffId))) {
                    staffIds.push(Number(req.user.staffId));
                }
                if (staffIds.length === 0 && req.user?.email) {
                    const [sRows] = await pool.query('SELECT id FROM staff_members WHERE LOWER(email) = LOWER(?) OR alternate_emails LIKE ?', [req.user.email, `%"${req.user.email}"%`]);
                    staffIds = sRows.map(s => s.id);
                }
            }
            if (staffIds.length > 0) {
                const placeholders = staffIds.map(() => '?').join(',');
                const jsonChecks = staffIds.map(() => 
                    `(JSON_CONTAINS(COALESCE(l.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(l.assigned_staff_ids, '[]'), ?))`
                ).join(' OR ');
                const bChecks1 = staffIds.map(() => 
                    `(JSON_CONTAINS(COALESCE(b_sub1.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(b_sub1.assigned_staff_ids, '[]'), ?))`
                ).join(' OR ');
                const bChecks2 = staffIds.map(() => 
                    `(JSON_CONTAINS(COALESCE(b_sub2.assigned_staff_ids, '[]'), ?) OR JSON_CONTAINS(COALESCE(b_sub2.assigned_staff_ids, '[]'), ?))`
                ).join(' OR ');
                leadsQuery += ` WHERE (
                    (l.assigned_to IN (${placeholders}) OR ${jsonChecks})
                    OR l.id IN (SELECT b_sub1.lead_id FROM bookings b_sub1 WHERE b_sub1.lead_id IS NOT NULL AND (b_sub1.assigned_to IN (${placeholders}) OR ${bChecks1}))
                    OR l.converted_booking_id IN (SELECT b_sub2.id FROM bookings b_sub2 WHERE (b_sub2.assigned_to IN (${placeholders}) OR ${bChecks2}))
                )`;
                params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
                params.push(...staffIds, ...staffIds.flatMap(id => [JSON.stringify(Number(id)), JSON.stringify(String(id))]));
            }
        }
        leadsQuery += ' ORDER BY l.created_at DESC';
        const [leads] = await pool.query(leadsQuery, params);

        const leadIds = leads.map(l => l.id);
        if (leadIds.length === 0) {
            return res.json({ data: [] });
        }

        const [logs] = await pool.query(
            `SELECT * FROM lead_logs WHERE lead_id IN (${leadIds.map(() => '?').join(',')}) ORDER BY timestamp DESC`,
            leadIds
        );

        // Group logs by lead_id
        const logsByLead = {};
        logs.forEach(log => {
            if (!logsByLead[log.lead_id]) logsByLead[log.lead_id] = [];
            logsByLead[log.lead_id].push(log);
        });

        const result = leads.map(lead => ({
            ...lead,
            lead_logs: logsByLead[lead.id] || []
        }));

        res.json({ data: result });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Failed to fetch leads' });
    }
});

// GET /api/leads/customer-lookup — Fast returning-customer search & phone/name duplicate check for Add Lead
app.get('/api/leads/customer-lookup', authMiddleware, async (req, res) => {
    const { permissions, isAdmin } = await getStaffPermissionsAndScope(req.user);
    if (req.user?.role !== 'admin' && req.user?.role !== 'Admin' && !isAdmin) {
        if (!permissions.leads?.view && !permissions.leads?.manage && !permissions.customers?.view) {
            return res.status(403).json({ error: 'Unauthorized: Leads access required.' });
        }
    }

    const mapLookupCustomer = (c, matchSource = undefined) => ({
        id: c.id,
        name: c.name || '',
        email: c.email || '',
        phone: c.phone || '',
        altPhone: c.alt_phone || '',
        whatsapp: c.whatsapp || '',
        isWhatsappSame: c.is_whatsapp_same === 1 || c.is_whatsapp_same === true,
        location: c.location || '',
        address: c.address || '',
        officeAddress: c.office_address || '',
        type: c.type || 'New',
        status: c.status || 'Active',
        bookingsCount: Math.max(Number(c.bookings_count) || 0, Number(c.live_bookings_count) || 0),
        totalSpent: Number(c.total_spent) || 0,
        ...(matchSource ? { matchSource } : {}),
    });

    const customerColumns = `
        c.id, c.name, c.email, c.phone, c.alt_phone, c.whatsapp, c.is_whatsapp_same,
        c.location, c.address, c.office_address, c.type, c.status,
        c.bookings_count, c.total_spent, c.created_at,
        COALESCE((
            SELECT COUNT(*) FROM bookings b
            WHERE LOWER(b.status) != 'cancelled' AND b.customer_id = c.id
        ), 0) AS live_bookings_count
    `;

    try {
        const q = req.query.q !== undefined ? String(req.query.q).trim() : undefined;
        if (q !== undefined) {
            if (!q) {
                const [rows] = await pool.query(`
                    SELECT ${customerColumns}
                    FROM customers c
                    ORDER BY COALESCE(c.bookings_count, 0) DESC, c.created_at DESC
                    LIMIT 15
                `);
                return res.json({
                    customers: rows.map(r => mapLookupCustomer(r)),
                    phoneMatches: [],
                    nameMatches: [],
                    leadMatches: [],
                });
            }

            const qLower = q.toLowerCase();
            const qDigits = q.replace(/\D/g, '');
            const textPattern = `%${qLower}%`;
            const whereClauses = [
                "LOWER(IFNULL(c.name, '')) LIKE ?",
                "LOWER(IFNULL(c.email, '')) LIKE ?",
                "LOWER(IFNULL(c.location, '')) LIKE ?",
            ];
            const queryParams = [textPattern, textPattern, textPattern];

            if (qDigits.length >= 3) {
                const digitPattern = `%${qDigits}%`;
                whereClauses.push(`${sqlStripPhone('c.phone')} LIKE ?`);
                whereClauses.push(`${sqlStripPhone('c.alt_phone')} LIKE ?`);
                whereClauses.push(`${sqlStripPhone('c.whatsapp')} LIKE ?`);
                queryParams.push(digitPattern, digitPattern, digitPattern);
            }

            const [rows] = await pool.query(`
                SELECT ${customerColumns}
                FROM customers c
                WHERE ${whereClauses.join(' OR ')}
                ORDER BY
                    CASE WHEN LOWER(TRIM(IFNULL(c.name, ''))) = ? THEN 0
                         WHEN LOWER(IFNULL(c.name, '')) LIKE ? THEN 1
                         ELSE 2 END,
                    COALESCE(c.bookings_count, 0) DESC,
                    c.created_at DESC
                LIMIT 20
            `, [...queryParams, qLower, `${qLower}%`]);

            return res.json({
                customers: rows.map(r => mapLookupCustomer(r)),
                phoneMatches: [],
                nameMatches: [],
                leadMatches: [],
            });
        }

        const rawPhones = [req.query.phone, req.query.altPhone, req.query.whatsapp];
        const normPhones = rawPhones
            .map(p => normalisePhone(p))
            .filter((p, idx, arr) => p && p.length >= 8 && arr.indexOf(p) === idx);
        const cleanEmail = req.query.email ? String(req.query.email).trim().toLowerCase() : '';
        const cleanName = req.query.name ? String(req.query.name).trim().toLowerCase() : '';

        let phoneMatches = [];
        if (normPhones.length > 0) {
            const ph = normPhones.map(() => '?').join(',');
            const [pRows] = await pool.query(`
                SELECT ${customerColumns}
                FROM customers c
                WHERE ${sqlNormalisePhone10('c.phone')} IN (${ph})
                   OR ${sqlNormalisePhone10('c.alt_phone')} IN (${ph})
                   OR ${sqlNormalisePhone10('c.whatsapp')} IN (${ph})
                ORDER BY COALESCE(c.bookings_count, 0) DESC, c.created_at DESC
                LIMIT 5
            `, [...normPhones, ...normPhones, ...normPhones]);

            phoneMatches = pRows.map(r => {
                const nPhone = normalisePhone(r.phone);
                const nAlt = normalisePhone(r.alt_phone);
                const nWa = normalisePhone(r.whatsapp);
                let matchSource = 'phone';
                if (nPhone && normPhones.includes(nPhone)) matchSource = 'phone';
                else if (nAlt && normPhones.includes(nAlt)) matchSource = 'altPhone';
                else if (nWa && normPhones.includes(nWa)) matchSource = 'whatsapp';
                return mapLookupCustomer(r, matchSource);
            });
        }

        if (phoneMatches.length === 0 && cleanEmail && cleanEmail.includes('@')) {
            const [eRows] = await pool.query(`
                SELECT ${customerColumns}
                FROM customers c
                WHERE LOWER(TRIM(IFNULL(c.email, ''))) = ?
                ORDER BY COALESCE(c.bookings_count, 0) DESC, c.created_at DESC
                LIMIT 5
            `, [cleanEmail]);
            phoneMatches = eRows.map(r => mapLookupCustomer(r, 'email'));
        }

        let nameMatches = [];
        if (phoneMatches.length === 0 && cleanName.length >= 3) {
            const [nRows] = await pool.query(`
                SELECT ${customerColumns}
                FROM customers c
                WHERE LOWER(TRIM(IFNULL(c.name, ''))) = ?
                   OR LOWER(IFNULL(c.name, '')) LIKE ?
                ORDER BY
                    CASE WHEN LOWER(TRIM(IFNULL(c.name, ''))) = ? THEN 0 ELSE 1 END,
                    COALESCE(c.bookings_count, 0) DESC,
                    c.created_at DESC
                LIMIT 5
            `, [cleanName, `%${cleanName}%`, cleanName]);
            nameMatches = nRows.map(r => mapLookupCustomer(r, 'name'));
        }

        let leadMatches = [];
        if (normPhones.length > 0 || (cleanEmail && cleanEmail.includes('@'))) {
            const leadWhere = [];
            const leadParams = [];
            if (normPhones.length > 0) {
                const ph = normPhones.map(() => '?').join(',');
                leadWhere.push(`${sqlNormalisePhone10('l.phone')} IN (${ph})`);
                leadWhere.push(`${sqlNormalisePhone10('l.alt_phone')} IN (${ph})`);
                leadWhere.push(`${sqlNormalisePhone10('l.whatsapp')} IN (${ph})`);
                leadParams.push(...normPhones, ...normPhones, ...normPhones);
            }
            if (cleanEmail && cleanEmail.includes('@')) {
                leadWhere.push("LOWER(TRIM(IFNULL(l.email, ''))) = ?");
                leadParams.push(cleanEmail);
            }
            const [lRows] = await pool.query(`
                SELECT l.id, l.lead_number, l.name, l.destination, l.status, l.phone, l.email, l.customer_id, l.created_at
                FROM leads l
                WHERE ${leadWhere.join(' OR ')}
                ORDER BY l.created_at DESC
                LIMIT 5
            `, leadParams);
            leadMatches = lRows.map(l => ({
                id: l.id,
                leadNumber: l.lead_number || undefined,
                name: l.name || '',
                destination: l.destination || '',
                status: l.status || 'New',
                phone: l.phone || '',
                email: l.email || '',
                customerId: l.customer_id || undefined,
                addedOn: l.created_at,
            }));
        }

        return res.json({
            customers: phoneMatches,
            phoneMatches,
            nameMatches,
            leadMatches,
        });
    } catch (error) {
        console.error('[Lead Customer Lookup] Error:', error.message);
        res.status(500).json({ error: 'Failed to look up customers' });
    }
});

// Vendors with stats calculated from supplier_bookings
app.get('/api/vendors-with-stats', authMiddleware, async (req, res) => {
    try {
        const [vendors] = await pool.query('SELECT * FROM vendors ORDER BY created_at DESC');
        const [supplierBookings] = await pool.query(`
            SELECT sb.*, b.customer_name, b.booking_date, b.title as booking_title
            FROM supplier_bookings sb
            LEFT JOIN bookings b ON sb.booking_id = b.id
            ORDER BY sb.created_at DESC
        `);

        // Query car bookings assigned to vendors
        const [carBookings] = await pool.query(`
            SELECT cb.* 
            FROM car_bookings cb
            WHERE cb.assigned_vendor_id IS NOT NULL 
              AND cb.assigned_vendor_id != '' 
              AND cb.vendor_cost > 0
        `);
        
        // Build per-vendor stats maps
        const statsByVendor = {};       // totalCost, totalPaid, totalCompleted, totalCount
        const ledgerByVendor = {};      // ledger entries for Financials tab
        const bookingIdsByVendor = {};  // for linked_booking_ids

        supplierBookings.forEach(sb => {
            const vid = sb.vendor_id;
            if (!vid) return;

            // Initialize
            if (!statsByVendor[vid]) {
                statsByVendor[vid] = { totalCost: 0, totalPaid: 0, totalCompleted: 0, totalCount: 0 };
            }
            if (!ledgerByVendor[vid]) ledgerByVendor[vid] = [];
            if (!bookingIdsByVendor[vid]) bookingIdsByVendor[vid] = new Set();

            const cost = Number(sb.cost) || 0;
            const paidAmount = Number(sb.paid_amount) || 0;
            const customerLabel = sb.customer_name || sb.booking_id || 'Booking';
            const serviceLabel = sb.service_type || 'Service';
            const status = (sb.booking_status || '').toLowerCase();

            // Skip cancelled bookings from stats computations (cancelled bookings don't count against vendor performance)
            if (status === 'cancelled') return;

            statsByVendor[vid].totalCost += cost;
            statsByVendor[vid].totalPaid += paidAmount;
            statsByVendor[vid].totalCount += 1;
            // "Paid" or "Confirmed" = successfully delivered service
            if (status === 'paid' || status === 'confirmed' || status === 'partially paid') {
                statsByVendor[vid].totalCompleted += 1;
            }

            // Track unique booking IDs for cross-page linkage
            if (sb.booking_id) bookingIdsByVendor[vid].add(sb.booking_id);

            // Build ledger entries
            if (cost > 0) {
                ledgerByVendor[vid].push({
                    id: `${sb.id}-cost`,
                    date: sb.booking_date || sb.created_at,
                    description: `${serviceLabel} for ${customerLabel}`,
                    amount: cost,
                    type: 'Credit',
                    reference: sb.booking_id,
                    bookingTitle: sb.booking_title
                });
            }
            if (paidAmount > 0) {
                ledgerByVendor[vid].push({
                    id: `${sb.id}-paid`,
                    date: sb.created_at,
                    description: `Payment for ${serviceLabel} (${customerLabel})`,
                    amount: paidAmount,
                    type: 'Debit',
                    reference: sb.booking_id
                });
            }
        });

        // Integrate car bookings into vendor ledger & stats
        carBookings.forEach(cb => {
            const vid = cb.assigned_vendor_id;
            if (!vid) return;

            // Initialize
            if (!statsByVendor[vid]) {
                statsByVendor[vid] = { totalCost: 0, totalPaid: 0, totalCompleted: 0, totalCount: 0 };
            }
            if (!ledgerByVendor[vid]) ledgerByVendor[vid] = [];
            if (!bookingIdsByVendor[vid]) bookingIdsByVendor[vid] = new Set();

            const cost = Number(cb.vendor_cost) || 0;
            const customerLabel = cb.customer_name || 'Customer';
            const status = (cb.status || '').toLowerCase();

            // Skip cancelled bookings
            if (status === 'cancelled') return;

            statsByVendor[vid].totalCost += cost;
            statsByVendor[vid].totalCount += 1;
            if (status === 'completed' || status === 'confirmed' || status === 'running') {
                statsByVendor[vid].totalCompleted += 1;
            }

            // Track unique booking IDs for cross-page linkage
            bookingIdsByVendor[vid].add(cb.id);

            // Build ledger entry
            if (cost > 0) {
                ledgerByVendor[vid].push({
                    id: `${cb.id}-cost`,
                    date: cb.pickup_date || cb.created_at,
                    description: `Car Rental (${cb.pickup_location} → ${cb.drop_location}) for ${customerLabel}`,
                    amount: cost,
                    type: 'Credit',
                    reference: cb.id,
                    bookingTitle: `Car Rental: ${cb.pickup_location} to ${cb.drop_location}`
                });
            }
        });

        // Today + 30 days for expiry check
        const now = new Date();
        const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

        const result = vendors.map(v => {
            const stats = statsByVendor[v.id] || { totalCost: 0, totalPaid: 0, totalCompleted: 0, totalCount: 0 };
            
            // ── Manual payout transactions (stored as JSON blob) ──
            let manualTransactions = [];
            try {
                if (v.transactions && typeof v.transactions === 'string') {
                    manualTransactions = JSON.parse(v.transactions);
                } else if (Array.isArray(v.transactions)) {
                    manualTransactions = v.transactions;
                }
            } catch(e) {}
            if (!Array.isArray(manualTransactions)) manualTransactions = [];

            // Strip out auto-generated supplier_bookings ledger entries (avoid double-counting)
            const pureManualTransactions = manualTransactions.filter(tx =>
                !tx.id || (!tx.id.includes('-cost') && !tx.id.includes('-paid'))
            );

            let manualPaid = 0;
            pureManualTransactions.forEach(tx => {
                const amount = Number(tx.amount) || 0;
                if (tx.type === 'Debit') manualPaid += amount;
                else if (tx.type === 'Credit') manualPaid -= amount;
            });
            
            // ── Timeliness Score: % of supplier bookings completed/paid ──
            const timeliness_score = stats.totalCount > 0
                ? Math.round((stats.totalCompleted / stats.totalCount) * 100)
                : null; // null = no data yet

            // ── Value & Markup Calculations ──
            // Compute average markup ratio of the vendor from active catalog services
            let avgMarkupRatio = 0.15; // default 15% fallback
            let value_score = null;
            try {
                let services = v.services;
                if (typeof services === 'string') services = JSON.parse(services);
                if (Array.isArray(services) && services.length > 0) {
                    const activeServices = services.filter(s => s.status !== 'Inactive' && s.baseCost > 0);
                    if (activeServices.length > 0) {
                        avgMarkupRatio = activeServices.reduce((sum, s) => {
                            const markup = s.markupType === 'Percentage'
                                ? s.markupValue / 100      // e.g. 15% markup → 0.15
                                : s.markupValue / s.baseCost; // fixed markup as ratio
                            return sum + markup;
                        }, 0) / activeServices.length;
                        // Normalize: 0% markup = 0, 30%+ markup = 100
                        value_score = Math.min(100, Math.round((avgMarkupRatio / 0.30) * 100));
                    }
                }
            } catch(e) { /* keep default */ }

            // ── Total Sales (Charged to customer) & Commission (Markup earned) ──
            // Since supplier bookings only store our cost (what we pay), we estimate:
            // - total_sales = cost * (1 + markup)
            // - total_commission = cost * markup
            const total_sales = stats.totalCost * (1 + avgMarkupRatio);
            const total_commission = stats.totalCost * avgMarkupRatio;

            // ── Expiring Soon: contract_expiry_date within next 30 days ──
            let expiring_soon = false;
            if (v.contract_expiry_date) {
                const expiryDate = new Date(v.contract_expiry_date);
                expiring_soon = !isNaN(expiryDate.getTime()) && expiryDate <= in30Days && expiryDate >= now;
            }

            // ── Combined ledger (manual + auto from supplier_bookings) ──
            const combinedLedger = [
                ...pureManualTransactions,
                ...(ledgerByVendor[v.id] || [])
            ].sort((a, b) => new Date(b.date) - new Date(a.date));

            // ── Persist computed balance_due back to DB (async, non-blocking) ──
            const computedBalance = Math.max(0, stats.totalCost - (stats.totalPaid + manualPaid));
            pool.query('UPDATE vendors SET balance_due = ? WHERE id = ?', [computedBalance, v.id])
                .catch(() => {}); // non-blocking, safe to ignore failures

            return {
                ...v,
                total_sales: total_sales,
                total_commission: total_commission,
                balance_due: computedBalance,
                timeliness_score,
                value_score,
                expiring_soon,
                linked_booking_ids: Array.from(bookingIdsByVendor[v.id] || []),
                ledger_entries: combinedLedger
            };
        });

        res.json({ data: result });
    } catch (error) {
        console.error('vendors-with-stats error:', error);
        res.status(500).json({ error: 'Failed to fetch vendors with stats: ' + error.message });
    }
});

// Accounts with transactions

app.get('/api/accounts-with-transactions', authMiddleware, async (req, res) => {
    try {
        const [accounts] = await pool.query('SELECT * FROM accounts ORDER BY created_at DESC');
        const [transactions] = await pool.query('SELECT * FROM account_transactions ORDER BY created_at DESC');

        const txByAccount = {};
        transactions.forEach(tx => {
            if (!txByAccount[tx.account_id]) txByAccount[tx.account_id] = [];
            txByAccount[tx.account_id].push(tx);
        });

        const result = accounts.map(acc => ({
            ...acc,
            account_transactions: txByAccount[acc.id] || []
        }));

        res.json({ data: result });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Failed to fetch accounts' });
    }
});

// Finance: Booking transactions + Expenses + Vendor Payouts + Partner Payouts
app.get('/api/finance/booking-transactions', authMiddleware, async (req, res) => {
    try {
        // Query 1: Client payments (booking transactions)
        const [txRows] = await pool.query(`
            SELECT 
                t.id, t.date, t.amount, t.type, t.method, t.reference, t.notes, t.status, t.receipt_url, t.recorded_by,
                t.booking_id as bookingId, t.created_at,
                b.customer_name as customer, b.customer_email as email, b.customer_phone as phone, b.package_id as packageId, b.title as bookingName,
                'booking_payment' as source,
                COALESCE(
                    (SELECT name FROM staff_members WHERE id = t.recorded_by LIMIT 1),
                    (SELECT name FROM staff_members WHERE name = t.recorded_by LIMIT 1),
                    t.recorded_by,
                    'System'
                ) as recordedByName
            FROM booking_transactions t
            LEFT JOIN bookings b ON t.booking_id = b.id
        `);

        // Query 2: Operational expenses
        const [expRows] = await pool.query(`
            SELECT 
                id, date, amount, 'Expense' as type, paymentMethod as method, notes as reference, notes, status, receiptUrl as receipt_url,
                NULL as bookingId, created_at,
                title as customer, NULL as email, NULL as phone, category as packageId,
                'expense' as source
            FROM expenses
            WHERE status IN ('Pending', 'Verified', 'Rejected')
        `);

        // Query 3: Vendor Payouts
        const [vendors] = await pool.query(`
            SELECT id, name, contact_email, contact_phone, category, transactions 
            FROM vendors
        `);
        const vendorRows = [];
        vendors.forEach(v => {
            let txs = [];
            try {
                txs = typeof v.transactions === 'string' ? JSON.parse(v.transactions) : v.transactions;
            } catch(e) {}
            if (Array.isArray(txs)) {
                txs.forEach(tx => {
                    // Extract payouts that are pending/verified/rejected
                    if (tx.type === 'Debit' && tx.id && (tx.id.startsWith('VT-') || tx.id.startsWith('VP-'))) {
                        const txStatus = tx.status || 'Verified'; // fallback for legacy
                        if (['Pending', 'Verified', 'Rejected'].includes(txStatus)) {
                            vendorRows.push({
                                id: tx.id,
                                date: tx.date ? tx.date.split('T')[0] : new Date().toISOString().split('T')[0],
                                amount: Number(tx.amount) || 0,
                                type: 'Payout',
                                method: tx.method || 'UPI',
                                reference: tx.reference || '',
                                notes: tx.notes || tx.description || 'Vendor Payout',
                                status: txStatus,
                                receipt_url: tx.receiptUrl || tx.receipt_url || null,
                                bookingId: null,
                                created_at: tx.date || new Date().toISOString(),
                                customer: v.name,
                                email: v.contact_email || null,
                                phone: v.contact_phone || null,
                                packageId: v.category || 'General',
                                recordedByName: tx.recordedBy || 'System',
                                source: 'vendor_payout'
                            });
                        }
                    }
                });
            }
        });

        // Query 4: Partner Payouts
        const [partnerComms] = await pool.query(`
            SELECT 
                pc.id, pc.commission_amount, pc.notes, pc.paid_at, pc.updated_at, pc.created_at, pc.booking_id, pc.status,
                p.name as partner_name, p.company_name as partner_company_name, p.email as partner_email, p.phone as partner_phone
            FROM partner_commissions pc
            JOIN partners p ON pc.partner_id = p.id
            WHERE pc.status IN ('PaidPending', 'Paid', 'Rejected')
        `);
        const partnerRows = partnerComms.map(pc => ({
            id: 'PC-' + pc.id,
            date: pc.paid_at || pc.updated_at || pc.created_at,
            amount: Number(pc.commission_amount) || 0,
            type: 'Payout',
            method: 'Bank Transfer',
            reference: pc.notes || '',
            notes: `Commission Payout for Booking: ${pc.booking_id}`,
            status: pc.status === 'PaidPending' ? 'Pending' : pc.status === 'Paid' ? 'Verified' : 'Rejected',
            receipt_url: null,
            bookingId: pc.booking_id,
            created_at: pc.updated_at || pc.created_at,
            customer: pc.partner_company_name || pc.partner_name || 'B2B Partner',
            email: pc.partner_email || null,
            phone: pc.partner_phone || null,
            packageId: 'Partner Payout',
            recordedByName: 'System',
            source: 'partner_payout'
        }));

        // Combine and sort by created_at descending
        const combined = [...txRows, ...expRows, ...vendorRows, ...partnerRows].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
        res.json({ data: combined });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Failed to fetch finance transactions', details: error.message });
    }
});

// POST /api/finance/sync-booking-payment
// Called after a transaction is approved or rejected on the Payment Approvals page.
// Re-derives the booking's payment_status from its Verified transactions and persists it.
app.post('/api/finance/sync-booking-payment', authMiddleware, async (req, res) => {
    try {
        const { transactionId } = req.body;
        if (!transactionId) return res.status(400).json({ error: 'transactionId required' });

        // Find the booking_id for this transaction
        const [[tx]] = await pool.query(
            'SELECT booking_id FROM booking_transactions WHERE id = ?', [transactionId]
        );
        if (!tx || !tx.booking_id) return res.json({ status: 'skipped', reason: 'Transaction not found or not a booking tx' });

        const bookingId = tx.booking_id;

        // Get all Verified transactions for this booking
        const [verifiedTxs] = await pool.query(
            "SELECT amount, type FROM booking_transactions WHERE booking_id = ? AND status = 'Verified'",
            [bookingId]
        );

        const netPaid = verifiedTxs.reduce((sum, t) => {
            return sum + (t.type === 'Payment' ? Number(t.amount) : t.type === 'Refund' ? -Number(t.amount) : 0);
        }, 0);

        // Get the booking's total price
        const [[booking]] = await pool.query('SELECT total_price FROM bookings WHERE id = ?', [bookingId]);
        if (!booking) return res.json({ status: 'skipped', reason: 'Booking not found' });

        const totalPrice = Number(booking.total_price || 0);

        let newStatus = 'pending';
        if (totalPrice > 0 && netPaid >= totalPrice) newStatus = 'paid';
        else if (netPaid > 0) newStatus = 'deposit';
        else if (netPaid < 0) newStatus = 'refunded';

        await pool.query('UPDATE bookings SET payment_status = ? WHERE id = ?', [newStatus, bookingId]);

        console.log('[Payment Approval Sync] Booking ' + bookingId + ' payment_status → ' + newStatus + ' (netPaid=' + netPaid + ', total=' + totalPrice + ')');
        auditLog('Finance', 'bookings', 'Payment status synced to ' + newStatus + ' after transaction approval for booking ' + bookingId, req.user?.email);

        res.json({ status: 'ok', bookingId, newPaymentStatus: newStatus, netPaid, totalPrice });
    } catch (error) {
        console.error('[Payment Sync] Error:', error.message);
        res.status(500).json({ error: 'Failed to sync booking payment status', details: error.message });
    }
});

// POST /api/finance/update-transaction-status
// Handles unified verification status updates for bookings, expenses, vendors, and partners.
app.post('/api/finance/update-transaction-status', authMiddleware, async (req, res) => {
    try {
        const { id, status } = req.body;
        if (!id || !status) {
            return res.status(400).json({ error: 'id and status are required' });
        }
        if (!['Pending', 'Verified', 'Rejected'].includes(status)) {
            return res.status(400).json({ error: 'invalid status' });
        }

        const userEmail = req.user?.email || 'System';

        // 1. Expense Payout Approval
        if (String(id).startsWith('EXP-')) {
            await pool.query('UPDATE expenses SET status = ? WHERE id = ?', [status, id]);
            
            // Side-effect: If verified, record in secure ledger (Main Office Account)
            if (status === 'Verified') {
                const [[expense]] = await pool.query('SELECT title, amount, paymentMethod FROM expenses WHERE id = ?', [id]);
                if (expense) {
                    const targetAccountName = 'Main Office';
                    const [[account]] = await pool.query('SELECT id, current_balance FROM accounts WHERE name = ?', [targetAccountName]);
                    const targetAccount = account || (await pool.query('SELECT id, current_balance FROM accounts LIMIT 1'))[0][0];
                    if (targetAccount) {
                        const accTxId = `TX-${Date.now()}-${id}`;
                        const amount = Number(expense.amount) || 0;
                        const newBalance = targetAccount.current_balance - amount;

                        // Insert account transaction (omit auto-increment id, place accTxId into reference)
                        await pool.query(`
                            INSERT INTO account_transactions (account_id, date, type, amount, description, reference, status)
                            VALUES (?, CURDATE(), 'Debit', ?, ?, ?, 'Confirmed')
                        `, [targetAccount.id, amount, `Expense Approved: ${expense.title}`, accTxId]);

                        // Update account balance
                        await pool.query('UPDATE accounts SET current_balance = ? WHERE id = ?', [newBalance, targetAccount.id]);
                    }
                }
            }
            
            await auditLog('ExpenseApproval', 'Finance', `Expense ${id} status updated to ${status}.`, userEmail);
            return res.json({ status: 'ok', id, newStatus: status });
        }

        // 2. Vendor Payout Approval
        if (String(id).startsWith('VT-') || String(id).startsWith('VP-')) {
            // Find vendor
            const [vendors] = await pool.query('SELECT id, name, transactions, balance_due FROM vendors');
            let targetVendor = null;
            let updatedTransactions = [];
            let payoutAmount = 0;

            for (const vendor of vendors) {
                let txs = [];
                try {
                    txs = typeof vendor.transactions === 'string' ? JSON.parse(vendor.transactions) : vendor.transactions;
                } catch(e) {}
                if (!Array.isArray(txs)) txs = [];

                const idx = txs.findIndex(t => t.id === id);
                if (idx !== -1) {
                    targetVendor = vendor;
                    payoutAmount = Number(txs[idx].amount) || 0;
                    txs[idx].status = status;
                    updatedTransactions = txs;
                    break;
                }
            }

            if (!targetVendor) {
                return res.status(404).json({ error: 'Vendor transaction not found' });
            }

            // Update vendor row
            const newBalanceDue = status === 'Verified' 
                ? Math.max(0, Number(targetVendor.balance_due) - payoutAmount) 
                : Number(targetVendor.balance_due);

            await pool.query(
                'UPDATE vendors SET transactions = ?, balance_due = ? WHERE id = ?',
                [JSON.stringify(updatedTransactions), newBalanceDue, targetVendor.id]
            );

            // Side-effect: If verified, record in secure ledger (Main Office Account)
            if (status === 'Verified') {
                const targetAccountName = 'Main Office';
                const [[account]] = await pool.query('SELECT id, current_balance FROM accounts WHERE name = ?', [targetAccountName]);
                const targetAccount = account || (await pool.query('SELECT id, current_balance FROM accounts LIMIT 1'))[0][0];
                if (targetAccount) {
                    const accTxId = `TX-${Date.now()}-${id}`;
                    const newBalance = targetAccount.current_balance - payoutAmount;

                    // Insert account transaction (omit auto-increment id, place accTxId into reference)
                    await pool.query(`
                        INSERT INTO account_transactions (account_id, date, type, amount, description, reference, status)
                        VALUES (?, CURDATE(), 'Debit', ?, ?, ?, 'Confirmed')
                    `, [targetAccount.id, payoutAmount, `Vendor Payout Approved: ${targetVendor.name}`, accTxId]);

                    // Update account balance
                    await pool.query('UPDATE accounts SET current_balance = ? WHERE id = ?', [newBalance, targetAccount.id]);
                }
            }

            await auditLog('VendorPayoutApproval', 'Vendors', `Vendor payout ${id} status updated to ${status} for ${targetVendor.name}.`, userEmail);
            return res.json({ status: 'ok', id, newStatus: status, balanceDue: newBalanceDue });
        }

        // 3. Partner Payout Approval
        if (String(id).startsWith('PC-')) {
            const commId = id.substring(3); // remove 'PC-'
            const [[commission]] = await pool.query('SELECT * FROM partner_commissions WHERE id = ?', [commId]);
            if (!commission) {
                return res.status(404).json({ error: 'Commission not found' });
            }

            const partnerId = commission.partner_id;
            const payoutAmount = Number(commission.commission_amount) || 0;

            if (status === 'Verified') {
                // Update commission to Paid
                await pool.query(
                    "UPDATE partner_commissions SET status = 'Paid', paid_at = NOW() WHERE id = ?",
                    [commId]
                );

                // Send simulated email
                const [p] = await pool.query("SELECT email, name FROM partners WHERE id = ?", [partnerId]);
                if (p.length) {
                    console.log(`[Email Service Mock] Sending payout confirmation email to partner: ${p[0].email} for ₹${payoutAmount}`);
                }

                // Side-effect: If verified, record in secure ledger (Main Office Account)
                const targetAccountName = 'Main Office';
                const [[account]] = await pool.query('SELECT id, current_balance FROM accounts WHERE name = ?', [targetAccountName]);
                const targetAccount = account || (await pool.query('SELECT id, current_balance FROM accounts LIMIT 1'))[0][0];
                if (targetAccount) {
                    const accTxId = `TX-${Date.now()}-${id}`;
                    const newBalance = targetAccount.current_balance - payoutAmount;

                    // Insert account transaction (omit auto-increment id, place accTxId into reference)
                    await pool.query(`
                        INSERT INTO account_transactions (account_id, date, type, amount, description, reference, status)
                        VALUES (?, CURDATE(), 'Debit', ?, ?, ?, 'Confirmed')
                    `, [targetAccount.id, payoutAmount, `Partner Commission Payout: ${p[0]?.name || partnerId}`, accTxId]);

                    // Update account balance
                    await pool.query('UPDATE accounts SET current_balance = ? WHERE id = ?', [newBalance, targetAccount.id]);
                }
            } else if (status === 'Rejected') {
                // Return to Approved state so it can be paid again
                await pool.query(
                    "UPDATE partner_commissions SET status = 'Approved' WHERE id = ?",
                    [commId]
                );
            }

            await auditLog('PartnerPayoutApproval', 'Partners', `Partner payout ${id} status updated to ${status}.`, userEmail);
            return res.json({ status: 'ok', id, newStatus: status });
        }

        // 4. Booking Payment Approval (Standard)
        const [[existingTx]] = await pool.query('SELECT booking_id, amount, type, status FROM booking_transactions WHERE id = ?', [id]);
        const wasAlreadyVerified = existingTx?.status === 'Verified';
        await pool.query('UPDATE booking_transactions SET status = ? WHERE id = ?', [status, id]);
        
        // Re-sync booking payment status
        const tx = existingTx;
        if (tx && tx.booking_id) {
            const bookingId = tx.booking_id;
            const [verifiedTxs] = await pool.query(
                "SELECT amount, type FROM booking_transactions WHERE booking_id = ? AND status = 'Verified'",
                [bookingId]
            );
            const netPaid = verifiedTxs.reduce((sum, t) => {
                return sum + (t.type === 'Payment' ? Number(t.amount) : t.type === 'Refund' ? -Number(t.amount) : 0);
            }, 0);

            const [[booking]] = await pool.query('SELECT total_price FROM bookings WHERE id = ?', [bookingId]);
            if (booking) {
                const totalPrice = Number(booking.total_price || 0);
                let newPaymentStatus = 'pending';
                if (totalPrice > 0 && netPaid >= totalPrice) newPaymentStatus = 'paid';
                else if (netPaid > 0) newPaymentStatus = 'deposit';
                else if (netPaid < 0) newPaymentStatus = 'refunded';

                await pool.query('UPDATE bookings SET payment_status = ? WHERE id = ?', [newPaymentStatus, bookingId]);
                await syncInvoiceFromBookingTransactions(bookingId);
                await auditLog('Finance', 'bookings', `Payment status synced to ${newPaymentStatus} after transaction approval for booking ${bookingId}`, userEmail);
            }

            if (status === 'Verified' && !wasAlreadyVerified && tx.type === 'Payment') {
                await awardLoyaltyAndReferralPointsForBooking(bookingId, tx.amount);
            }
        }

        await auditLog('PaymentApproval', 'Finance', `Booking transaction ${id} status updated to ${status}.`, userEmail);
        return res.json({ status: 'ok', id, newStatus: status });

    } catch (error) {
        console.error('[Update Transaction Status] Error:', error);
        res.status(500).json({ error: 'Failed to update transaction status', details: error.message });
    }
});


// Follow-ups with lead name
app.get('/api/follow-ups-with-lead', authMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT f.*, l.name as lead_name 
            FROM follow_ups f 
            LEFT JOIN leads l ON f.lead_id = l.id 
            ORDER BY f.scheduled_at ASC
        `);
        res.json({ data: rows });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Failed to fetch follow-ups' });
    }
});

// ─── GET /api/staff/me ─── (Self-profile: no permission check needed)
// Any authenticated staff member can always retrieve their own full profile.
// This is used by the frontend to populate the staff list with at least the current user.
app.get('/api/staff/me', authMiddleware, async (req, res) => {
    try {
        const email = req.user?.email;
        const staffId = req.user?.staffId;
        if (!email && !staffId) return res.status(400).json({ error: 'No user identity in token' });

        let rows = [];

        // 1. Primary lookup: By staffId from authenticated token
        if (staffId) {
            [rows] = await pool.query(`
                SELECT
                    s.*,
                    a.status AS attendance_status,
                    a.check_in_time,
                    a.check_out_time,
                    a.location AS current_location
                FROM \`staff_members\` s
                LEFT JOIN \`attendance_logs\` a
                    ON s.id = a.staff_id AND a.date = CURRENT_DATE()
                WHERE s.id = ?
            `, [staffId]);
        }

        // 2. Secondary lookup: By exact normalized email
        if (rows.length === 0 && email) {
            const normEmail = String(email).trim().toLowerCase();
            [rows] = await pool.query(`
                SELECT
                    s.*,
                    a.status AS attendance_status,
                    a.check_in_time,
                    a.check_out_time,
                    a.location AS current_location
                FROM \`staff_members\` s
                LEFT JOIN \`attendance_logs\` a
                    ON s.id = a.staff_id AND a.date = CURRENT_DATE()
                WHERE LOWER(TRIM(s.email)) = ?
            `, [normEmail]);
        }

        // 3. Tertiary lookup: By alternate_emails column
        if (rows.length === 0 && email) {
            const normEmail = String(email).trim().toLowerCase();
            try {
                [rows] = await pool.query(`
                    SELECT
                        s.*,
                        a.status AS attendance_status,
                        a.check_in_time,
                        a.check_out_time,
                        a.location AS current_location
                    FROM \`staff_members\` s
                    LEFT JOIN \`attendance_logs\` a
                        ON s.id = a.staff_id AND a.date = CURRENT_DATE()
                    WHERE LOWER(COALESCE(s.alternate_emails, '')) LIKE ?
                       OR (JSON_VALID(s.alternate_emails) AND JSON_CONTAINS(s.alternate_emails, ?))
                `, [`%${normEmail}%`, JSON.stringify(normEmail)]);
            } catch (_) {}
        }

        // 4. Quaternary lookup: Fuzzy prefix & name matching
        if (rows.length === 0 && email) {
            const prefix = email.split('@')[0];
            if (prefix && prefix.length >= 3) {
                [rows] = await pool.query(`
                    SELECT
                        s.*,
                        a.status AS attendance_status,
                        a.check_in_time,
                        a.check_out_time,
                        a.location AS current_location
                    FROM \`staff_members\` s
                    LEFT JOIN \`attendance_logs\` a
                        ON s.id = a.staff_id AND a.date = CURRENT_DATE()
                    WHERE s.email LIKE ? OR s.name LIKE ?
                `, [`${prefix}%`, `%${prefix.replace(/[_.-]/g, ' ')}%`]);
            }
        }

        if (rows.length === 0) {
            return res.status(404).json({ error: 'Staff profile not found for this account' });
        }
        res.json({ data: rows[0] });
    } catch (error) {
        console.error('GET /api/staff/me error:', error);
        res.status(500).json({ error: 'Failed to fetch staff profile' });
    }
});

// ─── GET /api/staff/directory ─── (Lightweight authenticated directory for name/avatar resolution)
app.get('/api/staff/directory', authMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT id, name, initials, color, role, department, status, user_type
            FROM \`staff_members\`
            ORDER BY created_at DESC
        `);

        const knownIds = new Set(rows.map(r => String(r.id)));
        const archived = [];

        if (req.query.includeArchived === 'true') {
            try {
            const [deleteLogs] = await pool.query(`
                SELECT details
                FROM \`audit_logs\`
                WHERE module = 'staff_members'
                  AND action = 'Delete'
                  AND details LIKE 'Staff member ID %'
                ORDER BY timestamp DESC
                LIMIT 50
            `);

            let updateNames = [];
            if (deleteLogs.length > 0) {
                const [updRows] = await pool.query(`
                    SELECT details
                    FROM \`audit_logs\`
                    WHERE module IN ('staff_members', 'Staff')
                      AND action IN ('Update', 'Create')
                      AND (details LIKE 'Updated staff member: %' OR details LIKE 'Added new staff member: %')
                    ORDER BY timestamp DESC
                    LIMIT 100
                `);
                updateNames = updRows
                    .map(r => String(r.details || '').replace(/^(Updated staff member:|Added new staff member:)\s*/i, '').trim())
                    .filter(Boolean);
            }

            for (const log of deleteLogs) {
                const m = String(log.details || '').match(/^Staff member ID\s+(\d+)\s*\(([^)]+)\)/i);
                if (!m) continue;
                const legacyId = m[1];
                if (knownIds.has(legacyId)) continue;
                knownIds.add(legacyId);

                const email = m[2].trim().toLowerCase();
                const emailLocal = (email.split('@')[0] || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
                const matchedName = updateNames.find(candidate => {
                    const tokens = candidate.toLowerCase().split(/\s+/).filter(t => t.length >= 3);
                    return tokens.length >= 2 && tokens.every(t => emailLocal.includes(t));
                });

                const displayName = matchedName ? `${matchedName} (Archived)` : `Former Staff (${email.split('@')[0]})`;
                const initials = matchedName
                    ? matchedName.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2)
                    : emailLocal.slice(0, 2).toUpperCase() || 'FS';

                archived.push({
                    id: Number(legacyId),
                    name: displayName,
                    initials,
                    color: 'slate',
                    role: 'Former Staff',
                    department: 'Archived',
                    status: 'Inactive',
                    user_type: 'Staff'
                });
            }
            } catch (auditErr) {
                console.warn('Directory archived lookup skipped:', auditErr.message);
            }
        }

        res.json({ data: [...rows, ...archived] });
    } catch (error) {
        console.error('GET /api/staff/directory error:', error);
        res.status(500).json({ error: 'Failed to load staff directory' });
    }
});

// ─── Create Staff + Auth User (Atomic) ───
// This single endpoint handles creating both the users auth record AND the staff_members profile.
// No separate auth call needed from the frontend.
app.post('/api/staff/create', authMiddleware, async (req, res) => {
    const { 
        email, password, role, name, user_type, department, status, initials, color, 
        permissions, query_scope, whatsapp_scope, phone,
        employee_code, designation_id, grade_level, reporting_to_id, branch_id, employment_status
    } = req.body;

    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }

    try {
        const trimmedEmail = email.trim();

        // 1. Create or update auth user
        const hash = await bcrypt.hash(password, 10);
        // Map display role to auth role: Admin user_type → 'admin', all others → 'staff'
        const authRole = (user_type === 'Admin') ? 'admin' : 'staff';
        const [existingUser] = await pool.query('SELECT id FROM users WHERE email = ?', [trimmedEmail]);
        if (existingUser.length > 0) {
            await pool.query('UPDATE users SET password_hash = ?, role = ? WHERE email = ?', [hash, authRole, trimmedEmail]);
        } else {
            await pool.query('INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)', [trimmedEmail, hash, authRole]);
        }

        // 2. Create staff_members record
        const staffPayload = { 
            name, email: trimmedEmail, role, user_type, department, status, initials, color, 
            permissions, query_scope, whatsapp_scope,
            employee_code: employee_code || null,
            designation_id: designation_id || null,
            grade_level: grade_level || 'L8',
            reporting_to_id: reporting_to_id ? Number(reporting_to_id) : null,
            branch_id: branch_id || null,
            employment_status: employment_status || 'Active'
        };
        if (phone !== undefined) staffPayload.phone = phone;

        // Serialize JSON fields
        const columns = Object.keys(staffPayload).filter(k => staffPayload[k] !== undefined);
        const values = columns.map(k => {
            const v = staffPayload[k];
            return typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
        });
        const colNames = columns.map(c => `\`${c}\``).join(', ');
        const placeholders = columns.map(() => '?').join(', ');

        const [result] = await pool.query(
            `INSERT INTO \`staff_members\` (${colNames}) VALUES (${placeholders})`,
            values
        );

        const fetchedId = result.insertId;
        if (!employee_code) {
            const autoCode = `EMP-${String(fetchedId).padStart(4, '0')}`;
            await pool.query('UPDATE `staff_members` SET employee_code = ? WHERE id = ?', [autoCode, fetchedId]);
        }
        const [inserted] = await pool.query('SELECT * FROM `staff_members` WHERE id = ?', [fetchedId]);
        return res.status(201).json({ data: inserted[0] || { id: fetchedId } });
    } catch (error) {
        console.error('Staff create error:', error);
        return res.status(500).json({ error: 'Failed to create staff member', details: error.message });
    }
});

// Fix #13: Sync staff to users — unique random temp password per user
function generateTempPassword() {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    let result = '';
    for (let i = 0; i < 8; i++) result += chars.charAt(Math.floor(Math.random() * chars.length));
    return result;
}

app.post('/api/admin/sync-staff-auth', authMiddleware, async (req, res) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Admins only' });
    }
    try {
        const [staffMembers] = await pool.query('SELECT * FROM staff_members');
        const created = [];
        for (const staff of staffMembers) {
            const [users] = await pool.query('SELECT id FROM users WHERE email = ?', [staff.email]);
            if (users.length === 0) {
                const tempPass = generateTempPassword();
                const hash = await bcrypt.hash(tempPass, 10);
                await pool.query('INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)', [staff.email, hash, staff.user_type === 'Admin' ? 'admin' : 'staff']);
                created.push({ name: staff.name, email: staff.email, tempPassword: tempPass });
            }
        }
        res.json({ message: `Sync complete. Created ${created.length} missing auth account(s).`, created });
    } catch (error) {
        console.error('Sync error:', error);
        res.status(500).json({ error: 'Sync failed' });
    }
});

// Fix #3: Atomic Staff Delete — removes from staff_members AND users table
app.delete('/api/staff/:id', authMiddleware, async (req, res) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required' });
    }
    const { id } = req.params;
    try {
        const [staff] = await pool.query('SELECT email FROM staff_members WHERE id = ?', [id]);
        if (staff.length === 0) return res.status(404).json({ error: 'Staff member not found' });
        const email = staff[0].email;

        // Delete from both tables atomically
        await pool.query('DELETE FROM staff_members WHERE id = ?', [id]);
        await pool.query('DELETE FROM users WHERE email = ?', [email]);

        await auditLog('Delete', 'staff_members', `Staff member ID ${id} (${email}) deleted`, req.user.email);
        res.json({ message: 'Staff member and auth account deleted successfully' });
    } catch (error) {
        console.error('Staff delete error:', error);
        res.status(500).json({ error: 'Failed to delete staff member' });
    }
});

// Fix #1: Reset staff password endpoint
app.post('/api/staff/:id/reset-password', authMiddleware, async (req, res) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required' });
    }
    const { id } = req.params;
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    try {
        const [staff] = await pool.query('SELECT email FROM staff_members WHERE id = ?', [id]);
        if (staff.length === 0) return res.status(404).json({ error: 'Staff member not found' });
        const email = staff[0].email;
        const hash = await bcrypt.hash(newPassword, 10);
        const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
        if (existing.length > 0) {
            await pool.query('UPDATE users SET password_hash = ? WHERE email = ?', [hash, email]);
        } else {
            // Create auth record if missing
            await pool.query('INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)', [email, hash, 'staff']);
        }
        await auditLog('PasswordReset', 'staff_members', `Password reset for staff ID ${id} (${email})`, req.user.email);
        res.json({ message: 'Password updated successfully' });
    } catch (error) {
        console.error('Password reset error:', error);
        res.status(500).json({ error: 'Failed to reset password' });
    }
});

// ═══════════════════════════════════════════
// PARTNER AUTH ROUTES
// ═══════════════════════════════════════════

// Partner Registration (public)
app.post('/api/partner/auth/register', async (req, res) => {
    const { name, email, password, phone, companyName, location } = req.body || {};
    if (!name || !email || !password) return res.status(400).json({ error: 'Name, email, and password are required' });
    try {
        const trimmedEmail = email.trim().toLowerCase();
        const [existing] = await pool.query('SELECT id FROM partners WHERE email = ?', [trimmedEmail]);
        if (existing.length > 0) return res.status(409).json({ error: 'Email already registered' });

        const hash = await bcrypt.hash(password, 10);
        const partnerId = `PART-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        const joinedDate = new Date().toISOString().split('T')[0];

        await pool.query(
            `INSERT INTO partners (id, name, email, phone, company_name, location, status, commission_type, commission_value, joined_date) VALUES (?, ?, ?, ?, ?, ?, 'Pending Approval', 'Percentage', 5.00, ?)`,
            [partnerId, name, trimmedEmail, phone || '', companyName || '', location || '', joinedDate]
        );
        // Create partner user in users table. If email already exists, preserve its existing role!
        await pool.query(
            'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE password_hash = ?',
            [trimmedEmail, hash, 'partner', hash]
        );

        await auditLog('PartnerRegister', 'Partners', `New partner registered: ${name} (${trimmedEmail}). Pending admin approval.`, 'System');
        console.log(`[Email Service Mock] Sending registration confirmation email to partner: ${trimmedEmail}`);
        console.log(`[Email Service Mock] Sending new partner alert to admin: admin@shravyatours.com (Partner: ${name})`);
        res.json({ message: 'Registration successful. Your account is pending admin approval.', partnerId });
    } catch (error) {
        console.error('Partner registration error:', error);
        res.status(500).json({ error: 'Registration failed', details: error.message });
    }
});

// Partner Login (returns JWT scoped as 'partner')
app.post('/api/partner/auth/login', async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
    try {
        const trimmedEmail = email.trim().toLowerCase();
        // 1. Look up user by email only (allows admins who also have a partner profile to log in)
        const [users] = await pool.query("SELECT * FROM users WHERE email = ?", [trimmedEmail]);
        if (users.length === 0) return res.status(401).json({ error: 'Invalid credentials or account not a partner account' });

        // 2. Validate password
        const valid = await bcrypt.compare(password, users[0].password_hash);
        if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

        // 3. Ensure they have a valid partner profile
        const [partners] = await pool.query('SELECT * FROM partners WHERE email = ?', [trimmedEmail]);
        if (partners.length === 0) return res.status(401).json({ error: 'Invalid credentials or account not a partner account' });

        const partner = partners[0];
        if (partner.status === 'Blocked') return res.status(403).json({ error: 'Your partner account has been blocked. Please contact support.' });
        if (partner.status === 'Pending Approval') return res.status(403).json({ error: 'Your account is pending admin approval. You will be notified once approved.' });

        const token = jwt.sign(
            { id: partner.id, email: trimmedEmail, role: 'partner', partnerId: partner.id },
            JWT_SECRET,
            { expiresIn: '7d' }
        );
        console.log(`Partner login: ${trimmedEmail}`);
        res.json({ token, partner });
    } catch (error) {
        console.error('Partner login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});

// Partner auth middleware (scoped to 'partner' role JWT)
function partnerAuthMiddleware(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
    try {
        const decoded = jwt.verify(header.split(' ')[1], JWT_SECRET);
        if (decoded.role !== 'partner') return res.status(403).json({ error: 'Partner access required' });
        req.partner = decoded;
        next();
    } catch {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
}

// Partner profile (GET self)
app.get('/api/partner/me', partnerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM partners WHERE id = ?', [req.partner.partnerId]);
        if (rows.length === 0) return res.status(404).json({ error: 'Partner not found' });
        const p = rows[0];

        // Compute stats
        const [leadsRows] = await pool.query('SELECT COUNT(*) as cnt FROM leads WHERE partner_id = ?', [p.id]);
        const [commissionsRows] = await pool.query(
            "SELECT COALESCE(SUM(commission_amount),0) as total_earnings, COALESCE(SUM(CASE WHEN status='Approved' THEN commission_amount ELSE 0 END),0) as pending_payout, COUNT(DISTINCT booking_id) as converted_bookings FROM partner_commissions WHERE partner_id = ?",
            [p.id]
        );
        const stats = commissionsRows[0];
        const bankDetails = p.bank_details ? (typeof p.bank_details === 'string' ? JSON.parse(p.bank_details) : p.bank_details) : null;

        // Compute bank completeness
        const bd = bankDetails || {};
        const bank_complete = !!(bd.accountName && bd.accountNumber && bd.bankName && bd.ifsc);

        // Compute loyalty progress
        const converted = Number(stats.converted_bookings) || 0;
        const loyaltyTier = p.loyalty_tier || 'Bronze';
        const TIERS = { Bronze: 0, Silver: 10, Gold: 25, Platinum: 50 };
        const NEXT_TIER = { Bronze: 'Silver', Silver: 'Gold', Gold: 'Platinum', Platinum: null };
        const nextTier = NEXT_TIER[loyaltyTier];
        const nextThreshold = nextTier ? TIERS[nextTier] : null;
        const progressToNext = nextThreshold ? Math.min(100, Math.round((converted / nextThreshold) * 100)) : 100;

        res.json({
            ...p,
            bank_details: bankDetails,
            bank_complete,
            total_leads_submitted: Number(leadsRows[0].cnt) || 0,
            total_bookings_converted: converted,
            total_earnings: Number(stats.total_earnings) || 0,
            pending_payout: Number(stats.pending_payout) || 0,
            loyalty_tier: loyaltyTier,
            next_loyalty_tier: nextTier,
            loyalty_progress_pct: progressToNext,
            loyalty_next_threshold: nextThreshold,
        });
    } catch (err) {
        console.error('Partner /me error:', err);
        res.status(500).json({ error: 'Failed to fetch partner info' });
    }
});

// Partner update profile (self-service)
app.put('/api/partner/me', partnerAuthMiddleware, async (req, res) => {
    try {
        const { phone, companyName, location, bankDetails } = req.body;
        const updates = {};
        if (phone !== undefined) updates.phone = phone;
        if (companyName !== undefined) updates.company_name = companyName;
        if (location !== undefined) updates.location = location;
        if (bankDetails !== undefined) updates.bank_details = JSON.stringify(bankDetails);
        if (Object.keys(updates).length === 0) return res.json({ message: 'No changes' });
        await pool.query('UPDATE partners SET ? WHERE id = ?', [updates, req.partner.partnerId]);
        res.json({ message: 'Profile updated successfully' });
    } catch (err) {
        console.error('Partner update profile error:', err);
        res.status(500).json({ error: 'Failed to update profile' });
    }
});

// Partner change password
app.post('/api/partner/auth/change-password', partnerAuthMiddleware, async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    try {
        const [users] = await pool.query("SELECT * FROM users WHERE email = ? AND role = 'partner'", [req.partner.email]);
        if (users.length === 0) return res.status(404).json({ error: 'User not found' });
        const valid = await bcrypt.compare(currentPassword, users[0].password_hash);
        if (!valid) return res.status(401).json({ error: 'Current password is incorrect' });
        const hash = await bcrypt.hash(newPassword, 10);
        await pool.query('UPDATE users SET password_hash = ? WHERE email = ?', [hash, req.partner.email]);
        res.json({ message: 'Password changed successfully' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to change password' });
    }
});

// Partner: Accept Terms & Conditions (first-time gate)
app.post('/api/partner/auth/agree-terms', partnerAuthMiddleware, async (req, res) => {
    try {
        const { version = 'v1.0' } = req.body || {};
        await pool.query(
            'UPDATE partners SET terms_agreed_at = NOW(), terms_version = ? WHERE id = ?',
            [version, req.partner.partnerId]
        );
        await auditLog('PartnerTermsAccepted', 'Partners',
            `Travel Associate ${req.partner.email} accepted policy version ${version}.`,
            req.partner.email
        );
        res.json({ ok: true, terms_agreed_at: new Date().toISOString(), terms_version: version });
    } catch (err) {
        console.error('Partner agree-terms error:', err);
        res.status(500).json({ error: 'Failed to record agreement' });
    }
});

// ═══════════════════════════════════════════
// PARTNER LEAD ROUTES
// ═══════════════════════════════════════════


// Partner: Submit a new lead
// Partner: Submit a new lead
app.post('/api/partner/leads', partnerAuthMiddleware, async (req, res) => {
    try {
        const lead = req.body;
        const currentPartnerId = req.partner.partnerId;

        // Smart Lead Duplication Check (Rejection if email/phone referred by another partner within 30 days and active)
        const { email, phone } = lead;
        if ((email && email.trim() !== '') || (phone && phone.trim() !== '')) {
            const checkQuery = `
                SELECT id, partner_id, created_at, status 
                FROM leads 
                WHERE (
                    (email IS NOT NULL AND email != '' AND email = ?) 
                    OR (phone IS NOT NULL AND phone != '' AND phone = ?)
                ) 
                AND partner_id IS NOT NULL 
                AND partner_id != ?
                AND status NOT IN ('Cold', 'Rejected')
                AND created_at >= NOW() - INTERVAL 30 DAY
                LIMIT 1
            `;
            const [dups] = await pool.query(checkQuery, [
                email ? email.trim().toLowerCase() : '',
                phone ? phone.trim() : '',
                currentPartnerId
            ]);
            if (dups.length > 0) {
                return res.status(409).json({ error: 'Lead already referred. This customer is already linked to another active B2B partner.' });
            }
        }

        // ─── Returning Customer Check (Rank 1 + Rank 3 + Rank 4) ───
        const normPhone = normalisePhone(lead.phone);
        const matchedCustomer = await findMatchingCustomer(normPhone);
        const linkedCustomerId = matchedCustomer ? matchedCustomer.id : null;
        const isReturning     = matchedCustomer ? 1 : 0;
        // For partner leads: keep source as 'Partner Referral' but bump priority if returning
        const leadPriority = matchedCustomer ? 'High' : 'Medium';
        if (matchedCustomer) {
            console.log(`[ReturnCustomer] Partner lead from ${lead.name} matched customer: ${matchedCustomer.name} (${matchedCustomer.id})`);
        }
        // ──────────────────────────────────────────────────────────

        const leadId = `PLEAD-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        await pool.query(
            `INSERT INTO leads (id, name, email, phone, location, destination, start_date, end_date, travelers, budget, type, status, priority, potential_value, source, preferences, partner_id, package_id, customer_id, is_returning_customer, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', ?, ?, 'Partner Referral', ?, ?, ?, ?, ?, NOW())`,
            [
                leadId,
                lead.name, lead.email || '', lead.phone || '',
                lead.location || '', lead.destination || '',
                lead.startDate || null, lead.endDate || null,
                lead.travelers || '2 Adults', lead.budget || 'Flexible',
                lead.type || 'Tour',
                leadPriority,
                Number(lead.potentialValue) || 0,
                lead.preferences || '',
                currentPartnerId,
                lead.packageId || null,
                linkedCustomerId,
                isReturning
            ]
        );
        res.json({ message: 'Lead submitted successfully', leadId, isReturningCustomer: !!matchedCustomer });
    } catch (err) {
        console.error('Partner submit lead error:', err);
        res.status(500).json({ error: 'Failed to submit lead' });
    }
});

// Partner: Get my submitted leads with status tracking
app.get('/api/partner/leads', partnerAuthMiddleware, async (req, res) => {
    try {
        const partnerId = req.partner.partnerId || req.partner.id;
        const [rows] = await pool.query(
            `SELECT l.id, l.name, l.email, l.phone, l.destination, l.start_date, l.end_date, 
             l.travelers, l.budget, l.status, l.potential_value, l.package_id, l.created_at,
             p.title as package_title,
             b.id as booking_id, b.total_price as booking_amount
             FROM leads l
             LEFT JOIN packages p ON p.id = l.package_id
             LEFT JOIN bookings b ON (b.lead_id = l.id OR (b.partner_id = ? AND b.customer_email = l.email))
             WHERE l.partner_id = ? OR l.partner_id = ?
             ORDER BY l.created_at DESC`,
            [partnerId, partnerId, req.partner.id || partnerId]
        );
        res.json({ data: rows });
    } catch (err) {
        console.error('Partner get leads error:', err);
        res.status(500).json({ error: 'Failed to fetch leads' });
    }
});

// Partner: Get logs/chat for a specific lead
app.get('/api/partner/leads/:id/logs', partnerAuthMiddleware, async (req, res) => {
    try {
        const leadId = req.params.id;
        const partnerId = req.partner.partnerId;

        // Verify lead belongs to partner
        const [leads] = await pool.query('SELECT id FROM leads WHERE id = ? AND partner_id = ?', [leadId, partnerId]);
        if (leads.length === 0) {
            return res.status(404).json({ error: 'Lead not found or unauthorized' });
        }

        const [rows] = await pool.query(
            'SELECT * FROM lead_logs WHERE lead_id = ? ORDER BY timestamp DESC',
            [leadId]
        );
        res.json({ data: rows });
    } catch (err) {
        console.error('Partner get lead logs error:', err);
        res.status(500).json({ error: 'Failed to fetch lead logs' });
    }
});

// Partner: Send a chat message/note on a lead
app.post('/api/partner/leads/:id/logs', partnerAuthMiddleware, async (req, res) => {
    try {
        const leadId = req.params.id;
        const partnerId = req.partner.partnerId;
        const { content } = req.body;
        if (!content || content.trim() === '') {
            return res.status(400).json({ error: 'Message content is required' });
        }

        // Verify lead belongs to partner
        const [leads] = await pool.query('SELECT id, name FROM leads WHERE id = ? AND partner_id = ?', [leadId, partnerId]);
        if (leads.length === 0) {
            return res.status(404).json({ error: 'Lead not found or unauthorized' });
        }

        // Get partner name or company name for the sender field
        const [partners] = await pool.query('SELECT name, company_name FROM partners WHERE id = ?', [partnerId]);
        const partnerName = partners.length > 0 ? (partners[0].company_name || partners[0].name) : 'Partner';

        await pool.query(
            `INSERT INTO lead_logs (lead_id, type, content, sender, timestamp) VALUES (?, 'Chat', ?, ?, NOW())`,
            [leadId, content.trim(), partnerName]
        );
        res.json({ message: 'Message sent successfully' });
    } catch (err) {
        console.error('Partner send lead log error:', err);
        res.status(500).json({ error: 'Failed to send message' });
    }
});

// Staff/Admin: Post a log or chat message to a lead
app.post('/api/leads/:id/logs', authMiddleware, async (req, res) => {
    try {
        const leadId = req.params.id;
        const { content, type } = req.body;
        if (!content || content.trim() === '') {
            return res.status(400).json({ error: 'Log content is required' });
        }

        // Resolve staff name
        let senderName = 'System';
        if (req.user?.staffId) {
            const [staff] = await pool.query('SELECT name FROM staff_members WHERE id = ?', [req.user.staffId]);
            if (staff.length > 0) senderName = staff[0].name;
        } else if (req.user?.role === 'admin') {
            senderName = 'Admin';
        }

        await pool.query(
            `INSERT INTO lead_logs (lead_id, type, content, sender, timestamp) VALUES (?, ?, ?, ?, NOW())`,
            [leadId, type || 'Chat', content.trim(), senderName]
        );
        res.json({ message: 'Log added successfully' });
    } catch (err) {
        console.error('Admin add lead log error:', err);
        res.status(500).json({ error: 'Failed to add log' });
    }
});

// Partner: Get analytics and performance metrics
app.get('/api/partner/analytics', partnerAuthMiddleware, async (req, res) => {
    try {
        const partnerId = req.partner.partnerId;

        // 1. Monthly Earnings (last 6 months)
        const earningsQuery = `
            SELECT 
                DATE_FORMAT(created_at, '%b %Y') as month,
                COALESCE(SUM(commission_amount), 0) as amount
            FROM partner_commissions
            WHERE partner_id = ? AND status != 'Rejected'
            GROUP BY DATE_FORMAT(created_at, '%Y-%m'), DATE_FORMAT(created_at, '%b %Y')
            ORDER BY MIN(created_at) ASC
            LIMIT 6
        `;
        const [earnings] = await pool.query(earningsQuery, [partnerId]);

        // 2. Lead Conversion (count by status)
        const funnelQuery = `
            SELECT status, COUNT(*) as count
            FROM leads
            WHERE partner_id = ?
            GROUP BY status
        `;
        const [funnel] = await pool.query(funnelQuery, [partnerId]);

        // 3. Top Destinations Booked
        const destinationsQuery = `
            SELECT destination, COUNT(*) as count, COALESCE(SUM(potential_value), 0) as value
            FROM leads
            WHERE partner_id = ?
            GROUP BY destination
            ORDER BY count DESC
            LIMIT 5
        `;
        const [destinations] = await pool.query(destinationsQuery, [partnerId]);

        res.json({
            earnings: earnings || [],
            funnel: funnel || [],
            destinations: destinations || []
        });
    } catch (err) {
        console.error('Partner analytics error:', err);
        res.status(500).json({ error: 'Failed to fetch analytics data' });
    }
});

// ═══════════════════════════════════════════
// PARTNER COMMISSION ROUTES
// ═══════════════════════════════════════════

// Partner: Get my commissions / earnings
app.get('/api/partner/commissions', partnerAuthMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            `SELECT pc.*, b.customer_name as customer_name, b.title as booking_title
             FROM partner_commissions pc
             LEFT JOIN bookings b ON b.id = pc.booking_id
             WHERE pc.partner_id = ?
             ORDER BY pc.created_at DESC`,
            [req.partner.partnerId]
        );
        res.json({ data: rows });
    } catch (err) {
        console.error('Partner get commissions error:', err);
        res.status(500).json({ error: 'Failed to fetch commissions' });
    }
});

// Partner: Get milestones / loyalty info
app.get('/api/partner/milestones', partnerAuthMiddleware, async (req, res) => {
    try {
        const partnerId = req.partner.partnerId;
        const [rows] = await pool.query('SELECT loyalty_tier, loyalty_override, milestone_notes, total_bookings_converted FROM partners WHERE id = ?', [partnerId]).catch(() => [[]]);
        const [partnerRow] = await pool.query(
            `SELECT COUNT(DISTINCT booking_id) as converted FROM partner_commissions WHERE partner_id = ?`, [partnerId]
        );
        const converted = Number(partnerRow[0]?.converted) || 0;
        const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum'];
        const THRESHOLDS = { Bronze: 0, Silver: 10, Gold: 25, Platinum: 50 };
        const BONUSES = { Bronze: 0, Silver: 0.5, Gold: 1, Platinum: 2 };
        const tier = rows[0]?.loyalty_tier || 'Bronze';
        const history = TIERS.filter(t => THRESHOLDS[t] <= converted).map(t => ({
            tier: t, threshold: THRESHOLDS[t], bonus: BONUSES[t],
            achieved: converted >= THRESHOLDS[t]
        }));
        res.json({ tier, converted, history, thresholds: THRESHOLDS, bonuses: BONUSES });
    } catch (err) {
        console.error('Partner milestones error:', err);
        res.status(500).json({ error: 'Failed to fetch milestones' });
    }
});

// Partner: Get membership plans (with 5% earning info)
app.get('/api/partner/membership-plans', partnerAuthMiddleware, async (req, res) => {
    try {
        const [plans] = await pool.query(
            `SELECT id, name, tier, price, billing_cycle, features, discount_pct, description FROM membership_plans WHERE is_active = 1 ORDER BY price ASC`
        );
        const enriched = plans.map(p => ({
            ...p,
            features: typeof p.features === 'string' ? JSON.parse(p.features || '[]') : (p.features || []),
            partner_earning: Math.round(Number(p.price) * 0.05 * 100) / 100,
        }));
        res.json({ data: enriched });
    } catch (err) {
        console.error('Partner membership-plans error:', err);
        res.status(500).json({ error: 'Failed to fetch membership plans' });
    }
});

// Partner KYC: Upload documents (multipart)
const kycUpload = multer({
    storage: multer.diskStorage({
        destination: (_req, _file, cb) => {
            const dir = path.join(__dirname, 'public', 'uploads', 'kyc');
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            cb(null, dir);
        },
        filename: (_req, file, cb) => {
            const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
            cb(null, `kyc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
        }
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const allowed = ['image/jpeg','image/png','image/webp','application/pdf'];
        cb(null, allowed.includes(file.mimetype));
    }
});

app.post('/api/partner/kyc/upload',
    partnerAuthMiddleware,
    kycUpload.fields([
        { name: 'pan_front', maxCount: 1 },
        { name: 'pan_back', maxCount: 1 },
        { name: 'aadhaar_front', maxCount: 1 },
        { name: 'aadhaar_back', maxCount: 1 },
        { name: 'passport', maxCount: 1 },
        { name: 'driving_licence', maxCount: 1 },
    ]),
    async (req, res) => {
        try {
            const partnerId = req.partner.partnerId;
            const { panNumber, aadhaarNumber } = req.body || {};
            const files = req.files || {};

            // ── Validation ──
            if (!panNumber || !aadhaarNumber) return res.status(400).json({ error: 'PAN number and Aadhaar number are required' });
            if (!files.pan_front || !files.pan_back) return res.status(400).json({ error: 'PAN card front and back photos are required' });
            if (!files.aadhaar_front || !files.aadhaar_back) return res.status(400).json({ error: 'Aadhaar card front and back photos are required' });

            // F2 (I2): Verify bank details are complete before accepting KYC documents
            const [partnerRow] = await pool.query('SELECT bank_details, name, email FROM partners WHERE id = ?', [partnerId]);
            if (!partnerRow.length) return res.status(404).json({ error: 'Partner not found' });
            const bd = partnerRow[0].bank_details ? (typeof partnerRow[0].bank_details === 'string' ? JSON.parse(partnerRow[0].bank_details) : partnerRow[0].bank_details) : {};
            const bankComplete = !!(bd.accountName && bd.accountNumber && bd.bankName && bd.ifsc);
            if (!bankComplete) return res.status(400).json({ error: 'Please complete your bank details before submitting KYC documents.' });

            // F6 (PAN format validation on server side)
            const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
            if (!panRegex.test(panNumber.toUpperCase())) return res.status(400).json({ error: 'Invalid PAN format. Expected format: ABCDE1234F' });

            // S3: PAN deduplication — ensure PAN is not already verified on another account
            const [panCheck] = await pool.query(
                "SELECT id FROM partners WHERE kyc_pan_number = ? AND kyc_status = 'Verified' AND id != ?",
                [panNumber.toUpperCase(), partnerId]
            );
            if (panCheck.length > 0) return res.status(409).json({ error: 'This PAN number is already registered and verified with another partner account. Please contact support.' });

            // F6: Mask Aadhaar — store only last 4 digits (privacy compliance)
            const maskedAadhaar = `XXXX-XXXX-${String(aadhaarNumber).replace(/\D/g, '').slice(-4)}`;

            const BASE_URL = process.env.BASE_URL || '';
            const toUrl = (f) => f ? `${BASE_URL}/uploads/kyc/${f[0].filename}` : null;

            // Save each uploaded file to the database table uploaded_files
            for (const key of Object.keys(files)) {
                if (files[key] && files[key][0]) {
                    await saveUploadedFileToDb(files[key][0]);
                }
            }

            // I4: Increment resubmission count if this is a re-submission (status was Rejected or Pending with existing docs)
            const [currentKyc] = await pool.query('SELECT kyc_status, kyc_pan_number, kyc_resubmission_count FROM partners WHERE id = ?', [partnerId]);
            const isResubmission = currentKyc[0]?.kyc_pan_number && ['Rejected', 'Pending'].includes(currentKyc[0]?.kyc_status);

            await pool.query(`
                UPDATE partners SET
                    kyc_pan_number = ?, kyc_pan_front_url = ?, kyc_pan_back_url = ?,
                    kyc_aadhaar_number = ?, kyc_aadhaar_front_url = ?, kyc_aadhaar_back_url = ?,
                    kyc_passport_url = ?, kyc_dl_url = ?,
                    kyc_status = 'Submitted', kyc_submitted_at = NOW(),
                    kyc_resubmission_count = kyc_resubmission_count + ?
                WHERE id = ?`,
                [
                    panNumber.toUpperCase(), toUrl(files.pan_front), toUrl(files.pan_back),
                    maskedAadhaar, toUrl(files.aadhaar_front), toUrl(files.aadhaar_back),
                    toUrl(files.passport), toUrl(files.driving_licence),
                    isResubmission ? 1 : 0,
                    partnerId
                ]
            );

            await auditLog(
                isResubmission ? 'PartnerKYCResubmit' : 'PartnerKYCSubmit',
                'Partners',
                `Partner ${partnerId} ${isResubmission ? 'resubmitted' : 'submitted'} KYC documents.`,
                req.partner.email
            );

            // S5: Notify admin team about new KYC submission
            sendPartnerKYCSubmittedAdminEmail({
                partnerName: partnerRow[0].name,
                partnerEmail: partnerRow[0].email,
                isResubmission
            }).catch(e => console.error('[Email] Admin KYC notification failed:', e.message));

            res.json({ message: 'KYC submitted successfully. Awaiting admin verification.' });
        } catch (err) {
            console.error('KYC upload error:', err);
            res.status(500).json({ error: 'KYC upload failed', details: err.message });
        }
    }
);

// F1: Partner KYC Reset — allow rejected partners to resubmit by resetting status to Pending
app.post('/api/partner/kyc/reset', partnerAuthMiddleware, async (req, res) => {
    try {
        const partnerId = req.partner.partnerId;
        const [rows] = await pool.query('SELECT kyc_status FROM partners WHERE id = ?', [partnerId]);
        if (!rows.length) return res.status(404).json({ error: 'Partner not found' });
        if (rows[0].kyc_status !== 'Rejected') {
            return res.status(400).json({ error: 'KYC can only be reset when status is Rejected' });
        }
        await pool.query(
            "UPDATE partners SET kyc_status = 'Pending', kyc_rejection_reason = NULL WHERE id = ?",
            [partnerId]
        );
        await auditLog('PartnerKYCReset', 'Partners', `Partner ${partnerId} reset KYC for resubmission.`, req.partner.email);
        res.json({ message: 'KYC reset. You can now resubmit your documents.' });
    } catch (err) {
        console.error('KYC reset error:', err);
        res.status(500).json({ error: 'Failed to reset KYC status' });
    }
});

// ═══════════════════════════════════════════
// FORGOT PASSWORD / OTP ROUTES
// ═══════════════════════════════════════════

function generateOTP() {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

// Admin/Staff forgot password
app.post('/api/auth/forgot-password', async (req, res) => {
    const { email } = req.body || {};
    if (!email) return res.status(400).json({ error: 'Email is required' });
    try {
        const trimmedEmail = email.trim().toLowerCase();
        const [users] = await pool.query('SELECT email, role FROM users WHERE email = ?', [trimmedEmail]);
        const [staff] = await pool.query('SELECT name, email FROM staff_members WHERE email = ?', [trimmedEmail]);
        // Always return success to prevent email enumeration
        if (users.length === 0 && staff.length === 0) return res.json({ message: 'If that email is registered, an OTP has been sent.' });
        const otp = generateOTP();
        const otpHash = await bcrypt.hash(otp, 10);
        const id = crypto.randomBytes(16).toString('hex');
        await pool.query('DELETE FROM otp_tokens WHERE email = ? AND portal = ?', [trimmedEmail, 'admin']);
        await pool.query(
            `INSERT INTO otp_tokens (id, email, portal, otp_hash, expires_at) VALUES (?, ?, 'admin', ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
            [id, trimmedEmail, otpHash]
        );
        const displayName = staff.length > 0 ? staff[0].name : (users[0]?.email || 'Admin');
        await sendOTPEmail({ to: trimmedEmail, name: displayName, otp, portal: 'Admin', expiresInMinutes: 10 });
        res.json({ message: 'If that email is registered, an OTP has been sent.' });
    } catch (err) {
        console.error('Admin forgot password error:', err);
        res.status(500).json({ error: 'Failed to send OTP' });
    }
});

// Partner forgot password
app.post('/api/partner/auth/forgot-password', async (req, res) => {
    const { email } = req.body || {};
    if (!email) return res.status(400).json({ error: 'Email is required' });
    try {
        const trimmedEmail = email.trim().toLowerCase();
        const [partners] = await pool.query('SELECT name FROM partners WHERE email = ?', [trimmedEmail]);
        if (partners.length === 0) return res.json({ message: 'If that email is registered, an OTP has been sent.' });
        const otp = generateOTP();
        const otpHash = await bcrypt.hash(otp, 10);
        const id = crypto.randomBytes(16).toString('hex');
        await pool.query('DELETE FROM otp_tokens WHERE email = ? AND portal = ?', [trimmedEmail, 'partner']);
        await pool.query(
            `INSERT INTO otp_tokens (id, email, portal, otp_hash, expires_at) VALUES (?, ?, 'partner', ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
            [id, trimmedEmail, otpHash]
        );
        await sendOTPEmail({ to: trimmedEmail, name: partners[0].name, otp, portal: 'Partner', expiresInMinutes: 10 });
        res.json({ message: 'If that email is registered, an OTP has been sent.' });
    } catch (err) {
        console.error('Partner forgot password error:', err);
        res.status(500).json({ error: 'Failed to send OTP' });
    }
});

// Customer forgot password
app.post('/api/customer/auth/forgot-password', async (req, res) => {
    const { email } = req.body || {};
    if (!email) return res.status(400).json({ error: 'Email is required' });
    try {
        const trimmedEmail = email.trim().toLowerCase();
        let [customers] = await pool.query('SELECT name FROM customer_users WHERE LOWER(email) = ? LIMIT 1', [trimmedEmail]);
        if (customers.length === 0) {
            [customers] = await pool.query('SELECT name FROM customers WHERE LOWER(email) = ? LIMIT 1', [trimmedEmail]);
        }
        if (customers.length === 0) return res.json({ message: 'If that email is registered, an OTP has been sent.' });
        const otp = generateOTP();
        const otpHash = await bcrypt.hash(otp, 10);
        const id = crypto.randomBytes(16).toString('hex');
        await pool.query('DELETE FROM otp_tokens WHERE email = ? AND portal = ?', [trimmedEmail, 'customer']);
        await pool.query(
            `INSERT INTO otp_tokens (id, email, portal, otp_hash, expires_at) VALUES (?, ?, 'customer', ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
            [id, trimmedEmail, otpHash]
        );
        await sendOTPEmail({ to: trimmedEmail, name: customers[0].name, otp, portal: 'Customer', expiresInMinutes: 10 });
        res.json({ message: 'If that email is registered, an OTP has been sent.' });
    } catch (err) {
        console.error('Customer forgot password error:', err);
        res.status(500).json({ error: 'Failed to send OTP' });
    }
});

// Verify OTP (universal - portal in body)
app.post('/api/auth/verify-otp', async (req, res) => {
    const { email, otp, portal } = req.body || {};
    if (!email || !otp || !portal) return res.status(400).json({ error: 'Email, OTP, and portal are required' });
    try {
        const trimmedEmail = email.trim().toLowerCase();
        const [tokens] = await pool.query(
            `SELECT * FROM otp_tokens WHERE email = ? AND portal = ? AND used = 0 AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1`,
            [trimmedEmail, portal]
        );
        if (tokens.length === 0) return res.status(400).json({ error: 'Invalid or expired OTP. Please request a new one.' });
        const valid = await bcrypt.compare(otp.toString(), tokens[0].otp_hash);
        if (!valid) return res.status(400).json({ error: 'Incorrect OTP. Please try again.' });
        // Issue a short-lived reset session token (15 min)
        const resetToken = crypto.randomBytes(32).toString('hex');
        await pool.query(
            `UPDATE otp_tokens SET reset_session_token = ?, session_token_expires = DATE_ADD(NOW(), INTERVAL 15 MINUTE) WHERE id = ?`,
            [resetToken, tokens[0].id]
        );
        res.json({ reset_session_token: resetToken, message: 'OTP verified. You may now set a new password.' });
    } catch (err) {
        console.error('Verify OTP error:', err);
        res.status(500).json({ error: 'OTP verification failed' });
    }
});

// Reset password (universal)
app.post('/api/auth/reset-password', async (req, res) => {
    const { reset_session_token, newPassword, portal } = req.body || {};
    if (!reset_session_token || !newPassword || !portal) return res.status(400).json({ error: 'Missing required fields' });
    if (newPassword.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    try {
        const [tokens] = await pool.query(
            `SELECT * FROM otp_tokens WHERE reset_session_token = ? AND portal = ? AND used = 0 AND session_token_expires > NOW()`,
            [reset_session_token, portal]
        );
        if (tokens.length === 0) return res.status(400).json({ error: 'Reset session expired. Please start again.' });
        const { email } = tokens[0];
        const hash = await bcrypt.hash(newPassword, 10);
        // Update password in users table (covers admin, partner, customer who use users table)
        if (portal === 'admin' || portal === 'partner') {
            await pool.query('UPDATE users SET password_hash = ? WHERE email = ?', [hash, email]);
        } else if (portal === 'customer') {
            // Customers authenticate against customer_users table
            await pool.query('UPDATE customer_users SET password_hash = ? WHERE email = ?', [hash, email]);
            // Also sync customers table if columns exist
            await pool.query('UPDATE customers SET password_hash = ? WHERE email = ?', [hash, email]).catch(async () => {
                await pool.query('UPDATE customers SET password = ? WHERE email = ?', [hash, email]).catch(() => {});
            });
        }
        // Invalidate all OTPs for this email+portal
        await pool.query(`UPDATE otp_tokens SET used = 1 WHERE email = ? AND portal = ?`, [email, portal]);
        await auditLog('PasswordReset', 'Users', `Password reset via OTP for ${email} (${portal} portal).`, 'System');
        res.json({ message: 'Password updated successfully. You may now login.' });
    } catch (err) {
        console.error('Reset password error:', err);
        res.status(500).json({ error: 'Password reset failed' });
    }
});

// ═══════════════════════════════════════════
// ADMIN: PARTNER MANAGEMENT ROUTES
// ═══════════════════════════════════════════

// Middleware to check if user is admin OR has partners.manage permission
async function requirePartnerAdmin(req, res, next) {
    if (req.user?.role === 'admin') return next();
    if (req.user?.staffId) {
        try {
            const [rows] = await pool.query('SELECT permissions FROM staff_members WHERE id = ?', [req.user.staffId]);
            if (rows.length > 0) {
                let perms = rows[0].permissions;
                if (typeof perms === 'string') {
                    try { perms = JSON.parse(perms); } catch(e) { perms = {}; }
                }
                if (perms?.partners?.manage === true) {
                    return next();
                }
            }
        } catch (e) {
            console.error('Permission check error:', e);
        }
    }
    return res.status(403).json({ error: 'Unauthorized' });
}

// Admin: Get all partners with stats, MoM growth analytics, and leaderboard metrics
app.get('/api/admin/partners', authMiddleware, async (req, res) => {
    try {
        const [partners] = await pool.query('SELECT * FROM partners ORDER BY created_at DESC');
        const enriched = await Promise.all(partners.map(async (p) => {
            const [leadsRows] = await pool.query('SELECT COUNT(*) as cnt FROM leads WHERE partner_id = ?', [p.id]);
            
            // MoM Growth calculations: this month vs last month
            const [thisMonthRows] = await pool.query(
                `SELECT COUNT(*) as cnt FROM leads 
                 WHERE partner_id = ? 
                   AND MONTH(created_at) = MONTH(CURRENT_DATE()) 
                   AND YEAR(created_at) = YEAR(CURRENT_DATE())`,
                [p.id]
            );
            const [lastMonthRows] = await pool.query(
                `SELECT COUNT(*) as cnt FROM leads 
                 WHERE partner_id = ? 
                   AND MONTH(created_at) = MONTH(CURRENT_DATE() - INTERVAL 1 MONTH) 
                   AND YEAR(created_at) = YEAR(CURRENT_DATE() - INTERVAL 1 MONTH)`,
                [p.id]
            );
            
            const leadsThisMonth = Number(thisMonthRows[0]?.cnt) || 0;
            const leadsLastMonth = Number(lastMonthRows[0]?.cnt) || 0;
            
            let momGrowthPct = 0;
            if (leadsLastMonth > 0) {
                momGrowthPct = Math.round(((leadsThisMonth - leadsLastMonth) / leadsLastMonth) * 100);
            } else if (leadsThisMonth > 0) {
                momGrowthPct = 100;
            }

            const [commRows] = await pool.query(
                `SELECT 
                  COALESCE(SUM(commission_amount), 0) as total_earnings,
                  COALESCE(SUM(CASE WHEN status='Approved' THEN commission_amount ELSE 0 END), 0) as pending_payout,
                  COUNT(DISTINCT booking_id) as converted_bookings
                 FROM partner_commissions WHERE partner_id = ?`,
                [p.id]
            );
            const stats = commRows[0];
            const bankDetails = p.bank_details ? (typeof p.bank_details === 'string' ? JSON.parse(p.bank_details) : p.bank_details) : null;
            return {
                ...p,
                bank_details: bankDetails,
                total_leads_submitted: Number(leadsRows[0].cnt) || 0,
                total_bookings_converted: Number(stats.converted_bookings) || 0,
                total_earnings: Number(stats.total_earnings) || 0,
                pending_payout: Number(stats.pending_payout) || 0,
                leads_this_month: leadsThisMonth,
                leads_last_month: leadsLastMonth,
                mom_growth_pct: momGrowthPct,
            };
        }));

        // Calculate Top Producer rank score (highest earnings get top rank)
        const sortedByEarnings = [...enriched].sort((a, b) => b.total_earnings - a.total_earnings);
        const topProducerIds = new Set(sortedByEarnings.slice(0, 3).filter(x => x.total_earnings > 0).map(x => x.id));

        const finalData = enriched.map(p => ({
            ...p,
            is_top_producer: topProducerIds.has(p.id)
        }));

        res.json({ data: finalData });
    } catch (err) {
        console.error('Admin get partners error:', err);
        res.status(500).json({ error: 'Failed to fetch partners' });
    }
});

// Admin: Send Broadcast Campaign Nudge to associates
app.post('/api/admin/partners/broadcast-nudge', authMiddleware, requirePartnerAdmin, async (req, res) => {
    const { title, message, targetAudience, bonusCommission } = req.body || {};
    if (!title || !message) {
        return res.status(400).json({ error: 'Title and Message are required.' });
    }

    try {
        let whereClause = "WHERE status = 'Active'";
        if (targetAudience === 'unsigned_contract') {
            whereClause = "WHERE terms_agreed_at IS NULL";
        } else if (targetAudience === 'all') {
            whereClause = "";
        }

        const [recipients] = await pool.query(`SELECT id, name, email, phone FROM partners ${whereClause}`);
        
        // Log campaign broadcast entry
        const broadcastLog = `[Broadcast Nudge] "${title}": Sent to ${recipients.length} associates. Bonus: ${bonusCommission || 'N/A'}`;
        console.log(broadcastLog);

        res.json({
            success: true,
            recipientCount: recipients.length,
            message: `Campaign broadcast dispatched to ${recipients.length} associate(s)!`,
            recipients: recipients.map(r => ({ id: r.id, name: r.name, phone: r.phone }))
        });
    } catch (err) {
        console.error('Broadcast nudge error:', err);
        res.status(500).json({ error: 'Failed to send broadcast campaign nudge.' });
    }
});

// Admin: Add new partner manually
app.post('/api/admin/partners', authMiddleware, requirePartnerAdmin, async (req, res) => {
    const { name, email, password, phone, companyName, location, commissionType, commissionValue, cabCommissionType, cabCommissionValue, busCommissionType, busCommissionValue, trainCommissionType, trainCommissionValue, flightCommissionType, flightCommissionValue, status, bankDetails } = req.body || {};
    if (!name || !email || !password) return res.status(400).json({ error: 'Name, email, and password are required' });
    
    try {
        const trimmedEmail = email.trim().toLowerCase();
        const [existing] = await pool.query('SELECT id FROM partners WHERE email = ?', [trimmedEmail]);
        if (existing.length > 0) return res.status(409).json({ error: 'Email already registered' });
 
        const hash = await bcrypt.hash(password, 10);
        const partnerId = `PART-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        const joinedDate = new Date().toISOString().split('T')[0];
        
        const finalStatus = status || 'Active';
        const finalCommType = commissionType || 'Percentage';
        const finalCommValue = commissionValue || 5.00;
        const finalCabCommType = cabCommissionType || 'Flat_Amount';
        const finalCabCommValue = cabCommissionValue !== undefined ? cabCommissionValue : 300.00;
        const finalBusCommType = busCommissionType || 'Flat_Amount';
        const finalBusCommValue = busCommissionValue !== undefined ? busCommissionValue : 150.00;
        const finalTrainCommType = trainCommissionType || 'Flat_Amount';
        const finalTrainCommValue = trainCommissionValue !== undefined ? trainCommissionValue : 100.00;
        const finalFlightCommType = flightCommissionType || 'Flat_Amount';
        const finalFlightCommValue = flightCommissionValue !== undefined ? flightCommissionValue : 200.00;
        const finalBankDetails = bankDetails ? JSON.stringify(bankDetails) : null;
 
        await pool.query(
            `INSERT INTO partners (id, name, email, phone, company_name, location, status, commission_type, commission_value, cab_commission_type, cab_commission_value, bus_commission_type, bus_commission_value, train_commission_type, train_commission_value, flight_commission_type, flight_commission_value, joined_date, bank_details) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [partnerId, name, trimmedEmail, phone || '', companyName || '', location || '', finalStatus, finalCommType, finalCommValue, finalCabCommType, finalCabCommValue, finalBusCommType, finalBusCommValue, finalTrainCommType, finalTrainCommValue, finalFlightCommType, finalFlightCommValue, joinedDate, finalBankDetails]
        );
        
        // Create partner user in users table with role 'partner'
        await pool.query(
            'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE password_hash = ?, role = ?',
            [trimmedEmail, hash, 'partner', hash, 'partner']
        );
 
        await auditLog('AdminPartnerAdd', 'Partners', `Admin manually added partner: ${name} (${trimmedEmail}).`, req.user.email);
        res.json({ message: 'Partner added successfully', partnerId });
    } catch (error) {
        console.error('Admin add partner error:', error);
        res.status(500).json({ error: 'Failed to add partner', details: error.message });
    }
});


// Admin: Get single partner
app.get('/api/admin/partners/:id', authMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM partners WHERE id = ?', [req.params.id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Partner not found' });
        const p = rows[0];
        const bankDetails = p.bank_details ? JSON.parse(p.bank_details) : null;
        res.json({ data: { ...p, bank_details: bankDetails } });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch partner' });
    }
});

// Admin: Get partner details (deep-inspection for drawer/profile)
app.get('/api/admin/partners/:id/details', authMiddleware, async (req, res) => {
    try {
        const partnerId = req.params.id;
        const [partners] = await pool.query('SELECT * FROM partners WHERE id = ?', [partnerId]);
        if (partners.length === 0) return res.status(404).json({ error: 'Partner not found' });
        const p = partners[0];
        
        // Parse bank details safely
        let bankDetails = null;
        if (p.bank_details) {
            try {
                bankDetails = typeof p.bank_details === 'string' ? JSON.parse(p.bank_details) : p.bank_details;
            } catch (e) {
                console.error('Failed to parse bank details JSON:', e);
            }
        }

        // Query leads
        const [leads] = await pool.query('SELECT * FROM leads WHERE partner_id = ? ORDER BY created_at DESC', [partnerId]);

        // Query bookings & commissions
        const [commissions] = await pool.query(
            `SELECT pc.*, b.customer_name, b.title as booking_title, b.status as booking_status, b.payment_status as booking_payment_status
             FROM partner_commissions pc
             LEFT JOIN bookings b ON pc.booking_id = b.id
             WHERE pc.partner_id = ?
             ORDER BY pc.created_at DESC`,
            [partnerId]
        );

        // Compute live ledger financial statistics
        const totalLeads = leads.length;
        const bookingsConverted = commissions.filter(c => c.status !== 'Rejected').length; // count of non-rejected commissions
        
        let totalEarnings = 0;
        let amountPaid = 0;
        let amountApproved = 0;
        let amountPending = 0;
        let amountRejected = 0;

        commissions.forEach(c => {
            const amt = Number(c.commission_amount) || 0;
            if (c.status === 'Paid') {
                amountPaid += amt;
                totalEarnings += amt;
            } else if (c.status === 'Approved') {
                amountApproved += amt;
                totalEarnings += amt;
            } else if (c.status === 'Pending') {
                amountPending += amt;
                totalEarnings += amt;
            } else if (c.status === 'Rejected') {
                amountRejected += amt;
            }
        });

        const conversionRate = totalLeads > 0 ? Math.round((bookingsConverted / totalLeads) * 100) : 0;

        res.json({
            data: {
                partner: {
                    ...p,
                    bank_details: bankDetails
                },
                leads,
                commissions,
                stats: {
                    totalLeads,
                    bookingsConverted,
                    totalEarnings,
                    amountPaid,
                    amountApproved,
                    amountPending,
                    amountRejected,
                    conversionRate
                }
            }
        });
    } catch (err) {
        console.error('Admin get partner details error:', err);
        res.status(500).json({ error: 'Failed to fetch partner details' });
    }
});

// Admin: Approve partner (Supports PATCH, POST, PUT)
const handlePartnerApprove = async (req, res) => {
    try {
        await pool.query("UPDATE partners SET status = 'Active' WHERE id = ?", [req.params.id]);
        const [p] = await pool.query("SELECT name, email FROM partners WHERE id = ?", [req.params.id]);
        if (p.length) {
            sendPartnerApprovedEmail({ to: p[0].email, name: p[0].name }).catch(e => console.error('[Email] Partner approved email failed:', e.message));
        }
        await auditLog('PartnerApprove', 'Partners', `Partner ID ${req.params.id} approved.`, req.user.email);
        res.json({ message: 'Partner approved' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to approve partner' });
    }
};
app.patch('/api/admin/partners/:id/approve', authMiddleware, requirePartnerAdmin, handlePartnerApprove);
app.post('/api/admin/partners/:id/approve', authMiddleware, requirePartnerAdmin, handlePartnerApprove);
app.put('/api/admin/partners/:id/approve', authMiddleware, requirePartnerAdmin, handlePartnerApprove);

// Admin: KYC Verify or Reject (Supports PATCH, POST, PUT)
const handlePartnerKycAction = async (req, res) => {
    try {
        const { action, reason } = req.body || {};
        if (!action || !['verify','reject','revoke'].includes(action)) return res.status(400).json({ error: 'action must be verify, reject, or revoke' });
        const [p] = await pool.query('SELECT name, email, kyc_status, kyc_pan_front_url FROM partners WHERE id = ?', [req.params.id]);
        if (!p.length) return res.status(404).json({ error: 'Partner not found' });

        // I3: Guard — only allow Verify if documents have actually been submitted
        if (action === 'verify' && p[0].kyc_status !== 'Submitted') {
            return res.status(400).json({ error: `Cannot verify KYC: partner status is '${p[0].kyc_status}'. KYC can only be verified when status is 'Submitted'.` });
        }
        // Guard — Revoke only on Verified partners
        if (action === 'revoke' && p[0].kyc_status !== 'Verified') {
            return res.status(400).json({ error: `Cannot revoke KYC: partner status is '${p[0].kyc_status}'.` });
        }

        if (action === 'verify') {
            await pool.query(
                `UPDATE partners SET kyc_status = 'Verified', kyc_verified_at = NOW(), kyc_verified_by = ?, kyc_rejection_reason = NULL WHERE id = ?`,
                [req.user.email, req.params.id]
            );
            sendPartnerKYCVerifiedEmail({ to: p[0].email, name: p[0].name }).catch(e => console.error('[Email] KYC verified email failed:', e.message));
            await auditLog('PartnerKYCVerify', 'Partners', `KYC verified for partner ${req.params.id} by ${req.user.email}`, req.user.email);
            res.json({ message: 'KYC verified successfully' });
        } else if (action === 'reject') {
            await pool.query(
                `UPDATE partners SET kyc_status = 'Rejected', kyc_rejection_reason = ? WHERE id = ?`,
                [reason || 'Documents could not be verified', req.params.id]
            );
            sendPartnerKYCRejectedEmail({ to: p[0].email, name: p[0].name, reason: reason || 'Documents could not be verified' }).catch(e => console.error('[Email] KYC rejected email failed:', e.message));
            await auditLog('PartnerKYCReject', 'Partners', `KYC rejected for partner ${req.params.id}. Reason: ${reason}`, req.user.email);
            res.json({ message: 'KYC rejected' });
        } else if (action === 'revoke') {
            // I5: Revoke — admin can reset a verified partner back to Pending for re-review
            await pool.query(
                `UPDATE partners SET kyc_status = 'Pending', kyc_verified_at = NULL, kyc_verified_by = NULL, kyc_rejection_reason = ? WHERE id = ?`,
                [reason || 'KYC revoked by admin for re-review', req.params.id]
            );
            await auditLog('PartnerKYCRevoke', 'Partners', `KYC revoked for partner ${req.params.id} by ${req.user.email}. Reason: ${reason}`, req.user.email);
            res.json({ message: 'KYC revoked and reset to Pending' });
        }
    } catch (err) {
        console.error('Admin KYC action error:', err);
        res.status(500).json({ error: 'KYC action failed' });
    }
};
app.patch('/api/admin/partners/:id/kyc', authMiddleware, requirePartnerAdmin, handlePartnerKycAction);
app.post('/api/admin/partners/:id/kyc', authMiddleware, requirePartnerAdmin, handlePartnerKycAction);
app.put('/api/admin/partners/:id/kyc', authMiddleware, requirePartnerAdmin, handlePartnerKycAction);

// KYC Route Aliases for backwards-compatibility (/api/admin/kyc/:id/verify & reject)
app.all(['/api/admin/kyc/:id/verify', '/api/admin/kyc/:id/approve'], authMiddleware, requirePartnerAdmin, (req, res) => {
    req.body = { ...req.body, action: 'verify' };
    return handlePartnerKycAction(req, res);
});
app.all('/api/admin/kyc/:id/reject', authMiddleware, requirePartnerAdmin, (req, res) => {
    req.body = { ...req.body, action: 'reject', reason: req.body?.reason };
    return handlePartnerKycAction(req, res);
});

// Admin: Get all KYC submissions — F5: restricted to admin/partner-admin only
app.get('/api/admin/kyc', authMiddleware, requirePartnerAdmin, async (req, res) => {
    try {
        const { status } = req.query;
        let whereClause = '';
        const params = [];
        if (status && status !== 'All') {
            whereClause = 'WHERE p.kyc_status = ?';
            params.push(status);
        }
        const [rows] = await pool.query(`
            SELECT p.id, p.name, p.email, p.phone, p.company_name, p.status,
                   p.kyc_status, p.kyc_pan_number, p.kyc_pan_front_url, p.kyc_pan_back_url,
                   p.kyc_aadhaar_number, p.kyc_aadhaar_front_url, p.kyc_aadhaar_back_url,
                   p.kyc_passport_url, p.kyc_dl_url, p.kyc_submitted_at, p.kyc_verified_at,
                   p.kyc_verified_by, p.kyc_rejection_reason, p.bank_details,
                   p.kyc_resubmission_count, p.joined_date, p.created_at
            FROM partners p ${whereClause}
            ORDER BY FIELD(p.kyc_status,'Submitted','Pending','Rejected','Verified'), p.kyc_submitted_at DESC
        `, params);
        const enriched = rows.map(r => ({
            ...r,
            bank_details: r.bank_details ? (typeof r.bank_details === 'string' ? JSON.parse(r.bank_details) : r.bank_details) : null
        }));
        res.json({ data: enriched });
    } catch (err) {
        console.error('Admin get KYC error:', err);
        res.status(500).json({ error: 'Failed to fetch KYC submissions' });
    }
});

// Admin: Block partner (Supports PATCH, POST, PUT)
const handlePartnerBlock = async (req, res) => {
    try {
        await pool.query("UPDATE partners SET status = 'Blocked' WHERE id = ?", [req.params.id]);
        await auditLog('PartnerBlock', 'Partners', `Partner ID ${req.params.id} blocked.`, req.user.email);
        res.json({ message: 'Partner blocked' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to block partner' });
    }
};
app.patch('/api/admin/partners/:id/block', authMiddleware, requirePartnerAdmin, handlePartnerBlock);
app.post('/api/admin/partners/:id/block', authMiddleware, requirePartnerAdmin, handlePartnerBlock);
app.put('/api/admin/partners/:id/block', authMiddleware, requirePartnerAdmin, handlePartnerBlock);

// Admin: Update partner commission config
app.put('/api/admin/partners/:id', authMiddleware, requirePartnerAdmin, async (req, res) => {
    try {
        const { commissionType, commissionValue, cabCommissionType, cabCommissionValue, busCommissionType, busCommissionValue, trainCommissionType, trainCommissionValue, flightCommissionType, flightCommissionValue, status, notes, bankDetails } = req.body;
        const updates = {};
        if (commissionType !== undefined) updates.commission_type = commissionType;
        if (commissionValue !== undefined) updates.commission_value = commissionValue;
        if (cabCommissionType !== undefined) updates.cab_commission_type = cabCommissionType;
        if (cabCommissionValue !== undefined) updates.cab_commission_value = cabCommissionValue;
        if (busCommissionType !== undefined) updates.bus_commission_type = busCommissionType;
        if (busCommissionValue !== undefined) updates.bus_commission_value = busCommissionValue;
        if (trainCommissionType !== undefined) updates.train_commission_type = trainCommissionType;
        if (trainCommissionValue !== undefined) updates.train_commission_value = trainCommissionValue;
        if (flightCommissionType !== undefined) updates.flight_commission_type = flightCommissionType;
        if (flightCommissionValue !== undefined) updates.flight_commission_value = flightCommissionValue;
        if (status !== undefined) updates.status = status;
        if (notes !== undefined) updates.notes = notes;
        if (bankDetails !== undefined) updates.bank_details = JSON.stringify(bankDetails);
        if (Object.keys(updates).length === 0) return res.json({ message: 'No changes' });
        await pool.query('UPDATE partners SET ? WHERE id = ?', [updates, req.params.id]);
        await auditLog('PartnerUpdate', 'Partners', `Partner ID ${req.params.id} updated.`, req.user.email);
        res.json({ message: 'Partner updated' });
    } catch (err) {
        console.error('Admin update partner error:', err);
        res.status(500).json({ error: 'Failed to update partner' });
    }
});

// Admin: Delete partner
app.delete('/api/admin/partners/:id', authMiddleware, requirePartnerAdmin, async (req, res) => {
    try {
        await pool.query('DELETE FROM partners WHERE id = ?', [req.params.id]);
        await pool.query("DELETE FROM users WHERE email = (SELECT email FROM partners WHERE id = ?) AND role = 'partner'", [req.params.id]).catch(()=>{});
        res.json({ message: 'Partner deleted' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to delete partner' });
    }
});

// Admin: Get all commissions (for payout management)
app.get('/api/admin/partner-commissions', authMiddleware, async (req, res) => {
    try {
        const [rows] = await pool.query(
            `SELECT pc.*, p.name as partner_name, p.email as partner_email,
             b.customer_name, b.title as booking_title
             FROM partner_commissions pc
             LEFT JOIN partners p ON p.id = pc.partner_id
             LEFT JOIN bookings b ON b.id = pc.booking_id
             ORDER BY pc.created_at DESC`
        );
        res.json({ data: rows });
    } catch (err) {
        console.error('Admin get commissions error:', err);
        res.status(500).json({ error: 'Failed to fetch commissions' });
    }
});

// Admin: Approve commission (mark as Approved)
app.patch('/api/admin/partner-commissions/:id/approve', authMiddleware, requirePartnerAdmin, async (req, res) => {
    try {
        await pool.query("UPDATE partner_commissions SET status = 'Approved' WHERE id = ?", [req.params.id]);
        await auditLog('CommissionApprove', 'Partners', `Commission ${req.params.id} approved.`, req.user.email);
        res.json({ message: 'Commission approved' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to approve commission' });
    }
});

// Admin: Mark commission as Paid
app.patch('/api/admin/partner-commissions/:id/pay', authMiddleware, requirePartnerAdmin, async (req, res) => {
    try {
        await pool.query(
            "UPDATE partner_commissions SET status = 'Paid', paid_at = NOW() WHERE id = ?",
            [req.params.id]
        );
        // Send commission paid email
        const [rows] = await pool.query(
            `SELECT pc.commission_amount, pc.booking_amount, p.name, p.email, p.bank_details FROM partner_commissions pc JOIN partners p ON p.id = pc.partner_id WHERE pc.id = ?`,
            [req.params.id]
        );
        if (rows.length) {
            const r = rows[0];
            const bd = r.bank_details ? (typeof r.bank_details === 'string' ? JSON.parse(r.bank_details) : r.bank_details) : {};
            sendPartnerCommissionPaidEmail({ to: r.email, name: r.name, amount: r.commission_amount, bookingAmount: r.booking_amount, bankDetails: bd }).catch(e => console.error('[Email] Commission paid email failed:', e.message));
        }
        await auditLog('CommissionPaid', 'Partners', `Commission ${req.params.id} marked as Paid.`, req.user.email);
        res.json({ message: 'Commission marked as Paid' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to mark commission paid' });
    }
});

// Admin: Reject commission
app.patch('/api/admin/partner-commissions/:id/reject', authMiddleware, requirePartnerAdmin, async (req, res) => {
    try {
        const { notes } = req.body || {};
        await pool.query(
            "UPDATE partner_commissions SET status = 'Rejected', notes = ? WHERE id = ?",
            [notes || null, req.params.id]
        );
        await auditLog('CommissionReject', 'Partners', `Commission ${req.params.id} rejected.`, req.user.email);
        res.json({ message: 'Commission rejected' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to reject commission' });
    }
});

// Internal helper: Auto-calculate commission when a booking becomes 'completed' or 'paid'
// Called from booking status update route
async function autoCalculatePartnerCommission(bookingId) {
    try {
        const [bookings] = await pool.query('SELECT * FROM bookings WHERE id = ?', [bookingId]);
        if (bookings.length === 0) return;
        const booking = bookings[0];
        if (!booking.partner_id) return; // No partner linked

        // Check if commission already exists for this booking
        const [existing] = await pool.query('SELECT id FROM partner_commissions WHERE booking_id = ?', [bookingId]);
        if (existing.length > 0) return; // Already created

        const [partners] = await pool.query('SELECT * FROM partners WHERE id = ?', [booking.partner_id]);
        if (partners.length === 0) return;
        const partner = partners[0];

        const bookingAmount = Number(booking.total_price) || 0;
        let commissionAmount = 0;
        let commissionType = partner.commission_type;
        let commissionRate = Number(partner.commission_value);

        // Check if package has override
        if (booking.package_id) {
            const [packages] = await pool.query('SELECT partner_commission_type, partner_commission_value FROM packages WHERE id = ?', [booking.package_id]);
            if (packages.length > 0) {
                const pkg = packages[0];
                if (pkg.partner_commission_value !== null && pkg.partner_commission_value !== undefined) {
                    commissionType = pkg.partner_commission_type || 'Percentage';
                    commissionRate = Number(pkg.partner_commission_value);
                    console.log(`[Commission] Using package override: ${commissionRate} (${commissionType})`);
                }
            }
        } else if (booking.type === 'Car') {
            // Check if cab-only booking (type 'Car') and has custom partner cab rate
            if (partner.cab_commission_value !== null && partner.cab_commission_value !== undefined) {
                commissionType = partner.cab_commission_type || 'Flat_Amount';
                commissionRate = Number(partner.cab_commission_value);
                console.log(`[Commission] Using partner cab booking rate: ${commissionRate} (${commissionType})`);
            }
        } else if (booking.type === 'Bus') {
            // Check if bus-only booking (type 'Bus') and has custom partner bus rate
            if (partner.bus_commission_value !== null && partner.bus_commission_value !== undefined) {
                commissionType = partner.bus_commission_type || 'Flat_Amount';
                commissionRate = Number(partner.bus_commission_value);
                console.log(`[Commission] Using partner bus booking rate: ${commissionRate} (${commissionType})`);
            }
        } else if (booking.type === 'Train') {
            // Check if train-only booking (type 'Train') and has custom partner train rate
            if (partner.train_commission_value !== null && partner.train_commission_value !== undefined) {
                commissionType = partner.train_commission_type || 'Flat_Amount';
                commissionRate = Number(partner.train_commission_value);
                console.log(`[Commission] Using partner train booking rate: ${commissionRate} (${commissionType})`);
            }
        } else if (booking.type === 'Flight') {
            // Check if flight-only booking (type 'Flight') and has custom partner flight rate
            if (partner.flight_commission_value !== null && partner.flight_commission_value !== undefined) {
                commissionType = partner.flight_commission_type || 'Flat_Amount';
                commissionRate = Number(partner.flight_commission_value);
                console.log(`[Commission] Using partner flight booking rate: ${commissionRate} (${commissionType})`);
            }
        }

        if (commissionType === 'Percentage') {
            commissionAmount = (bookingAmount * commissionRate) / 100;
        } else {
            commissionAmount = commissionRate;
        }

        const commId = `COMM-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        await pool.query(
            `INSERT INTO partner_commissions (id, partner_id, booking_id, booking_amount, commission_type, commission_rate, commission_amount, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending')`,
            [commId, booking.partner_id, bookingId, bookingAmount, commissionType, commissionRate, commissionAmount]
        );
        console.log(`[Commission] Auto-created commission ${commId} for partner ${booking.partner_id}: ₹${commissionAmount.toFixed(2)}`);

        // ─── Auto-update loyalty tier if not manually overridden ───
        if (!partner.loyalty_override) {
            const [countRow] = await pool.query(
                `SELECT COUNT(DISTINCT booking_id) as cnt FROM partner_commissions WHERE partner_id = ?`, [booking.partner_id]
            );
            const totalConverted = Number(countRow[0]?.cnt) || 0;
            let newTier = 'Bronze';
            if (totalConverted >= 50) newTier = 'Platinum';
            else if (totalConverted >= 25) newTier = 'Gold';
            else if (totalConverted >= 10) newTier = 'Silver';

            if (newTier !== (partner.loyalty_tier || 'Bronze')) {
                await pool.query('UPDATE partners SET loyalty_tier = ? WHERE id = ?', [newTier, booking.partner_id]);
                console.log(`[Loyalty] Partner ${booking.partner_id} upgraded to ${newTier}`);
                // Send tier upgrade email
                sendLoyaltyTierUpgradeEmail({ to: partner.email, name: partner.name, newTier, converted: totalConverted }).catch(e => console.error('[Email] Tier upgrade email failed:', e.message));
            }
        }
    } catch (err) {
        console.error('[Commission] Auto-calculate failed:', err.message);
    }
}

// ─── Coupons Application & Detachment Endpoints ───

// POST /api/coupons/apply
app.post('/api/coupons/apply', authMiddleware, async (req, res) => {
    const { couponCode, bookingId } = req.body || {};
    if (!couponCode || !bookingId) {
        return res.status(400).json({ error: 'couponCode and bookingId are required' });
    }

    try {
        // 1. Get booking
        const [[booking]] = await pool.query('SELECT * FROM bookings WHERE id = ?', [bookingId]);
        if (!booking) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        // 2. Get coupon
        const [[coupon]] = await pool.query('SELECT * FROM coupons WHERE code = ?', [couponCode.trim().toUpperCase()]);
        if (!coupon) {
            return res.status(404).json({ error: 'Coupon code not found' });
        }

        // 3. Validation Checks
        if (coupon.status !== 'Active') {
            return res.status(400).json({ error: `Coupon is not active (Status: ${coupon.status})` });
        }

        const currentDate = new Date().toISOString().split('T')[0];
        if (coupon.valid_from) {
            const validFromStr = new Date(coupon.valid_from).toISOString().split('T')[0];
            if (currentDate < validFromStr) {
                return res.status(400).json({ error: 'Coupon validity period has not started yet' });
            }
        }
        if (coupon.valid_to) {
            const validToStr = new Date(coupon.valid_to).toISOString().split('T')[0];
            if (currentDate > validToStr) {
                return res.status(400).json({ error: 'Coupon has expired' });
            }
        }

        if (coupon.is_used) {
            return res.status(400).json({ error: 'This coupon has been locked or already used' });
        }

        // Determine current booking price (use original_price if already discounted, else total_price)
        const currentBasePrice = Number(booking.original_price !== null ? booking.original_price : booking.total_price) || 0;

        if (coupon.min_booking_amount && currentBasePrice < Number(coupon.min_booking_amount)) {
            return res.status(400).json({ error: `Booking amount (₹${currentBasePrice}) is less than the minimum required spend (₹${coupon.min_booking_amount})` });
        }

        if (coupon.type === 'ToursOnly' && booking.type !== 'Tour') {
            return res.status(400).json({ error: 'This coupon can only be applied to Tour bookings' });
        }

        // 4. Calculate discount
        let discount = 0;
        if (coupon.discount_type === 'Percentage') {
            discount = currentBasePrice * (Number(coupon.discount_value) / 100);
        } else {
            discount = Number(coupon.discount_value);
        }
        // Cap discount at total price
        if (discount > currentBasePrice) {
            discount = currentBasePrice;
        }

        const newTotalPrice = currentBasePrice - discount;

        // 5. Run DB Transaction to Apply
        await pool.query('START TRANSACTION');

        // Update booking
        await pool.query(
            `UPDATE bookings 
             SET original_price = ?, coupon_discount_amount = ?, applied_coupon_code = ?, total_price = ? 
             WHERE id = ?`,
            [currentBasePrice, discount, coupon.code, newTotalPrice, bookingId]
        );

        // Update coupon usage count
        await pool.query(
            `UPDATE coupons SET use_count = use_count + 1 WHERE id = ?`,
            [coupon.id]
        );

        await pool.query('COMMIT');

        // Audit Log
        await auditLog('Apply Coupon', 'bookings', `Applied coupon ${coupon.code} to booking ${booking.id} (Saved ₹${discount})`, req.user?.email);

        // Fetch updated booking
        const [[updatedBooking]] = await pool.query('SELECT * FROM bookings WHERE id = ?', [bookingId]);
        res.json({
            status: 'success',
            message: `Coupon ${coupon.code} successfully applied! Discount of ₹${discount} applied.`,
            booking: updatedBooking
        });

    } catch (error) {
        await pool.query('ROLLBACK').catch(() => {});
        console.error('[Apply Coupon Error]:', error.message);
        res.status(500).json({ error: 'Failed to apply coupon', details: error.message });
    }
});

// POST /api/coupons/detach
app.post('/api/coupons/detach', authMiddleware, async (req, res) => {
    const { bookingId } = req.body || {};
    if (!bookingId) {
        return res.status(400).json({ error: 'bookingId is required' });
    }

    try {
        // 1. Get booking
        const [[booking]] = await pool.query('SELECT * FROM bookings WHERE id = ?', [bookingId]);
        if (!booking) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        if (!booking.applied_coupon_code) {
            return res.status(400).json({ error: 'No coupon is currently applied to this booking' });
        }

        // 2. Get coupon
        const [[coupon]] = await pool.query('SELECT * FROM coupons WHERE code = ?', [booking.applied_coupon_code]);

        // 3. Run DB Transaction to Detach
        await pool.query('START TRANSACTION');

        const originalPrice = booking.original_price !== null ? booking.original_price : booking.total_price;

        // Restore booking values
        await pool.query(
            `UPDATE bookings 
             SET total_price = ?, original_price = NULL, coupon_discount_amount = 0.00, applied_coupon_code = NULL 
             WHERE id = ?`,
            [originalPrice, bookingId]
        );

        // Decrement coupon usage if coupon exists
        if (coupon) {
            await pool.query(
                `UPDATE coupons SET use_count = GREATEST(0, use_count - 1) WHERE id = ?`,
                [coupon.id]
            );
        }

        await pool.query('COMMIT');

        // Audit Log
        await auditLog('Detach Coupon', 'bookings', `Removed coupon ${booking.applied_coupon_code} from booking ${booking.id}`, req.user?.email);

        // Fetch updated booking
        const [[updatedBooking]] = await pool.query('SELECT * FROM bookings WHERE id = ?', [bookingId]);
        res.json({
            status: 'success',
            message: 'Coupon removed successfully. Price restored.',
            booking: updatedBooking
        });

    } catch (error) {
        await pool.query('ROLLBACK').catch(() => {});
        console.error('[Detach Coupon Error]:', error.message);
        res.status(500).json({ error: 'Failed to detach coupon', details: error.message });
    }
});

// ═══════════════════════════════════════════
// TRENDING DESTINATIONS API
// ═══════════════════════════════════════════

// Helper to fetch destinations with dynamic package ids and count
let trendingDestinationsCache = null;

async function fetchTrendingDestinationsWithLinks(isAdmin = false) {
    if (!isAdmin && trendingDestinationsCache) {
        return trendingDestinationsCache;
    }

    const queryStr = isAdmin
        ? 'SELECT * FROM trending_destinations ORDER BY sort_order ASC, created_at ASC'
        : 'SELECT * FROM trending_destinations WHERE is_active = true ORDER BY sort_order ASC, created_at ASC';
    const [dests] = await pool.query(queryStr);
    
    if (dests.length === 0) {
        if (!isAdmin) trendingDestinationsCache = [];
        return [];
    }

    // Fetch all package linkages
    const [links] = await pool.query('SELECT trending_destination_id, package_id FROM trending_destination_packages');
    
    // Group links by destination id
    const linksMap = {};
    for (const link of links) {
        const dId = link.trending_destination_id;
        if (!linksMap[dId]) linksMap[dId] = [];
        linksMap[dId].push(link.package_id);
    }

    // Attach package_ids and set package_count dynamically
    for (const dest of dests) {
        dest.package_ids = linksMap[dest.id] || [];
        dest.package_count = dest.package_ids.length;
    }

    if (!isAdmin) {
        trendingDestinationsCache = dests;
    }

    return dests;
}

// GET all active trending destinations (public)
app.get('/api/trending-destinations', async (req, res) => {
    try {
        const dests = await fetchTrendingDestinationsWithLinks(false);
        res.json({ data: dests });
    } catch (err) {
        console.error('[TrendingDest GET]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// GET all trending destinations (admin — includes inactive)
app.get('/api/trending-destinations/all', authMiddleware, async (req, res) => {
    try {
        const dests = await fetchTrendingDestinationsWithLinks(true);
        res.json({ data: dests });
    } catch (err) {
        console.error('[TrendingDest GET ALL]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// POST create trending destination (admin)
app.post('/api/trending-destinations', authMiddleware, async (req, res) => {
    try {
        const { id, name, country, region, image_url, badge, badge_color, stat_label, sort_order, is_active, package_ids } = req.body;
        const destId = id || crypto.randomUUID();
        const pkgCount = Array.isArray(package_ids) ? package_ids.length : 0;
        
        await pool.query(
            `INSERT INTO trending_destinations (id, name, country, region, image_url, badge, badge_color, stat_label, package_count, sort_order, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [destId, name, country || null, region || null, image_url, badge || null, badge_color || '#ef4444', stat_label || null, pkgCount, sort_order || 0, is_active !== false]
        );

        // Insert package linkages
        if (Array.isArray(package_ids) && package_ids.length > 0) {
            for (const pkgId of package_ids) {
                await pool.query(
                    'INSERT IGNORE INTO trending_destination_packages (trending_destination_id, package_id) VALUES (?, ?)',
                    [destId, pkgId]
                );
            }
        }

        const [rows] = await pool.query('SELECT * FROM trending_destinations WHERE id = ?', [destId]);
        const dest = rows[0];
        dest.package_ids = package_ids || [];
        dest.package_count = dest.package_ids.length;

        // Invalidate cache
        trendingDestinationsCache = null;

        res.json({ data: dest });
    } catch (err) {
        console.error('[TrendingDest POST]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// PUT update trending destination (admin)
app.put('/api/trending-destinations/:id', authMiddleware, async (req, res) => {
    try {
        const { id } = req.params;
        const fields = req.body;
        const allowed = ['name','country','region','image_url','badge','badge_color','stat_label','sort_order','is_active'];
        const updates = [];
        const values = [];
        for (const key of allowed) {
            if (fields[key] !== undefined) {
                updates.push(`\`${key}\` = ?`);
                values.push(fields[key]);
            }
        }

        const packageIds = fields.package_ids;
        if (Array.isArray(packageIds)) {
            updates.push('`package_count` = ?');
            values.push(packageIds.length);
        }

        if (updates.length > 0) {
            values.push(id);
            await pool.query(`UPDATE trending_destinations SET ${updates.join(', ')} WHERE id = ?`, values);
        }

        if (Array.isArray(packageIds)) {
            // Remove old links
            await pool.query('DELETE FROM trending_destination_packages WHERE trending_destination_id = ?', [id]);
            // Insert new links
            for (const pkgId of packageIds) {
                await pool.query(
                    'INSERT IGNORE INTO trending_destination_packages (trending_destination_id, package_id) VALUES (?, ?)',
                    [id, pkgId]
                );
            }
        }

        const [rows] = await pool.query('SELECT * FROM trending_destinations WHERE id = ?', [id]);
        if (rows.length === 0) return res.status(404).json({ error: 'Destination not found' });
        const dest = rows[0];

        const [links] = await pool.query('SELECT package_id FROM trending_destination_packages WHERE trending_destination_id = ?', [id]);
        dest.package_ids = links.map(l => l.package_id);
        dest.package_count = dest.package_ids.length;

        // Invalidate cache
        trendingDestinationsCache = null;

        res.json({ data: dest });
    } catch (err) {
        console.error('[TrendingDest PUT]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// DELETE trending destination (admin)
app.delete('/api/trending-destinations/:id', authMiddleware, async (req, res) => {
    try {
        const { id } = req.params;
        await pool.query('DELETE FROM trending_destinations WHERE id = ?', [id]);

        // Invalidate cache
        trendingDestinationsCache = null;

        res.json({ success: true });
    } catch (err) {
        console.error('[TrendingDest DELETE]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ═══════════════════════════════════════════
// SERVE REACT FRONTEND (Production)
// ═══════════════════════════════════════════
// ─── File Upload Route ───
// Accepts multipart image uploads, saves to public/uploads, returns public URL
app.post('/api/upload', authMiddleware, upload.single('file'), async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded or file type not allowed.' });
    }
    
    // Save to DB for persistence
    await saveUploadedFileToDb(req.file);

    // Return the public-accessible URL for this file
    const fileUrl = `/uploads/${req.file.filename}`;
    res.json({ url: fileUrl });
});

// Serve static files with cache headers for performance
app.use(express.static(path.join(__dirname, 'public'), {
    maxAge: '1d',
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('.mjs')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        } else if (filePath.endsWith('.wasm')) {
            res.setHeader('Content-Type', 'application/wasm');
        }
        // Cache JS/CSS bundles for 1 day (Vite adds content hashes so stale is impossible)
        if (/\.(m?js|css)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
        }
        // Cache images/fonts for 7 days
        if (/\.(png|jpe?g|gif|webp|svg|woff2?|ttf|eot|ico)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800');
        }
    }
}));
// Serve uploads with 7-day cache (filenames include timestamps so stale is impossible)
app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }));

// Fallback auto-healing route to restore deleted private customer documents from DB
app.get('/uploads/customer-docs/:filename', async (req, res) => {
    const { filename } = req.params;
    try {
        const [rows] = await pool.query(
            'SELECT mime_type, data FROM uploaded_files WHERE filename = ?',
            [filename]
        );
        if (rows.length > 0) {
            const { mime_type, data } = rows[0];
            const targetPath = path.join(customerDocsDir, filename);
            if (!fs.existsSync(customerDocsDir)) {
                fs.mkdirSync(customerDocsDir, { recursive: true });
            }
            fs.writeFileSync(targetPath, data);
            console.log(`[Auto-Heal CustomerDoc] Restored file to disk: customer-docs/${filename}`);
            res.setHeader('Content-Type', mime_type);
            return res.send(data);
        }
    } catch (err) {
        console.error('[Auto-Heal CustomerDoc Error]', err.message);
    }
    res.status(404).send('Not Found');
});

// Fallback auto-healing route to restore deleted KYC images from DB
app.get('/uploads/kyc/:filename', async (req, res) => {
    const { filename } = req.params;
    try {
        const [rows] = await pool.query(
            'SELECT mime_type, data FROM uploaded_files WHERE filename = ?',
            [filename]
        );
        if (rows.length > 0) {
            const { mime_type, data } = rows[0];
            const kycDir = path.join(uploadsDir, 'kyc');
            const targetPath = path.join(kycDir, filename);
            
            // Ensure KYC uploads directory exists
            if (!fs.existsSync(kycDir)) {
                fs.mkdirSync(kycDir, { recursive: true });
            }
            
            // Write to local disk cache
            fs.writeFileSync(targetPath, data);
            console.log(`[Auto-Heal KYC] Restored file to disk: kyc/${filename}`);
            
            res.setHeader('Content-Type', mime_type);
            return res.send(data);
        }
    } catch (err) {
        console.error('[Auto-Heal KYC Error]', err.message);
    }
    res.status(404).send('Not Found');
});

// Fallback auto-healing route to restore deleted images from DB
app.get('/uploads/:filename', async (req, res) => {
    const { filename } = req.params;
    try {
        const [rows] = await pool.query(
            'SELECT mime_type, data FROM uploaded_files WHERE filename = ?',
            [filename]
        );
        if (rows.length > 0) {
            const { mime_type, data } = rows[0];
            const targetPath = path.join(uploadsDir, filename);
            
            // Ensure uploads directory exists
            if (!fs.existsSync(uploadsDir)) {
                fs.mkdirSync(uploadsDir, { recursive: true });
            }
            
            // Write to local disk cache
            fs.writeFileSync(targetPath, data);
            console.log(`[Auto-Heal] Restored file to disk: ${filename}`);
            
            res.setHeader('Content-Type', mime_type);
            return res.send(data);
        }
    } catch (err) {
        console.error('[Auto-Heal Error]', err.message);
    }
    res.status(404).send('Not Found');
});

// Fix #17: Expose available playbook keys so frontend can dynamically populate the dropdown
app.get('/api/playbook-keys', authMiddleware, (req, res) => {
    res.json({
        leadStages: Object.keys(LEAD_STAGE_PLAYBOOKS),
        bookingTypes: Object.keys(BOOKING_TYPE_PLAYBOOKS)
    });
});

// Get Razorpay credentials (from settings DB, fall back to environment variables)
async function getRazorpayCredentials() {
    let keyId = process.env.RAZORPAY_KEY_ID;
    let keySecret = process.env.RAZORPAY_KEY_SECRET;

    try {
        const [rows] = await pool.query("SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('integrations.razorpay.keyId', 'integrations.razorpay.keySecret')");
        rows.forEach(row => {
            if (row.setting_key === 'integrations.razorpay.keyId') {
                try { keyId = JSON.parse(row.setting_value) || keyId; } catch {}
            } else if (row.setting_key === 'integrations.razorpay.keySecret') {
                try { keySecret = JSON.parse(row.setting_value) || keySecret; } catch {}
            }
        });
    } catch (e) {
        console.warn("[Razorpay Config] Failed to load from DB settings, using env:", e.message);
    }
    return { keyId, keySecret };
}

// Standard POST Create Razorpay Order (Protected against arbitrary price manipulation)
app.post('/api/create-order', async (req, res) => {
    const { amount, currency, receipt, bookingId, invoiceId } = req.body || {};

    if (amount === undefined || amount === null || isNaN(Number(amount))) {
        return res.status(400).json({ error: 'amount is required and must be a number' });
    }

    const amountInPaise = Math.round(Number(amount));
    if (amountInPaise < 100) {
        return res.status(400).json({ error: 'amount must be at least 100 paise (₹1)' });
    }

    try {
        // Server-side balance verification if linked to booking or invoice
        if (bookingId) {
            const [[booking]] = await pool.query('SELECT id, total_price, paid_amount FROM bookings WHERE id = ?', [bookingId]);
            if (booking) {
                const total = Number(booking.total_price) || 0;
                const paid = Number(booking.paid_amount) || 0;
                const balanceDuePaise = Math.round(Math.max(0, total - paid) * 100);
                if (balanceDuePaise > 0 && amountInPaise > balanceDuePaise) {
                    return res.status(400).json({ error: `Amount exceeds verified booking balance (₹${total - paid})` });
                }
            }
        } else if (invoiceId) {
            const [[invoice]] = await pool.query('SELECT id, total_amount, COALESCE(amount_paid, 0) + COALESCE(advance_received, 0) as paid_amount FROM invoices WHERE id = ?', [invoiceId]);
            if (invoice) {
                const total = Number(invoice.total_amount) || 0;
                const paid = Number(invoice.paid_amount) || 0;
                const balanceDuePaise = Math.round(Math.max(0, total - paid) * 100);
                if (balanceDuePaise > 0 && amountInPaise > balanceDuePaise) {
                    return res.status(400).json({ error: `Amount exceeds verified invoice balance (₹${total - paid})` });
                }
            }
        }

        const { keyId, keySecret } = await getRazorpayCredentials();
        if (!keyId || !keySecret) {
            return res.status(500).json({ error: 'Razorpay API credentials not configured' });
        }

        const rzp = new Razorpay({
            key_id: keyId,
            key_secret: keySecret
        });

        const order = await rzp.orders.create({
            amount: amountInPaise,
            currency: currency || 'INR',
            receipt: receipt || (bookingId ? `rcpt_bkg_${bookingId}_${Date.now()}` : `rcpt_${Date.now()}`),
            notes: {
                bookingId: bookingId ? String(bookingId) : '',
                invoiceId: invoiceId ? String(invoiceId) : ''
            }
        });

        return res.json({
            order_id: order.id,
            amount: order.amount,
            currency: order.currency
        });
    } catch (err) {
        console.error('[Razorpay Create Order Error]:', err.message);
        return res.status(500).json({ error: 'Failed to create Razorpay order: ' + err.message });
    }
});

// Standard POST Verify Razorpay Signature
app.post('/api/verify-payment', async (req, res) => {
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature } = req.body || {};

    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
        return res.status(400).json({ error: 'Missing required parameters: razorpay_payment_id, razorpay_order_id, and razorpay_signature are required' });
    }

    try {
        const { keySecret } = await getRazorpayCredentials();
        if (!keySecret) {
            return res.status(500).json({ error: 'Razorpay API credentials not configured' });
        }

        const generated_signature = crypto
            .createHmac('sha256', keySecret)
            .update(razorpay_order_id + '|' + razorpay_payment_id)
            .digest('hex');

        if (generated_signature !== razorpay_signature) {
            return res.status(400).json({ success: false, error: 'Payment signature verification failed' });
        }

        return res.json({
            success: true,
            message: 'Payment verified successfully',
            payment_id: razorpay_payment_id,
            order_id: razorpay_order_id
        });
    } catch (err) {
        console.error('[Razorpay Verify Payment Error]:', err.message);
        return res.status(500).json({ error: 'Payment verification failed: ' + err.message });
    }
});


// POST Create Razorpay Order
app.post('/api/customer/razorpay/create-order', customerAuthMiddleware, async (req, res) => {
    const { amount, currency, receipt, bookingId } = req.body;
    if (!amount || !bookingId) {
        return res.status(400).json({ error: 'amount and bookingId are required' });
    }
    if (amount < 100) {
        return res.status(400).json({ error: 'amount must be at least 100 paise (₹1)' });
    }

    try {
        // Validate booking ownership
        const [[booking]] = await pool.query(
            `SELECT b.total_price, b.customer_email, b.customer_name FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [bookingId, req.customer.email, req.customer.email]
        );
        if (!booking) {
            return res.status(404).json({ error: 'Booking not found or access denied' });
        }

        const { keyId, keySecret } = await getRazorpayCredentials();
        if (!keyId || !keySecret) {
            return res.status(500).json({ error: 'Razorpay is not configured on the server.' });
        }

        const rzp = new Razorpay({
            key_id: keyId,
            key_secret: keySecret
        });

        const order = await rzp.orders.create({
            amount: Math.round(amount),
            currency: currency || 'INR',
            receipt: receipt || `rcpt_${bookingId}_${Date.now()}`
        });

        res.json({
            order_id: order.id,
            amount: order.amount,
            currency: order.currency,
            key_id: keyId
        });
    } catch (err) {
        console.error('[Razorpay Create Order Error]:', err.message);
        res.status(500).json({ error: 'Failed to create Razorpay order: ' + err.message });
    }
});

// POST Verify Razorpay Signature and record transaction
app.post('/api/customer/razorpay/verify-payment', customerAuthMiddleware, async (req, res) => {
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature, bookingId, amount } = req.body;
    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature || !bookingId || !amount) {
        return res.status(400).json({ error: 'Missing required parameters' });
    }

    try {
        // Validate booking ownership
        const [[booking]] = await pool.query(
            `SELECT b.total_price, b.customer_email, b.customer_name FROM bookings b WHERE b.id = ? AND ${BOOKING_OWNERSHIP_SQL}`,
            [bookingId, req.customer.email, req.customer.email]
        );
        if (!booking) {
            return res.status(404).json({ error: 'Booking not found or access denied' });
        }

        const { keySecret } = await getRazorpayCredentials();
        if (!keySecret) {
            return res.status(500).json({ error: 'Razorpay secret is not configured on the server.' });
        }

        // Generate signature check
        const generated_signature = crypto
            .createHmac('sha256', keySecret)
            .update(razorpay_order_id + '|' + razorpay_payment_id)
            .digest('hex');

        if (generated_signature !== razorpay_signature) {
            await auditLog('RazorpayVerification', 'Finance', `Payment signature mismatch for booking ${bookingId}. Order: ${razorpay_order_id}, Payment: ${razorpay_payment_id}`, req.customer.email);
            return res.status(400).json({ error: 'Payment signature verification failed' });
        }

        // Record the transaction
        const amountInRupees = Number(amount) / 100;
        
        // 1. Insert into booking_transactions
        await pool.query(`
            INSERT INTO booking_transactions (booking_id, date, amount, type, method, reference, notes, status, recorded_by)
            VALUES (?, CURDATE(), ?, 'Payment', 'Razorpay', ?, ?, 'Verified', 'System')
        `, [bookingId, amountInRupees, razorpay_payment_id, `Online payment via Razorpay. Order ID: ${razorpay_order_id}`]);

        // 2. Re-sync booking payment status
        const [verifiedTxs] = await pool.query(
            "SELECT amount, type FROM booking_transactions WHERE booking_id = ? AND status = 'Verified'",
            [bookingId]
        );
        const netPaid = verifiedTxs.reduce((sum, t) => {
            return sum + (t.type === 'Payment' ? Number(t.amount) : t.type === 'Refund' ? -Number(t.amount) : 0);
        }, 0);

        const totalPrice = Number(booking.total_price || 0);
        let newPaymentStatus = 'pending';
        if (totalPrice > 0 && netPaid >= totalPrice) newPaymentStatus = 'paid';
        else if (netPaid > 0) newPaymentStatus = 'deposit';
        else if (netPaid < 0) newPaymentStatus = 'refunded';

        await pool.query('UPDATE bookings SET payment_status = ? WHERE id = ?', [newPaymentStatus, bookingId]);
        await syncInvoiceFromBookingTransactions(bookingId);
        await awardLoyaltyAndReferralPointsForBooking(bookingId, amountInRupees);
        
        await auditLog('RazorpayVerification', 'Finance', `Payment verified and recorded. Amount: ₹${amountInRupees}. Booking ${bookingId} status synced to ${newPaymentStatus}.`, req.customer.email);

        res.json({ success: true, newStatus: newPaymentStatus });
    } catch (err) {
        console.error('[Razorpay Verify Payment Error]:', err);
        res.status(500).json({ error: 'Payment verification failed: ' + err.message });
    }
});

// POST Create Razorpay Order for Customer Membership
app.post('/api/customer/membership/razorpay/create-order', customerAuthMiddleware, async (req, res) => {
    const { planId, billingCycle } = req.body || {};
    if (!planId) return res.status(400).json({ error: 'Plan ID is required.' });

    try {
        // 1. Fetch active plan
        const [planRows] = await pool.query(
            'SELECT * FROM membership_plans WHERE id = ? AND is_active = 1',
            [planId]
        );
        if (planRows.length === 0) return res.status(404).json({ error: 'Membership plan not found or inactive.' });
        const plan = planRows[0];

        // 2. Calculate price based on billing cycle
        const cycle = billingCycle || 'Yearly';
        let pricePaid = plan.price_per_year || 0;
        if (cycle === 'Monthly')       { pricePaid = plan.price_per_month || 0; }
        else if (cycle === 'Quarterly') { pricePaid = plan.price_per_quarter || 0; }
        else if (cycle === '6 Months')  { pricePaid = plan.price_per_half_year || 0; }

        if (pricePaid <= 0) {
            return res.status(400).json({ error: 'Plan is free or price calculation error.' });
        }

        const { keyId, keySecret } = await getRazorpayCredentials();
        if (!keyId || !keySecret) {
            return res.status(500).json({ error: 'Razorpay is not configured on the server.' });
        }

        const rzp = new Razorpay({
            key_id: keyId,
            key_secret: keySecret
        });

        // Amount in paise
        const amountInPaise = Math.round(Number(pricePaid) * 100);

        const order = await rzp.orders.create({
            amount: amountInPaise,
            currency: 'INR',
            receipt: `mrcpt_${req.customer.id}_${Date.now()}`
        });

        res.json({
            order_id: order.id,
            amount: order.amount,
            currency: order.currency,
            key_id: keyId
        });
    } catch (err) {
        console.error('[Razorpay Membership Create Order Error]:', err.message);
        res.status(500).json({ error: 'Failed to create membership payment order: ' + err.message });
    }
});

// POST Verify Razorpay Signature and Activate Membership
app.post('/api/customer/membership/razorpay/verify-payment', customerAuthMiddleware, async (req, res) => {
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature, planId, billingCycle, amount } = req.body;
    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature || !planId || !amount) {
        return res.status(400).json({ error: 'Missing required parameters' });
    }

    try {
        const { keySecret } = await getRazorpayCredentials();
        if (!keySecret) {
            return res.status(500).json({ error: 'Razorpay secret is not configured on the server.' });
        }

        // 1. Signature check
        const generated_signature = crypto
            .createHmac('sha256', keySecret)
            .update(razorpay_order_id + '|' + razorpay_payment_id)
            .digest('hex');

        if (generated_signature !== razorpay_signature) {
            await auditLog('RazorpayVerification', 'Finance', `Payment signature mismatch for membership plan ${planId}. Order: ${razorpay_order_id}, Payment: ${razorpay_payment_id}`, req.customer.email);
            return res.status(400).json({ error: 'Payment signature verification failed' });
        }

        // 2. Fetch plan
        const [planRows] = await pool.query(
            'SELECT * FROM membership_plans WHERE id = ? AND is_active = 1',
            [planId]
        );
        if (planRows.length === 0) return res.status(404).json({ error: 'Membership plan not found.' });
        const plan = planRows[0];

        // 3. Fetch customer
        const [cuRows] = await pool.query(
            'SELECT name, email FROM customer_users WHERE id = ?',
            [req.customer.id]
        );
        if (cuRows.length === 0) return res.status(404).json({ error: 'Customer not found.' });
        const customer = cuRows[0];

        // 4. Calculate prices and expiry
        const cycle = billingCycle || 'Yearly';
        const startDate = new Date().toISOString().split('T')[0];
        const expDate = new Date();
        if (cycle === 'Monthly')       { expDate.setMonth(expDate.getMonth() + 1); }
        else if (cycle === 'Quarterly') { expDate.setMonth(expDate.getMonth() + 3); }
        else if (cycle === '6 Months')  { expDate.setMonth(expDate.getMonth() + 6); }
        else                            { expDate.setFullYear(expDate.getFullYear() + 1); }
        const expiresOn = expDate.toISOString().split('T')[0];

        const pricePaid = Number(amount) / 100;
        const membershipId = crypto.randomBytes(16).toString('hex');

        // 5. Deactivate (cancel) any previous active memberships for this customer
        await pool.query(
            "UPDATE customer_memberships SET status = 'Cancelled', notes = ? WHERE customer_id = ? AND status = 'Active'",
            [`Superseded by upgrade to ${plan.name} (Paid via Razorpay)`, req.customer.id]
        );

        // 6. Create active membership record
        await pool.query(`
            INSERT INTO customer_memberships (
                id, customer_id, customer_name, customer_email,
                plan_id, plan_name, tier, status, billing_cycle, price_paid,
                enrolled_on, expires_on,
                discount_type, discount_percent, discount_flat,
                hotel_discount, tour_discount, flight_discount, cab_discount,
                notes, enrolled_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'razorpay')
        `, [
            membershipId,
            req.customer.id,
            customer.name,
            customer.email,
            plan.id,
            plan.name,
            plan.tier,
            cycle,
            pricePaid,
            startDate,
            expiresOn,
            plan.discount_type || 'Percentage',
            plan.discount_percent || 0,
            plan.discount_flat || 0,
            plan.hotel_discount || 0,
            plan.tour_discount || 0,
            plan.flight_discount || 0,
            plan.cab_discount || 0,
            `Paid online via Razorpay. Order ID: ${razorpay_order_id}, Payment ID: ${razorpay_payment_id}`,
        ]);

        // 7. Notify customer
        try {
            await pool.query(`
                INSERT INTO customer_notifications (customer_id, type, title, message, link, is_read, created_at)
                VALUES (?, 'membership_approved', ?, ?, '/my-account?tab=membership', 0, NOW())
            `, [
                req.customer.id,
                '🎉 Membership Activated!',
                `Your payment for the ${plan.name} (${plan.tier}) membership is verified. It is now active!`
            ]);
        } catch (notifErr) {
            console.warn('[Membership Pay Verify] Customer notification skipped:', notifErr.message);
        }

        await auditLog('RazorpayVerification', 'Finance', `Membership ${membershipId} activated for customer ${customer.email} after Razorpay payment verification.`, req.customer.email);

        res.json({ success: true, message: `Your ${plan.name} membership is active!` });
    } catch (err) {
        console.error('[Razorpay Verify Membership Error]:', err.message);
        res.status(500).json({ error: 'Payment verification and membership activation failed: ' + err.message });
    }
});

// Catch-all: API 404 guard (prevents unmatched /api/* requests from hanging indefinitely)
app.all('/api/*', (req, res) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
});

// Catch-all: send React's index.html for non-API route (SPA routing)
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Global Express error handler
app.use((err, req, res, next) => {
    console.error('[Global Error Handler]', err.message || err);
    if (res.headersSent) {
        return next(err);
    }
    if (err.message && err.message.includes('CORS policy')) {
        return res.status(403).json({ error: err.message });
    }
    const statusCode = err.status || err.statusCode || 500;
    res.status(statusCode).json({
        error: process.env.NODE_ENV === 'production' && statusCode === 500
            ? 'An internal server error occurred.'
            : (err.message || 'Internal Server Error')
    });
});

// Global process crash prevention (essential for Hostinger / Passenger reverse proxy)
process.on('unhandledRejection', (reason, promise) => {
    console.error('[Unhandled Rejection at]:', promise, 'reason:', reason);
});
process.on('uncaughtException', (err) => {
    console.error('[Uncaught Exception]:', err);
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, async () => {
    console.log(`Server running on port ${PORT}`);
    syncLocalUploadsToDb().catch(e => console.error('[Uploads Sync Error]:', e.message));
});
