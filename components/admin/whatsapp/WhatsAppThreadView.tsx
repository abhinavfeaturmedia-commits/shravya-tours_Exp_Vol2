import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Bot, Check, CheckCheck, Clock, FileText, Image as ImageIcon,
  Lock, Paperclip, Play, RefreshCw, Reply, Send, Smile, Sparkles, StickyNote,
  UserCheck, X, Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { NativeDialog } from '../../ui/NativeDialog';
import {
  WaConversationItem,
  WaMessageItem,
  getProtectedMediaUrl,
  whatsappApi,
} from '../../../src/lib/whatsappApi';

interface WhatsAppThreadViewProps {
  conversation: WaConversationItem | null;
  messages: WaMessageItem[];
  quickReplies?: any[];
  templates?: any[];
  compact?: boolean;
  onRefresh: () => void;
  onMessageAppended?: (msg: WaMessageItem) => void;
  onToggleAiPause?: (paused: boolean) => void;
}

const REACTION_EMOJIS = ['👍', '❤️', '🙏', '🎉', '✈️', '😊'];

function formatWindowRemaining(expiresAt?: string | null): { open: boolean; label: string } {
    if (!expiresAt) return { open: false, label: 'No 24h inbound window' };
    const diffMs = new Date(expiresAt).getTime() - Date.now();
    if (diffMs <= 0) return { open: false, label: '24h window closed — Template required' };
    const totalMins = Math.floor(diffMs / 60000);
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return { open: true, label: `${hrs}h ${mins}m free chat left` };
}

function formatMsgTime(ts?: string | null): string {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const WhatsAppThreadView: React.FC<WhatsAppThreadViewProps> = ({
  conversation,
  messages,
  quickReplies = [],
  templates = [],
  compact = false,
  onRefresh,
  onMessageAppended,
  onToggleAiPause,
}) => {
  const [draft, setDraft] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [sending, setSending] = useState(false);
  const [aiDrafting, setAiDrafting] = useState(false);
  const [replyTo, setReplyTo] = useState<WaMessageItem | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [lightboxMedia, setLightboxMedia] = useState<{ url: string; caption?: string; mime?: string } | null>(null);

  // Template Picker Dialog State
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateParams, setTemplateParams] = useState<string[]>(['', '', '']);
  const [syncingTemplates, setSyncingTemplates] = useState(false);
  const [localTemplates, setLocalTemplates] = useState<any[]>(templates);

  // Reaction & Slash Quick Reply Popovers (Progressive Native [popover] + Fallback)
  const [reactionTargetMsgId, setReactionTargetMsgId] = useState<string | null>(null);
  const [quickReplyFallbackOpen, setQuickReplyFallbackOpen] = useState(false);

  const threadEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const quickReplyPopoverRef = useRef<HTMLDivElement>(null);
  const reactionPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLocalTemplates(templates);
  }, [templates]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, conversation?.id]);

  const windowStatus = useMemo(
    () => formatWindowRemaining(conversation?.window_expires_at),
    [conversation?.window_expires_at]
  );

  const selectedTemplate = useMemo(
    () => localTemplates.find(t => t.id === selectedTemplateId || t.name === selectedTemplateId) || null,
    [localTemplates, selectedTemplateId]
  );

  const templateBodyPreview = useMemo(() => {
    if (!selectedTemplate) return '';
    const bodyComp = (selectedTemplate.components || []).find((c: any) => c.type === 'BODY');
    let text = bodyComp?.text || '';
    templateParams.forEach((val, idx) => {
      text = text.replace(new RegExp(`\\{\\{${idx + 1}\\}\\}`, 'g'), val || `{{${idx + 1}}}`);
    });
    return text;
  }, [selectedTemplate, templateParams]);

  const toggleQuickReplyMenu = () => {
    const el = quickReplyPopoverRef.current as any;
    if (el && typeof el.togglePopover === 'function') {
      el.togglePopover();
    } else {
      setQuickReplyFallbackOpen(v => !v);
    }
  };

  const hideQuickReplyMenu = () => {
    const el = quickReplyPopoverRef.current as any;
    if (el && typeof el.hidePopover === 'function') {
      try { el.hidePopover(); } catch {}
    }
    setQuickReplyFallbackOpen(false);
  };

  const openReactionMenu = (msgId: string) => {
    setReactionTargetMsgId(msgId);
    const el = reactionPopoverRef.current as any;
    if (el && typeof el.showPopover === 'function') {
      try { el.showPopover(); } catch {}
    }
  };

  const handleApplyQuickReply = (qr: any) => {
    const name = conversation?.display_name || conversation?.profile_name || 'Traveler';
    const expanded = String(qr.body || '').replace(/\{\{\s*name\s*\}\}/gi, name);
    setDraft(prev => (prev && !prev.startsWith('/') ? `${prev} ${expanded}` : expanded));
    hideQuickReplyMenu();
  };

  const handleInputChange = (val: string) => {
    setDraft(val);
    if (val === '/' && quickReplies.length > 0) {
      const el = quickReplyPopoverRef.current as any;
      if (el && typeof el.showPopover === 'function') {
        try { el.showPopover(); } catch {}
      } else {
        setQuickReplyFallbackOpen(true);
      }
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!conversation) return;
    if (!draft.trim() && !pendingFile) return;

    setSending(true);
    try {
      let res: any;
      if (pendingFile) {
        const form = new FormData();
        form.append('conversationId', conversation.id);
        form.append('file', pendingFile);
        form.append('caption', draft.trim());
        form.append('simulateIfUnconfigured', 'true');
        if (replyTo?.wamid) form.append('replyToWamid', replyTo.wamid);
        res = await whatsappApi.sendMessage(form);
      } else {
        res = await whatsappApi.sendMessage({
          conversationId: conversation.id,
          text: draft.trim(),
          isInternalNote,
          replyToWamid: replyTo?.wamid || null,
          simulateIfUnconfigured: true,
        });
      }

      if (res?.message && onMessageAppended) {
        onMessageAppended(res.message);
      }
      setDraft('');
      setPendingFile(null);
      setReplyTo(null);
      if (isInternalNote) setIsInternalNote(false);
      if (res?.simulated) {
        toast.info('Saved in sandbox mode (configure Meta credentials in Settings → Integrations for live delivery).');
      }
      onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send message');
      if (err?.code === 'WINDOW_EXPIRED') {
        setTemplateDialogOpen(true);
      }
    } finally {
      setSending(false);
    }
  };

  const handleAiDraft = async () => {
    if (!conversation) return;
    setAiDrafting(true);
    try {
      const res = await whatsappApi.generateAiDraft(conversation.id);
      if (res?.draft) {
        setDraft(res.draft);
        setIsInternalNote(false);
        toast.success(`AI draft ready (${res.latencyMs || 0}ms)`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'AI draft failed. Check OpenRouter key in Settings.');
    } finally {
      setAiDrafting(false);
    }
  };

  const handleReact = async (emoji: string) => {
    if (!reactionTargetMsgId) return;
    const msgId = reactionTargetMsgId;
    setReactionTargetMsgId(null);
    const el = reactionPopoverRef.current as any;
    if (el && typeof el.hidePopover === 'function') {
      try { el.hidePopover(); } catch {}
    }
    try {
      await whatsappApi.reactToMessage(msgId, emoji);
      onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to react');
    }
  };

  const handleSendTemplate = async () => {
    if (!conversation || !selectedTemplate) return;
    setSending(true);
    try {
      const placeholderMatches = templateBodyPreview.match(/\{\{\d+\}\}/g);
      const count = (selectedTemplate.components?.find((c: any) => c.type === 'BODY')?.text?.match(/\{\{\d+\}\}/g) || []).length;
      const bodyParams = templateParams.slice(0, count);

      await whatsappApi.sendMessage({
        conversationId: conversation.id,
        messageType: 'template',
        templateName: selectedTemplate.name,
        templateLanguage: selectedTemplate.language || 'en',
        bodyParams,
        text: templateBodyPreview || `Template: ${selectedTemplate.name}`,
        simulateIfUnconfigured: true,
      });
      toast.success(`Template "${selectedTemplate.name}" sent`);
      setTemplateDialogOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'Template send failed');
    } finally {
      setSending(false);
    }
  };

  const handleSyncTemplates = async () => {
    setSyncingTemplates(true);
    try {
      const res = await whatsappApi.syncTemplates();
      const fresh = await whatsappApi.getTemplates();
      setLocalTemplates(fresh);
      toast.success(`Synced ${res.syncedCount || fresh.length} templates from Meta`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to sync templates');
    } finally {
      setSyncingTemplates(false);
    }
  };

  if (!conversation) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400">
        <div className="size-16 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center mb-4">
          <Sparkles className="size-8" />
        </div>
        <h3 className="text-base font-bold text-slate-700 dark:text-slate-200">Select a WhatsApp Conversation</h3>
        <p className="text-xs max-w-sm mt-1">
          Replies stream live, unknown travelers auto-create Leads, and AI drafts match your Shrawello packages.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full wa-thread-embedded wa-flex-safe bg-slate-50/60 dark:bg-[#0F1722]">
      {/* Window Timer + AI Handoff Banner */}
      <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#16202C] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-bold ${
            windowStatus.open
              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
          }`}>
            {windowStatus.open ? <Clock className="size-3.5" /> : <Lock className="size-3.5" />}
            {windowStatus.label}
          </span>
          {!windowStatus.open && (
            <button
              type="button"
              onClick={() => setTemplateDialogOpen(true)}
              className="px-2.5 py-1 rounded-full bg-primary text-white text-[11px] font-bold hover:opacity-90 transition-opacity"
            >
              Send Template
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {Boolean(conversation.ai_paused_by_human) ? (
            <button
              type="button"
              onClick={() => onToggleAiPause?.(false)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/60 text-purple-700 dark:text-purple-300 text-[11px] font-bold transition-colors"
            >
              <Play className="size-3" /> Resume AI Auto-Reply
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onToggleAiPause?.(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold transition-colors"
            >
              <UserCheck className="size-3" /> Take Over (Pause AI)
            </button>
          )}
        </div>
      </div>

      {conversation.ai_handoff_summary && (
        <div className="mx-4 mt-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <Bot className="size-4 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <span className="font-bold">AI Handoff Note: </span>
            {conversation.ai_handoff_summary}
          </div>
        </div>
      )}

      {/* Message List */}
      <div className={`flex-1 wa-scroll-region p-4 space-y-3 ${compact ? 'min-h-[260px] max-h-[420px]' : ''}`}>
        {messages.length === 0 ? (
          <div className="text-center py-10 text-xs text-slate-400">
            No messages in this WhatsApp thread yet. Say hello or send an approved template!
          </div>
        ) : (
          messages.map((msg) => {
            const isOut = msg.direction === 'outbound';
            const isNote = Boolean(msg.is_internal_note);
            const mediaSrc = getProtectedMediaUrl(msg.media_url);
            const quotedMsg = msg.reply_to_wamid ? messages.find(m => m.wamid === msg.reply_to_wamid) : null;

            return (
              <div
                key={msg.id}
                className={`group flex flex-col ${isOut ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`relative max-w-[82%] rounded-2xl px-3.5 py-2.5 shadow-sm text-sm break-words ${
                    isNote
                      ? 'bg-amber-100/90 dark:bg-amber-900/40 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100'
                      : isOut
                        ? 'bg-[#D9FDD3] dark:bg-emerald-900/70 text-slate-900 dark:text-emerald-50 rounded-tr-sm'
                        : 'bg-white dark:bg-[#1C2836] text-slate-900 dark:text-slate-100 border border-slate-200/70 dark:border-slate-800 rounded-tl-sm'
                  }`}
                >
                  {/* Sender / AI / Note Tag */}
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      {isNote && <><StickyNote className="size-3 text-amber-600" /> Internal Note</>}
                      {!isNote && Boolean(msg.ai_generated) && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300">
                          <Sparkles className="size-2.5" /> AI
                        </span>
                      )}
                      {!isNote && msg.sender_type === 'flow' && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300">
                          <Zap className="size-2.5" /> Flow
                        </span>
                      )}
                      {!isNote && msg.sender_type === 'broadcast' && '📢 Broadcast'}
                      {!isNote && msg.direction === 'outbound' && msg.sender_type === 'staff' && (msg.staff_name || 'Agent')}
                    </span>

                    <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-1">
                      {!isNote && (
                        <>
                          <button
                            type="button"
                            onClick={() => openReactionMenu(msg.id)}
                            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-slate-500"
                            aria-label="React to message"
                          >
                            <Smile className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-slate-500"
                            aria-label="Quote reply"
                          >
                            <Reply className="size-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Quoted Reply */}
                  {quotedMsg && (
                    <div className="mb-1.5 pl-2.5 border-l-2 border-emerald-500 bg-black/5 dark:bg-white/5 rounded-r py-1 pr-2 text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                      {quotedMsg.body || `[${quotedMsg.message_type}]`}
                    </div>
                  )}

                  {/* Media Preview (Semantic Figure / Native Audio & Video) */}
                  {mediaSrc && msg.message_type === 'image' && (
                    <figure className="mb-1.5">
                      <button
                        type="button"
                        onClick={() => setLightboxMedia({ url: mediaSrc, caption: msg.body || '', mime: msg.media_mime || 'image/jpeg' })}
                        className="block rounded-xl overflow-hidden border border-black/10"
                      >
                        <img src={mediaSrc} alt={msg.body || 'WhatsApp image'} className="max-h-56 w-auto object-cover" loading="lazy" />
                      </button>
                    </figure>
                  )}

                  {mediaSrc && msg.message_type === 'video' && (
                    <figure className="mb-1.5">
                      <video controls className="max-h-56 rounded-xl w-full" src={mediaSrc}>
                        Your browser does not support embedded video.
                      </video>
                    </figure>
                  )}

                  {mediaSrc && msg.message_type === 'audio' && (
                    <div className="mb-1.5">
                      <audio controls className="max-w-full" src={mediaSrc} />
                    </div>
                  )}

                  {mediaSrc && msg.message_type === 'document' && (
                    <a
                      href={mediaSrc}
                      target="_blank"
                      rel="noreferrer"
                      className="mb-1.5 flex items-center gap-2 px-3 py-2 rounded-xl bg-black/5 dark:bg-white/10 hover:bg-black/10 transition-colors text-xs font-semibold"
                    >
                      <FileText className="size-4 text-rose-500 shrink-0" />
                      <span className="truncate">{msg.media_filename || 'Download Attachment'}</span>
                    </a>
                  )}

                  {/* Body */}
                  {msg.body && <p className="whitespace-pre-wrap leading-relaxed">{msg.body}</p>}

                  {/* Interactive Buttons / List Visual Preview */}
                  {msg.interactive_payload?.buttons && (
                    <div className="mt-2 pt-2 border-t border-black/10 dark:border-white/10 flex flex-wrap gap-1.5">
                      {msg.interactive_payload.buttons.map((b: any, i: number) => (
                        <span key={i} className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold border border-emerald-200 dark:border-emerald-700">
                          {b.title}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Footer: Time + Status Ticks */}
                  <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                    <span>{formatMsgTime(msg.created_at)}</span>
                    {isOut && !isNote && (
                      msg.status === 'failed' ? (
                        <span className="text-rose-600 inline-flex items-center gap-0.5 font-bold" title={msg.error_message || 'Failed'}>
                          <AlertCircle className="size-3" /> Failed
                        </span>
                      ) : msg.status === 'read' ? (
                        <CheckCheck className="size-3.5 text-sky-500" />
                      ) : msg.status === 'delivered' ? (
                        <CheckCheck className="size-3.5" />
                      ) : (
                        <Check className="size-3.5" />
                      )
                    )}
                  </div>

                  {msg.status === 'failed' && msg.error_message && (
                    <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                      {msg.error_message}
                    </p>
                  )}
                </div>

                {/* Reactions Row */}
                {Array.isArray(msg.reactions) && msg.reactions.length > 0 && (
                  <div className="flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm text-xs">
                    {msg.reactions.map((r, idx) => (
                      <span key={idx}>{r.emoji}</span>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={threadEndRef} />
      </div>

      {/* Native [popover] Reaction Picker */}
      <div
        id="wa-reaction-popover"
        ref={reactionPopoverRef}
        popover="auto"
        className="wa-popover"
      >
        <div className="flex items-center gap-1.5 p-2 rounded-2xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 shadow-xl">
          {REACTION_EMOJIS.map(emoji => (
            <button
              key={emoji}
              type="button"
              onClick={() => handleReact(emoji)}
              className="size-8 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 text-lg flex items-center justify-center transition-transform hover:scale-110"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>

      {/* Composer Area */}
      <form onSubmit={handleSend} className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#16202C] space-y-2 relative">
        {replyTo && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs">
            <div className="min-w-0">
              <span className="font-bold text-primary">Replying to: </span>
              <span className="text-slate-600 dark:text-slate-300 truncate">{replyTo.body || `[${replyTo.message_type}]`}</span>
            </div>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
              <X className="size-3.5 text-slate-400" />
            </button>
          </div>
        )}

        {pendingFile && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs">
            <span className="font-semibold text-emerald-700 dark:text-emerald-300 truncate">
              📎 {pendingFile.name} ({Math.round(pendingFile.size / 1024)} KB)
            </span>
            <button type="button" onClick={() => setPendingFile(null)} aria-label="Remove attachment">
              <X className="size-3.5 text-emerald-600" />
            </button>
          </div>
        )}

        {/* Native [popover] Slash Quick-Replies Picker */}
        <div
          id="wa-quick-reply-popover"
          ref={quickReplyPopoverRef}
          popover="auto"
          className={`wa-popover ${quickReplyFallbackOpen ? ':popover-open block' : ''}`}
        >
          <div className="w-80 max-w-[90vw] max-h-64 overflow-y-auto rounded-2xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 shadow-2xl p-2 space-y-1">
            <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Quick Replies (Click to insert)
            </div>
            {quickReplies.length === 0 ? (
              <p className="px-2 py-3 text-xs text-slate-400">No quick replies configured.</p>
            ) : (
              quickReplies.map(qr => (
                <button
                  key={qr.id}
                  type="button"
                  onClick={() => handleApplyQuickReply(qr)}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{qr.title}</span>
                    <code className="text-[10px] text-primary font-mono">/{qr.shortcut}</code>
                  </div>
                  <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{qr.body}</p>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept="image/*,video/mp4,audio/*,.pdf,.doc,.docx"
              onChange={e => setPendingFile(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              title="Attach image, PDF, audio or video"
            >
              <Paperclip className="size-3.5" /> Media
            </button>
            <button
              type="button"
              onClick={toggleQuickReplyMenu}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              title="Quick replies (or type /)"
            >
              <Zap className="size-3.5 text-amber-500" /> /Quick
            </button>
            <button
              type="button"
              onClick={() => setTemplateDialogOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <FileText className="size-3.5 text-emerald-600" /> Template
            </button>
            <button
              type="button"
              onClick={handleAiDraft}
              disabled={aiDrafting}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/50 text-xs font-bold text-purple-700 dark:text-purple-300 disabled:opacity-60"
            >
              <Sparkles className="size-3.5" /> {aiDrafting ? 'Drafting...' : 'AI Draft'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsInternalNote(v => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
              isInternalNote
                ? 'bg-amber-500 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-amber-50'
            }`}
          >
            <StickyNote className="size-3.5" /> {isInternalNote ? 'Internal Note Mode' : 'Note'}
          </button>
        </div>

        {/* Input Row */}
        <div className="flex items-end gap-2">
          <textarea
            rows={compact ? 2 : 2}
            value={draft}
            onChange={e => handleInputChange(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={
              isInternalNote
                ? 'Write a private note for teammates (never sent to WhatsApp)...'
                : 'Type a WhatsApp reply or "/" for quick replies (Enter to send)...'
            }
            className={`flex-1 rounded-xl px-3.5 py-2.5 text-sm resize-none outline-none border transition-all ${
              isInternalNote
                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700 focus:ring-2 focus:ring-amber-400'
                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-emerald-500'
            }`}
          />
          <button
            type="submit"
            disabled={sending || (!draft.trim() && !pendingFile)}
            className={`h-11 px-4 rounded-xl font-bold text-sm text-white flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 ${
              isInternalNote ? 'bg-amber-500 hover:bg-amber-600' : 'bg-[#25D366] hover:bg-[#1ebe5a]'
            }`}
          >
            <Send className="size-4" />
            {!compact && <span>{sending ? 'Sending...' : isInternalNote ? 'Add Note' : 'Send'}</span>}
          </button>
        </div>
      </form>

      {/* Media Lightbox (<dialog> via NativeDialog) */}
      <NativeDialog
        isOpen={Boolean(lightboxMedia)}
        onClose={() => setLightboxMedia(null)}
        ariaLabel="Media Preview"
        closedBy="any"
        className="w-[calc(100%-2rem)] max-w-3xl p-0 m-auto bg-slate-950 rounded-2xl overflow-hidden border border-slate-800"
      >
        {lightboxMedia && (
          <figure className="relative flex flex-col items-center p-4">
            <button
              type="button"
              onClick={() => setLightboxMedia(null)}
              aria-label="Close media preview"
              className="self-end mb-2 p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white"
            >
              <X className="size-4" />
            </button>
            <img src={lightboxMedia.url} alt={lightboxMedia.caption || 'Preview'} className="max-h-[75dvh] w-auto rounded-xl object-contain" />
            {lightboxMedia.caption && (
              <figcaption className="mt-3 text-xs text-slate-300 text-center">{lightboxMedia.caption}</figcaption>
            )}
          </figure>
        )}
      </NativeDialog>

      {/* Template Picker (<dialog> via NativeDialog) */}
      <NativeDialog
        isOpen={templateDialogOpen}
        onClose={() => setTemplateDialogOpen(false)}
        ariaLabelledBy="wa-tpl-dialog-title"
        closedBy="any"
        className="w-[calc(100%-2rem)] max-w-xl p-0 m-auto bg-white dark:bg-[#1A2633] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
      >
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 id="wa-tpl-dialog-title" className="text-base font-bold text-slate-900 dark:text-white">
                Send WhatsApp Template Message
              </h1>
              <p className="text-xs text-slate-500">Use approved Meta templates when the 24-hour window is closed.</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSyncTemplates}
                disabled={syncingTemplates}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold hover:bg-slate-200"
              >
                <RefreshCw className={`size-3.5 ${syncingTemplates ? 'animate-spin' : ''}`} /> Sync
              </button>
              <button type="button" onClick={() => setTemplateDialogOpen(false)} aria-label="Close template dialog" className="p-1 text-slate-400 hover:text-slate-600">
                <X className="size-4" />
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <select
              value={selectedTemplateId}
              onChange={e => setSelectedTemplateId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2.5 text-sm font-semibold"
            >
              <option value="">Select an approved template...</option>
              {localTemplates.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.language}) — {t.status}
                </option>
              ))}
            </select>

            {selectedTemplate && (
              <>
                <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs whitespace-pre-wrap text-slate-700 dark:text-slate-200">
                  {templateBodyPreview || 'No body text'}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[0, 1, 2].map(idx => (
                    <input
                      key={idx}
                      value={templateParams[idx] || ''}
                      onChange={e => {
                        const next = [...templateParams];
                        next[idx] = e.target.value;
                        setTemplateParams(next);
                      }}
                      placeholder={`Variable {{${idx + 1}}}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setTemplateDialogOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSendTemplate}
              disabled={!selectedTemplate || sending}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-[#25D366] text-white hover:bg-[#1ebe5a] disabled:opacity-50"
            >
              {sending ? 'Sending...' : 'Send Template'}
            </button>
          </div>
        </div>
      </NativeDialog>
    </div>
  );
};
