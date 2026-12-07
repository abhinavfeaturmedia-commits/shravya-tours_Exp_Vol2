import React, { useEffect, useState } from 'react';
import { GitBranch, Plus, Sparkles, Trash2, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { NativeDialog } from '../../ui/NativeDialog';
import { whatsappApi } from '../../../src/lib/whatsappApi';

export const WhatsAppAutomationsTab: React.FC = () => {
  const [subTab, setSubTab] = useState<'rules' | 'flows'>('flows');
  const [automations, setAutomations] = useState<any[]>([]);
  const [flows, setFlows] = useState<any[]>([]);

  // New Automation Dialog
  const [ruleOpen, setRuleOpen] = useState(false);
  const [ruleForm, setRuleForm] = useState({
    name: '',
    triggerType: 'keyword_match',
    keywords: 'kashmir, goa, price',
    replyText: 'Namaste {{name}}! 🙏 Thank you for contacting Shrawello Travel Hub. Our holiday specialist is reviewing your trip query right now!',
    tag: '',
  });

  // New Flow Dialog
  const [flowOpen, setFlowOpen] = useState(false);
  const [flowName, setFlowName] = useState('Travel Destination Qualifier');
  const [flowTrigger, setFlowTrigger] = useState<'first_inbound_message' | 'keyword_match'>('keyword_match');
  const [flowKeywords, setFlowKeywords] = useState('hi, hello, packages, plan');
  const [welcomePrompt, setWelcomePrompt] = useState('Namaste {{name}}! 🌍 Welcome to Shrawello Travel Hub. Which kind of trip are you dreaming about?');
  const [btn1, setBtn1] = useState('Kashmir / Himachal');
  const [btn2, setBtn2] = useState('Goa / Kerala');
  const [btn3, setBtn3] = useState('Custom Trip');

  const loadAll = async () => {
    try {
      const [a, f] = await Promise.all([whatsappApi.getAutomations(), whatsappApi.getFlows()]);
      setAutomations(a);
      setFlows(f);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load automations');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateStarterFlow = async () => {
    const nodes = [
      { node_key: 'start', node_type: 'start', config: { next_node_key: 'ask_dest' } },
      {
        node_key: 'ask_dest',
        node_type: 'send_buttons',
        config: {
          text: welcomePrompt,
          save_var: 'destination',
          buttons: [
            { reply_id: 'dest_north', title: btn1.slice(0, 20), next_node_key: 'ask_dates' },
            { reply_id: 'dest_beach', title: btn2.slice(0, 20), next_node_key: 'ask_dates' },
            { reply_id: 'dest_custom', title: btn3.slice(0, 20), next_node_key: 'ask_dates' },
          ],
        },
      },
      {
        node_key: 'ask_dates',
        node_type: 'collect_input',
        config: {
          prompt_text: 'Wonderful choice ({{vars.destination}})! ✨ When are you planning to travel and for how many people?',
          var_key: 'travelers',
          next_node_key: 'handoff_team',
        },
      },
      {
        node_key: 'handoff_team',
        node_type: 'handoff',
        config: {
          note: 'Traveler chose {{vars.destination}} for {{vars.travelers}}. Ready for quote!',
        },
      },
    ];

    try {
      await whatsappApi.createFlow({
        name: flowName,
        description: 'Interactive 3-button travel inquiry collector with automatic CRM handoff',
        triggerType: flowTrigger,
        triggerKeywords: flowKeywords.split(',').map(k => k.trim()).filter(Boolean),
        nodes,
        isActive: true,
      });
      toast.success('Interactive Button Flow created and activated!');
      setFlowOpen(false);
      loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create flow');
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const steps: any[] = [];
    if (ruleForm.tag.trim()) steps.push({ type: 'add_tag', tag: ruleForm.tag.trim() });
    if (ruleForm.replyText.trim()) steps.push({ type: 'send_text', text: ruleForm.replyText.trim() });
    try {
      await whatsappApi.createAutomation({
        name: ruleForm.name,
        triggerType: ruleForm.triggerType,
        triggerConfig: { keywords: ruleForm.keywords.split(',').map(k => k.trim()).filter(Boolean) },
        steps,
        isActive: true,
      });
      toast.success('Automation rule saved');
      setRuleOpen(false);
      loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create rule');
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">No-Code Automations & Button Flows</h2>
          <p className="text-xs text-slate-500">Build interactive tap-button menus and instant keyword replies.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button type="button" onClick={() => setSubTab('flows')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${subTab === 'flows' ? 'bg-white dark:bg-slate-700 shadow-sm' : 'text-slate-500'}`}>
              <GitBranch className="size-3.5 inline mr-1" /> Button Flows ({flows.length})
            </button>
            <button type="button" onClick={() => setSubTab('rules')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${subTab === 'rules' ? 'bg-white dark:bg-slate-700 shadow-sm' : 'text-slate-500'}`}>
              <Zap className="size-3.5 inline mr-1" /> Rule Triggers ({automations.length})
            </button>
          </div>
          {subTab === 'flows' ? (
            <button type="button" onClick={() => setFlowOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold">
              <Plus className="size-3.5" /> New Button Flow
            </button>
          ) : (
            <button type="button" onClick={() => setRuleOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold">
              <Plus className="size-3.5" /> New Rule
            </button>
          )}
        </div>
      </div>

      {subTab === 'flows' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {flows.length === 0 ? (
            <div className="col-span-2 bg-white dark:bg-[#1A2633] border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-8 text-center space-y-3">
              <Sparkles className="size-8 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold">Launch a Travel Button Bot in 1 Click</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Automatically greets new WhatsApp inquiries with tappable destination buttons, collects travel dates & pax, and hands off straight to your sales team.
              </p>
              <button type="button" onClick={() => setFlowOpen(true)} className="px-4 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold">
                Create Starter Travel Flow
              </button>
            </div>
          ) : (
            flows.map(f => (
              <div key={f.id} className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${f.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        {f.is_active ? 'Active' : 'Paused'}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono">{f.trigger_type}</span>
                    </div>
                    <h3 className="text-base font-bold mt-1">{f.name}</h3>
                    {f.description && <p className="text-xs text-slate-500">{f.description}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={async () => { await whatsappApi.updateFlow(f.id, { isActive: !f.is_active }); loadAll(); }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold">
                      {f.is_active ? 'Pause' : 'Activate'}
                    </button>
                    <button type="button" onClick={async () => { await whatsappApi.deleteFlow(f.id); loadAll(); }}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"><Trash2 className="size-3.5" /></button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {(f.nodes || []).map((n: any) => (
                    <span key={n.node_key} className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-medium">
                      {n.node_type}
                    </span>
                  ))}
                  <span className="ml-auto text-slate-400 font-bold">{f.run_count || 0} runs</span>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {automations.map(a => (
            <div key={a.id} className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-2">
              <div className="flex items-start justify-between">
                <div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${a.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                    {a.is_active ? 'Active' : 'Paused'}
                  </span>
                  <h3 className="text-base font-bold mt-1">{a.name}</h3>
                  <p className="text-xs text-slate-400 font-mono">{a.trigger_type}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={async () => { await whatsappApi.updateAutomation(a.id, { isActive: !a.is_active }); loadAll(); }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold">
                    {a.is_active ? 'Pause' : 'Enable'}
                  </button>
                  <button type="button" onClick={async () => { await whatsappApi.deleteAutomation(a.id); loadAll(); }}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"><Trash2 className="size-3.5" /></button>
                </div>
              </div>
              <p className="text-xs text-slate-500">{(a.steps || []).length} step(s) · {a.run_count || 0} runs</p>
            </div>
          ))}
        </div>
      )}

      {/* Flow Builder Dialog */}
      <NativeDialog isOpen={flowOpen} onClose={() => setFlowOpen(false)} ariaLabelledBy="wa-flow-title" closedBy="any"
        className="w-[calc(100%-2rem)] max-w-lg p-0 m-auto bg-white dark:bg-[#1A2633] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h1 id="wa-flow-title" className="text-base font-bold">Create Interactive Button Flow</h1>
            <button type="button" onClick={() => setFlowOpen(false)} aria-label="Close"><X className="size-4" /></button>
          </div>
          <input value={flowName} onChange={e => setFlowName(e.target.value)} placeholder="Flow Name"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-bold" />
          <div className="grid grid-cols-2 gap-2">
            <select value={flowTrigger} onChange={e => setFlowTrigger(e.target.value as any)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-bold">
              <option value="keyword_match">On Keyword Match</option>
              <option value="first_inbound_message">On First Inbound Message</option>
            </select>
            <input value={flowKeywords} onChange={e => setFlowKeywords(e.target.value)} placeholder="Keywords (comma-separated)"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
          </div>
          <textarea rows={3} value={welcomePrompt} onChange={e => setWelcomePrompt(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs" />
          <div className="grid grid-cols-3 gap-2">
            <input value={btn1} onChange={e => setBtn1(e.target.value)} maxLength={20} placeholder="Button 1"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-2 text-xs" />
            <input value={btn2} onChange={e => setBtn2(e.target.value)} maxLength={20} placeholder="Button 2"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-2 text-xs" />
            <input value={btn3} onChange={e => setBtn3(e.target.value)} maxLength={20} placeholder="Button 3"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-2 text-xs" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFlowOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500">Cancel</button>
            <button type="button" onClick={handleCreateStarterFlow} className="px-4 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold">
              Save & Activate Flow
            </button>
          </div>
        </div>
      </NativeDialog>

      {/* Rule Automation Dialog */}
      <NativeDialog isOpen={ruleOpen} onClose={() => setRuleOpen(false)} ariaLabelledBy="wa-rule-title" closedBy="any"
        className="w-[calc(100%-2rem)] max-w-lg p-0 m-auto bg-white dark:bg-[#1A2633] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <form onSubmit={handleCreateRule} className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h1 id="wa-rule-title" className="text-base font-bold">New Automation Rule</h1>
            <button type="button" onClick={() => setRuleOpen(false)} aria-label="Close"><X className="size-4" /></button>
          </div>
          <input required placeholder="Rule Name (e.g. Kashmir Inquiry Auto-Ack)" value={ruleForm.name}
            onChange={e => setRuleForm({ ...ruleForm, name: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <select value={ruleForm.triggerType} onChange={e => setRuleForm({ ...ruleForm, triggerType: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-bold">
              <option value="keyword_match">Keyword Match</option>
              <option value="first_inbound">First Inbound Message</option>
              <option value="inbound_message">Every Inbound Message</option>
            </select>
            <input placeholder="Keywords (comma-separated)" value={ruleForm.keywords}
              onChange={e => setRuleForm({ ...ruleForm, keywords: e.target.value })}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
          </div>
          <input placeholder="Auto-Add Tag (optional, e.g. Kashmir-Lead)" value={ruleForm.tag}
            onChange={e => setRuleForm({ ...ruleForm, tag: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
          <textarea rows={3} placeholder="Auto-Reply Message ({{name}} supported)" value={ruleForm.replyText}
            onChange={e => setRuleForm({ ...ruleForm, replyText: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRuleOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold">Save Rule</button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
};
