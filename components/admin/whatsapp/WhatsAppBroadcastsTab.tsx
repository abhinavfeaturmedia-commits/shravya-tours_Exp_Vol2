import React, { useEffect, useState } from 'react';
import { BarChart3, Plus, RefreshCw, RotateCcw, Send, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { NativeDialog } from '../../ui/NativeDialog';
import { whatsappApi } from '../../../src/lib/whatsappApi';

export const WhatsAppBroadcastsTab: React.FC = () => {
  const [broadcasts, setBroadcasts] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Create Broadcast Wizard Dialog
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [form, setForm] = useState({
    name: '',
    templateId: '',
    tagFilter: '',
    leadStatusFilter: '',
    var1: '{{name}}',
    var2: '{{destination}}',
    scheduledAt: '',
    sendNow: true,
  });

  // Submit New Meta Template Dialog
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [tplForm, setTplForm] = useState({
    name: 'holiday_offer_promo',
    category: 'MARKETING',
    language: 'en',
    headerText: '',
    bodyText: 'Namaste {{1}}! ✨ Special holiday deals are now open for {{2}}. Reply YES to get your custom itinerary!',
    footerText: 'Shrawello Travel Hub',
  });

  // Detail Inspector Dialog
  const [detailData, setDetailData] = useState<{ broadcast: any; recipients: any[] } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [b, t] = await Promise.all([whatsappApi.getBroadcasts(), whatsappApi.getTemplates()]);
      setBroadcasts(b);
      setTemplates(t);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load broadcasts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSyncTemplates = async () => {
    setSyncing(true);
    try {
      const res = await whatsappApi.syncTemplates();
      toast.success(`Synced ${res.syncedCount || 0} Meta templates`);
      loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Template sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleSubmitTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await whatsappApi.submitTemplate(tplForm);
      toast.success(`Template "${res.name}" saved (${res.status})`);
      setTplModalOpen(false);
      loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to submit template');
    }
  };

  const handleCreateBroadcast = async () => {
    const tpl = templates.find(t => t.id === form.templateId);
    if (!form.name.trim() || !tpl) {
      return toast.error('Choose a campaign name and template');
    }
    try {
      const res = await whatsappApi.createBroadcast({
        name: form.name.trim(),
        templateId: tpl.id,
        templateName: tpl.name,
        templateLanguage: tpl.language || 'en',
        audienceFilter: {
          ...(form.tagFilter.trim() ? { tag: form.tagFilter.trim() } : {}),
          ...(form.leadStatusFilter ? { leadStatus: form.leadStatusFilter } : {}),
        },
        variableMapping: [form.var1, form.var2].filter(Boolean),
        scheduledAt: !form.sendNow && form.scheduledAt ? form.scheduledAt : null,
        sendNow: form.sendNow,
      });
      toast.success(`Broadcast "${form.name}" created for ${res.totalCount} contact(s)!`);
      setWizardOpen(false);
      setStep(1);
      loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create broadcast');
    }
  };

  const selectedTpl = templates.find(t => t.id === form.templateId);

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">WhatsApp Broadcasts & Meta Templates</h2>
          <p className="text-xs text-slate-500">Send template campaigns with live delivery, read, and reply tracking.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncTemplates}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold hover:bg-slate-50"
          >
            <RefreshCw className={`size-3.5 ${syncing ? 'animate-spin' : ''}`} /> Sync Meta Templates
          </button>
          <button
            type="button"
            onClick={() => setTplModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold hover:bg-slate-50"
          >
            <Plus className="size-3.5" /> New Template
          </button>
          <button
            type="button"
            onClick={() => { setStep(1); setWizardOpen(true); }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5a] text-white text-xs font-bold shadow-sm"
          >
            <Send className="size-3.5" /> New Broadcast
          </button>
        </div>
      </div>

      {/* Broadcast Campaigns Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {loading ? (
          <div className="col-span-2 text-center py-10 text-xs text-slate-400">Loading campaigns...</div>
        ) : broadcasts.length === 0 ? (
          <div className="col-span-2 bg-white dark:bg-[#1A2633] border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-8 text-center">
            <Users className="size-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No WhatsApp Broadcasts Yet</p>
            <p className="text-xs text-slate-500 mt-1">Create or sync a Meta template, then launch your first targeted holiday offer.</p>
          </div>
        ) : (
          broadcasts.map(b => (
            <div key={b.id} className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                      {b.status}
                    </span>
                    <code className="text-[11px] text-slate-400">{b.template_name} ({b.template_language})</code>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1.5">{b.name}</h3>
                </div>
                <div className="flex items-center gap-1.5">
                  {Number(b.failed_count) > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await whatsappApi.resumeBroadcast(b.id);
                        toast.success('Resuming failed recipients...');
                        loadAll();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-700 text-xs font-bold hover:bg-amber-100"
                    >
                      <RotateCcw className="size-3" /> Resume Failed
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const detail = await whatsappApi.getBroadcastDetail(b.id);
                      setDetailData(detail);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold"
                  >
                    <BarChart3 className="size-3.5" /> Details
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-5 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-center">
                <div><p className="text-base font-black text-slate-900 dark:text-white">{b.total_count}</p><p className="text-[10px] text-slate-400 uppercase font-bold">Target</p></div>
                <div><p className="text-base font-black text-emerald-600">{b.sent_count}</p><p className="text-[10px] text-slate-400 uppercase font-bold">Sent</p></div>
                <div><p className="text-base font-black text-blue-600">{b.delivered_count}</p><p className="text-[10px] text-slate-400 uppercase font-bold">Delivered</p></div>
                <div><p className="text-base font-black text-sky-500">{b.read_count}</p><p className="text-[10px] text-slate-400 uppercase font-bold">Read</p></div>
                <div><p className="text-base font-black text-purple-600">{b.replied_count}</p><p className="text-[10px] text-slate-400 uppercase font-bold">Replied</p></div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Synced Templates List */}
      <div className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Saved Meta Templates ({templates.length})</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {templates.map(t => (
            <div key={t.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">{t.name}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  t.status === 'APPROVED' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                }`}>
                  {t.status}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 line-clamp-3">
                {(t.components || []).find((c: any) => c.type === 'BODY')?.text || 'No body text'}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* 3-Step Broadcast Wizard Dialog */}
      <NativeDialog isOpen={wizardOpen} onClose={() => setWizardOpen(false)} ariaLabelledBy="wa-bcast-wizard-title" closedBy="any"
        className="w-[calc(100%-2rem)] max-w-xl p-0 m-auto bg-white dark:bg-[#1A2633] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 id="wa-bcast-wizard-title" className="text-base font-bold">New WhatsApp Broadcast (Step {step}/3)</h1>
              <p className="text-xs text-slate-500">Pick template → Filter audience → Map variables & send</p>
            </div>
            <button type="button" onClick={() => setWizardOpen(false)} aria-label="Close"><X className="size-4" /></button>
          </div>

          {step === 1 && (
            <div className="space-y-3">
              <input placeholder="Campaign Name (e.g. Kashmir Summer Early Bird)" value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
              <select value={form.templateId} onChange={e => setForm({ ...form, templateId: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm">
                <option value="">Choose a WhatsApp Template...</option>
                {templates.map(t => (
                  <option key={t.id} value={t.id}>{t.name} ({t.language}) — {t.status}</option>
                ))}
              </select>
              {selectedTpl && (
                <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs whitespace-pre-wrap">
                  {(selectedTpl.components || []).find((c: any) => c.type === 'BODY')?.text}
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <input placeholder="Filter by Contact Tag (leave blank for all non-opted-out contacts)"
                value={form.tagFilter} onChange={e => setForm({ ...form, tagFilter: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
              <select value={form.leadStatusFilter} onChange={e => setForm({ ...form, leadStatusFilter: e.target.value })}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm">
                <option value="">All Lead Stages</option>
                <option value="New">New Leads</option>
                <option value="Contacted">Contacted</option>
                <option value="Quoted">Quoted</option>
                <option value="Warm">Warm</option>
              </select>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Variable {{1}} (e.g. {{name}})" value={form.var1}
                  onChange={e => setForm({ ...form, var1: e.target.value })}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input placeholder="Variable {{2}} (e.g. {{destination}})" value={form.var2}
                  onChange={e => setForm({ ...form, var2: e.target.value })}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
              </div>
              <label className="flex items-center gap-2 text-xs font-bold">
                <input type="checkbox" checked={form.sendNow} onChange={e => setForm({ ...form, sendNow: e.target.checked })} />
                Send Immediately
              </label>
              {!form.sendNow && (
                <input type="datetime-local" value={form.scheduledAt} onChange={e => setForm({ ...form, scheduledAt: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
              )}
            </div>
          )}

          <div className="flex justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
            <button type="button" onClick={() => (step > 1 ? setStep((step - 1) as 1 | 2) : setWizardOpen(false))}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500">
              {step === 1 ? 'Cancel' : 'Back'}
            </button>
            {step < 3 ? (
              <button type="button" onClick={() => setStep((step + 1) as 2 | 3)}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold">
                Next
              </button>
            ) : (
              <button type="button" onClick={handleCreateBroadcast}
                className="px-4 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold">
                {form.sendNow ? 'Launch Broadcast' : 'Schedule Broadcast'}
              </button>
            )}
          </div>
        </div>
      </NativeDialog>

      {/* New Template Dialog */}
      <NativeDialog isOpen={tplModalOpen} onClose={() => setTplModalOpen(false)} ariaLabelledBy="wa-new-tpl-title" closedBy="any"
        className="w-[calc(100%-2rem)] max-w-lg p-0 m-auto bg-white dark:bg-[#1A2633] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <form onSubmit={handleSubmitTemplate} className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h1 id="wa-new-tpl-title" className="text-base font-bold">Submit Meta WhatsApp Template</h1>
            <button type="button" onClick={() => setTplModalOpen(false)} aria-label="Close"><X className="size-4" /></button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input required placeholder="lowercase_template_name" value={tplForm.name} onChange={e => setTplForm({ ...tplForm, name: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono" />
            <select value={tplForm.category} onChange={e => setTplForm({ ...tplForm, category: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-bold">
              <option value="MARKETING">MARKETING</option>
              <option value="UTILITY">UTILITY</option>
            </select>
          </div>
          <input placeholder="Header Text (optional)" value={tplForm.headerText} onChange={e => setTplForm({ ...tplForm, headerText: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
          <textarea required rows={4} placeholder="Body with {{1}}, {{2}} variables" value={tplForm.bodyText} onChange={e => setTplForm({ ...tplForm, bodyText: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs" />
          <input placeholder="Footer Text (optional)" value={tplForm.footerText} onChange={e => setTplForm({ ...tplForm, footerText: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTplModalOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold">Submit Template</button>
          </div>
        </form>
      </NativeDialog>

      {/* Campaign Recipients Detail Dialog */}
      <NativeDialog isOpen={Boolean(detailData)} onClose={() => setDetailData(null)} ariaLabel="Broadcast Delivery Report" closedBy="any"
        className="w-[calc(100%-2rem)] max-w-2xl p-0 m-auto bg-white dark:bg-[#1A2633] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        {detailData && (
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h1 className="text-base font-bold">{detailData.broadcast.name} — Recipients</h1>
              <button type="button" onClick={() => setDetailData(null)} aria-label="Close"><X className="size-4" /></button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {detailData.recipients.map(r => (
                <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold">{r.display_name || r.profile_name || 'Guest'}</span>
                    <span className="ml-2 font-mono text-slate-400">+{r.phone_e164}</span>
                    {r.error_message && <p className="text-rose-500 text-[11px]">{r.error_message}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    {Boolean(r.replied) && <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-700 font-bold text-[10px]">Replied</span>}
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-bold uppercase text-[10px]">{r.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </NativeDialog>
    </div>
  );
};
