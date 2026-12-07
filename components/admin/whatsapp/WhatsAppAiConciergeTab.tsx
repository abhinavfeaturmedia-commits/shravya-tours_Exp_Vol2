import React, { useEffect, useState } from 'react';
import { BookOpen, Bot, Plus, Send, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { whatsappApi } from '../../../src/lib/whatsappApi';

interface WhatsAppAiConciergeTabProps {
  staff: any[];
}

export const WhatsAppAiConciergeTab: React.FC<WhatsAppAiConciergeTabProps> = ({ staff }) => {
  const [cfg, setCfg] = useState<any>({
    is_active: 1,
    auto_reply_enabled: 0,
    system_prompt: '',
    max_replies_per_conversation: 5,
    rate_limit_per_minute: 25,
    handoff_staff_id: '',
    include_packages_catalog: 1,
  });
  const [kbDocs, setKbDocs] = useState<any[]>([]);
  const [usage, setUsage] = useState<any[]>([]);
  const [newDoc, setNewDoc] = useState({ title: '', category: 'FAQ', content: '' });
  const [saving, setSaving] = useState(false);

  // Playground Test State
  const [playInput, setPlayInput] = useState('Hi, do you have a 5-day Kashmir honeymoon package under ₹35,000?');
  const [playReply, setPlayReply] = useState<{ reply: string; handoff: boolean; model?: string; latencyMs?: number } | null>(null);
  const [testing, setTesting] = useState(false);

  const loadAll = async () => {
    try {
      const [c, kb, u] = await Promise.all([
        whatsappApi.getAiConfig(),
        whatsappApi.getKnowledgeDocs(),
        whatsappApi.getAiUsage(),
      ]);
      if (c && c.id) setCfg(c);
      setKbDocs(kb);
      setUsage(u);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load AI configuration');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSaveCfg = async () => {
    setSaving(true);
    try {
      await whatsappApi.saveAiConfig(cfg);
      toast.success('AI Concierge settings saved');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save AI config');
    } finally {
      setSaving(false);
    }
  };

  const handleAddKbDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDoc.title.trim() || !newDoc.content.trim()) return;
    try {
      await whatsappApi.addKnowledgeDoc(newDoc);
      toast.success('Knowledge document added');
      setNewDoc({ title: '', category: 'FAQ', content: '' });
      loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add KB document');
    }
  };

  const handleTestPlayground = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playInput.trim()) return;
    setTesting(true);
    try {
      const res = await whatsappApi.testAiPlayground(playInput.trim());
      setPlayReply(res);
    } catch (err: any) {
      toast.error(err?.message || 'Playground failed — check your OpenRouter key in Settings → Integrations');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Setup & Knowledge Base */}
      <div className="lg:col-span-7 space-y-5">
        <div className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bot className="size-5 text-purple-600" />
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Free OpenRouter AI Travel Concierge</h2>
                <p className="text-xs text-slate-500">Uses your existing Free OpenRouter policy—zero extra per-seat AI fees.</p>
              </div>
            </div>
            <button type="button" onClick={handleSaveCfg} disabled={saving}
              className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold disabled:opacity-50">
              {saving ? 'Saving...' : 'Save AI Config'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer">
              <span>Enable AI Drafts in Inbox</span>
              <input type="checkbox" checked={Boolean(cfg.is_active)} onChange={e => setCfg({ ...cfg, is_active: e.target.checked ? 1 : 0 })} />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer">
              <span>Enable 24/7 Auto-Reply Bot</span>
              <input type="checkbox" checked={Boolean(cfg.auto_reply_enabled)} onChange={e => setCfg({ ...cfg, auto_reply_enabled: e.target.checked ? 1 : 0 })} />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer sm:col-span-2">
              <span>Auto-Include Live Tour Packages Catalog in AI Context</span>
              <input type="checkbox" checked={Boolean(cfg.include_packages_catalog)} onChange={e => setCfg({ ...cfg, include_packages_catalog: e.target.checked ? 1 : 0 })} />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Max AI Replies / Chat</label>
              <input type="number" min={1} max={20} value={cfg.max_replies_per_conversation || 5}
                onChange={e => setCfg({ ...cfg, max_replies_per_conversation: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-bold" />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Account Burst Cap / Min</label>
              <input type="number" min={1} max={120} value={cfg.rate_limit_per_minute || 25}
                onChange={e => setCfg({ ...cfg, rate_limit_per_minute: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-bold" />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Handoff To Agent</label>
              <select value={cfg.handoff_staff_id || ''} onChange={e => setCfg({ ...cfg, handoff_staff_id: e.target.value || null })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-bold">
                <option value="">Unassigned Queue</option>
                {staff.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">AI Concierge Instructions</label>
            <textarea rows={4} value={cfg.system_prompt || ''} onChange={e => setCfg({ ...cfg, system_prompt: e.target.value })}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs" />
          </div>
        </div>

        {/* Knowledge Base */}
        <div className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <BookOpen className="size-4 text-emerald-600" />
            <h3 className="text-sm font-bold">Travel Knowledge Base ({kbDocs.length})</h3>
          </div>
          <form onSubmit={handleAddKbDoc} className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-3 gap-2">
              <input required placeholder="Doc Title (e.g. Kashmir Weather & Packing)" value={newDoc.title}
                onChange={e => setNewDoc({ ...newDoc, title: e.target.value })}
                className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs" />
              <select value={newDoc.category} onChange={e => setNewDoc({ ...newDoc, category: e.target.value })}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs">
                <option value="FAQ">FAQ</option>
                <option value="Policies">Policies</option>
                <option value="Destinations">Destinations</option>
              </select>
            </div>
            <textarea required rows={3} placeholder="Paste accurate FAQs, cancellation terms, or package details..." value={newDoc.content}
              onChange={e => setNewDoc({ ...newDoc, content: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-2.5 text-xs" />
            <button type="submit" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold">
              <Plus className="size-3.5" /> Add to Knowledge Base
            </button>
          </form>

          <div className="space-y-2">
            {kbDocs.map(d => (
              <div key={d.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-slate-900 dark:text-white">{d.title}</span>
                  <span className="ml-2 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">{d.category}</span>
                  <p className="text-slate-500 mt-1 line-clamp-2">{d.content}</p>
                </div>
                <button type="button" onClick={async () => { await whatsappApi.deleteKnowledgeDoc(d.id); loadAll(); }}
                  className="text-rose-500 p-1 hover:bg-rose-50 rounded"><Trash2 className="size-3.5" /></button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right: AI Playground & Usage Stats */}
      <div className="lg:col-span-5 space-y-5">
        <div className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-purple-600" />
            <h3 className="text-sm font-bold">AI Playground (Test Before Enabling)</h3>
          </div>
          <form onSubmit={handleTestPlayground} className="space-y-2">
            <textarea rows={3} value={playInput} onChange={e => setPlayInput(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs" />
            <button type="submit" disabled={testing}
              className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50">
              <Send className="size-3.5" /> {testing ? 'Thinking...' : 'Test Concierge Reply'}
            </button>
          </form>
          {playReply && (
            <div className="p-3.5 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 text-xs space-y-2">
              <p className="whitespace-pre-wrap text-slate-800 dark:text-slate-100">{playReply.reply}</p>
              <div className="flex items-center justify-between text-[10px] text-purple-600 dark:text-purple-300 font-bold pt-1 border-t border-purple-200/50">
                <span>Model: {playReply.model || 'Free OpenRouter'}</span>
                <span>{playReply.latencyMs}ms · {playReply.handoff ? 'Would Hand Off to Human' : 'AI Handled'}</span>
              </div>
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-bold">Recent AI Usage (Last 30 Days)</h3>
          {usage.length === 0 ? (
            <p className="text-xs text-slate-400">No AI drafts or auto-replies logged yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {usage.slice(0, 10).map((u, idx) => (
                <div key={idx} className="py-2 flex items-center justify-between">
                  <span className="font-semibold">{String(u.day).slice(0, 10)} · {u.mode}</span>
                  <span className="text-slate-500">{u.calls} calls · {u.handoffs || 0} handoffs</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
