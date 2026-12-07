/**
 * Migration Runner Module
 * 
 * Extracted from index.js — contains all inline schema migrations
 * (CREATE TABLE IF NOT EXISTS, ALTER TABLE ADD COLUMN IF NOT EXISTS).
 * 
 * Usage in index.js:
 *   import { runStartupMigrations } from './migrations/startup.js';
 *   await runStartupMigrations(pool);
 */

import { runWhatsAppMigrations } from './whatsappSchema.js';

export async function runStartupMigrations(pool) {
    try {
        // ─── Multi-Staff Assignment for Leads & Bookings ───
        try {
            await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS assigned_staff_ids JSON DEFAULT NULL`);
        } catch (e) {
            try { await pool.query(`ALTER TABLE leads ADD COLUMN assigned_staff_ids JSON DEFAULT NULL`); } catch (_) {}
        }
        try {
            await pool.query(`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS assigned_staff_ids JSON DEFAULT NULL`);
        } catch (e) {
            try { await pool.query(`ALTER TABLE bookings ADD COLUMN assigned_staff_ids JSON DEFAULT NULL`); } catch (_) {}
        }
        try {
            await pool.query(`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS tour_checklist LONGTEXT DEFAULT NULL`);
        } catch (e) {
            try { await pool.query(`ALTER TABLE bookings ADD COLUMN tour_checklist LONGTEXT DEFAULT NULL`); } catch (_) {}
        }
        // One-time backfill: if assigned_to is set and assigned_staff_ids is empty/null, initialize as JSON_ARRAY(assigned_to)
        try {
            await pool.query(`UPDATE leads SET assigned_staff_ids = JSON_ARRAY(assigned_to) WHERE assigned_to IS NOT NULL AND (assigned_staff_ids IS NULL OR assigned_staff_ids = '[]')`);
            await pool.query(`UPDATE bookings SET assigned_staff_ids = JSON_ARRAY(assigned_to) WHERE assigned_to IS NOT NULL AND (assigned_staff_ids IS NULL OR assigned_staff_ids = '[]')`);
            console.log('[Migration] Multi-staff assignment columns verified and backfilled for leads and bookings');
        } catch (err) {
            console.warn('[Migration] Multi-staff backfill notice:', err.message);
        }

        // ─── Enhanced Audit Log Columns (Entity & Staff Accountability) ───
        try {
            await pool.query(`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS staff_id INT DEFAULT NULL`);
            await pool.query(`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS staff_name VARCHAR(255) DEFAULT NULL`);
            await pool.query(`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS entity_type VARCHAR(50) DEFAULT NULL`);
            await pool.query(`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS entity_id VARCHAR(100) DEFAULT NULL`);
            await pool.query(`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS changes JSON DEFAULT NULL`);
        } catch (e) {
            try { await pool.query(`ALTER TABLE audit_logs ADD COLUMN staff_id INT DEFAULT NULL`); } catch (_) {}
            try { await pool.query(`ALTER TABLE audit_logs ADD COLUMN staff_name VARCHAR(255) DEFAULT NULL`); } catch (_) {}
            try { await pool.query(`ALTER TABLE audit_logs ADD COLUMN entity_type VARCHAR(50) DEFAULT NULL`); } catch (_) {}
            try { await pool.query(`ALTER TABLE audit_logs ADD COLUMN entity_id VARCHAR(100) DEFAULT NULL`); } catch (_) {}
            try { await pool.query(`ALTER TABLE audit_logs ADD COLUMN changes JSON DEFAULT NULL`); } catch (_) {}
        }
        try {
            await pool.query(`ALTER TABLE audit_logs ADD INDEX IF NOT EXISTS idx_audit_entity (entity_type, entity_id)`);
        } catch (_) {}
        try {
            await pool.query(`ALTER TABLE audit_logs ADD INDEX IF NOT EXISTS idx_audit_staff (staff_id)`);
        } catch (_) {}
        console.log('[Migration] audit_logs table columns verified/added: staff_id, staff_name, entity_type, entity_id, changes');

        // ─── Tasks: source tracking columns ───
        await pool.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'playbook'`);
        await pool.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_by VARCHAR(100) DEFAULT NULL`);
        await pool.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completion_note TEXT DEFAULT NULL`);
        await pool.query(`UPDATE tasks SET source = 'manual' WHERE description = 'Manually added checklist task' AND source = 'playbook'`);
        console.log('[Migration] tasks table columns verified/added: source, completed_by, completion_note');

        // ─── Membership Plans: homepage visibility ───
        await pool.query(`ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS show_on_homepage TINYINT(1) NOT NULL DEFAULT 0`);
        console.log('[Migration] membership_plans.show_on_homepage column verified/added');

        // ─── Car Rental Bookings: extra columns ───
        await pool.query(`ALTER TABLE car_bookings ADD COLUMN IF NOT EXISTS days INT NOT NULL DEFAULT 1`);
        await pool.query(`ALTER TABLE car_bookings ADD COLUMN IF NOT EXISTS lead_id VARCHAR(64) DEFAULT NULL`);
        console.log('[Migration] car_bookings extra columns verified/added');

        // ─── Customer Packing Checklists ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS customer_packing_checklists (
                id VARCHAR(64) PRIMARY KEY,
                booking_id VARCHAR(64) NOT NULL,
                customer_email VARCHAR(255) NOT NULL,
                items LONGTEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            )
        `);
        console.log('[Migration] customer_packing_checklists table verified/created');

        // ─── Booking Purchased Add-ons ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS booking_purchased_addons (
                id VARCHAR(64) PRIMARY KEY,
                booking_id VARCHAR(64) NOT NULL,
                addon_id VARCHAR(64) NOT NULL,
                label VARCHAR(255) NOT NULL,
                price DECIMAL(10, 2) NOT NULL,
                status VARCHAR(50) NOT NULL DEFAULT 'Pending Payment',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('[Migration] booking_purchased_addons table verified/created');

        // ─── Booking Daily Deliverables ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS booking_daily_deliverables (
                id VARCHAR(64) PRIMARY KEY,
                booking_id VARCHAR(64) NOT NULL,
                day_number INT NOT NULL,
                item_name VARCHAR(255) NOT NULL,
                item_type VARCHAR(50) NOT NULL DEFAULT 'other',
                scheduled_time VARCHAR(50) DEFAULT NULL,
                status VARCHAR(50) NOT NULL DEFAULT 'Pending',
                notes TEXT DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_booking_day (booking_id, day_number)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        console.log('[Migration] booking_daily_deliverables table verified/created');

        // ─── OTP Tokens for forgot-password ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS otp_tokens (
                id VARCHAR(64) PRIMARY KEY,
                email VARCHAR(255) NOT NULL,
                portal ENUM('admin','partner','customer') NOT NULL,
                otp_hash VARCHAR(255) NOT NULL,
                reset_session_token VARCHAR(128) DEFAULT NULL,
                session_token_expires DATETIME DEFAULT NULL,
                expires_at DATETIME NOT NULL,
                used TINYINT(1) DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_otp_email_portal (email, portal),
                INDEX idx_otp_session_token (reset_session_token)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        console.log('[Migration] otp_tokens table verified/created');

        // ─── Customer Self-Service Trip Details Forms ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS trip_detail_forms (
                id VARCHAR(64) PRIMARY KEY,
                token VARCHAR(64) UNIQUE NOT NULL,
                lead_id VARCHAR(64) DEFAULT NULL,
                booking_id VARCHAR(64) DEFAULT NULL,
                customer_id VARCHAR(64) DEFAULT NULL,
                customer_name VARCHAR(255) DEFAULT NULL,
                salutation VARCHAR(20) DEFAULT 'Mr.',
                customer_phone VARCHAR(50) DEFAULT NULL,
                whatsapp_number VARCHAR(50) DEFAULT NULL,
                is_whatsapp_same TINYINT(1) DEFAULT 1,
                customer_email VARCHAR(255) DEFAULT NULL,
                dob VARCHAR(50) DEFAULT NULL,
                residential_address TEXT DEFAULT NULL,
                office_address TEXT DEFAULT NULL,
                destination VARCHAR(255) DEFAULT NULL,
                start_date DATE DEFAULT NULL,
                end_date DATE DEFAULT NULL,
                pax_adult INT DEFAULT 1,
                pax_child INT DEFAULT 0,
                pax_infant INT DEFAULT 0,
                children_ages VARCHAR(255) DEFAULT NULL,
                rooms_count INT DEFAULT 1,
                room_type_preference VARCHAR(100) DEFAULT NULL,
                pickup_drop_location TEXT DEFAULT NULL,
                travel_budget VARCHAR(100) DEFAULT NULL,
                vehicle_preference VARCHAR(100) DEFAULT NULL,
                hotel_preference VARCHAR(100) DEFAULT NULL,
                meal_plan_preference VARCHAR(100) DEFAULT NULL,
                food_preference VARCHAR(100) DEFAULT NULL,
                special_requirements TEXT DEFAULT NULL,
                sightseeing_pace VARCHAR(50) DEFAULT 'Moderate',
                transportation_mode VARCHAR(100) DEFAULT NULL,
                flight_train_details TEXT DEFAULT NULL,
                additional_notes TEXT DEFAULT NULL,
                passengers_data LONGTEXT DEFAULT NULL,
                applied_coupon_code VARCHAR(100) DEFAULT NULL,
                coupon_discount_amount DECIMAL(10,2) DEFAULT 0.00,
                trip_occasion VARCHAR(80) DEFAULT NULL,
                edit_count INT DEFAULT 0,
                last_edited_at DATETIME DEFAULT NULL,
                last_edit_summary TEXT DEFAULT NULL,
                status ENUM('Pending', 'Submitted', 'Reviewed') DEFAULT 'Pending',
                submitted_at DATETIME DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_tf_token (token),
                INDEX idx_tf_lead (lead_id),
                INDEX idx_tf_booking (booking_id),
                INDEX idx_tf_customer (customer_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        // Add edit-tracking & occasion columns to existing trip_detail_forms tables
        try {
            await pool.query(`ALTER TABLE trip_detail_forms ADD COLUMN IF NOT EXISTS trip_occasion VARCHAR(80) DEFAULT NULL`);
            await pool.query(`ALTER TABLE trip_detail_forms ADD COLUMN IF NOT EXISTS edit_count INT DEFAULT 0`);
            await pool.query(`ALTER TABLE trip_detail_forms ADD COLUMN IF NOT EXISTS last_edited_at DATETIME DEFAULT NULL`);
            await pool.query(`ALTER TABLE trip_detail_forms ADD COLUMN IF NOT EXISTS last_edit_summary TEXT DEFAULT NULL`);
        } catch (_) {
            try { await pool.query(`ALTER TABLE trip_detail_forms ADD COLUMN trip_occasion VARCHAR(80) DEFAULT NULL`); } catch (_) {}
            try { await pool.query(`ALTER TABLE trip_detail_forms ADD COLUMN edit_count INT DEFAULT 0`); } catch (_) {}
            try { await pool.query(`ALTER TABLE trip_detail_forms ADD COLUMN last_edited_at DATETIME DEFAULT NULL`); } catch (_) {}
            try { await pool.query(`ALTER TABLE trip_detail_forms ADD COLUMN last_edit_summary TEXT DEFAULT NULL`); } catch (_) {}
        }
        console.log('[Migration] trip_detail_forms table verified/created');

        // Alter customer_co_travelers for Aadhaar, gender, age if not present
        try {
            await pool.query(`ALTER TABLE customer_co_travelers ADD COLUMN IF NOT EXISTS aadhar_no VARCHAR(50) DEFAULT NULL`);
            await pool.query(`ALTER TABLE customer_co_travelers ADD COLUMN IF NOT EXISTS gender VARCHAR(20) DEFAULT NULL`);
            await pool.query(`ALTER TABLE customer_co_travelers ADD COLUMN IF NOT EXISTS age INT DEFAULT NULL`);
        } catch (_) {
            try { await pool.query(`ALTER TABLE customer_co_travelers ADD COLUMN aadhar_no VARCHAR(50) DEFAULT NULL`); } catch (_) {}
            try { await pool.query(`ALTER TABLE customer_co_travelers ADD COLUMN gender VARCHAR(20) DEFAULT NULL`); } catch (_) {}
            try { await pool.query(`ALTER TABLE customer_co_travelers ADD COLUMN age INT DEFAULT NULL`); } catch (_) {}
        }

        // Alter leads & bookings for trip form status tracking
        try {
            await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS trip_form_token VARCHAR(64) DEFAULT NULL`);
            await pool.query(`ALTER TABLE leads ADD COLUMN IF NOT EXISTS trip_form_status VARCHAR(50) DEFAULT 'Not Sent'`);
        } catch (_) {
            try { await pool.query(`ALTER TABLE leads ADD COLUMN trip_form_token VARCHAR(64) DEFAULT NULL`); } catch (_) {}
            try { await pool.query(`ALTER TABLE leads ADD COLUMN trip_form_status VARCHAR(50) DEFAULT 'Not Sent'`); } catch (_) {}
        }
        try {
            await pool.query(`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS trip_form_token VARCHAR(64) DEFAULT NULL`);
            await pool.query(`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS trip_form_status VARCHAR(50) DEFAULT 'Not Sent'`);
        } catch (_) {
            try { await pool.query(`ALTER TABLE bookings ADD COLUMN trip_form_token VARCHAR(64) DEFAULT NULL`); } catch (_) {}
            try { await pool.query(`ALTER TABLE bookings ADD COLUMN trip_form_status VARCHAR(50) DEFAULT 'Not Sent'`); } catch (_) {}
        }


        // ─── Car Rental Master Tables ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS vehicle_categories (
                id VARCHAR(64) PRIMARY KEY,
                name VARCHAR(100) UNIQUE NOT NULL,
                rate_per_km DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                min_km INT NOT NULL DEFAULT 0,
                driver_allowance DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                night_charge DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                extra_km_rate DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                extra_hour_rate DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                waiting_charges DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                airport_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                permit_charges DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                gst_percent DECIMAL(5, 2) NOT NULL DEFAULT 5.00,
                passenger_capacity INT NOT NULL DEFAULT 4,
                luggage_capacity INT NOT NULL DEFAULT 2,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS vehicles (
                id VARCHAR(64) PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                registration_number VARCHAR(50) UNIQUE NOT NULL,
                category_id VARCHAR(64) NOT NULL,
                ownership VARCHAR(20) NOT NULL DEFAULT 'Owned',
                vendor_id VARCHAR(64) DEFAULT NULL,
                model_year INT DEFAULT NULL,
                fuel_type VARCHAR(20) DEFAULT NULL,
                transmission VARCHAR(20) DEFAULT NULL,
                fastag_number VARCHAR(50) DEFAULT NULL,
                current_odometer INT NOT NULL DEFAULT 0,
                status VARCHAR(20) NOT NULL DEFAULT 'Available',
                notes TEXT DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS drivers (
                id VARCHAR(64) PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                mobile VARCHAR(50) UNIQUE NOT NULL,
                license_number VARCHAR(50) NOT NULL,
                license_expiry DATE NOT NULL,
                badge_number VARCHAR(50) DEFAULT NULL,
                police_verification VARCHAR(50) DEFAULT 'Pending',
                languages VARCHAR(255) DEFAULT NULL,
                assigned_vehicle_id VARCHAR(64) DEFAULT NULL,
                status VARCHAR(20) NOT NULL DEFAULT 'Available',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS car_bookings (
                id VARCHAR(64) PRIMARY KEY,
                customer_id VARCHAR(255) NOT NULL,
                customer_name VARCHAR(255) NOT NULL,
                customer_email VARCHAR(255) NOT NULL,
                customer_mobile VARCHAR(50) NOT NULL,
                pickup_location VARCHAR(255) NOT NULL,
                drop_location VARCHAR(255) NOT NULL,
                pickup_date DATE NOT NULL,
                pickup_time TIME NOT NULL,
                trip_type VARCHAR(50) NOT NULL,
                vehicle_category_id VARCHAR(64) NOT NULL,
                status VARCHAR(50) NOT NULL DEFAULT 'Confirmed',
                assigned_vehicle_id VARCHAR(64) DEFAULT NULL,
                assigned_driver_id VARCHAR(64) DEFAULT NULL,
                assigned_vendor_id VARCHAR(64) DEFAULT NULL,
                base_fare DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                estimated_km INT NOT NULL DEFAULT 0,
                days INT NOT NULL DEFAULT 1,
                lead_id VARCHAR(64) DEFAULT NULL,
                driver_allowance DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                night_charges DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                toll_charges DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                parking_charges DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                permit_charges DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                gst_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                total_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                vendor_cost DECIMAL(10, 2) DEFAULT 0.00,
                notes TEXT DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS car_booking_payments (
                id VARCHAR(64) PRIMARY KEY,
                booking_id VARCHAR(64) NOT NULL,
                amount DECIMAL(10, 2) NOT NULL,
                payment_date DATE NOT NULL,
                payment_method VARCHAR(50) NOT NULL,
                transaction_reference VARCHAR(100) DEFAULT NULL,
                type VARCHAR(20) NOT NULL DEFAULT 'Payment',
                status VARCHAR(20) NOT NULL DEFAULT 'Verified',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS car_reviews (
                id VARCHAR(64) PRIMARY KEY,
                booking_id VARCHAR(64) NOT NULL,
                driver_rating INT NOT NULL DEFAULT 5,
                vehicle_rating INT NOT NULL DEFAULT 5,
                cleanliness_rating INT NOT NULL DEFAULT 5,
                overall_rating INT NOT NULL DEFAULT 5,
                comments TEXT DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        console.log('[Migration] Car rental management tables verified/created');

        // ─── Inventory Slots ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS inventory_slots (
                id VARCHAR(128) PRIMARY KEY,
                date VARCHAR(20) NOT NULL,
                asset_id VARCHAR(64) NOT NULL DEFAULT 'all',
                asset_type VARCHAR(20) NOT NULL DEFAULT 'Tour',
                is_blocked TINYINT(1) NOT NULL DEFAULT 0,
                price DECIMAL(10, 2) NOT NULL DEFAULT 0,
                capacity INT NOT NULL DEFAULT 0,
                booked INT NOT NULL DEFAULT 0,
                notes TEXT DEFAULT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_date_asset (date, asset_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        // ─── Attendance & Sessions Tables & Column Migrations ───
        await pool.query(`
            CREATE TABLE IF NOT EXISTS attendance_logs (
                id VARCHAR(64) PRIMARY KEY,
                staff_id INT NOT NULL,
                date DATE NOT NULL,
                status VARCHAR(50) NOT NULL DEFAULT 'Present',
                first_login_time DATETIME DEFAULT NULL,
                check_in_time DATETIME DEFAULT NULL,
                check_out_time DATETIME DEFAULT NULL,
                break_start_time DATETIME DEFAULT NULL,
                total_break_minutes INT NOT NULL DEFAULT 0,
                worked_minutes INT NOT NULL DEFAULT 0,
                active_minutes INT NOT NULL DEFAULT 0,
                idle_minutes INT NOT NULL DEFAULT 0,
                system_minutes INT NOT NULL DEFAULT 0,
                overtime_minutes INT NOT NULL DEFAULT 0,
                is_late TINYINT(1) NOT NULL DEFAULT 0,
                late_minutes INT NOT NULL DEFAULT 0,
                login_count INT NOT NULL DEFAULT 1,
                auto_clocked_in TINYINT(1) NOT NULL DEFAULT 0,
                auto_clocked_out TINYINT(1) NOT NULL DEFAULT 0,
                last_activity_time DATETIME DEFAULT NULL,
                shift_name VARCHAR(100) DEFAULT 'General Shift',
                location VARCHAR(255) DEFAULT NULL,
                ip_address VARCHAR(100) DEFAULT NULL,
                device_info VARCHAR(255) DEFAULT NULL,
                notes TEXT DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uk_staff_date (staff_id, date),
                INDEX idx_date_status (date, status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS attendance_breaks (
                id VARCHAR(64) PRIMARY KEY,
                attendance_id VARCHAR(64) NOT NULL,
                staff_id INT NOT NULL,
                break_type VARCHAR(50) NOT NULL DEFAULT 'Tea/Lunch',
                start_time DATETIME NOT NULL,
                end_time DATETIME DEFAULT NULL,
                duration_minutes INT NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_attendance (attendance_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS attendance_sessions (
                id VARCHAR(64) PRIMARY KEY,
                attendance_id VARCHAR(64) NOT NULL,
                staff_id INT NOT NULL,
                session_number INT NOT NULL DEFAULT 1,
                session_start DATETIME NOT NULL,
                session_end DATETIME DEFAULT NULL,
                last_ping_time DATETIME NOT NULL,
                active_minutes INT NOT NULL DEFAULT 0,
                idle_minutes INT NOT NULL DEFAULT 0,
                system_minutes INT NOT NULL DEFAULT 0,
                login_type VARCHAR(50) NOT NULL DEFAULT 'web_login',
                logout_type VARCHAR(50) DEFAULT NULL,
                ip_address VARCHAR(100) DEFAULT NULL,
                device_info VARCHAR(255) DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_attendance (attendance_id),
                INDEX idx_staff_date (staff_id, session_start)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS staff_leaves (
                id VARCHAR(64) PRIMARY KEY,
                staff_id INT NOT NULL,
                leave_type VARCHAR(50) NOT NULL DEFAULT 'Casual',
                start_date DATE NOT NULL,
                end_date DATE NOT NULL,
                days_count DECIMAL(4, 1) NOT NULL DEFAULT 1.0,
                reason TEXT NOT NULL,
                status VARCHAR(50) NOT NULL DEFAULT 'Pending',
                approved_by INT DEFAULT NULL,
                approval_date DATETIME DEFAULT NULL,
                rejection_reason TEXT DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_staff_status (staff_id, status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS attendance_settings (
                id VARCHAR(32) PRIMARY KEY DEFAULT 'default',
                shift_start VARCHAR(10) NOT NULL DEFAULT '09:30',
                shift_end VARCHAR(10) NOT NULL DEFAULT '18:30',
                grace_period_mins INT NOT NULL DEFAULT 15,
                half_day_hours DECIMAL(3, 1) NOT NULL DEFAULT 4.5,
                full_day_hours DECIMAL(3, 1) NOT NULL DEFAULT 8.0,
                work_days VARCHAR(100) NOT NULL DEFAULT 'Mon,Tue,Wed,Thu,Fri,Sat',
                auto_clockout_time VARCHAR(10) NOT NULL DEFAULT '23:59',
                auto_clockin_on_login TINYINT(1) NOT NULL DEFAULT 1,
                idle_threshold_seconds INT NOT NULL DEFAULT 180,
                auto_clockout_idle_minutes INT NOT NULL DEFAULT 60,
                ip_restriction_enabled TINYINT(1) NOT NULL DEFAULT 0,
                allowed_ips TEXT DEFAULT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        await pool.query(`
            INSERT IGNORE INTO attendance_settings (id, shift_start, shift_end, grace_period_mins, half_day_hours, full_day_hours, work_days, auto_clockout_time, auto_clockin_on_login, idle_threshold_seconds, auto_clockout_idle_minutes, ip_restriction_enabled)
            VALUES ('default', '09:30', '18:30', 15, 4.5, 8.0, 'Mon,Tue,Wed,Thu,Fri,Sat', '23:59', 1, 180, 60, 0)
        `);

        // Safely add missing columns to attendance_logs if existing table
        try {
            const [logCols] = await pool.query("SHOW COLUMNS FROM attendance_logs");
            const logColNames = logCols.map(c => c.Field);
            if (!logColNames.includes('first_login_time')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN first_login_time DATETIME DEFAULT NULL AFTER status").catch(() => {});
            if (!logColNames.includes('active_minutes')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN active_minutes INT NOT NULL DEFAULT 0 AFTER worked_minutes").catch(() => {});
            if (!logColNames.includes('idle_minutes')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN idle_minutes INT NOT NULL DEFAULT 0 AFTER active_minutes").catch(() => {});
            if (!logColNames.includes('system_minutes')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN system_minutes INT NOT NULL DEFAULT 0 AFTER idle_minutes").catch(() => {});
            if (!logColNames.includes('login_count')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN login_count INT NOT NULL DEFAULT 1 AFTER late_minutes").catch(() => {});
            if (!logColNames.includes('auto_clocked_in')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN auto_clocked_in TINYINT(1) NOT NULL DEFAULT 0 AFTER login_count").catch(() => {});
            if (!logColNames.includes('auto_clocked_out')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN auto_clocked_out TINYINT(1) NOT NULL DEFAULT 0 AFTER auto_clocked_in").catch(() => {});
            if (!logColNames.includes('last_activity_time')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN last_activity_time DATETIME DEFAULT NULL AFTER auto_clocked_out").catch(() => {});
            if (!logColNames.includes('requested_check_in')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN requested_check_in DATETIME DEFAULT NULL AFTER last_activity_time").catch(() => {});
            if (!logColNames.includes('requested_check_out')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN requested_check_out DATETIME DEFAULT NULL AFTER requested_check_in").catch(() => {});
            if (!logColNames.includes('regularization_status')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN regularization_status VARCHAR(50) DEFAULT 'None' AFTER requested_check_out").catch(() => {});
            if (!logColNames.includes('regularization_reason')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN regularization_reason TEXT DEFAULT NULL AFTER regularization_status").catch(() => {});
            if (!logColNames.includes('regularization_approved_by')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN regularization_approved_by INT DEFAULT NULL AFTER regularization_reason").catch(() => {});
            if (!logColNames.includes('regularization_approved_at')) await pool.query("ALTER TABLE attendance_logs ADD COLUMN regularization_approved_at DATETIME DEFAULT NULL AFTER regularization_approved_by").catch(() => {});
        } catch (e) {
            console.warn('[Migration Log Columns Error]', e.message);
        }

        // Safely add missing columns to staff_leaves
        try {
            const [leaveCols] = await pool.query("SHOW COLUMNS FROM staff_leaves");
            const leaveColNames = leaveCols.map(c => c.Field);
            if (!leaveColNames.includes('rejection_reason')) await pool.query("ALTER TABLE staff_leaves ADD COLUMN rejection_reason TEXT DEFAULT NULL").catch(() => {});
            if (!leaveColNames.includes('approved_by')) await pool.query("ALTER TABLE staff_leaves ADD COLUMN approved_by INT DEFAULT NULL").catch(() => {});
            if (!leaveColNames.includes('approval_date')) await pool.query("ALTER TABLE staff_leaves ADD COLUMN approval_date DATETIME DEFAULT NULL").catch(() => {});
            // Consolidate legacy merged staff ID 1006 -> 29
            await pool.query("UPDATE staff_leaves SET staff_id = 29 WHERE staff_id = 1006").catch(() => {});
        } catch (e) {
            console.warn('[Migration Leave Columns Error]', e.message);
        }

        // Safely add missing columns to attendance_settings
        try {
            const [settingCols] = await pool.query("SHOW COLUMNS FROM attendance_settings");
            const settingColNames = settingCols.map(c => c.Field);
            if (!settingColNames.includes('auto_clockin_on_login')) await pool.query("ALTER TABLE attendance_settings ADD COLUMN auto_clockin_on_login TINYINT(1) NOT NULL DEFAULT 1").catch(() => {});
            if (!settingColNames.includes('idle_threshold_seconds')) await pool.query("ALTER TABLE attendance_settings ADD COLUMN idle_threshold_seconds INT NOT NULL DEFAULT 180").catch(() => {});
            if (!settingColNames.includes('auto_clockout_idle_minutes')) await pool.query("ALTER TABLE attendance_settings ADD COLUMN auto_clockout_idle_minutes INT NOT NULL DEFAULT 5").catch(() => {});
        } catch (e) {
            console.warn('[Migration Settings Columns Error]', e.message);
        }

        console.log('[Migration] Attendance and sessions schema verified/migrated');

        // ─── Incentive Management System Schema ───
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS incentive_plans (
                    id VARCHAR(64) PRIMARY KEY,
                    name VARCHAR(255) NOT NULL,
                    description TEXT,
                    effective_from DATE NOT NULL,
                    effective_to DATE,
                    maximum_booking_percentage DECIMAL(5,2) NOT NULL DEFAULT 7.00,
                    gp_protection_percentage DECIMAL(5,2) NOT NULL DEFAULT 40.00,
                    status VARCHAR(50) NOT NULL DEFAULT 'Active',
                    version VARCHAR(20) NOT NULL DEFAULT '1.0',
                    created_by VARCHAR(255),
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_plan_status (status),
                    INDEX idx_plan_dates (effective_from, effective_to)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS incentive_rules (
                    id VARCHAR(64) PRIMARY KEY,
                    plan_id VARCHAR(64) NOT NULL,
                    department VARCHAR(100) NOT NULL,
                    role VARCHAR(100) NOT NULL,
                    incentive_type VARCHAR(50) NOT NULL DEFAULT 'percentage',
                    percentage DECIMAL(5,2) NOT NULL DEFAULT 0.00,
                    fixed_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    kpi_dependency TINYINT(1) NOT NULL DEFAULT 0,
                    target_dependency TINYINT(1) NOT NULL DEFAULT 0,
                    slabs_json JSON,
                    kpi_weights_json JSON,
                    kpi_multipliers_json JSON,
                    priority INT NOT NULL DEFAULT 1,
                    status VARCHAR(50) NOT NULL DEFAULT 'Active',
                    version VARCHAR(20) NOT NULL DEFAULT '1.0',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_rule_plan (plan_id),
                    INDEX idx_rule_dept_role (department, role),
                    INDEX idx_rule_status (status)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS incentive_runs (
                    id VARCHAR(64) PRIMARY KEY,
                    run_number VARCHAR(64) UNIQUE NOT NULL,
                    period_start DATE NOT NULL,
                    period_end DATE NOT NULL,
                    month_year VARCHAR(20) NOT NULL,
                    incentive_plan_id VARCHAR(64) NOT NULL,
                    incentive_plan_version VARCHAR(20) NOT NULL DEFAULT '1.0',
                    total_bookings INT NOT NULL DEFAULT 0,
                    eligible_bookings INT NOT NULL DEFAULT 0,
                    excluded_bookings INT NOT NULL DEFAULT 0,
                    total_booking_value DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    total_gross_profit DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    maximum_capacity DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    gp_protection_limit DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    total_incentive DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    status VARCHAR(50) NOT NULL DEFAULT 'DRAFT',
                    created_by VARCHAR(255),
                    lead_approved_by VARCHAR(255),
                    lead_approved_at DATETIME,
                    finance_approved_by VARCHAR(255),
                    finance_approved_at DATETIME,
                    final_approved_by VARCHAR(255),
                    final_approved_at DATETIME,
                    notes TEXT,
                    validation_flags JSON,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    finalized_at DATETIME,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_run_period (period_start, period_end),
                    INDEX idx_run_status (status),
                    INDEX idx_run_month (month_year)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS incentive_ledger (
                    id VARCHAR(64) PRIMARY KEY,
                    incentive_run_id VARCHAR(64) NOT NULL,
                    booking_id VARCHAR(64) NOT NULL,
                    booking_number INT,
                    employee_id INT NOT NULL,
                    department VARCHAR(100) NOT NULL,
                    role VARCHAR(100) NOT NULL,
                    incentive_type VARCHAR(50) NOT NULL,
                    booking_value DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    eligible_value DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    supplier_cost DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    gross_profit DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    applicable_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,
                    gross_incentive DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    kpi_score DECIMAL(5,2) NOT NULL DEFAULT 100.00,
                    kpi_multiplier DECIMAL(5,2) NOT NULL DEFAULT 1.00,
                    target_achievement DECIMAL(5,2) NOT NULL DEFAULT 100.00,
                    target_multiplier DECIMAL(5,2) NOT NULL DEFAULT 1.00,
                    bonus DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    deduction DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    adjustment DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    final_incentive DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    incentive_plan_id VARCHAR(64) NOT NULL,
                    incentive_plan_version VARCHAR(20) NOT NULL DEFAULT '1.0',
                    rule_id VARCHAR(64) NOT NULL,
                    rule_version VARCHAR(20) NOT NULL DEFAULT '1.0',
                    period VARCHAR(20) NOT NULL,
                    status VARCHAR(50) NOT NULL DEFAULT 'CALCULATED',
                    calculation_trace JSON,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uk_run_booking_employee_rule (incentive_run_id, booking_id, employee_id, rule_id),
                    INDEX idx_ledger_run (incentive_run_id),
                    INDEX idx_ledger_booking (booking_id),
                    INDEX idx_ledger_employee (employee_id),
                    INDEX idx_ledger_period (period),
                    INDEX idx_ledger_status (status)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS incentive_employee_summaries (
                    id VARCHAR(64) PRIMARY KEY,
                    incentive_run_id VARCHAR(64) NOT NULL,
                    employee_id INT NOT NULL,
                    department VARCHAR(100) NOT NULL,
                    role VARCHAR(100) NOT NULL,
                    month_year VARCHAR(20) NOT NULL,
                    eligible_business DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    booking_count INT NOT NULL DEFAULT 0,
                    monthly_target DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    target_achievement_pct DECIMAL(5,2) NOT NULL DEFAULT 0.00,
                    target_slab_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,
                    kpi_score DECIMAL(5,2) NOT NULL DEFAULT 100.00,
                    kpi_multiplier DECIMAL(5,2) NOT NULL DEFAULT 1.00,
                    base_incentive DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    kpi_adjustment DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    target_adjustment DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    performance_bonus DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    deduction DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    manual_adjustment DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    reversal DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    final_payable DECIMAL(12,2) NOT NULL DEFAULT 0.00,
                    approval_status VARCHAR(50) NOT NULL DEFAULT 'PENDING',
                    payment_status VARCHAR(50) NOT NULL DEFAULT 'UNPAID',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uk_emp_run (incentive_run_id, employee_id),
                    INDEX idx_summary_run (incentive_run_id),
                    INDEX idx_summary_employee (employee_id),
                    INDEX idx_summary_month (month_year),
                    INDEX idx_summary_status (approval_status, payment_status)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS incentive_adjustments (
                    id VARCHAR(64) PRIMARY KEY,
                    employee_id INT NOT NULL,
                    booking_id VARCHAR(64),
                    incentive_run_id VARCHAR(64),
                    original_ledger_id VARCHAR(64),
                    adjustment_type VARCHAR(50) NOT NULL,
                    amount DECIMAL(10,2) NOT NULL,
                    reason TEXT NOT NULL,
                    supporting_document VARCHAR(500),
                    created_by VARCHAR(255) NOT NULL,
                    approved_by VARCHAR(255),
                    status VARCHAR(50) NOT NULL DEFAULT 'PENDING_APPROVAL',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_adj_employee (employee_id),
                    INDEX idx_adj_booking (booking_id),
                    INDEX idx_adj_run (incentive_run_id),
                    INDEX idx_adj_status (status)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS incentive_payouts (
                    id VARCHAR(64) PRIMARY KEY,
                    batch_number VARCHAR(64) NOT NULL,
                    incentive_run_id VARCHAR(64) NOT NULL,
                    employee_id INT NOT NULL,
                    amount DECIMAL(12,2) NOT NULL,
                    payment_status VARCHAR(50) NOT NULL DEFAULT 'PENDING',
                    payment_reference VARCHAR(100),
                    payment_date DATE,
                    payment_method VARCHAR(50) DEFAULT 'Bank Transfer',
                    processed_by VARCHAR(255),
                    notes TEXT,
                    is_locked TINYINT(1) NOT NULL DEFAULT 0,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_payout_batch (batch_number),
                    INDEX idx_payout_run (incentive_run_id),
                    INDEX idx_payout_employee (employee_id),
                    INDEX idx_payout_status (payment_status)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS incentive_disputes (
                    id VARCHAR(64) PRIMARY KEY,
                    employee_id INT NOT NULL,
                    incentive_run_id VARCHAR(64) NOT NULL,
                    ledger_id VARCHAR(64),
                    reason TEXT NOT NULL,
                    status VARCHAR(50) NOT NULL DEFAULT 'SUBMITTED',
                    resolution_notes TEXT,
                    resolved_by VARCHAR(255),
                    resolved_at DATETIME,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_dispute_emp (employee_id),
                    INDEX idx_dispute_run (incentive_run_id),
                    INDEX idx_dispute_status (status)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS incentive_booking_overrides (
                    id VARCHAR(64) PRIMARY KEY,
                    booking_id VARCHAR(64) NOT NULL,
                    reason TEXT NOT NULL,
                    override_by VARCHAR(255) NOT NULL,
                    approved_by VARCHAR(255),
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_override_booking (booking_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS staff_monthly_targets (
                    id VARCHAR(64) PRIMARY KEY,
                    staff_id INT NOT NULL,
                    month_year VARCHAR(20) NOT NULL,
                    target_amount DECIMAL(12,2) NOT NULL DEFAULT 500000.00,
                    target_bookings INT NOT NULL DEFAULT 5,
                    notes VARCHAR(255) DEFAULT NULL,
                    created_by VARCHAR(255) DEFAULT 'Super Admin',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uk_staff_month (staff_id, month_year),
                    INDEX idx_target_month (month_year),
                    INDEX idx_target_staff (staff_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            console.log('[Migration] Incentive management system & staff targets schema verified');
        } catch (errIncentives) {
            console.warn('[Migration Incentive Schema Notice]', errIncentives.message);
        }

        // ─── GST Invoicing: document_sequences table & invoice columns ───
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS document_sequences (
                    id VARCHAR(64) PRIMARY KEY,
                    doc_type VARCHAR(50) NOT NULL,
                    financial_year VARCHAR(10) NOT NULL,
                    prefix VARCHAR(20) NOT NULL,
                    current_number INT NOT NULL DEFAULT 0,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uq_type_fy (doc_type, financial_year)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);

            const gstInvoiceCols = [
                "ADD COLUMN IF NOT EXISTS invoice_no VARCHAR(50) DEFAULT NULL",
                "ADD COLUMN IF NOT EXISTS financial_year VARCHAR(10) DEFAULT NULL",
                "ADD COLUMN IF NOT EXISTS sequence_number INT DEFAULT NULL",
                "ADD COLUMN IF NOT EXISTS is_locked TINYINT DEFAULT 0",
                "ADD COLUMN IF NOT EXISTS place_of_supply VARCHAR(100) DEFAULT 'Maharashtra'",
                "ADD COLUMN IF NOT EXISTS place_of_supply_code VARCHAR(10) DEFAULT '27'",
                "ADD COLUMN IF NOT EXISTS reverse_charge VARCHAR(10) DEFAULT 'No'",
                "ADD COLUMN IF NOT EXISTS original_invoice_id VARCHAR(255) DEFAULT NULL",
                "ADD COLUMN IF NOT EXISTS original_invoice_no VARCHAR(50) DEFAULT NULL",
                "ADD COLUMN IF NOT EXISTS credit_reason TEXT DEFAULT NULL",
                "ADD COLUMN IF NOT EXISTS copy_type VARCHAR(50) DEFAULT 'ORIGINAL FOR RECIPIENT'",
                "ADD COLUMN IF NOT EXISTS is_gst TINYINT DEFAULT 1",
                "ADD COLUMN IF NOT EXISTS client_gst VARCHAR(50) DEFAULT NULL",
                "ADD COLUMN IF NOT EXISTS gst_type VARCHAR(20) DEFAULT 'CGST_SGST'",
                "ADD COLUMN IF NOT EXISTS field_labels TEXT DEFAULT NULL"
            ];
            for (const colDef of gstInvoiceCols) {
                try { await pool.query(`ALTER TABLE invoices ${colDef}`); } catch (e) { /* ignore duplicate */ }
            }
            try { await pool.query("ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS hsn_sac VARCHAR(20) DEFAULT '996601'"); } catch(e) { /* ignore */ }
            try { await pool.query("ALTER TABLE invoice_items ALTER COLUMN hsn_sac SET DEFAULT '996601'"); } catch(e) { /* ignore */ }
            try { await pool.query("ALTER TABLE invoices ADD UNIQUE KEY uq_invoice_no (invoice_no)"); } catch(e) { /* ignore if exists */ }
            try { await pool.query("ALTER TABLE invoices ADD UNIQUE KEY uq_fy_doc_seq (document_type, financial_year, sequence_number)"); } catch(e) { /* ignore if exists */ }
            console.log('[Migration] Invoicing GST schema, sequences & unique constraints verified');
        } catch (errInvoices) {
            console.warn('[Migration Invoicing Notice]', errInvoices.message);
        }

        // ─── Car Rental Payments & Reviews ───
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS car_booking_payments (
                    id VARCHAR(64) PRIMARY KEY,
                    booking_id VARCHAR(64) NOT NULL,
                    amount DECIMAL(10, 2) NOT NULL,
                    payment_date DATE NOT NULL,
                    payment_method VARCHAR(50) NOT NULL,
                    transaction_reference VARCHAR(100) DEFAULT NULL,
                    type VARCHAR(20) NOT NULL DEFAULT 'Payment',
                    status VARCHAR(20) NOT NULL DEFAULT 'Verified',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS car_reviews (
                    id VARCHAR(64) PRIMARY KEY,
                    booking_id VARCHAR(64) NOT NULL,
                    driver_rating INT NOT NULL DEFAULT 5,
                    vehicle_rating INT NOT NULL DEFAULT 5,
                    cleanliness_rating INT NOT NULL DEFAULT 5,
                    overall_rating INT NOT NULL DEFAULT 5,
                    comments TEXT DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            console.log('[Migration] Car rental payments and reviews verified');
        } catch (errCar) {
            console.warn('[Migration Car Rental Notice]', errCar.message);
        }

        // ─── Inventory Slots, Expenses, Report History & Offer Banners ───
        try {
            await pool.query(`
                CREATE TABLE IF NOT EXISTS inventory_slots (
                    id VARCHAR(128) PRIMARY KEY,
                    date VARCHAR(20) NOT NULL,
                    asset_id VARCHAR(64) NOT NULL DEFAULT 'all',
                    asset_type VARCHAR(20) NOT NULL DEFAULT 'Tour',
                    is_blocked TINYINT(1) NOT NULL DEFAULT 0,
                    price DECIMAL(10, 2) NOT NULL DEFAULT 0,
                    capacity INT NOT NULL DEFAULT 0,
                    booked INT NOT NULL DEFAULT 0,
                    notes TEXT DEFAULT NULL,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_date_asset (date, asset_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS expenses (
                    id VARCHAR(64) PRIMARY KEY,
                    title VARCHAR(255) NOT NULL,
                    category VARCHAR(100) NOT NULL DEFAULT 'Other',
                    amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                    date DATE NOT NULL,
                    paymentMethod VARCHAR(50) NOT NULL DEFAULT 'UPI',
                    status VARCHAR(20) NOT NULL DEFAULT 'Pending',
                    notes TEXT DEFAULT NULL,
                    receiptUrl TEXT DEFAULT NULL,
                    created_by VARCHAR(255) DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS report_history (
                    id VARCHAR(64) PRIMARY KEY,
                    report_type VARCHAR(100) NOT NULL,
                    file_name VARCHAR(255) NOT NULL,
                    file_format VARCHAR(20) NOT NULL DEFAULT 'csv',
                    record_count INT NOT NULL DEFAULT 0,
                    file_size_kb DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                    generated_by VARCHAR(255) NOT NULL DEFAULT 'Admin',
                    filters_applied LONGTEXT DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_report_type (report_type),
                    INDEX idx_created_at (created_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS offer_banners (
                    id VARCHAR(255) PRIMARY KEY,
                    title VARCHAR(255) NOT NULL,
                    subtitle VARCHAR(500),
                    imageUrl LONGTEXT NOT NULL,
                    linkUrl VARCHAR(500) DEFAULT '/packages',
                    badgeText VARCHAR(100),
                    tagList VARCHAR(255),
                    sortOrder INT DEFAULT 0,
                    isActive TINYINT(1) DEFAULT 1,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS hotel_availability_requests (
                    id VARCHAR(64) PRIMARY KEY,
                    hotel_id VARCHAR(64) DEFAULT NULL,
                    hotel_name VARCHAR(255) NOT NULL,
                    hotel_email VARCHAR(255) DEFAULT NULL,
                    hotel_phone VARCHAR(64) DEFAULT NULL,
                    proposal_id VARCHAR(64) DEFAULT NULL,
                    lead_id VARCHAR(64) DEFAULT NULL,
                    guest_name VARCHAR(255) DEFAULT NULL,
                    destination VARCHAR(255) DEFAULT NULL,
                    check_in_date DATE DEFAULT NULL,
                    check_out_date DATE DEFAULT NULL,
                    room_category VARCHAR(128) DEFAULT NULL,
                    room_count INT DEFAULT 1,
                    meal_plan VARCHAR(64) DEFAULT 'CP (Breakfast)',
                    adults INT DEFAULT 2,
                    children INT DEFAULT 0,
                    status VARCHAR(64) DEFAULT 'Pending',
                    token VARCHAR(64) NOT NULL,
                    hotel_notes TEXT DEFAULT NULL,
                    agent_notes TEXT DEFAULT NULL,
                    offered_alternative TEXT DEFAULT NULL,
                    responded_by VARCHAR(255) DEFAULT NULL,
                    responded_at DATETIME DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_token (token),
                    INDEX idx_proposal (proposal_id),
                    INDEX idx_status (status)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS availability_rfqs (
                    id VARCHAR(64) PRIMARY KEY,
                    booking_id VARCHAR(64) NOT NULL,
                    service_type VARCHAR(32) NOT NULL,
                    title VARCHAR(255) DEFAULT NULL,
                    destination VARCHAR(255) DEFAULT NULL,
                    start_date DATE DEFAULT NULL,
                    end_date DATE DEFAULT NULL,
                    summary_lines JSON DEFAULT NULL,
                    notes TEXT DEFAULT NULL,
                    status VARCHAR(16) DEFAULT 'Open',
                    awarded_invite_id VARCHAR(64) DEFAULT NULL,
                    created_by VARCHAR(255) DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_rfq_booking (booking_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            await pool.query(`
                CREATE TABLE IF NOT EXISTS availability_rfq_invites (
                    id VARCHAR(64) PRIMARY KEY,
                    rfq_id VARCHAR(64) NOT NULL,
                    vendor_id VARCHAR(64) DEFAULT NULL,
                    vendor_name VARCHAR(255) NOT NULL,
                    vendor_email VARCHAR(255) DEFAULT NULL,
                    vendor_phone VARCHAR(64) DEFAULT NULL,
                    token VARCHAR(64) NOT NULL,
                    status VARCHAR(24) DEFAULT 'Sent',
                    quoted_price DECIMAL(12,2) DEFAULT NULL,
                    price_basis VARCHAR(24) DEFAULT 'Total',
                    vendor_remark TEXT DEFAULT NULL,
                    responded_by VARCHAR(255) DEFAULT NULL,
                    email_status VARCHAR(16) DEFAULT NULL,
                    email_error VARCHAR(500) DEFAULT NULL,
                    sent_at DATETIME DEFAULT NULL,
                    viewed_at DATETIME DEFAULT NULL,
                    responded_at DATETIME DEFAULT NULL,
                    expires_at DATETIME DEFAULT NULL,
                    reminder_count INT DEFAULT 0,
                    UNIQUE KEY uq_invite_token (token),
                    INDEX idx_invite_rfq (rfq_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            // Clean up expired OTPs older than 1 hour
            await pool.query(`DELETE FROM otp_tokens WHERE expires_at < NOW() - INTERVAL 1 HOUR`).catch(() => {});
            await pool.query(`
                CREATE TABLE IF NOT EXISTS ai_request_logs (
                    id VARCHAR(64) PRIMARY KEY,
                    task_type VARCHAR(64) NOT NULL DEFAULT 'completion',
                    requested_model VARCHAR(160) DEFAULT NULL,
                    used_model VARCHAR(160) DEFAULT NULL,
                    provider VARCHAR(40) NOT NULL DEFAULT 'openrouter',
                    status ENUM('success','repaired_json','fallback','rate_limited','error') NOT NULL DEFAULT 'success',
                    http_status INT DEFAULT NULL,
                    latency_ms INT DEFAULT NULL,
                    prompt_chars INT DEFAULT 0,
                    response_chars INT DEFAULT 0,
                    used_fallback TINYINT(1) DEFAULT 0,
                    error_message TEXT DEFAULT NULL,
                    request_preview VARCHAR(500) DEFAULT NULL,
                    response_preview VARCHAR(500) DEFAULT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    INDEX idx_ai_logs_created (created_at),
                    INDEX idx_ai_logs_model (used_model),
                    INDEX idx_ai_logs_status (status)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            console.log('[Migration] Inventory, expenses, reports, hotel availability, ai_request_logs & offer banners schema verified');
        } catch (errMisc) {
            console.warn('[Migration Misc Notice]', errMisc.message);
        }

        // ─── Unified Customer 360° Hub (Portal ↔ CRM Bridge & Visa Review Audit) ───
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
            try {
                await pool.query(`ALTER TABLE customer_users ADD COLUMN IF NOT EXISTS crm_customer_id VARCHAR(64) DEFAULT NULL`);
                await pool.query(`ALTER TABLE customer_users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP NULL DEFAULT NULL`);
            } catch (_) {
                try { await pool.query(`ALTER TABLE customer_users ADD COLUMN crm_customer_id VARCHAR(64) DEFAULT NULL`); } catch (_) {}
                try { await pool.query(`ALTER TABLE customer_users ADD COLUMN last_login_at TIMESTAMP NULL DEFAULT NULL`); } catch (_) {}
            }
            try {
                await pool.query(`ALTER TABLE customer_users ADD INDEX IF NOT EXISTS idx_cu_crm_customer_id (crm_customer_id)`);
            } catch (_) {
                try { await pool.query(`ALTER TABLE customer_users ADD INDEX idx_cu_crm_customer_id (crm_customer_id)`); } catch (_) {}
            }

            await pool.query(`
                UPDATE customer_users cu
                JOIN (
                    SELECT LOWER(TRIM(email)) AS norm_email, MIN(id) AS crm_id, COUNT(*) AS cnt
                    FROM customers
                    WHERE email IS NOT NULL AND TRIM(email) != ''
                    GROUP BY LOWER(TRIM(email))
                    HAVING cnt = 1
                ) c ON LOWER(TRIM(cu.email)) = c.norm_email
                SET cu.crm_customer_id = c.crm_id
                WHERE cu.crm_customer_id IS NULL OR cu.crm_customer_id = ''
            `).catch(() => {});

            try {
                await pool.query(`ALTER TABLE visa_application_documents ADD COLUMN IF NOT EXISTS reviewed_by VARCHAR(255) DEFAULT NULL`);
                await pool.query(`ALTER TABLE visa_application_documents ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP NULL DEFAULT NULL`);
            } catch (_) {
                try { await pool.query(`ALTER TABLE visa_application_documents ADD COLUMN reviewed_by VARCHAR(255) DEFAULT NULL`); } catch (_) {}
                try { await pool.query(`ALTER TABLE visa_application_documents ADD COLUMN reviewed_at TIMESTAMP NULL DEFAULT NULL`); } catch (_) {}
            }
            console.log('[Migration] Unified Customer 360 bridge & visa document review columns verified');
        } catch (errPortalBridge) {
            console.warn('[Migration Portal Bridge Notice]', errPortalBridge.message);
        }

        await runWhatsAppMigrations(pool);
        console.log('[Migration] All consolidated startup migrations completed successfully.');
    } catch (err) {
        console.error('[Migration Error]', err.message);
    }
}
