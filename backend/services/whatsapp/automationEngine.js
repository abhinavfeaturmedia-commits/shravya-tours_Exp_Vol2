/**
 * WhatsApp Automation, Visual Button Flow & AI Travel Concierge Engine
 *
 * Runs cleanly on inbound messages:
 * 1. Advances any active Interactive Button Flow (`wa_flow_runs`)
 * 2. Starts a matching Visual Flow on keyword / first inbound
 * 3. Evaluates Rule Automations (`wa_automations`) & resumes wait_for_reply
 * 4. Runs Free OpenRouter AI Travel Concierge if active, unpaused, and under caps
 */

import crypto from 'crypto';
import { sendAndStoreWhatsAppMessage, emitWaEvent } from './messageService.js';

const _aiAccountBurstWindow = []; // timestamps in ms for 1-minute account rate cap

function interpolateVars(template, vars = {}) {
    return String(template || '').replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, key) => {
        const cleanKey = key.replace(/^vars\./, '');
        return vars[cleanKey] !== undefined && vars[cleanKey] !== null ? String(vars[cleanKey]) : '';
    });
}

function parseJsonSafe(val, fallback) {
    if (!val) return fallback;
    if (typeof val !== 'string') return val;
    try { return JSON.parse(val); } catch { return fallback; }
}

/**
 * Advances or initiates an Interactive Visual Flow (`wa_flows`).
 * Returns `true` if a flow handled this turn (so AI won't double-reply on top of buttons).
 */
export async function runInboundFlows(pool, {
    conversation,
    contact,
    inboundText = '',
    interactiveReplyId = null,
    interactiveReplyTitle = '',
    isFirstInbound = false,
    eventBus = null,
}) {
    const varsBase = {
        name: contact.display_name || contact.profile_name || 'Traveler',
        phone: contact.phone_e164 ? `+${contact.phone_e164}` : '',
    };

    // 1. Check for an active waiting flow run on this conversation
    const [activeRuns] = await pool.query(
        `SELECT r.*, f.nodes, f.name AS flow_name
         FROM wa_flow_runs r
         JOIN wa_flows f ON r.flow_id = f.id
         WHERE r.conversation_id = ? AND r.status = 'active'
         ORDER BY r.updated_at DESC LIMIT 1`,
        [conversation.id]
    );

    let run = activeRuns[0] || null;
    let nodes = run ? parseJsonSafe(run.nodes, []) : [];
    let currentNodeKey = run?.current_node_key || null;
    let runVars = run ? { ...varsBase, ...parseJsonSafe(run.vars, {}) } : { ...varsBase };

    if (run) {
        const waitingNode = nodes.find(n => n.node_key === currentNodeKey);
        if (!waitingNode) {
            await pool.query(`UPDATE wa_flow_runs SET status = 'completed' WHERE id = ?`, [run.id]);
            return false;
        }

        // Advance from waiting node based on user reply
        let nextKey = null;
        if (waitingNode.node_type === 'send_buttons') {
            const buttons = waitingNode.config?.buttons || [];
            const matched = buttons.find(b =>
                (interactiveReplyId && b.reply_id === interactiveReplyId) ||
                (inboundText && b.title?.toLowerCase() === inboundText.trim().toLowerCase())
            );
            if (matched) {
                if (waitingNode.config?.save_var) {
                    runVars[waitingNode.config.save_var] = matched.title || interactiveReplyTitle;
                }
                nextKey = matched.next_node_key;
            } else {
                // Re-prompt cleanly if customer typed something unrelated instead of tapping
                return false;
            }
        } else if (waitingNode.node_type === 'send_list') {
            const allRows = (waitingNode.config?.sections || []).flatMap(s => s.rows || []);
            const matched = allRows.find(r =>
                (interactiveReplyId && r.reply_id === interactiveReplyId) ||
                (inboundText && r.title?.toLowerCase() === inboundText.trim().toLowerCase())
            );
            if (matched) {
                if (waitingNode.config?.save_var) {
                    runVars[waitingNode.config.save_var] = matched.title || interactiveReplyTitle;
                }
                nextKey = matched.next_node_key;
            } else {
                return false;
            }
        } else if (waitingNode.node_type === 'collect_input') {
            const answer = String(inboundText || interactiveReplyTitle || '').trim();
            if (!answer) return false;
            if (waitingNode.config?.var_key) {
                runVars[waitingNode.config.var_key] = answer;
            }
            nextKey = waitingNode.config?.next_node_key || null;
        }

        currentNodeKey = nextKey;
    } else {
        // 2. Check if any active flow triggers on keyword or first inbound
        const [flows] = await pool.query('SELECT * FROM wa_flows WHERE is_active = 1 ORDER BY created_at ASC');
        const lowerText = String(inboundText || '').trim().toLowerCase();

        const matchedFlow = flows.find(f => {
            if (f.trigger_type === 'first_inbound_message' && isFirstInbound) return true;
            if (f.trigger_type === 'keyword_match' && lowerText) {
                const kws = parseJsonSafe(f.trigger_keywords, []);
                return kws.some(kw => kw && lowerText.includes(String(kw).toLowerCase()));
            }
            return false;
        });

        if (!matchedFlow) return false;

        nodes = parseJsonSafe(matchedFlow.nodes, []);
        const startNode = nodes.find(n => n.node_type === 'start') || nodes[0];
        if (!startNode) return false;

        const runId = `WAFR-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        currentNodeKey = startNode.node_type === 'start' ? startNode.config?.next_node_key : startNode.node_key;

        await pool.query(
            `INSERT INTO wa_flow_runs (id, flow_id, conversation_id, wa_contact_id, current_node_key, vars, status)
             VALUES (?, ?, ?, ?, ?, ?, 'active')`,
            [runId, matchedFlow.id, conversation.id, contact.id, currentNodeKey || '', JSON.stringify(runVars)]
        );
        await pool.query('UPDATE wa_flows SET run_count = run_count + 1 WHERE id = ?', [matchedFlow.id]);
        run = { id: runId, flow_id: matchedFlow.id };
    }

    // Execute consecutive auto-advancing nodes (capped at 12 to prevent infinite loops)
    let steps = 0;
    let handled = false;
    while (currentNodeKey && steps < 12) {
        steps++;
        const node = nodes.find(n => n.node_key === currentNodeKey);
        if (!node) {
            await pool.query(`UPDATE wa_flow_runs SET status = 'completed', vars = ? WHERE id = ?`, [JSON.stringify(runVars), run.id]);
            return handled;
        }

        const cfg = node.config || {};
        if (node.node_type === 'send_message') {
            await sendAndStoreWhatsAppMessage(pool, {
                conversationId: conversation.id,
                messageType: 'text',
                text: interpolateVars(cfg.text, runVars),
                senderType: 'flow',
                staffName: 'Flow Bot',
                simulateIfUnconfigured: true,
                eventBus,
            }).catch(() => {});
            handled = true;
            currentNodeKey = cfg.next_node_key || null;
        } else if (node.node_type === 'send_buttons') {
            await sendAndStoreWhatsAppMessage(pool, {
                conversationId: conversation.id,
                messageType: 'interactive',
                interactive: {
                    kind: 'buttons',
                    bodyText: interpolateVars(cfg.text, runVars),
                    headerText: cfg.header_text ? interpolateVars(cfg.header_text, runVars) : '',
                    footerText: cfg.footer_text ? interpolateVars(cfg.footer_text, runVars) : '',
                    buttons: (cfg.buttons || []).map(b => ({
                        id: b.reply_id,
                        title: b.title,
                    })),
                },
                senderType: 'flow',
                staffName: 'Flow Bot',
                simulateIfUnconfigured: true,
                eventBus,
            }).catch(() => {});
            await pool.query(
                `UPDATE wa_flow_runs SET current_node_key = ?, waiting_for = 'button_reply', vars = ? WHERE id = ?`,
                [node.node_key, JSON.stringify(runVars), run.id]
            );
            return true;
        } else if (node.node_type === 'send_list') {
            await sendAndStoreWhatsAppMessage(pool, {
                conversationId: conversation.id,
                messageType: 'interactive',
                interactive: {
                    kind: 'list',
                    bodyText: interpolateVars(cfg.text, runVars),
                    buttonLabel: cfg.button_label || 'Select Option',
                    headerText: cfg.header_text || '',
                    footerText: cfg.footer_text || '',
                    sections: (cfg.sections || []).map(s => ({
                        title: s.title,
                        rows: (s.rows || []).map(r => ({
                            id: r.reply_id,
                            title: r.title,
                            description: r.description,
                        })),
                    })),
                },
                senderType: 'flow',
                staffName: 'Flow Bot',
                simulateIfUnconfigured: true,
                eventBus,
            }).catch(() => {});
            await pool.query(
                `UPDATE wa_flow_runs SET current_node_key = ?, waiting_for = 'list_reply', vars = ? WHERE id = ?`,
                [node.node_key, JSON.stringify(runVars), run.id]
            );
            return true;
        } else if (node.node_type === 'collect_input') {
            await sendAndStoreWhatsAppMessage(pool, {
                conversationId: conversation.id,
                messageType: 'text',
                text: interpolateVars(cfg.prompt_text, runVars),
                senderType: 'flow',
                staffName: 'Flow Bot',
                simulateIfUnconfigured: true,
                eventBus,
            }).catch(() => {});
            await pool.query(
                `UPDATE wa_flow_runs SET current_node_key = ?, waiting_for = 'text_input', vars = ? WHERE id = ?`,
                [node.node_key, JSON.stringify(runVars), run.id]
            );
            return true;
        } else if (node.node_type === 'condition') {
            const actual = String(runVars[cfg.var_key] || '').toLowerCase();
            const target = String(cfg.equals_value || '').toLowerCase();
            const matched = cfg.operator === 'contains' ? actual.includes(target) : actual === target;
            currentNodeKey = matched ? cfg.true_node_key : cfg.false_node_key;
        } else if (node.node_type === 'handoff') {
            const note = interpolateVars(cfg.note || 'Flow completed and handed off to travel team.', runVars);
            await sendAndStoreWhatsAppMessage(pool, {
                conversationId: conversation.id,
                text: `🤖 [Flow Summary] ${note}`,
                isInternalNote: true,
                staffName: 'Flow Bot',
                eventBus,
            }).catch(() => {});
            if (cfg.assign_to) {
                await pool.query(
                    `UPDATE wa_conversations SET assigned_staff_id = ?, ai_paused_by_human = 1 WHERE id = ?`,
                    [Number(cfg.assign_to) || null, conversation.id]
                );
            }
            // Update linked lead with collected flow variables if available
            if (contact.lead_id && (runVars.destination || runVars.travelers || runVars.dates)) {
                await pool.query(
                    `UPDATE leads SET destination = COALESCE(?, destination), travelers = COALESCE(?, travelers) WHERE id = ?`,
                    [runVars.destination || null, runVars.travelers || null, contact.lead_id]
                ).catch(() => {});
            }
            await pool.query(`UPDATE wa_flow_runs SET status = 'completed', vars = ? WHERE id = ?`, [JSON.stringify(runVars), run.id]);
            return true;
        } else {
            currentNodeKey = cfg.next_node_key || null;
        }
    }

    await pool.query(`UPDATE wa_flow_runs SET status = 'completed', vars = ? WHERE id = ?`, [JSON.stringify(runVars), run.id]);
    return handled;
}

/**
 * Evaluates Rule-Based Automations on inbound triggers or CRM events.
 */
export async function runAutomationsForEvent(pool, {
    triggerType,
    conversation,
    contact,
    inboundText = '',
    eventBus = null,
}) {
    const [rules] = await pool.query(
        'SELECT * FROM wa_automations WHERE is_active = 1 AND trigger_type = ?',
        [triggerType]
    );
    if (rules.length === 0) return;

    const vars = {
        name: contact?.display_name || contact?.profile_name || 'Traveler',
        phone: contact?.phone_e164 ? `+${contact.phone_e164}` : '',
        message: inboundText || '',
    };

    for (const rule of rules) {
        const trigCfg = parseJsonSafe(rule.trigger_config, {});
        if (triggerType === 'keyword_match') {
            const keywords = Array.isArray(trigCfg.keywords) ? trigCfg.keywords : [];
            const lower = String(inboundText || '').toLowerCase();
            const matched = keywords.some(kw => kw && lower.includes(String(kw).trim().toLowerCase()));
            if (!matched) continue;
        }

        const steps = parseJsonSafe(rule.steps, []);
        await executeAutomationSteps(pool, {
            automation: rule,
            steps,
            startIndex: 0,
            conversation,
            contact,
            vars,
            eventBus,
        });
    }
}

export async function executeAutomationSteps(pool, {
    automation,
    steps = [],
    startIndex = 0,
    conversation,
    contact,
    vars = {},
    eventBus = null,
}) {
    for (let i = startIndex; i < steps.length; i++) {
        const step = steps[i];
        if (!step) continue;

        if (step.type === 'send_text' && step.text) {
            await sendAndStoreWhatsAppMessage(pool, {
                conversationId: conversation.id,
                messageType: 'text',
                text: interpolateVars(step.text, vars),
                senderType: 'automation',
                staffName: automation.name,
                simulateIfUnconfigured: true,
                eventBus,
            }).catch(() => {});
        } else if (step.type === 'send_template' && step.template_name) {
            await sendAndStoreWhatsAppMessage(pool, {
                conversationId: conversation.id,
                messageType: 'template',
                templateName: step.template_name,
                templateLanguage: step.language || 'en',
                bodyParams: (step.params || []).map(p => interpolateVars(p, vars)),
                senderType: 'automation',
                staffName: automation.name,
                simulateIfUnconfigured: true,
                eventBus,
            }).catch(() => {});
        } else if (step.type === 'add_tag' && step.tag) {
            const existingTags = parseJsonSafe(contact.tags, []);
            if (!existingTags.includes(step.tag)) {
                const nextTags = [...existingTags, step.tag];
                await pool.query('UPDATE wa_contacts SET tags = ? WHERE id = ?', [JSON.stringify(nextTags), contact.id]);
            }
        } else if (step.type === 'assign_staff' && step.staff_id) {
            await pool.query('UPDATE wa_conversations SET assigned_staff_id = ? WHERE id = ?', [Number(step.staff_id), conversation.id]);
        } else if (step.type === 'wait_for_reply' || step.type === 'wait') {
            const waitMins = Math.max(1, Number(step.minutes || 60));
            const pendId = `WAAP-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
            await pool.query(
                `INSERT INTO wa_automation_pending (id, automation_id, conversation_id, wa_contact_id, next_step_index, waiting_for_reply, resume_at, context_vars, status)
                 VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE), ?, 'pending')`,
                [pendId, automation.id, conversation.id, contact.id, i + 1, step.type === 'wait_for_reply' ? 1 : 0, waitMins, JSON.stringify(vars)]
            );
            break;
        }
    }

    await pool.query('UPDATE wa_automations SET run_count = run_count + 1, last_run_at = NOW() WHERE id = ?', [automation.id]);
    await pool.query(
        'INSERT INTO wa_automation_logs (automation_id, conversation_id, wa_contact_id, trigger_type, status, summary) VALUES (?, ?, ?, ?, ?, ?)',
        [automation.id, conversation.id, contact.id, automation.trigger_type, 'success', `Executed ${steps.length} step(s)`]
    ).catch(() => {});
}

/**
 * Generates a grounded Travel AI reply (either Draft for Inbox OR Live Auto-Reply).
 */
export async function generateTravelAiReply(pool, {
    conversationId,
    callAiCompletion,
    mode = 'draft', // 'draft' | 'auto_reply' | 'playground'
    playgroundMessage = '',
}) {
    const [cfgRows] = await pool.query('SELECT * FROM wa_ai_configs ORDER BY id ASC LIMIT 1');
    const aiCfg = cfgRows[0] || {
        is_active: 1,
        auto_reply_enabled: 0,
        max_replies_per_conversation: 5,
        rate_limit_per_minute: 25,
        include_packages_catalog: 1,
        system_prompt: 'You are Shrawello Travel Hub WhatsApp Concierge.',
    };

    // Retrieve recent messages for context
    let historyText = '';
    let latestUserText = playgroundMessage;
    let conv = null;

    if (conversationId) {
        const [cRows] = await pool.query(`
            SELECT c.*, ct.display_name, ct.phone_e164, ct.lead_id
            FROM wa_conversations c
            JOIN wa_contacts ct ON c.wa_contact_id = ct.id
            WHERE c.id = ? LIMIT 1
        `, [conversationId]);
        conv = cRows[0];

        const [msgs] = await pool.query(`
            SELECT direction, sender_type, body, created_at
            FROM wa_messages
            WHERE conversation_id = ? AND is_internal_note = 0
            ORDER BY created_at DESC LIMIT 12
        `, [conversationId]);

        const chronological = [...msgs].reverse();
        historyText = chronological
            .map(m => `${m.direction === 'inbound' ? 'Traveler' : 'Shrawello'}: ${m.body || '[Media]'}`)
            .join('\n');
        const lastInbound = [...chronological].reverse().find(m => m.direction === 'inbound');
        latestUserText = lastInbound?.body || latestUserText;
    }

    // Search Knowledge Base docs relevant to user query
    const [kbDocs] = await pool.query('SELECT title, category, content FROM wa_ai_knowledge_docs WHERE is_active = 1');
    const queryWords = String(latestUserText || '').toLowerCase().split(/\W+/).filter(w => w.length >= 3);
    const scoredDocs = kbDocs
        .map(d => {
            const hay = `${d.title} ${d.content}`.toLowerCase();
            const hits = queryWords.reduce((acc, w) => acc + (hay.includes(w) ? 1 : 0), 0);
            return { ...d, hits };
        })
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 4);

    let packageContext = '';
    if (aiCfg.include_packages_catalog) {
        try {
            const [pkgs] = await pool.query("SELECT title, location, days, price, tag FROM packages WHERE status = 'Active' LIMIT 18");
            if (pkgs.length > 0) {
                packageContext = 'Available Shrawello Tour Packages:\n' +
                    pkgs.map(p => `- ${p.title} (${p.location || 'India'}, ${p.days || '?'} Days, Starting ₹${p.price || 'On Request'})`).join('\n');
            }
        } catch (_) {}
    }

    const kbContext = scoredDocs.length > 0
        ? 'Verified Company Knowledge Base:\n' + scoredDocs.map(d => `### ${d.title} (${d.category})\n${d.content}`).join('\n\n')
        : '';

    const systemPrompt = [
        aiCfg.system_prompt || 'You are Shrawello Travel Hub WhatsApp Concierge.',
        'Rules:',
        '- Reply in friendly, concise WhatsApp style (2-5 short lines, easy to read on mobile).',
        '- Do not invent prices or commitments outside the verified Knowledge Base and Packages below.',
        mode === 'auto_reply'
            ? '- If you are unsure or the customer wants custom pricing, refunds, or a human agent, include [HANDOFF] at the end of your reply.'
            : '- Write a ready-to-send reply draft for the travel agent to review.',
        kbContext,
        packageContext,
    ].filter(Boolean).join('\n\n');

    const prompt = conversationId
        ? `Customer: ${conv?.display_name || 'Traveler'}\nRecent WhatsApp Chat:\n${historyText}\n\nWrite the next helpful WhatsApp reply:`
        : `Test Traveler Message: "${playgroundMessage}"\n\nWrite the WhatsApp reply:`;

    const startMs = Date.now();
    const res = await callAiCompletion({
        taskType: `wa_${mode}`,
        model: aiCfg.model_id || '',
        systemPrompt,
        prompt,
        maxTokens: 600,
        timeoutMs: 20000,
        totalDeadlineMs: 25000,
    });
    const latencyMs = Date.now() - startMs;

    const rawText = String(res?.text || '').trim();
    const handoff = rawText.includes('[HANDOFF]');
    const cleanText = rawText.replace(/\[HANDOFF\]/g, '').trim();

    await pool.query(
        `INSERT INTO wa_ai_usage_logs (conversation_id, mode, model_id, prompt_tokens, completion_tokens, total_tokens, handoff_triggered, latency_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            conversationId || null,
            mode,
            res?.model || aiCfg.model_id || 'openrouter/free',
            res?.usage?.promptTokens || 0,
            res?.usage?.completionTokens || 0,
            res?.usage?.totalTokens || 0,
            handoff ? 1 : 0,
            latencyMs,
        ]
    ).catch(() => {});

    return {
        text: cleanText,
        handoff,
        model: res?.model || aiCfg.model_id,
        latencyMs,
        aiCfg,
    };
}

/**
 * Runs AI Auto-Reply on an inbound message if enabled, unpaused, and within rate caps.
 */
export async function maybeRunAiAutoReply(pool, {
    conversation,
    contact,
    callAiCompletion,
    eventBus = null,
}) {
    if (!callAiCompletion) return false;
    if (!conversation.ai_enabled || conversation.ai_paused_by_human) return false;

    const [cfgRows] = await pool.query('SELECT * FROM wa_ai_configs ORDER BY id ASC LIMIT 1');
    const aiCfg = cfgRows[0];
    if (!aiCfg || !aiCfg.is_active || !aiCfg.auto_reply_enabled) return false;

    // Check per-conversation reply cap
    const maxCap = Number(aiCfg.max_replies_per_conversation || 5);
    if (Number(conversation.ai_reply_count || 0) >= maxCap) {
        await triggerAiHandoff(pool, {
            conversation,
            handoffStaffId: aiCfg.handoff_staff_id,
            reason: `AI reached its max reply limit (${maxCap} messages). Handed off to human travel advisor.`,
            eventBus,
        });
        return false;
    }

    // Check account-wide per-minute burst cap
    const now = Date.now();
    while (_aiAccountBurstWindow.length > 0 && now - _aiAccountBurstWindow[0] > 60000) {
        _aiAccountBurstWindow.shift();
    }
    if (_aiAccountBurstWindow.length >= Number(aiCfg.rate_limit_per_minute || 25)) {
        return false;
    }
    _aiAccountBurstWindow.push(now);

    try {
        const result = await generateTravelAiReply(pool, {
            conversationId: conversation.id,
            callAiCompletion,
            mode: 'auto_reply',
        });

        if (result.text) {
            await sendAndStoreWhatsAppMessage(pool, {
                conversationId: conversation.id,
                messageType: 'text',
                text: result.text,
                senderType: 'ai',
                staffName: 'Shrawello AI Concierge',
                aiGenerated: true,
                simulateIfUnconfigured: true,
                eventBus,
            });
            await pool.query(
                'UPDATE wa_conversations SET ai_reply_count = ai_reply_count + 1 WHERE id = ?',
                [conversation.id]
            );
        }

        if (result.handoff) {
            await triggerAiHandoff(pool, {
                conversation,
                handoffStaffId: aiCfg.handoff_staff_id,
                reason: `AI Concierge requested human assistance for ${contact.display_name || 'traveler'}.`,
                eventBus,
            });
        }
        return true;
    } catch (err) {
        console.warn('[WA AI AutoReply] Skipped:', err.message);
        return false;
    }
}

async function triggerAiHandoff(pool, { conversation, handoffStaffId = null, reason = '', eventBus = null }) {
    await pool.query(
        `UPDATE wa_conversations
         SET ai_paused_by_human = 1,
             ai_handoff_summary = ?,
             assigned_staff_id = COALESCE(assigned_staff_id, ?)
         WHERE id = ?`,
        [reason, handoffStaffId || null, conversation.id]
    );
    await sendAndStoreWhatsAppMessage(pool, {
        conversationId: conversation.id,
        text: `✨ [AI Handoff] ${reason}`,
        isInternalNote: true,
        staffName: 'Shrawello AI',
        eventBus,
    }).catch(() => {});

    emitWaEvent(eventBus, 'conversation:updated', { conversationId: conversation.id });
}
