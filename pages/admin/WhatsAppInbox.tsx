import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, BookOpen, Bot, CheckCircle2, ExternalLink, FlaskConical, GitBranch, MessageCircle,
  Phone, Plus, Radio, RefreshCw, Search, Send, Settings as SettingsIcon,
  ShieldCheck, Sparkles, Tag, Users, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { NativeDialog } from '../../components/ui/NativeDialog';
import { WhatsAppThreadView } from '../../components/admin/whatsapp/WhatsAppThreadView';
import { WhatsAppContactsTab } from '../../components/admin/whatsapp/WhatsAppContactsTab';
import { WhatsAppBroadcastsTab } from '../../components/admin/whatsapp/WhatsAppBroadcastsTab';
import { WhatsAppAutomationsTab } from '../../components/admin/whatsapp/WhatsAppAutomationsTab';
import { WhatsAppAiConciergeTab } from '../../components/admin/whatsapp/WhatsAppAiConciergeTab';
import { WhatsAppSetupGuide } from '../../components/admin/whatsapp/WhatsAppSetupGuide';
import {
  WaConversationItem,
  WaMessageItem,
  useWhatsAppRealtime,
  whatsappApi,
} from '../../src/lib/whatsappApi';

type MainTab = 'inbox' | 'contacts' | 'broadcasts' | 'automations' | 'ai' | 'simulator' | 'setup';

export const WhatsAppInbox: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { staff } = useAuth();
  const { updateLead } = useData();

  const [activeTab, setActiveTab] = useState<MainTab>('inbox');
  const [health, setHealth] = useState<any>(null);

  // Inbox State
  const [conversations, setConversations] = useState<WaConversationItem[]>([]);
  const [convFilter, setConvFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedConvId, setSelectedConvId] = useState<string | null>(searchParams.get('c'));
  const [activeConv, setActiveConv] = useState<WaConversationItem | null>(null);
  const [messages, setMessages] = useState<WaMessageItem[]>([]);
  const [linkedLead, setLinkedLead] = useState<any>(null);
  const [linkedBookings, setLinkedBookings] = useState<any[]>([]);
  const [quickReplies, setQuickReplies] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const autoSelectedRef = useRef(Boolean(searchParams.get('c')));

  // New Chat Dialog
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatPhone, setNewChatPhone] = useState('');
  const [newChatName, setNewChatName] = useState('');

  // Simulator Tab State
  const [simPhone, setSimPhone] = useState('+919876543210');
  const [simName, setSimName] = useState('Rohan Verma');
  const [simText, setSimText] = useState('Hi, looking for a 5 nights Kashmir honeymoon package for 2 adults with budget around 45k');
  const [simulating, setSimulating] = useState(false);

  const loadHealthAndMeta = useCallback(async () => {
    try {
      const [h, qr, tpl] = await Promise.all([
        whatsappApi.getHealth(),
        whatsappApi.getQuickReplies(),
        whatsappApi.getTemplates(),
      ]);
      setHealth(h);
      setQuickReplies(qr);
      setTemplates(tpl);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const list = await whatsappApi.getConversations(convFilter, searchQuery);
      setConversations(list);
      if (!autoSelectedRef.current && list.length > 0 && window.innerWidth >= 640) {
        autoSelectedRef.current = true;
        setSelectedConvId(list[0].id);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load WhatsApp conversations');
    }
  }, [convFilter, searchQuery]);

  const loadThread = useCallback(async (convId: string) => {
    try {
      const detail = await whatsappApi.getMessages(convId);
      setActiveConv(detail.conversation);
      setMessages(detail.messages);
      setLinkedLead(detail.lead);
      setLinkedBookings(detail.bookings || []);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load messages');
    }
  }, []);

  useEffect(() => {
    loadHealthAndMeta();
  }, [loadHealthAndMeta]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (selectedConvId) {
      loadThread(selectedConvId);
    }
  }, [selectedConvId, loadThread]);

  // Real-time SSE updates (instant message, delivery tick, and reaction push)
  useWhatsAppRealtime(
    useCallback((evt: any) => {
      if (evt.event === 'message:new') {
        loadConversations();
        if (evt.conversationId === selectedConvId && evt.message) {
          setMessages(prev => (prev.some(m => m.id === evt.message.id) ? prev : [...prev, evt.message]));
        }
      } else if (evt.event === 'message:status' && evt.conversationId === selectedConvId) {
        setMessages(prev =>
          prev.map(m =>
            m.id === evt.messageId || (evt.wamid && m.wamid === evt.wamid)
              ? { ...m, status: evt.status, error_message: evt.errorMessage || m.error_message }
              : m
          )
        );
      } else if (evt.event === 'message:reaction' && evt.conversationId === selectedConvId) {
        setMessages(prev =>
          prev.map(m => (m.id === evt.messageId ? { ...m, reactions: evt.reactions } : m))
        );
      } else if (evt.event === 'conversation:updated') {
        loadConversations();
        if (evt.conversationId === selectedConvId) loadThread(selectedConvId);
      }
    }, [selectedConvId, loadConversations, loadThread])
  );

  const totalUnread = useMemo(
    () => conversations.reduce((sum, c) => sum + Number(c.unread_count || 0), 0),
    [conversations]
  );

  const handleStartNewChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChatPhone.trim()) return;
    try {
      const res = await whatsappApi.createContact({
        phone: newChatPhone.trim(),
        name: newChatName.trim(),
      });
      setNewChatOpen(false);
      setNewChatPhone('');
      setNewChatName('');
      await loadConversations();
      if (res?.conversationId) {
        setSelectedConvId(res.conversationId);
        setActiveTab('inbox');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to start chat');
    }
  };

  const handleSimulateInbound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simPhone.trim() || !simText.trim()) return;
    setSimulating(true);
    try {
      const res = await whatsappApi.simulateInbound({
        fromPhone: simPhone.trim(),
        profileName: simName.trim(),
        text: simText.trim(),
      });
      toast.success('Simulated inbound WhatsApp message processed! Auto-Lead & Flow/AI checked.');
      await loadConversations();
      if (res?.conversationId) {
        setSelectedConvId(res.conversationId);
        setActiveTab('inbox');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Simulation failed');
    } finally {
      setSimulating(false);
    }
  };

  const handleUpdateConv = async (updates: Record<string, any>) => {
    if (!activeConv) return;
    try {
      await whatsappApi.updateConversation(activeConv.id, updates);
      await loadThread(activeConv.id);
      await loadConversations();
      toast.success('Conversation updated');
    } catch (err: any) {
      toast.error(err?.message || 'Update failed');
    }
  };

  const handleAddContactTag = async () => {
    if (!activeConv) return;
    const tag = prompt('Add tag to this WhatsApp contact (e.g. VIP, Kashmir-2026):');
    if (!tag?.trim()) return;
    const nextTags = Array.from(new Set([...(activeConv.contact_tags || []), tag.trim()]));
    await whatsappApi.updateContact(activeConv.wa_contact_id, { tags: nextTags });
    await loadThread(activeConv.id);
    await loadConversations();
  };

  const handleSelectConversation = (id: string) => {
    setSelectedConvId(id);
    setSearchParams({ c: id }, { replace: true });
  };

  return (
    <div className="flex flex-col min-h-full bg-slate-50 dark:bg-[#0D141F]">
      {/* Top Bar */}
      <header className="px-4 sm:px-6 py-3 bg-white dark:bg-[#151F2B] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="size-10 rounded-xl bg-[#25D366] text-white flex items-center justify-center shadow-sm">
            <MessageCircle className="size-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">WhatsApp Business CRM</h1>
              {totalUnread > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#25D366] text-white text-[10px] font-black">
                  {totalUnread} unread
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              {health?.connected ? (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                  <Radio className="size-3" /> Connected: {health.displayPhoneNumber || health.verifiedName || 'Meta Cloud API'}
                  {health.qualityRating && ` · Quality: ${health.qualityRating}`}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                  Sandbox Mode ·{' '}
                  <button type="button" onClick={() => setActiveTab('setup')} className="underline font-bold">
                    Open Step-by-Step Setup Guide
                  </button>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav aria-label="WhatsApp CRM sections" className="flex items-center gap-1 overflow-x-auto bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl">
          {[
            { id: 'inbox', label: 'Inbox', icon: MessageCircle },
            { id: 'contacts', label: 'Contacts', icon: Users },
            { id: 'broadcasts', label: 'Broadcasts', icon: Send },
            { id: 'automations', label: 'Flows & Rules', icon: GitBranch },
            { id: 'ai', label: 'AI Concierge', icon: Bot },
            { id: 'simulator', label: 'Test Simulator', icon: FlaskConical },
            { id: 'setup', label: 'Setup Guide', icon: BookOpen },
          ].map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as MainTab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${
                  activeTab === tab.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="size-3.5" /> {tab.label}
              </button>
            );
          })}
          <Link
            to="/admin/settings?tab=integrations"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:text-primary"
            title="WhatsApp API Settings"
          >
            <SettingsIcon className="size-3.5" />
          </Link>
        </nav>
      </header>

      {/* Main Content */}
      {activeTab === 'inbox' && (
        <div className="wa-workspace-shell flex flex-1 overflow-hidden">
          {/* LEFT COLUMN: Conversation List (auto-hides on mobile when thread selected) */}
          <aside className={`${selectedConvId ? 'hidden sm:flex' : 'flex'} w-full sm:w-80 lg:w-96 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#151F2B] flex-col`}>
            <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center gap-2">
                <search className="relative flex-1">
                  <Search className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Search chats, phones, destinations..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  />
                </search>
                <button
                  type="button"
                  onClick={() => setNewChatOpen(true)}
                  className="p-2 rounded-xl bg-[#25D366] text-white hover:bg-[#1ebe5a]"
                  title="Start New WhatsApp Chat"
                  aria-label="Start New WhatsApp Chat"
                >
                  <Plus className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={loadConversations}
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-primary"
                  title="Refresh"
                  aria-label="Refresh conversations"
                >
                  <RefreshCw className="size-4" />
                </button>
              </div>

              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'open', label: 'Open' },
                  { id: 'mine', label: 'Mine' },
                  { id: 'unassigned', label: 'Unassigned' },
                  { id: 'window_open', label: '24h Open' },
                  { id: 'resolved', label: 'Resolved' },
                ].map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setConvFilter(f.id)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap ${
                      convFilter === f.id
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 wa-scroll-region divide-y divide-slate-100 dark:divide-slate-800/70">
              {conversations.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 space-y-2">
                  <p>No conversations match this filter.</p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('simulator')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 font-bold"
                  >
                    Try Test Simulator →
                  </button>
                </div>
              ) : (
                conversations.map(c => {
                  const isActive = c.id === selectedConvId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectConversation(c.id)}
                      className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors ${
                        isActive
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-l-4 border-[#25D366]'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="size-10 rounded-full bg-gradient-to-br from-emerald-500 to-teal-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                        {(c.display_name || c.profile_name || 'W').slice(0, 2).toUpperCase()}
                      </div>
                      <div className="flex-1 wa-flex-safe">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {c.display_name || c.profile_name || (c.phone_e164 ? `+${c.phone_e164}` : c.bsuid)}
                          </span>
                          {c.unread_count > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#25D366] text-white text-[10px] font-black shrink-0">
                              {c.unread_count}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {c.last_message_preview || 'No messages yet'}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          {c.lead_destination && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                              {c.lead_destination}
                            </span>
                          )}
                          {c.window_open && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                              24h Open
                            </span>
                          )}
                          {c.assigned_staff_name && (
                            <span className="text-[10px] text-slate-400 truncate">· {c.assigned_staff_name}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* CENTER COLUMN: Live Thread (full width on mobile when selected) */}
          <main className={`${selectedConvId ? 'flex' : 'hidden sm:flex'} flex-1 flex-col wa-flex-safe bg-white dark:bg-[#101824]`}>
            {activeConv && (
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#16202C] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 wa-flex-safe">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedConvId(null);
                      setSearchParams({}, { replace: true });
                    }}
                    className="sm:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft className="size-4" />
                  </button>
                  <div className="wa-flex-safe">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {activeConv.display_name || activeConv.profile_name || 'Guest'}
                    </h2>
                    <p className="text-[11px] font-mono text-slate-400">
                      {activeConv.phone_e164 ? `+${activeConv.phone_e164}` : activeConv.bsuid}
                      {activeConv.wa_username && ` · @${activeConv.wa_username}`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activeConv.status}
                    onChange={e => handleUpdateConv({ status: e.target.value })}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="Open">Open</option>
                    <option value="Snoozed">Snoozed</option>
                    <option value="Resolved">Resolved</option>
                  </select>

                  <select
                    value={activeConv.assigned_staff_id || ''}
                    onChange={e => handleUpdateConv({ assigned_staff_id: e.target.value ? Number(e.target.value) : null })}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="">Unassigned</option>
                    {staff.map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => setShowRightPanel(v => !v)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold"
                  >
                    {showRightPanel ? 'Hide 360°' : 'Show 360°'}
                  </button>
                </div>
              </div>
            )}

            <WhatsAppThreadView
              conversation={activeConv}
              messages={messages}
              quickReplies={quickReplies}
              templates={templates}
              onRefresh={() => activeConv && loadThread(activeConv.id)}
              onMessageAppended={(msg) => setMessages(prev => (prev.some(m => m.id === msg.id) ? prev : [...prev, msg]))}
              onToggleAiPause={(paused) => handleUpdateConv({ ai_paused_by_human: paused })}
            />
          </main>

          {/* RIGHT COLUMN: Traveler 360° Sidebar */}
          {showRightPanel && activeConv && (
            <aside className="wa-sidebar-collapse w-80 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#151F2B] wa-scroll-region p-4 space-y-4">
              {/* Linked Lead */}
              <details open className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
                <summary className="text-xs font-bold uppercase tracking-wider text-slate-500 cursor-pointer flex items-center justify-between">
                  <span>CRM Lead Pipeline</span>
                  {linkedLead && (
                    <Link to="/admin/leads" className="text-primary hover:underline inline-flex items-center gap-0.5">
                      Open <ExternalLink className="size-3" />
                    </Link>
                  )}
                </summary>
                {linkedLead ? (
                  <div className="space-y-2 pt-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-white">{linkedLead.destination || 'General'}</span>
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-bold text-[10px]">
                        {linkedLead.status}
                      </span>
                    </div>
                    <p className="text-slate-500">Travelers: <strong>{linkedLead.travelers || 'TBD'}</strong></p>
                    <p className="text-slate-500">Budget: <strong>{linkedLead.budget || 'TBD'}</strong></p>
                    <select
                      value={linkedLead.status}
                      onChange={async (e) => {
                        await updateLead(linkedLead.id, { status: e.target.value as any });
                        loadThread(activeConv.id);
                        toast.success(`Lead stage moved to ${e.target.value}`);
                      }}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold"
                    >
                      {['New', 'Contacted', 'Quoted', 'Warm', 'Hot', 'Converted', 'Lost'].map(st => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 pt-1">No linked active Lead yet.</p>
                )}
              </details>

              {/* Contact Tags */}
              <details open className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
                <summary className="text-xs font-bold uppercase tracking-wider text-slate-500 cursor-pointer">
                  Contact Tags
                </summary>
                <div className="flex flex-wrap gap-1.5 pt-2">
                  {(activeConv.contact_tags || []).map(tag => (
                    <span key={tag} className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">
                      {tag}
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={handleAddContactTag}
                    className="px-2 py-0.5 rounded-full border border-dashed border-slate-300 text-[11px] font-bold text-slate-500 hover:border-primary hover:text-primary"
                  >
                    <Tag className="size-3 inline mr-0.5" /> Add Tag
                  </button>
                </div>
              </details>

              {/* Linked Bookings */}
              <details open className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
                <summary className="text-xs font-bold uppercase tracking-wider text-slate-500 cursor-pointer">
                  Customer Bookings ({linkedBookings.length})
                </summary>
                {linkedBookings.length === 0 ? (
                  <p className="text-xs text-slate-400 pt-1">No bookings yet.</p>
                ) : (
                  <div className="space-y-2 pt-2">
                    {linkedBookings.map((b: any) => (
                      <div key={b.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-xs">
                        <div className="font-bold text-slate-900 dark:text-white truncate">{b.title}</div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                          <span>{b.status}</span>
                          <span className="font-bold">₹{Number(b.amount || 0).toLocaleString('en-IN')}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </details>
            </aside>
          )}
        </div>
      )}

      {activeTab === 'contacts' && (
        <WhatsAppContactsTab
          onOpenChat={(convId) => {
            setSelectedConvId(convId);
            setActiveTab('inbox');
          }}
        />
      )}

      {activeTab === 'broadcasts' && <WhatsAppBroadcastsTab />}

      {activeTab === 'automations' && <WhatsAppAutomationsTab />}

      {activeTab === 'ai' && <WhatsAppAiConciergeTab staff={staff} />}

      {activeTab === 'setup' && (
        <div className="p-4 sm:p-6 max-w-4xl mx-auto w-full">
          <WhatsAppSetupGuide />
        </div>
      )}

      {activeTab === 'simulator' && (
        <div className="p-6 max-w-xl mx-auto w-full space-y-4">
          <div className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <div className="flex items-center gap-2">
              <FlaskConical className="size-5 text-emerald-600" />
              <div>
                <h2 className="text-base font-bold">Inbound WhatsApp Webhook Simulator</h2>
                <p className="text-xs text-slate-500">
                  Test Auto-Lead creation, AI trip parsing, Button Flows, and Live SSE Inbox before connecting Meta!
                </p>
              </div>
            </div>
            <form onSubmit={handleSimulateInbound} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <input required value={simPhone} onChange={e => setSimPhone(e.target.value)} placeholder="Traveler Phone"
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
                <input value={simName} onChange={e => setSimName(e.target.value)} placeholder="Traveler Name"
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
              </div>
              <textarea required rows={4} value={simText} onChange={e => setSimText(e.target.value)}
                placeholder="Type what the traveler sends on WhatsApp..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-sm" />
              <button type="submit" disabled={simulating}
                className="w-full py-2.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5a] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50">
                <Sparkles className="size-4" /> {simulating ? 'Simulating...' : 'Simulate Incoming WhatsApp Message'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Start New Chat Dialog */}
      <NativeDialog
        isOpen={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        ariaLabelledBy="wa-new-chat-title"
        closedBy="any"
        className="w-[calc(100%-2rem)] max-w-md p-0 m-auto bg-white dark:bg-[#1A2633] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
      >
        <form onSubmit={handleStartNewChat} className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h1 id="wa-new-chat-title" className="text-base font-bold">Start WhatsApp Chat</h1>
            <button type="button" onClick={() => setNewChatOpen(false)} aria-label="Close"><X className="size-4" /></button>
          </div>
          <input required placeholder="Phone (e.g. 9876543210 or +91...)" value={newChatPhone} onChange={e => setNewChatPhone(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
          <input placeholder="Traveler Name (optional)" value={newChatName} onChange={e => setNewChatName(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewChatOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold">Open Thread</button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
};
