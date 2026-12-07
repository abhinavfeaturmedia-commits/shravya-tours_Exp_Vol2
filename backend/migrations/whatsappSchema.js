/**
 * WhatsApp CRM Schema Migrations (MySQL / InnoDB utf8mb4)
 *
 * All tables use `utf8mb4_unicode_ci` so emojis, multilingual scripts,
 * and special symbols in WhatsApp chats persist cleanly.
 */

export async function runWhatsAppMigrations(pool) {
    const safeAlter = async (sql) => {
        try {
            await pool.query(sql);
        } catch (_) {
            // Ignore duplicate column / index errors on older MySQL versions
        }
    };

    // 1. WhatsApp Configuration (singleton / multi-WABA ready)
    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_configs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            enabled TINYINT(1) NOT NULL DEFAULT 0,
            provider VARCHAR(32) NOT NULL DEFAULT 'meta',
            phone_number_id VARCHAR(64) DEFAULT NULL,
            waba_id VARCHAR(64) DEFAULT NULL,
            meta_app_id VARCHAR(64) DEFAULT NULL,
            display_phone_number VARCHAR(50) DEFAULT NULL,
            verified_name VARCHAR(255) DEFAULT NULL,
            verify_token VARCHAR(255) DEFAULT NULL,
            access_token_enc TEXT DEFAULT NULL,
            app_secret_enc TEXT DEFAULT NULL,
            default_country_code VARCHAR(10) NOT NULL DEFAULT '91',
            default_greeting TEXT DEFAULT NULL,
            auto_create_leads TINYINT(1) NOT NULL DEFAULT 1,
            ai_auto_parse_leads TINYINT(1) NOT NULL DEFAULT 1,
            quality_rating VARCHAR(32) DEFAULT NULL,
            messaging_limit VARCHAR(64) DEFAULT NULL,
            last_health_check_at TIMESTAMP NULL DEFAULT NULL,
            last_webhook_at TIMESTAMP NULL DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_wa_phone_number_id (phone_number_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 2. WhatsApp Contacts (deduplicated by phone_e164 or bsuid, bridged to CRM customers & leads)
    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_contacts (
            id VARCHAR(64) PRIMARY KEY,
            phone_e164 VARCHAR(32) DEFAULT NULL,
            phone_last10 VARCHAR(16) DEFAULT NULL,
            bsuid VARCHAR(128) DEFAULT NULL,
            wa_username VARCHAR(128) DEFAULT NULL,
            profile_name VARCHAR(255) DEFAULT NULL,
            display_name VARCHAR(255) DEFAULT NULL,
            email VARCHAR(255) DEFAULT NULL,
            customer_id VARCHAR(64) DEFAULT NULL,
            lead_id VARCHAR(64) DEFAULT NULL,
            tags JSON DEFAULT NULL,
            custom_fields JSON DEFAULT NULL,
            notes TEXT DEFAULT NULL,
            opted_out TINYINT(1) NOT NULL DEFAULT 0,
            last_inbound_at TIMESTAMP NULL DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_wa_contact_phone (phone_e164),
            UNIQUE KEY uniq_wa_contact_bsuid (bsuid),
            INDEX idx_wa_contact_last10 (phone_last10),
            INDEX idx_wa_contact_customer (customer_id),
            INDEX idx_wa_contact_lead (lead_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 3. WhatsApp Conversations (strictly 1 conversation per contact via UNIQUE KEY)
    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_conversations (
            id VARCHAR(64) PRIMARY KEY,
            wa_contact_id VARCHAR(64) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'Open',
            priority VARCHAR(24) NOT NULL DEFAULT 'Medium',
            assigned_staff_id INT DEFAULT NULL,
            lead_id VARCHAR(64) DEFAULT NULL,
            booking_id VARCHAR(64) DEFAULT NULL,
            unread_count INT NOT NULL DEFAULT 0,
            last_message_preview VARCHAR(500) DEFAULT NULL,
            last_message_direction VARCHAR(16) DEFAULT NULL,
            last_message_at TIMESTAMP NULL DEFAULT NULL,
            last_inbound_at TIMESTAMP NULL DEFAULT NULL,
            window_expires_at TIMESTAMP NULL DEFAULT NULL,
            ai_enabled TINYINT(1) NOT NULL DEFAULT 1,
            ai_paused_by_human TINYINT(1) NOT NULL DEFAULT 0,
            ai_reply_count INT NOT NULL DEFAULT 0,
            ai_handoff_summary TEXT DEFAULT NULL,
            tags JSON DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_wa_conv_contact (wa_contact_id),
            INDEX idx_wa_conv_status (status),
            INDEX idx_wa_conv_assigned (assigned_staff_id),
            INDEX idx_wa_conv_last_msg (last_message_at),
            INDEX idx_wa_conv_lead (lead_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 4. WhatsApp Messages (idempotent by wamid)
    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_messages (
            id VARCHAR(64) PRIMARY KEY,
            conversation_id VARCHAR(64) NOT NULL,
            wamid VARCHAR(191) DEFAULT NULL,
            direction VARCHAR(16) NOT NULL DEFAULT 'inbound',
            sender_type VARCHAR(24) NOT NULL DEFAULT 'customer',
            staff_id INT DEFAULT NULL,
            staff_name VARCHAR(255) DEFAULT NULL,
            message_type VARCHAR(32) NOT NULL DEFAULT 'text',
            body TEXT DEFAULT NULL,
            media_url VARCHAR(500) DEFAULT NULL,
            media_mime VARCHAR(128) DEFAULT NULL,
            media_filename VARCHAR(255) DEFAULT NULL,
            meta_media_id VARCHAR(128) DEFAULT NULL,
            reply_to_wamid VARCHAR(191) DEFAULT NULL,
            interactive_payload JSON DEFAULT NULL,
            reactions JSON DEFAULT NULL,
            template_name VARCHAR(255) DEFAULT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'sent',
            error_code VARCHAR(64) DEFAULT NULL,
            error_message TEXT DEFAULT NULL,
            is_internal_note TINYINT(1) NOT NULL DEFAULT 0,
            ai_generated TINYINT(1) NOT NULL DEFAULT 0,
            broadcast_id VARCHAR(64) DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_wa_msg_wamid (wamid),
            INDEX idx_wa_msg_conv_created (conversation_id, created_at),
            INDEX idx_wa_msg_broadcast (broadcast_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 5. Synced Meta Message Templates
    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_templates (
            id VARCHAR(64) PRIMARY KEY,
            meta_template_id VARCHAR(128) DEFAULT NULL,
            name VARCHAR(255) NOT NULL,
            language VARCHAR(32) NOT NULL DEFAULT 'en',
            category VARCHAR(32) NOT NULL DEFAULT 'UTILITY',
            status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
            rejected_reason TEXT DEFAULT NULL,
            components JSON DEFAULT NULL,
            last_synced_at TIMESTAMP NULL DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_wa_tpl_name_lang (name, language)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 6. Quick Replies (/canned slash responses)
    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_quick_replies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            shortcut VARCHAR(64) NOT NULL,
            title VARCHAR(255) NOT NULL,
            category VARCHAR(64) NOT NULL DEFAULT 'General',
            body TEXT NOT NULL,
            media_url VARCHAR(500) DEFAULT NULL,
            created_by INT DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_wa_qr_shortcut (shortcut)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 7. Broadcast Campaigns & Per-Recipient Delivery Tracking
    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_broadcasts (
            id VARCHAR(64) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            template_id VARCHAR(64) DEFAULT NULL,
            template_name VARCHAR(255) NOT NULL,
            template_language VARCHAR(32) NOT NULL DEFAULT 'en',
            audience_filter JSON DEFAULT NULL,
            variable_mapping JSON DEFAULT NULL,
            header_media_url VARCHAR(500) DEFAULT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'Draft',
            scheduled_at TIMESTAMP NULL DEFAULT NULL,
            started_at TIMESTAMP NULL DEFAULT NULL,
            completed_at TIMESTAMP NULL DEFAULT NULL,
            total_count INT NOT NULL DEFAULT 0,
            sent_count INT NOT NULL DEFAULT 0,
            delivered_count INT NOT NULL DEFAULT 0,
            read_count INT NOT NULL DEFAULT 0,
            replied_count INT NOT NULL DEFAULT 0,
            failed_count INT NOT NULL DEFAULT 0,
            created_by INT DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_wa_bcast_status_sched (status, scheduled_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_broadcast_recipients (
            id VARCHAR(64) PRIMARY KEY,
            broadcast_id VARCHAR(64) NOT NULL,
            wa_contact_id VARCHAR(64) NOT NULL,
            phone_e164 VARCHAR(32) NOT NULL,
            resolved_vars JSON DEFAULT NULL,
            wamid VARCHAR(191) DEFAULT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            replied TINYINT(1) NOT NULL DEFAULT 0,
            error_message TEXT DEFAULT NULL,
            sent_at TIMESTAMP NULL DEFAULT NULL,
            delivered_at TIMESTAMP NULL DEFAULT NULL,
            read_at TIMESTAMP NULL DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_wa_bcast_rec (broadcast_id, wa_contact_id),
            INDEX idx_wa_bcast_rec_wamid (wamid),
            INDEX idx_wa_bcast_rec_status (broadcast_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 8. Rule-Based Automations & Logs
    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_automations (
            id VARCHAR(64) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            description TEXT DEFAULT NULL,
            trigger_type VARCHAR(64) NOT NULL,
            trigger_config JSON DEFAULT NULL,
            steps JSON NOT NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 0,
            run_count INT NOT NULL DEFAULT 0,
            last_run_at TIMESTAMP NULL DEFAULT NULL,
            created_by INT DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_wa_auto_active_trigger (is_active, trigger_type)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_automation_pending (
            id VARCHAR(64) PRIMARY KEY,
            automation_id VARCHAR(64) NOT NULL,
            conversation_id VARCHAR(64) NOT NULL,
            wa_contact_id VARCHAR(64) NOT NULL,
            next_step_index INT NOT NULL DEFAULT 0,
            waiting_for_reply TINYINT(1) NOT NULL DEFAULT 0,
            resume_at TIMESTAMP NULL DEFAULT NULL,
            locked_until TIMESTAMP NULL DEFAULT NULL,
            context_vars JSON DEFAULT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_wa_auto_pend_due (status, resume_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_automation_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            automation_id VARCHAR(64) NOT NULL,
            conversation_id VARCHAR(64) DEFAULT NULL,
            wa_contact_id VARCHAR(64) DEFAULT NULL,
            trigger_type VARCHAR(64) DEFAULT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'success',
            summary TEXT DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_wa_auto_log_auto (automation_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 9. Interactive Visual Button Flows & Runtime State
    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_flows (
            id VARCHAR(64) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            description TEXT DEFAULT NULL,
            trigger_type VARCHAR(64) NOT NULL DEFAULT 'keyword_match',
            trigger_keywords JSON DEFAULT NULL,
            nodes JSON NOT NULL,
            edges JSON DEFAULT NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 0,
            run_count INT NOT NULL DEFAULT 0,
            created_by INT DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_flow_runs (
            id VARCHAR(64) PRIMARY KEY,
            flow_id VARCHAR(64) NOT NULL,
            conversation_id VARCHAR(64) NOT NULL,
            wa_contact_id VARCHAR(64) NOT NULL,
            current_node_key VARCHAR(128) NOT NULL,
            waiting_for VARCHAR(32) DEFAULT NULL,
            vars JSON DEFAULT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'active',
            expires_at TIMESTAMP NULL DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_wa_flow_run_conv (conversation_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // 10. AI Concierge Config, Travel Knowledge Base & Usage Logs
    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_ai_configs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            is_active TINYINT(1) NOT NULL DEFAULT 0,
            auto_reply_enabled TINYINT(1) NOT NULL DEFAULT 0,
            use_crm_openrouter TINYINT(1) NOT NULL DEFAULT 1,
            model_id VARCHAR(128) DEFAULT NULL,
            system_prompt TEXT DEFAULT NULL,
            max_replies_per_conversation INT NOT NULL DEFAULT 5,
            rate_limit_per_minute INT NOT NULL DEFAULT 25,
            handoff_staff_id INT DEFAULT NULL,
            include_packages_catalog TINYINT(1) NOT NULL DEFAULT 1,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_ai_knowledge_docs (
            id VARCHAR(64) PRIMARY KEY,
            title VARCHAR(255) NOT NULL,
            category VARCHAR(64) NOT NULL DEFAULT 'FAQ',
            content TEXT NOT NULL,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FULLTEXT KEY ft_wa_ai_kb (title, content)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `).catch(async () => {
        // Fallback if MySQL engine rejects FULLTEXT on older setup
        await pool.query(`
            CREATE TABLE IF NOT EXISTS wa_ai_knowledge_docs (
                id VARCHAR(64) PRIMARY KEY,
                title VARCHAR(255) NOT NULL,
                category VARCHAR(64) NOT NULL DEFAULT 'FAQ',
                content TEXT NOT NULL,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
    });

    await pool.query(`
        CREATE TABLE IF NOT EXISTS wa_ai_usage_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            conversation_id VARCHAR(64) DEFAULT NULL,
            mode VARCHAR(32) NOT NULL DEFAULT 'draft',
            model_id VARCHAR(128) DEFAULT NULL,
            prompt_tokens INT NOT NULL DEFAULT 0,
            completion_tokens INT NOT NULL DEFAULT 0,
            total_tokens INT NOT NULL DEFAULT 0,
            handoff_triggered TINYINT(1) NOT NULL DEFAULT 0,
            latency_ms INT DEFAULT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_wa_ai_usage_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Seed default quick replies if table is empty
    const [qrRows] = await pool.query('SELECT COUNT(*) AS cnt FROM wa_quick_replies');
    if (qrRows[0]?.cnt === 0) {
        await pool.query(`
            INSERT INTO wa_quick_replies (shortcut, title, category, body) VALUES
            ('welcome', 'Warm Welcome Greeting', 'Greetings', 'Namaste {{name}}! 🙏 Welcome to Shrawello Travel Hub. How can we help plan your dream trip today?'),
            ('details', 'Ask Trip Requirements', 'Qualification', 'To craft the best itinerary for you, could you please share:\n1. Preferred destination\n2. Travel dates & nights\n3. Number of adults & children\n4. Departure city?'),
            ('quote', 'Itinerary Ready Note', 'Quotes', 'Hi {{name}}! ✨ Your customized travel quote & day-by-day itinerary are ready. Let us know if you would like any hotel or sightseeing tweaks!'),
            ('payment', 'Booking Confirmation & Payment', 'Payments', 'Thank you {{name}}! You can review your booking and upload payment confirmation securely on your Shrawello portal anytime.'),
            ('driver', 'Pre-Trip Driver Details', 'Operations', 'Namaste {{name}}! 🚗 Your trip transport is confirmed. Our team has shared your driver & cab details—reach out anytime on our 24/7 concierge!')
        `);
    }

    // Seed default AI config row if empty
    const [aiRows] = await pool.query('SELECT COUNT(*) AS cnt FROM wa_ai_configs');
    if (aiRows[0]?.cnt === 0) {
        await pool.query(`
            INSERT INTO wa_ai_configs (is_active, auto_reply_enabled, use_crm_openrouter, system_prompt, max_replies_per_conversation, rate_limit_per_minute, include_packages_catalog)
            VALUES (1, 0, 1, 'You are Shrawello Travel Hub''s friendly WhatsApp Travel Concierge. Be warm, concise, and helpful. Answer strictly using the verified company knowledge base and tour packages provided. Never invent prices or availability. If a traveler wants a custom quote, special discount, or human help, end your reply cleanly with [HANDOFF] so a travel expert takes over.', 5, 25, 1)
        `);
    }

    // Seed sample travel knowledge doc if empty
    const [kbRows] = await pool.query('SELECT COUNT(*) AS cnt FROM wa_ai_knowledge_docs');
    if (kbRows[0]?.cnt === 0) {
        await pool.query(`
            INSERT INTO wa_ai_knowledge_docs (id, title, category, content) VALUES
            ('kb-policies-1', 'Shrawello Booking, Inclusion & Support Policies', 'Policies', 'All Shrawello curated holiday packages include verified hotel stays with daily breakfast, private sanitized cab transfers (fuel, tolls, parking & driver allowance included), 24/7 On-Trip WhatsApp Concierge, and flexible rescheduling options. Bookings require an advance deposit via UPI/Bank Transfer/Razorpay, with balance payable prior to travel.')
        `);
    }

    // Ensure singleton config row exists so settings reads are consistent
    const [cfgRows] = await pool.query('SELECT COUNT(*) AS cnt FROM wa_configs');
    if (cfgRows[0]?.cnt === 0) {
        await pool.query(`INSERT INTO wa_configs (enabled, provider, default_country_code, default_greeting) VALUES (0, 'meta', '91', 'Hello! Thank you for choosing SHRAWELLO Travel Hub.')`);
    }

    await safeAlter(`ALTER TABLE leads ADD INDEX idx_leads_whatsapp (whatsapp)`);
    console.log('[Migration] WhatsApp CRM tables (wa_*) verified/created');
}
