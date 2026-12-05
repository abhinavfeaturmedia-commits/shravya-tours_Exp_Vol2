/**
 * Auth Routes Module
 * 
 * Handles staff/admin authentication: login, session restore, user creation.
 * Extracted from index.js for modularization.
 * 
 * Usage in index.js:
 *   import { createAuthRoutes } from './routes/auth.js';
 *   createAuthRoutes(app, pool);
 */

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { authMiddleware } from '../middleware/index.js';
import { recordStaffLoginAndAutoClockIn } from './attendance.js';
import { JWT_SECRET } from '../middleware/security.js';

export function createAuthRoutes(app, pool) {

    // POST /api/auth/login
    app.post('/api/auth/login', async (req, res) => {
        const { email, password } = req.body || {};

        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }

        // SECURITY: Dev/demo bypass removed. All logins go through proper bcrypt auth.
        // If you need to reset admin password, set ADMIN_DEFAULT_PASSWORD env var and restart.

        try {
            const trimmedEmail = email?.trim();
            const normEmail = trimmedEmail?.toLowerCase();
            let [staff] = await pool.query('SELECT * FROM staff_members WHERE LOWER(TRIM(email)) = ?', [normEmail]);
            if (staff.length === 0 && normEmail) {
                try {
                    const [altStaff] = await pool.query(
                        "SELECT * FROM staff_members WHERE LOWER(COALESCE(alternate_emails, '')) LIKE ? OR (JSON_VALID(alternate_emails) AND JSON_CONTAINS(alternate_emails, ?))",
                        [`%${normEmail}%`, JSON.stringify(normEmail)]
                    );
                    if (altStaff.length > 0) staff = altStaff;
                } catch (_) {}
            }
            const [users] = await pool.query('SELECT * FROM users WHERE LOWER(TRIM(email)) = ?', [normEmail]);

            if (users.length > 0) {
                const valid = await bcrypt.compare(password, users[0].password_hash);
                if (!valid) {
                    console.warn(`Login failed for ${trimmedEmail}: Invalid password`);
                    return res.status(401).json({ error: 'Invalid credentials' });
                }
            } else if (staff.length > 0 && staff[0].password_hash) {
                const valid = await bcrypt.compare(password, staff[0].password_hash);
                if (!valid) {
                    console.warn(`Login failed for ${trimmedEmail}: Invalid staff password`);
                    return res.status(401).json({ error: 'Invalid credentials' });
                }
                // Auto-create users row for future logins
                try {
                    await pool.query(
                        'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)',
                        [trimmedEmail, staff[0].password_hash, staff[0].user_type === 'Admin' ? 'admin' : 'staff']
                    );
                    console.log(`Auto-created users record for staff: ${trimmedEmail}`);
                } catch (insertErr) {
                    if (insertErr.code !== 'ER_DUP_ENTRY') console.warn('Auto-create users row warning:', insertErr.message);
                }
            } else {
                console.warn(`Login failed for ${trimmedEmail}: User record not found in users table`);
                return res.status(401).json({ error: 'Invalid credentials' });
            }

            let staffProfile = staff.length > 0 ? staff[0] : null;
            if (!staffProfile && trimmedEmail) {
                const prefix = trimmedEmail.split('@')[0];
                const [fuzzyStaff] = await pool.query(
                    'SELECT * FROM staff_members WHERE email LIKE ? OR name LIKE ?',
                    [`${prefix}%`, `%${prefix.replace(/[_.-]/g, ' ')}%`]
                );
                if (fuzzyStaff.length > 0) {
                    staffProfile = fuzzyStaff[0];
                    console.log(`Mapped email ${trimmedEmail} to staff profile: ${staffProfile.email}`);
                }
            }

            const effectiveRole = (staffProfile?.user_type === 'Admin') ? 'admin' : (users[0]?.role || 'staff');
            const userId = users[0]?.id || null;

            const token = jwt.sign(
                { id: userId, email: trimmedEmail, role: effectiveRole, staffId: staffProfile?.id },
                JWT_SECRET,
                { expiresIn: '7d' }
            );

            // Update last_active & auto-register daily attendance session
            if (staffProfile) {
                await pool.query(
                    "UPDATE staff_members SET last_active = DATE_FORMAT(NOW(), '%Y-%m-%dT%H:%i:%sZ') WHERE id = ?",
                    [staffProfile.id]
                ).catch(e => console.error('Failed to update last_active:', e.message));

                // Auto clock in and start session #1
                await recordStaffLoginAndAutoClockIn(pool, staffProfile, req, 'web_login').catch(e => {
                    console.warn('[Auto Clock-In on Login Warn]:', e.message);
                });
            }

            console.log(`Login successful: ${trimmedEmail} (role: ${effectiveRole}, staffId: ${staffProfile?.id})`);
            return res.json({ token, user: { id: userId, email: trimmedEmail, role: effectiveRole }, staff: staffProfile });
        } catch (error) {
            console.error('Login error:', error);
            return res.status(500).json({ error: 'Login failed' });
        }
    });

    // GET /api/auth/me — Session restore
    app.get('/api/auth/me', authMiddleware, async (req, res) => {
        try {
            let staff = [];
            if (req.user?.staffId) {
                const [byStaffId] = await pool.query('SELECT * FROM staff_members WHERE id = ?', [req.user.staffId]);
                if (byStaffId.length > 0) staff = byStaffId;
            }
            if (staff.length === 0 && req.user?.email) {
                const normEmail = req.user.email.trim().toLowerCase();
                const [byEmail] = await pool.query('SELECT * FROM staff_members WHERE LOWER(TRIM(email)) = ?', [normEmail]);
                if (byEmail.length > 0) staff = byEmail;
            }
            if (staff.length === 0 && req.user?.email) {
                const normEmail = req.user.email.trim().toLowerCase();
                try {
                    const [altStaff] = await pool.query(
                        "SELECT * FROM staff_members WHERE LOWER(COALESCE(alternate_emails, '')) LIKE ? OR (JSON_VALID(alternate_emails) AND JSON_CONTAINS(alternate_emails, ?))",
                        [`%${normEmail}%`, JSON.stringify(normEmail)]
                    );
                    if (altStaff.length > 0) staff = altStaff;
                } catch (_) {}
            }
            if (staff.length === 0 && req.user?.email) {
                const prefix = req.user.email.split('@')[0];
                const [fuzzyStaff] = await pool.query(
                    'SELECT * FROM staff_members WHERE email LIKE ? OR name LIKE ?',
                    [`${prefix}%`, `%${prefix.replace(/[_.-]/g, ' ')}%`]
                );
                if (fuzzyStaff.length > 0) staff = fuzzyStaff;
            }
            if (staff.length > 0) {
                await pool.query(
                    "UPDATE staff_members SET last_active = DATE_FORMAT(NOW(), '%Y-%m-%dT%H:%i:%sZ') WHERE id = ?",
                    [staff[0].id]
                ).catch(e => console.error('Failed to update last_active on /me:', e.message));
                const now = new Date();
                const isoNow = now.toISOString().replace('.000', '').replace(/\.\d{3}/, '');
                staff[0].last_active = isoNow;

                // Auto clock in and resume/create session on session restore
                await recordStaffLoginAndAutoClockIn(pool, staff[0], req, 'session_restore').catch(e => {
                    console.warn('[Auto Clock-In on /me Warn]:', e.message);
                });
            }
            res.json({ user: req.user, staff: staff[0] || null });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: 'Failed to fetch user info' });
        }
    });

    // POST /api/auth/logout — Explicit user logout
    app.post('/api/auth/logout', authMiddleware, async (req, res) => {
        try {
            const email = req.user?.email;
            let staffId = req.user?.staffId;
            if (!staffId && email) {
                const [staff] = await pool.query('SELECT id FROM staff_members WHERE email = ?', [email]);
                if (staff.length > 0) staffId = staff[0].id;
            }

            if (staffId) {
                // Close active session
                await pool.query(`
                    UPDATE attendance_sessions SET
                        session_end = NOW(),
                        logout_type = 'user_logout',
                        updated_at = NOW()
                    WHERE staff_id = ? AND session_end IS NULL
                `, [staffId]);

                // Auto-clockout on user logout if requested (or by default)
                const today = new Date().toISOString().split('T')[0];
                const logId = `ATL-${staffId}-${today}`;
                if (req.body?.clockOut !== false) {
                    await pool.query(`
                        UPDATE attendance_logs SET
                            check_out_time = NOW(),
                            status = 'Clocked Out',
                            auto_clocked_out = 0,
                            updated_at = NOW()
                        WHERE id = ? AND check_out_time IS NULL
                    `, [logId]);
                }
            }

            res.json({ success: true, message: 'Logged out successfully' });
        } catch (e) {
            console.error('Logout error:', e);
            res.status(500).json({ error: 'Failed to process logout' });
        }
    });

    // POST /api/auth/create-user — Create/update auth user (admin only)
    app.post('/api/auth/create-user', authMiddleware, async (req, res) => {
        if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'Admin')) {
            return res.status(403).json({ error: 'Forbidden: Only administrators can create or update user accounts.' });
        }
        const { email, password, role } = req.body;
        try {
            const hash = await bcrypt.hash(password, 10);
            const [existing] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
            if (existing.length > 0) {
                await pool.query('UPDATE users SET password_hash = ?, role = ? WHERE email = ?', [hash, role || 'staff', email]);
            } else {
                await pool.query('INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)', [email, hash, role || 'staff']);
            }
            res.json({ status: 'success' });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: 'Failed to create user' });
        }
    });
}
