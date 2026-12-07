import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, MessageCircle, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Lead } from '../../../types';
import { WhatsAppThreadView } from './WhatsAppThreadView';
import {
  WaConversationItem,
  WaMessageItem,
  useWhatsAppRealtime,
  whatsappApi,
} from '../../../src/lib/whatsappApi';

interface LeadWhatsAppPanelProps {
  lead: Lead;
}

export const LeadWhatsAppPanel: React.FC<LeadWhatsAppPanelProps> = ({ lead }) => {
  const [conversation, setConversation] = useState<WaConversationItem | null>(null);
  const [messages, setMessages] = useState<WaMessageItem[]>([]);
  const [quickReplies, setQuickReplies] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [byLead, qr, tpl] = await Promise.all([
        whatsappApi.getByLead(lead.id),
        whatsappApi.getQuickReplies(),
        whatsappApi.getTemplates(),
      ]);
      setConversation(byLead.conversation);
      setMessages(byLead.messages || []);
      setQuickReplies(qr || []);
      setTemplates(tpl || []);
    } catch {
      // Non-fatal
    } finally {
      setLoading(false);
    }
  }, [lead.id]);

  useEffect(() => {
    setLoading(true);
    loadData();
  }, [loadData]);

  useWhatsAppRealtime(
    useCallback((evt: any) => {
      if (!conversation) return;
      if (evt.event === 'message:new' && evt.conversationId === conversation.id && evt.message) {
        setMessages(prev => (prev.some(m => m.id === evt.message.id) ? prev : [...prev, evt.message]));
      } else if (evt.event === 'message:status' && evt.conversationId === conversation.id) {
        setMessages(prev =>
          prev.map(m => (m.id === evt.messageId ? { ...m, status: evt.status } : m))
        );
      }
    }, [conversation?.id])
  );

  const handleCreateThread = async () => {
    const phone = lead.whatsapp || lead.phone;
    if (!phone) return toast.error('No phone or WhatsApp number saved on this Lead.');
    setStarting(true);
    try {
      const res = await whatsappApi.createContact({ phone, name: lead.name, email: lead.email || '' });
      if (res?.conversationId) {
        await whatsappApi.updateConversation(res.conversationId, { lead_id: lead.id });
      }
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Could not start WhatsApp chat');
    } finally {
      setStarting(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-xs text-slate-400">Loading WhatsApp conversation...</div>;
  }

  if (!conversation) {
    return (
      <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
        <div className="size-12 rounded-2xl bg-[#25D366]/10 text-[#25D366] flex items-center justify-center mx-auto">
          <MessageCircle className="size-6" />
        </div>
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">No CRM WhatsApp Thread Yet</h4>
        <p className="text-xs text-slate-500 max-w-sm mx-auto">
          Open a tracked WhatsApp chat linked directly to {lead.name}&apos;s Lead record.
        </p>
        <button
          type="button"
          onClick={handleCreateThread}
          disabled={starting}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5a] text-white text-xs font-bold disabled:opacity-50"
        >
          <Plus className="size-3.5" /> {starting ? 'Creating...' : 'Start WhatsApp Thread'}
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
      <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
        <span className="font-bold text-slate-700 dark:text-slate-200">
          Linked WhatsApp Thread ({conversation.phone_e164 ? `+${conversation.phone_e164}` : conversation.bsuid})
        </span>
        <Link
          to={`/admin/whatsapp-inbox?c=${encodeURIComponent(conversation.id)}`}
          className="inline-flex items-center gap-1 font-bold text-[#25D366] hover:underline"
        >
          Open Full Inbox <ExternalLink className="size-3" />
        </Link>
      </div>
      <WhatsAppThreadView
        compact
        conversation={conversation}
        messages={messages}
        quickReplies={quickReplies}
        templates={templates}
        onRefresh={loadData}
        onMessageAppended={(msg) => setMessages(prev => (prev.some(m => m.id === msg.id) ? prev : [...prev, msg]))}
        onToggleAiPause={async (paused) => {
          await whatsappApi.updateConversation(conversation.id, { ai_paused_by_human: paused });
          loadData();
        }}
      />
    </div>
  );
};
