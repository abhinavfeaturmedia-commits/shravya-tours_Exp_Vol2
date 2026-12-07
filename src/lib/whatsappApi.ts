import { useEffect, useRef } from 'react';

const API_BASE = import.meta.env.VITE_API_URL || '';

function getStaffToken(): string {
    return localStorage.getItem('shravya_jwt') || localStorage.getItem('shrawello_partner_jwt') || '';
}

async function waFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
    const token = getStaffToken();
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    const headers: Record<string, string> = {
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...(options.headers as Record<string, string> || {}),
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data.error || data.message || `WhatsApp API error (${res.status})`) as Error & { status?: number; code?: string };
        err.status = res.status;
        err.code = data.code;
        throw err;
    }
    return data as T;
}

export function getProtectedMediaUrl(mediaUrl?: string | null): string {
    if (!mediaUrl) return '';
    if (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://') || mediaUrl.startsWith('blob:') || mediaUrl.startsWith('data:')) {
        return mediaUrl;
    }
    const token = getStaffToken();
    if (mediaUrl.startsWith('/api/whatsapp/media/') && token && !mediaUrl.includes('token=')) {
        return `${API_BASE}${mediaUrl}?token=${encodeURIComponent(token)}`;
    }
    return `${API_BASE}${mediaUrl}`;
}

export interface WaConversationItem {
    id: string;
    wa_contact_id: string;
    status: 'Open' | 'Snoozed' | 'Resolved';
    priority: 'Low' | 'Medium' | 'High';
    assigned_staff_id: number | null;
    assigned_staff_name?: string | null;
    lead_id?: string | null;
    linked_lead_id?: string | null;
    lead_destination?: string | null;
    lead_status?: string | null;
    lead_value?: number | null;
    lead_travelers?: string | null;
    booking_id?: string | null;
    customer_id?: string | null;
    unread_count: number;
    last_message_preview?: string | null;
    last_message_direction?: 'inbound' | 'outbound' | null;
    last_message_at?: string | null;
    last_inbound_at?: string | null;
    window_expires_at?: string | null;
    window_open: boolean;
    ai_enabled: number | boolean;
    ai_paused_by_human: number | boolean;
    ai_reply_count: number;
    ai_handoff_summary?: string | null;
    phone_e164?: string | null;
    phone_last10?: string | null;
    bsuid?: string | null;
    wa_username?: string | null;
    display_name?: string | null;
    profile_name?: string | null;
    contact_tags: string[];
    contact_notes?: string | null;
    opted_out?: number | boolean;
}

export interface WaMessageItem {
    id: string;
    conversation_id: string;
    wamid?: string | null;
    direction: 'inbound' | 'outbound';
    sender_type: string;
    staff_id?: number | null;
    staff_name?: string | null;
    message_type: string;
    body?: string | null;
    media_url?: string | null;
    media_mime?: string | null;
    media_filename?: string | null;
    reply_to_wamid?: string | null;
    interactive_payload?: any;
    reactions?: Array<{ from: string; emoji: string; at?: string }>;
    template_name?: string | null;
    status: string;
    error_code?: string | null;
    error_message?: string | null;
    is_internal_note: number | boolean;
    ai_generated: number | boolean;
    created_at: string;
}

export const whatsappApi = {
    // Config & Health
    getConfig: () => waFetch('/api/whatsapp/config'),
    saveConfig: (payload: Record<string, any>) => waFetch('/api/whatsapp/config', { method: 'PUT', body: JSON.stringify(payload) }),
    verifyConfig: () => waFetch('/api/whatsapp/config/verify', { method: 'POST' }),
    getHealth: () => waFetch('/api/whatsapp/health'),
    simulateInbound: (payload: { fromPhone: string; profileName?: string; text?: string; interactiveReplyId?: string; interactiveReplyTitle?: string }) =>
        waFetch('/api/whatsapp/webhook/simulate', { method: 'POST', body: JSON.stringify(payload) }),

    // Conversations & Messages
    getConversations: (filter = 'all', q = '') =>
        waFetch<WaConversationItem[]>(`/api/whatsapp/conversations?filter=${encodeURIComponent(filter)}&q=${encodeURIComponent(q)}`),
    getMessages: (conversationId: string) =>
        waFetch<{ conversation: WaConversationItem; messages: WaMessageItem[]; lead: any; bookings: any[] }>(`/api/whatsapp/conversations/${encodeURIComponent(conversationId)}/messages`),
    getByLead: (leadId: string) =>
        waFetch<{ conversation: WaConversationItem | null; messages: WaMessageItem[]; phone: string }>(`/api/whatsapp/by-lead/${encodeURIComponent(leadId)}`),
    updateConversation: (conversationId: string, updates: Record<string, any>) =>
        waFetch(`/api/whatsapp/conversations/${encodeURIComponent(conversationId)}`, { method: 'PATCH', body: JSON.stringify(updates) }),
    sendMessage: (payload: Record<string, any> | FormData) =>
        waFetch('/api/whatsapp/send', {
            method: 'POST',
            body: payload instanceof FormData ? payload : JSON.stringify(payload),
        }),
    reactToMessage: (messageId: string, emoji: string) =>
        waFetch('/api/whatsapp/react', { method: 'POST', body: JSON.stringify({ messageId, emoji }) }),

    // Contacts & Quick Replies
    getContacts: (q = '', tag = '') =>
        waFetch<any[]>(`/api/whatsapp/contacts?q=${encodeURIComponent(q)}&tag=${encodeURIComponent(tag)}`),
    createContact: (payload: { phone: string; name?: string; email?: string; tags?: string[]; notes?: string }) =>
        waFetch('/api/whatsapp/contacts', { method: 'POST', body: JSON.stringify(payload) }),
    updateContact: (id: string, updates: Record<string, any>) =>
        waFetch(`/api/whatsapp/contacts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(updates) }),
    importContacts: (contacts: any[], defaultTags: string[] = []) =>
        waFetch('/api/whatsapp/contacts/import', { method: 'POST', body: JSON.stringify({ contacts, defaultTags }) }),

    getQuickReplies: () => waFetch<any[]>('/api/whatsapp/quick-replies'),
    saveQuickReply: (payload: { shortcut: string; title: string; category?: string; body: string }) =>
        waFetch('/api/whatsapp/quick-replies', { method: 'POST', body: JSON.stringify(payload) }),
    deleteQuickReply: (id: number) =>
        waFetch(`/api/whatsapp/quick-replies/${id}`, { method: 'DELETE' }),

    // Templates & Broadcasts
    getTemplates: () => waFetch<any[]>('/api/whatsapp/templates'),
    syncTemplates: () => waFetch('/api/whatsapp/templates/sync', { method: 'POST' }),
    submitTemplate: (payload: Record<string, any>) =>
        waFetch('/api/whatsapp/templates/submit', { method: 'POST', body: JSON.stringify(payload) }),
    deleteTemplate: (id: string) =>
        waFetch(`/api/whatsapp/templates/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    getBroadcasts: () => waFetch<any[]>('/api/whatsapp/broadcasts'),
    getBroadcastDetail: (id: string) => waFetch(`/api/whatsapp/broadcasts/${encodeURIComponent(id)}`),
    createBroadcast: (payload: Record<string, any>) =>
        waFetch('/api/whatsapp/broadcasts', { method: 'POST', body: JSON.stringify(payload) }),
    sendBroadcast: (id: string) =>
        waFetch(`/api/whatsapp/broadcasts/${encodeURIComponent(id)}/send`, { method: 'POST' }),
    resumeBroadcast: (id: string) =>
        waFetch(`/api/whatsapp/broadcasts/${encodeURIComponent(id)}/resume`, { method: 'POST' }),

    // Automations & Visual Flows
    getAutomations: () => waFetch<any[]>('/api/whatsapp/automations'),
    createAutomation: (payload: Record<string, any>) =>
        waFetch('/api/whatsapp/automations', { method: 'POST', body: JSON.stringify(payload) }),
    updateAutomation: (id: string, payload: Record<string, any>) =>
        waFetch(`/api/whatsapp/automations/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
    deleteAutomation: (id: string) =>
        waFetch(`/api/whatsapp/automations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    getAutomationLogs: (id: string) =>
        waFetch<any[]>(`/api/whatsapp/automations/${encodeURIComponent(id)}/logs`),

    getFlows: () => waFetch<any[]>('/api/whatsapp/flows'),
    createFlow: (payload: Record<string, any>) =>
        waFetch('/api/whatsapp/flows', { method: 'POST', body: JSON.stringify(payload) }),
    updateFlow: (id: string, payload: Record<string, any>) =>
        waFetch(`/api/whatsapp/flows/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
    deleteFlow: (id: string) =>
        waFetch(`/api/whatsapp/flows/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    // AI Travel Concierge
    getAiConfig: () => waFetch('/api/whatsapp/ai/config'),
    saveAiConfig: (payload: Record<string, any>) =>
        waFetch('/api/whatsapp/ai/config', { method: 'PUT', body: JSON.stringify(payload) }),
    getKnowledgeDocs: () => waFetch<any[]>('/api/whatsapp/ai/knowledge'),
    addKnowledgeDoc: (payload: { title: string; category?: string; content: string }) =>
        waFetch('/api/whatsapp/ai/knowledge', { method: 'POST', body: JSON.stringify(payload) }),
    deleteKnowledgeDoc: (id: string) =>
        waFetch(`/api/whatsapp/ai/knowledge/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    generateAiDraft: (conversationId: string) =>
        waFetch<{ draft: string; model?: string; latencyMs?: number }>('/api/whatsapp/ai/draft', {
            method: 'POST',
            body: JSON.stringify({ conversationId }),
        }),
    testAiPlayground: (message: string) =>
        waFetch<{ reply: string; handoff: boolean; model?: string; latencyMs?: number }>('/api/whatsapp/ai/playground', {
            method: 'POST',
            body: JSON.stringify({ message }),
        }),
    getAiUsage: () => waFetch<any[]>('/api/whatsapp/ai/usage'),
};

/**
 * Attempts to send a WhatsApp message directly through the CRM Cloud API.
 * If Cloud API is disabled or the 24h window requires a template, returns `{ mode: 'fallback', fallbackUrl }`
 * so Bookings/Operations buttons can smoothly open `wa.me` without losing work!
 */
export async function sendWhatsAppSmart({
    toPhone,
    text,
    customerName = '',
    leadId = null,
    bookingId = null,
}: {
    toPhone: string;
    text: string;
    customerName?: string;
    leadId?: string | null;
    bookingId?: string | null;
}): Promise<{ sentViaCrm: boolean; conversationId?: string; fallbackUrl?: string; reason?: string }> {
    const cleanDigits = String(toPhone || '').replace(/\D/g, '');
    const waDigits = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
    const fallbackUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(text)}`;

    try {
        const res = await whatsappApi.sendMessage({
            toPhone,
            text,
            customerName,
            leadId,
            bookingId,
        });
        return { sentViaCrm: true, conversationId: res.conversationId };
    } catch (err: any) {
        return {
            sentViaCrm: false,
            fallbackUrl,
            reason: err?.message || 'WhatsApp Cloud API unavailable',
        };
    }
}

/**
 * Subscribes to Shrawello's live Server-Sent Events stream (`/api/stream/events`)
 * and forwards `type === 'whatsapp'` payloads to the active component.
 */
export function useWhatsAppRealtime(onEvent: (payload: any) => void) {
    const callbackRef = useRef(onEvent);
    callbackRef.current = onEvent;

    useEffect(() => {
        const token = getStaffToken();
        if (!token) return;

        const url = `${API_BASE}/api/stream/events?token=${encodeURIComponent(token)}`;
        const es = new EventSource(url);

        es.onmessage = (evt) => {
            try {
                const parsed = JSON.parse(evt.data);
                if (parsed?.type === 'whatsapp' && parsed?.data) {
                    callbackRef.current(parsed.data);
                }
            } catch {
                // Ignore keep-alive or non-JSON frames
            }
        };

        return () => {
            es.close();
        };
    }, []);
}
