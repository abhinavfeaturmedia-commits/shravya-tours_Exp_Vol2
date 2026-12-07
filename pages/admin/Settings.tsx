import React, { useState, useEffect } from 'react';
import { useSettings } from '../../context/SettingsContext';
import { useAuth } from '../../context/AuthContext';
import { toast } from 'sonner';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { INDIAN_GST_STATES, getIndianFinancialYear, DEFAULT_SAC_CODE, INDIAN_TOUR_TRAVEL_SAC_CODES, getSacDetails } from '../../utils/gstUtils';
import { api } from '../../src/lib/api';
import { whatsappApi } from '../../src/lib/whatsappApi';
import { WhatsAppSetupGuide } from '../../components/admin/whatsapp/WhatsAppSetupGuide';
import BrandSelect from '../../components/ui/BrandSelect';
import {
  OPENROUTER_FREE_MODELS as CURATED_FREE_MODELS,
  DEFAULT_FREE_MODEL,
  BENCHMARK_DEFAULT_MODELS,
  sanitizeFreeModelId,
  isExplicitFreeModelId,
} from '../../backend/config/openrouterFreeModels.js';

// ─── Sidebar tabs ────────────────────────────────────────────────────────────
const TABS = [
  { id: 'company', label: 'Company Profile', icon: 'business' },
  { id: 'finance', label: 'Finance & Tax', icon: 'account_balance' },
  { id: 'staff', label: 'Staff & Roles', icon: 'manage_accounts' },
  { id: 'integrations', label: 'Integrations & APIs', icon: 'api' },
];

// ─── Reusable field components ───────────────────────────────────────────────
const Field: React.FC<{
  label: string;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, hint, children }) => (
  <div className="space-y-1.5">
    <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{label}</label>
    {children}
    {hint && <p className="text-[10px] text-slate-400 dark:text-slate-500">{hint}</p>}
  </div>
);

const TextInput: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}> = ({ value, onChange, placeholder, type = 'text' }) => (
  <input
    type={type}
    value={value}
    onChange={e => onChange(e.target.value)}
    placeholder={placeholder}
    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-primary outline-none transition-all"
  />
);

const NumberInput: React.FC<{
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
}> = ({ value, onChange, min, max, step = 1, suffix }) => (
  <div className="flex items-center gap-2">
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={e => onChange(parseFloat(e.target.value) || 0)}
      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-primary outline-none transition-all"
    />
    {suffix && <span className="text-sm text-slate-500 font-medium whitespace-nowrap">{suffix}</span>}
  </div>
);

const Toggle: React.FC<{
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
}> = ({ checked, onChange, label, description }) => (
  <div className="flex items-center justify-between py-3 border-b border-slate-100 dark:border-slate-800 last:border-0">
    <div>
      <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{label}</p>
      {description && <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{description}</p>}
    </div>
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 ${checked ? 'bg-primary' : 'bg-slate-200 dark:bg-slate-700'}`}
    >
      <span className={`inline-block size-5 rounded-full bg-white shadow transform transition-transform duration-200 mt-0.5 ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  </div>
);

const SectionCard: React.FC<{ title: string; description?: string; children: React.ReactNode }> = ({ title, description, children }) => (
  <div className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden">
    <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
      <h3 className="text-sm font-bold text-slate-800 dark:text-white">{title}</h3>
      {description && <p className="text-xs text-slate-400 mt-0.5">{description}</p>}
    </div>
    <div className="p-6">{children}</div>
  </div>
);

// ─── Email Template Themes Configuration ───
const EMAIL_THEMES: Array<{
  id: 'luxury_indigo' | 'royal_emerald' | 'sunset_coral' | 'minimal_clean';
  name: string;
  badge: string;
  tagline: string;
  headerGradient: string;
  primaryColor: string;
  pillColor: string;
  pillBg: string;
  description: string;
}> = [
  {
    id: 'luxury_indigo',
    name: 'Modern Luxury Indigo',
    badge: 'DEFAULT BRAND',
    tagline: 'Deep indigo gradient with glowing status badges and clean typography',
    headerGradient: 'from-[#3730a3] via-[#4f46e5] to-[#6366f1]',
    primaryColor: '#4f46e5',
    pillColor: '#065f46',
    pillBg: '#d1fae5',
    description: 'Flagship look designed for all luxury holiday bookings, flight itineraries, and general customer notifications.'
  },
  {
    id: 'royal_emerald',
    name: 'Royal Emerald & Gold',
    badge: 'HERITAGE LUXURY',
    tagline: 'Forest emerald banner with warm champagne gold accent lines and badges',
    headerGradient: 'from-[#064e3b] via-[#047857] to-[#059669]',
    primaryColor: '#059669',
    pillColor: '#d97706',
    pillBg: '#fef3c7',
    description: 'Tailored for high-end luxury palace tours, VIP travelers, and bespoke premium packages.'
  },
  {
    id: 'sunset_coral',
    name: 'Sunset Coral & Violet',
    badge: 'ADVENTURE & LEISURE',
    tagline: 'Tropical sunset gradient with lively rounded cards and energetic badges',
    headerGradient: 'from-[#f43f5e] via-[#e11d48] to-[#8b5cf6]',
    primaryColor: '#e11d48',
    pillColor: '#9f1239',
    pillBg: '#ffe4e6',
    description: 'Perfect for beach holidays, honeymoon tours, road trips, and leisure excursions.'
  },
  {
    id: 'minimal_clean',
    name: 'Minimalist Executive Blue',
    badge: 'CORPORATE CRISP',
    tagline: 'Crisp monochrome dark slate with electric blue accent borders and tabular ledger',
    headerGradient: 'from-[#0f172a] to-[#1e293b]',
    primaryColor: '#2563eb',
    pillColor: '#1e40af',
    pillBg: '#dbeafe',
    description: 'Engineered for corporate clients, business delegations, car rentals, and formal accounts.'
  }
];

// ─── Section: Company Profile ─────────────────────────────────────────────────
const CompanySection: React.FC = () => {
  const { settings, updateCompany, isSaving } = useSettings();
  const [form, setForm] = useState({ ...settings.company });
  const [isDirty, setIsDirty] = useState(false);

  // Preview modal state
  const [previewTheme, setPreviewTheme] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [loadingPreview, setLoadingPreview] = useState(false);

  const set = (field: string, val: string) => {
    setForm(prev => ({ ...prev, [field]: val }));
    setIsDirty(true);
  };

  const handleOpenPreview = async (themeId: any) => {
    setPreviewTheme(themeId);
    setLoadingPreview(true);
    try {
      const res = await api.previewEmail({
        templateType: 'invoice',
        theme: themeId
      });
      if (res && res.html) {
        setPreviewHtml(res.html);
      }
    } catch (e) {
      toast.error('Failed to load email preview');
      setPreviewTheme(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleSave = async () => {
    try {
      await updateCompany(form);
      toast.success('Company profile saved');
      setIsDirty(false);
    } catch {
      toast.error('Failed to save company profile');
    }
  };

  return (
    <div className="space-y-6">
      <SectionCard title="Basic Information" description="Used in invoice headers, proposals, and email footers">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Field label="Company Name">
            <TextInput value={form.companyName} onChange={v => set('companyName', v)} placeholder="SHRAWELLO Travel Hub" />
          </Field>
          <Field label="GST Number" hint="Printed on tax invoices">
            <TextInput value={form.gstNumber} onChange={v => set('gstNumber', v)} placeholder="27AAAAA0000A1Z5" />
          </Field>
          <Field label="Email">
            <TextInput type="email" value={form.email} onChange={v => set('email', v)} placeholder="info@shrawello.com" />
          </Field>
          <Field label="Phone / WhatsApp">
            <TextInput type="tel" value={form.phone} onChange={v => set('phone', v)} placeholder="+91 98765 43210" />
          </Field>
          <Field label="Website">
            <TextInput value={form.website} onChange={v => set('website', v)} placeholder="https://shrawello.com" />
          </Field>
          <Field label="Logo URL" hint="Appears on PDF invoices & proposals">
            <TextInput value={form.logoUrl} onChange={v => set('logoUrl', v)} placeholder="https://..." />
          </Field>
        </div>
      </SectionCard>

      {/* ── Email Template Themes & Design Gallery ── */}
      <SectionCard title="Email Design Templates & Themes" description="Choose the default responsive design template used when dispatching invoices, proposals, and booking confirmations">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {EMAIL_THEMES.map(th => {
            const isSelected = (form.emailTemplateTheme || 'luxury_indigo') === th.id;
            return (
              <div
                key={th.id}
                onClick={() => set('emailTemplateTheme', th.id)}
                className={`relative rounded-2xl border transition-all cursor-pointer overflow-hidden p-5 flex flex-col justify-between ${
                  isSelected
                    ? 'border-primary ring-2 ring-primary/40 bg-primary/[0.03] dark:bg-primary/[0.06] shadow-md'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900/50'
                }`}
              >
                <div>
                  <div className={`h-12 rounded-xl bg-gradient-to-r ${th.headerGradient} p-3 flex items-center justify-between text-white shadow-inner mb-3.5`}>
                    <span className="font-extrabold tracking-wider text-xs uppercase font-sans">SHRAWELLO</span>
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-white/20 backdrop-blur-sm border border-white/30 text-white">
                      {th.badge}
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                        {th.name}
                        {isSelected && (
                          <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
                        )}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                        {th.tagline}
                      </p>
                    </div>
                    <input
                      type="radio"
                      name="emailTemplateTheme"
                      checked={isSelected}
                      onChange={() => set('emailTemplateTheme', th.id)}
                      className="accent-primary size-4 mt-0.5 cursor-pointer"
                    />
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400">
                    {th.description.slice(0, 42)}...
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenPreview(th.id);
                    }}
                    className="text-xs font-bold text-primary hover:text-primary/80 flex items-center gap-1 transition-colors px-2.5 py-1 rounded-lg hover:bg-primary/10"
                  >
                    <span className="material-symbols-outlined text-[15px]">visibility</span>
                    Live Preview
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </SectionCard>

      <SectionCard title="Registered Address" description="Used in invoice footers and legal documents">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="md:col-span-2">
            <Field label="Street Address">
              <TextInput value={form.registeredAddress} onChange={v => set('registeredAddress', v)} placeholder="Building, Street, Area" />
            </Field>
          </div>
          <Field label="City">
            <TextInput value={form.city} onChange={v => set('city', v)} placeholder="Mumbai" />
          </Field>
          <Field label="State">
            <TextInput value={form.state} onChange={v => set('state', v)} placeholder="Maharashtra" />
          </Field>
          <Field label="PIN Code">
            <TextInput value={form.pincode} onChange={v => set('pincode', v)} placeholder="400001" />
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Social Media" description="Linked in marketing emails and proposals">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Field label="Instagram">
            <TextInput value={form.instagram} onChange={v => set('instagram', v)} placeholder="https://instagram.com/shrawellotravelhub" />
          </Field>
          <Field label="Facebook">
            <TextInput value={form.facebook} onChange={v => set('facebook', v)} placeholder="https://facebook.com/shrawellotravelhub" />
          </Field>
        </div>
      </SectionCard>

      {isDirty && (
        <div className="flex justify-end">
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="flex items-center gap-2 px-6 py-2.5 bg-primary text-white font-bold rounded-xl shadow-lg shadow-primary/20 hover:bg-primary/90 transition-all disabled:opacity-60"
          >
            {isSaving ? (
              <><span className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Saving...</>
            ) : (
              <><span className="material-symbols-outlined text-[18px]">save</span>Save Changes</>
            )}
          </button>
        </div>
      )}

      {/* Live Email Preview Modal */}
      {previewTheme && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
          <div 
            className="w-full max-w-3xl bg-white dark:bg-[#0f172a] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col h-[85vh]"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-900">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-primary text-[22px]">mark_email_read</span>
                <div>
                  <h3 className="text-sm font-bold text-slate-800 dark:text-white">Email Design Live Preview</h3>
                  <p className="text-[11px] text-slate-400 font-mono">Theme: {EMAIL_THEMES.find(t => t.id === previewTheme)?.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTheme(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="flex-1 bg-slate-100 dark:bg-slate-950 p-4 overflow-y-auto flex items-center justify-center">
              {loadingPreview ? (
                <div className="flex flex-col items-center gap-3 text-slate-400">
                  <span className="size-8 border-3 border-primary/30 border-t-primary rounded-full animate-spin" />
                  <p className="text-xs font-bold">Rendering responsive template...</p>
                </div>
              ) : previewHtml ? (
                <div className="w-full max-w-[620px] bg-white rounded-xl shadow-lg overflow-hidden my-auto">
                  <iframe
                    title="Email Preview Frame"
                    srcDoc={previewHtml}
                    className="w-full h-[620px] border-0"
                  />
                </div>
              ) : (
                <p className="text-xs text-slate-400">No preview generated.</p>
              )}
            </div>

            <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between">
              <p className="text-[11px] text-slate-400">
                Responsive HTML layout optimized for Gmail, Apple Mail, and Outlook.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    set('emailTemplateTheme', previewTheme);
                    setPreviewTheme(null);
                    toast.success(`Selected ${EMAIL_THEMES.find(t => t.id === previewTheme)?.name} as default template.`);
                  }}
                  className="px-4 py-1.5 bg-primary text-white text-xs font-bold rounded-lg shadow-sm hover:bg-primary/90"
                >
                  Set As Default Theme
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTheme(null)}
                  className="px-3 py-1.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-lg hover:bg-slate-300 dark:hover:bg-slate-700"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ─── Section: Finance & Tax ───────────────────────────────────────────────────
const FinanceSection: React.FC = () => {
  const { settings, updateFinance, isSaving } = useSettings();
  const [form, setForm] = useState({ ...settings.finance });
  const [isDirty, setIsDirty] = useState(false);

  const setNum = (field: string, val: number) => { setForm(p => ({ ...p, [field]: val })); setIsDirty(true); };
  const setStr = (field: string, val: string) => { setForm(p => ({ ...p, [field]: val })); setIsDirty(true); };
  const setBool = (field: string, val: boolean) => { setForm(p => ({ ...p, [field]: val })); setIsDirty(true); };

  const handleQrUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    if (!file.type.startsWith('image/')) {
      toast.error('Please upload an image file');
      return;
    }
    
    const reader = new FileReader();
    reader.onload = () => {
      setStr('upiQrImage', reader.result as string);
    };
    reader.onerror = () => {
      toast.error('Failed to read file');
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    try {
      await updateFinance(form);
      toast.success('Finance settings saved');
      setIsDirty(false);
    } catch {
      toast.error('Failed to save finance settings');
    }
  };

  const currentFy = getIndianFinancialYear();
  const [sequenceData, setSequenceData] = useState<any[]>([]);
  const [loadingSeqs, setLoadingSeqs] = useState(false);
  const [overrideDocType, setOverrideDocType] = useState('Invoice');
  const [overrideStartNum, setOverrideStartNum] = useState<number>(1);
  const [savingSeq, setSavingSeq] = useState(false);

  const fetchSequences = async () => {
    setLoadingSeqs(true);
    try {
      const token = localStorage.getItem('shravya_jwt') || localStorage.getItem('token');
      const res = await fetch(`/api/invoices/sequences?financial_year=${currentFy}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const json = await res.json();
        setSequenceData(json.data || []);
      }
    } catch (e) {
      console.error('Failed to load sequences:', e);
    } finally {
      setLoadingSeqs(false);
    }
  };

  useEffect(() => {
    fetchSequences();
  }, [currentFy]);

  const handleSetStartingSequence = async () => {
    setSavingSeq(true);
    try {
      const token = localStorage.getItem('shravya_jwt') || localStorage.getItem('token');
      let pfx = form.invoicePrefix || 'ST';
      if (overrideDocType === 'Proforma') pfx = form.proformaPrefix || 'PI';
      else if (overrideDocType === 'Quotation') pfx = form.quotePrefix || 'QT';
      else if (overrideDocType === 'CreditNote') pfx = form.creditNotePrefix || 'CN';
      else if (overrideDocType === 'Receipt') pfx = form.receiptPrefix || 'RC';

      const res = await fetch('/api/invoices/set-starting-number', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          doc_type: overrideDocType,
          financial_year: currentFy,
          prefix: pfx,
          starting_number: Math.max(0, overrideStartNum - 1) // Store current_number so next is overrideStartNum
        })
      });
      if (res.ok) {
        toast.success(`Starting sequence for ${overrideDocType} (${currentFy}) set to ${overrideStartNum}`);
        fetchSequences();
      } else {
        toast.error('Failed to update starting sequence');
      }
    } catch (e) {
      toast.error('Failed to update starting sequence');
    } finally {
      setSavingSeq(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionCard title="GST & Place of Supply Configuration" description="Applied to all invoices, quotations, and tax calculations">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Field label="CGST %" hint="Central GST — for intra-state transactions">
            <NumberInput value={form.cgstPercent} onChange={v => setNum('cgstPercent', v)} min={0} max={14} step={0.5} suffix="%" />
          </Field>
          <Field label="SGST %" hint="State GST — for intra-state transactions">
            <NumberInput value={form.sgstPercent} onChange={v => setNum('sgstPercent', v)} min={0} max={14} step={0.5} suffix="%" />
          </Field>
          <Field label="IGST %" hint="Integrated GST — for inter-state transactions">
            <NumberInput value={form.igstPercent} onChange={v => setNum('igstPercent', v)} min={0} max={28} step={0.5} suffix="%" />
          </Field>
          <Field label="TCS %" hint="Tax Collected at Source — for international tour packages">
            <NumberInput value={form.tcsPercent} onChange={v => setNum('tcsPercent', v)} min={0} max={10} step={0.1} suffix="%" />
          </Field>
          <Field label="Default Place of Supply" hint="Supplier operating state (Mandatory for GST Rule 46)">
            <BrandSelect
              value={form.defaultPlaceOfSupplyCode || '27'}
              onChange={e => {
                const selected = INDIAN_GST_STATES.find(s => s.code === e.target.value);
                if (selected) {
                  setForm(p => ({
                    ...p,
                    defaultPlaceOfSupply: selected.name,
                    defaultPlaceOfSupplyCode: selected.code
                  }));
                  setIsDirty(true);
                }
              }}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-primary outline-none transition-all"
            >
              {INDIAN_GST_STATES.map(s => (
                <option key={s.code} value={s.code}>{s.code} - {s.name}</option>
              ))}
            </BrandSelect>
          </Field>
          <Field label="Reverse Charge Mechanism (RCM)" hint="Mandatory declaration on Tax Invoices (Rule 46(p))">
            <BrandSelect
              value={form.defaultReverseCharge || 'No'}
              onChange={e => setStr('defaultReverseCharge', e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-primary outline-none transition-all"
            >
              <option value="No">No (Standard B2C & B2B)</option>
              <option value="Yes">Yes (Tax payable under Reverse Charge)</option>
            </BrandSelect>
          </Field>
          <Field label="Default HSN / SAC Code" hint="Default code applied to new invoice items (Default: 996601 for Cab/Passenger vehicle rental)">
            <BrandSelect
              value={form.defaultSacCode || DEFAULT_SAC_CODE}
              onChange={e => setStr('defaultSacCode', e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-primary outline-none transition-all font-mono font-medium"
            >
              {INDIAN_TOUR_TRAVEL_SAC_CODES.map(s => (
                <option key={s.code} value={s.code}>
                  {s.code} — {s.shortName} ({s.gstRateDescription})
                </option>
              ))}
            </BrandSelect>
          </Field>
        </div>

        {/* Tours, Travel & Cab SAC Quick Reference */}
        <div className="mt-5 p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-amber-500">local_taxi</span>
              Indian GST SAC Code Structure (Tours, Travels & Cab Bookings)
            </span>
            <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
              Default: {DEFAULT_SAC_CODE}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
            {INDIAN_TOUR_TRAVEL_SAC_CODES.map(sac => (
              <div 
                key={sac.code} 
                onClick={() => setStr('defaultSacCode', sac.code)}
                className={`p-2.5 rounded-lg border text-left cursor-pointer transition-all ${
                  (form.defaultSacCode || DEFAULT_SAC_CODE) === sac.code
                    ? 'border-orange-500 bg-orange-50/50 dark:bg-orange-950/20 ring-1 ring-orange-500'
                    : 'border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-800/70 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-xs text-orange-600 dark:text-orange-400">{sac.code}</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                    {sac.gstRate}% GST
                  </span>
                </div>
                <p className="font-semibold text-xs text-slate-800 dark:text-slate-100 mt-1 leading-tight line-clamp-1">{sac.shortName}</p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">{sac.description}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
          <Toggle
            checked={form.gstOnTotal}
            onChange={v => setBool('gstOnTotal', v)}
            label="Apply GST on total package price"
            description="Off = GST applied only on markup/profit. On = GST on the full invoice amount."
          />
        </div>
      </SectionCard>

      <SectionCard title="GST Sequential Numbering Prefixes" description="Controls sequential document series (Rule 46(b) — max 16 chars, FY unique)">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <Field label="Tax Invoice Prefix" hint="e.g. ST → ST/26-27/0001">
            <TextInput value={form.invoicePrefix || 'ST'} onChange={v => setStr('invoicePrefix', v.toUpperCase())} placeholder="ST" />
          </Field>
          <Field label="Proforma Invoice Prefix" hint="e.g. PI → PI/26-27/0001">
            <TextInput value={form.proformaPrefix || 'PI'} onChange={v => setStr('proformaPrefix', v.toUpperCase())} placeholder="PI" />
          </Field>
          <Field label="Quotation Prefix" hint="e.g. QT → QT/26-27/0001">
            <TextInput value={form.quotePrefix || 'QT'} onChange={v => setStr('quotePrefix', v.toUpperCase())} placeholder="QT" />
          </Field>
          <Field label="Credit Note Prefix" hint="e.g. CN → CN/26-27/0001">
            <TextInput value={form.creditNotePrefix || 'CN'} onChange={v => setStr('creditNotePrefix', v.toUpperCase())} placeholder="CN" />
          </Field>
          <Field label="Payment Receipt Prefix" hint="e.g. RC → RC/26-27/0001">
            <TextInput value={form.receiptPrefix || 'RC'} onChange={v => setStr('receiptPrefix', v.toUpperCase())} placeholder="RC" />
          </Field>
          <Field label="Booking ID Prefix" hint="e.g. BK → BK-0001">
            <TextInput value={form.bookingPrefix || 'BK'} onChange={v => setStr('bookingPrefix', v.toUpperCase())} placeholder="BK" />
          </Field>
        </div>

        {/* Live Preview Card */}
        <div className="mt-5 p-4 rounded-xl bg-slate-900 text-white border border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px]">verified</span>
              Live GST Numbering Preview (FY {currentFy})
            </span>
            <span className="text-[10px] text-slate-400">Rule 46(b) Compliant</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-xs">
            <div className="bg-slate-800/80 p-2 rounded-lg">
              <p className="text-[10px] text-slate-400 font-sans">Tax Invoice</p>
              <p className="font-bold text-emerald-400">{(form.invoicePrefix || 'ST').toUpperCase()}/{currentFy}/0001</p>
            </div>
            <div className="bg-slate-800/80 p-2 rounded-lg">
              <p className="text-[10px] text-slate-400 font-sans">Proforma</p>
              <p className="font-bold text-blue-400">{(form.proformaPrefix || 'PI').toUpperCase()}/{currentFy}/0001</p>
            </div>
            <div className="bg-slate-800/80 p-2 rounded-lg">
              <p className="text-[10px] text-slate-400 font-sans">Quotation</p>
              <p className="font-bold text-purple-400">{(form.quotePrefix || 'QT').toUpperCase()}/{currentFy}/0001</p>
            </div>
            <div className="bg-slate-800/80 p-2 rounded-lg">
              <p className="text-[10px] text-slate-400 font-sans">Credit Note</p>
              <p className="font-bold text-rose-400">{(form.creditNotePrefix || 'CN').toUpperCase()}/{currentFy}/0001</p>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Starting Sequence Numbers Override */}
      <SectionCard title="Sequence Tracking & Starting Number" description={`Manage active sequence counters for Indian Financial Year ${currentFy}`}>
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 bg-slate-50 dark:bg-slate-900/60 rounded-xl border border-slate-200 dark:border-slate-800 items-end">
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Document Series</label>
              <BrandSelect
                value={overrideDocType}
                onChange={e => setOverrideDocType(e.target.value)}
                className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-white"
              >
                <option value="Invoice">Tax Invoice</option>
                <option value="Proforma">Proforma Invoice</option>
                <option value="Quotation">Quotation</option>
                <option value="CreditNote">Credit Note</option>
                <option value="Receipt">Payment Receipt</option>
              </BrandSelect>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Next Starting Number</label>
              <input
                type="number"
                min="1"
                value={overrideStartNum}
                onChange={e => setOverrideStartNum(Math.max(1, parseInt(e.target.value) || 1))}
                className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-white"
                placeholder="e.g. 51"
              />
            </div>
            <div>
              <button
                type="button"
                disabled={savingSeq}
                onClick={handleSetStartingSequence}
                className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
              >
                {savingSeq ? 'Updating...' : 'Set Starting Number'}
              </button>
            </div>
          </div>

          {sequenceData.length > 0 && (
            <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
              <p className="font-semibold text-slate-700 dark:text-slate-300">Active Counters for FY {currentFy}:</p>
              <div className="flex flex-wrap gap-2 pt-1">
                {sequenceData.map(seq => (
                  <span key={seq.id} className="px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono">
                    <strong className="text-slate-700 dark:text-slate-200">{seq.doc_type}</strong>: {seq.prefix}/{seq.financial_year}/{String(seq.current_number).padStart(4, '0')} (Count: {seq.current_number})
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </SectionCard>

      <SectionCard title="Revenue Targets" description="Shown in Analytics dashboard progress indicators">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Field label="Monthly Revenue Target (₹)">
            <NumberInput value={form.monthlyRevenueTarget} onChange={v => setNum('monthlyRevenueTarget', v)} min={0} step={10000} />
          </Field>
        </div>
      </SectionCard>

      <SectionCard title="Bank Details" description="Printed on invoices and payment receipts">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Field label="Account Holder Name">
            <TextInput value={form.bankAccountName} onChange={v => setStr('bankAccountName', v)} placeholder="SHRAWELLO TRAVELHUB AND EVENTS LLP" />
          </Field>
          <Field label="Bank Name">
            <TextInput value={form.bankName} onChange={v => setStr('bankName', v)} placeholder="KOTAK MAHINDRA BANK" />
          </Field>
          <Field label="Account Number">
            <TextInput value={form.bankAccountNumber} onChange={v => setStr('bankAccountNumber', v)} placeholder="4054789256" />
          </Field>
          <Field label="IFSC Code">
            <TextInput value={form.bankIfsc} onChange={v => setStr('bankIfsc', v)} placeholder="KKBK0002119" />
          </Field>
          <Field label="Branch">
            <TextInput value={form.bankBranch} onChange={v => setStr('bankBranch', v)} placeholder="Pune - Chikhali" />
          </Field>
          <Field label="UPI ID" hint="For QR code payments">
            <TextInput value={form.upiId} onChange={v => setStr('upiId', v)} placeholder="shrawello@upi" />
          </Field>

          <div className="md:col-span-2 border-t border-slate-100 dark:border-slate-800 pt-4 mt-2">
            <Field label="UPI QR Code Image" hint="Upload a static QR code image (e.g. from bank app). If uploaded, this overrides the dynamically generated code. Max 150KB recommended.">
              {form.upiQrImage ? (
                <div className="flex items-center gap-6 p-4 bg-slate-50/50 dark:bg-slate-900/40 rounded-2xl border border-slate-200 dark:border-slate-850 w-fit">
                  <div className="p-2 bg-white rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-center">
                    <img src={form.upiQrImage} alt="UPI QR Preview" className="w-28 h-28 object-contain mix-blend-multiply" />
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Custom QR Code Active</p>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 max-w-[280px]">Scanning this QR code will process payments using your uploaded static details.</p>
                    <button
                      type="button"
                      onClick={() => setStr('upiQrImage', '')}
                      className="px-3.5 py-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/20 dark:hover:bg-rose-900/30 text-rose-600 dark:text-rose-450 text-xs font-bold rounded-xl border border-rose-100/50 dark:border-rose-900/40 transition-all flex items-center gap-1.5 shadow-sm"
                    >
                      <span className="material-symbols-outlined text-[15px]">delete</span>
                      Remove Image
                    </button>
                  </div>
                </div>
              ) : (
                <div className="relative group border-2 border-dashed border-slate-200 dark:border-slate-700 hover:border-primary/50 dark:hover:border-primary/50 rounded-2xl p-6 transition-all bg-slate-50/50 dark:bg-slate-900/30 hover:bg-slate-50 dark:hover:bg-slate-900/50 flex flex-col items-center justify-center text-center cursor-pointer min-h-[140px]">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleQrUpload}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                  />
                  <div className="size-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 group-hover:text-primary group-hover:bg-primary/10 transition-all mb-2">
                    <span className="material-symbols-outlined text-[22px]">qr_code_2</span>
                  </div>
                  <p className="text-xs font-bold text-slate-750 dark:text-slate-350">
                    Click to upload or drag & drop QR image
                  </p>
                  <p className="text-[10px] text-slate-400 mt-1">
                    Supports PNG, JPG, JPEG (Max 150KB recommended)
                  </p>
                </div>
              )}
            </Field>
          </div>
        </div>
      </SectionCard>

      {isDirty && (
        <div className="flex justify-end">
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="flex items-center gap-2 px-6 py-2.5 bg-primary text-white font-bold rounded-xl shadow-lg shadow-primary/20 hover:bg-primary/90 transition-all disabled:opacity-60"
          >
            {isSaving ? (
              <><span className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Saving...</>
            ) : (
              <><span className="material-symbols-outlined text-[18px]">save</span>Save Changes</>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

// ─── Section: Staff & Roles ───────────────────────────────────────────────────
const StaffSection: React.FC = () => {
  const { settings, updateStaffRoles, isSaving } = useSettings();
  const [form, setForm] = useState({ ...settings.staffRoles });
  const [isDirty, setIsDirty] = useState(false);

  const setNum = (field: string, val: number) => { setForm(p => ({ ...p, [field]: val })); setIsDirty(true); };
  const setBool = (field: string, val: boolean) => { setForm(p => ({ ...p, [field]: val })); setIsDirty(true); };
  const setStr = (field: string, val: string) => { setForm(p => ({ ...p, [field]: val })); setIsDirty(true); };

  const handleSave = async () => {
    try {
      await updateStaffRoles(form);
      toast.success('Staff & Roles settings saved. Reload to apply session changes.');
      setIsDirty(false);
    } catch {
      toast.error('Failed to save staff settings');
    }
  };

  return (
    <div className="space-y-6">
      <SectionCard title="Session Management" description="Controls how staff sessions are managed">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
          <Field label="Idle Timeout (minutes)" hint="Admin is warned and logged out after this period of inactivity">
            <NumberInput value={form.idleTimeoutMinutes} onChange={v => setNum('idleTimeoutMinutes', v)} min={5} max={120} step={5} suffix="min" />
          </Field>
          <Field label="Default Items Per Page" hint="Used across Bookings, Leads, Customers tables">
            <NumberInput value={form.defaultPaginationLimit} onChange={v => setNum('defaultPaginationLimit', v)} min={5} max={100} step={5} suffix="rows" />
          </Field>
        </div>
        <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
          <Toggle
            checked={form.allowMasquerade}
            onChange={v => setBool('allowMasquerade', v)}
            label="Allow Admin Masquerade"
            description="Lets admins switch to a staff view to debug permission issues."
          />
        </div>
      </SectionCard>

      <SectionCard title="Data Management" description="Controls how staff can delete and manage records">
        <Toggle
          checked={form.requireDeletionApproval}
          onChange={v => setBool('requireDeletionApproval', v)}
          label="Require Deletion Approval from Admin"
          description="When ON, staff members submit a deletion request instead of directly deleting records."
        />
      </SectionCard>

      <SectionCard title="CRM Defaults" description="Applied when new staff members are created">
        <Field label="Default Query Scope for New Staff">
          <BrandSelect
            value={form.defaultQueryScope}
            onChange={e => setStr('defaultQueryScope', e.target.value)}
            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-primary outline-none"
          >
            <option value="Show All Queries">Show All Queries</option>
            <option value="Show Assigned Query Only">Show Assigned Queries Only</option>
          </BrandSelect>
        </Field>
      </SectionCard>

      {isDirty && (
        <div className="flex justify-end">
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="flex items-center gap-2 px-6 py-2.5 bg-primary text-white font-bold rounded-xl shadow-lg shadow-primary/20 hover:bg-primary/90 transition-all disabled:opacity-60"
          >
            {isSaving ? (
              <><span className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Saving...</>
            ) : (
              <><span className="material-symbols-outlined text-[18px]">save</span>Save Changes</>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

// ─── SecretInput — masked API key field ─────────────────────────────────────
const SecretInput: React.FC<{ value: string; onChange: (v: string) => void; placeholder?: string }> = ({ value, onChange, placeholder }) => {
  const [show, setShow] = useState(false);
  return (
    <div className="relative flex items-center">
      <input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder || '••••••••••••••••'}
        className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 pr-10 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-primary outline-none font-mono transition-all"
      />
      <button type="button" onClick={() => setShow(s => !s)} className="absolute right-3 text-slate-400 hover:text-slate-600">
        <span className="material-symbols-outlined text-[18px]">{show ? 'visibility_off' : 'visibility'}</span>
      </button>
    </div>
  );
};

// ─── Status badge ─────────────────────────────────────────────────────────────
const StatusBadge: React.FC<{ enabled: boolean }> = ({ enabled }) => (
  <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
    enabled ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
  }`}>
    <span className={`size-1.5 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
    {enabled ? 'Connected' : 'Not configured'}
  </span>
);

// ─── Integration Card wrapper ─────────────────────────────────────────────────
const IntegrationCard: React.FC<{
  title: string;
  description: string;
  icon: string;
  color: string;
  enabled: boolean;
  onToggle: (v: boolean) => void;
  children: React.ReactNode;
  docsUrl?: string;
  workflow?: string;
}> = ({ title, description, icon, color, enabled, onToggle, children, docsUrl, workflow }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className={`bg-white dark:bg-[#1A2633] rounded-2xl border shadow-sm overflow-hidden transition-all ${
      enabled ? 'border-emerald-200 dark:border-emerald-800/50' : 'border-slate-100 dark:border-slate-800'
    }`}>
      {/* Header row */}
      <div className="px-5 py-4 flex items-center gap-4">
        <div className={`size-10 rounded-xl flex items-center justify-center text-white text-lg font-bold shrink-0 ${color}`}>
          <span className="material-symbols-outlined text-[20px]">{icon}</span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-slate-800 dark:text-white">{title}</h3>
            <StatusBadge enabled={enabled} />
          </div>
          <p className="text-xs text-slate-400 mt-0.5 truncate">{description}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {docsUrl && (
            <a href={docsUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline">Docs ↗</a>
          )}
          <button type="button" onClick={() => onToggle(!enabled)}
            className={`relative inline-flex h-6 w-11 rounded-full transition-colors ${
              enabled ? 'bg-primary' : 'bg-slate-200 dark:bg-slate-700'
            }`}>
            <span className={`inline-block size-5 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
              enabled ? 'translate-x-5' : 'translate-x-0.5'
            }`} />
          </button>
          <button onClick={() => setOpen(o => !o)} className="text-slate-400 hover:text-slate-600">
            <span className="material-symbols-outlined text-[20px]">{open ? 'expand_less' : 'expand_more'}</span>
          </button>
        </div>
      </div>
      {/* Workflow hint */}
      {workflow && enabled && (
        <div className="mx-5 mb-3 px-3 py-2 bg-blue-50 dark:bg-blue-900/20 rounded-xl text-[11px] text-blue-700 dark:text-blue-300 flex items-start gap-2">
          <span className="material-symbols-outlined text-[14px] mt-0.5">info</span>
          <span>{workflow}</span>
        </div>
      )}
      {/* Collapsible config */}
      {open && (
        <div className="px-5 pb-5 border-t border-slate-100 dark:border-slate-800 pt-4 space-y-4">
          {children}
        </div>
      )}
    </div>
  );
};

// ─── Section: Integrations & APIs ────────────────────────────────────────────
const IntegrationsSection: React.FC = () => {
  const { settings, updateIntegrations, isSaving } = useSettings();
  const [form, setForm] = useState({ ...settings.integrations });
  const [isDirty, setIsDirty] = useState(false);

  const setWA = (field: string, val: any) => { setForm(p => ({ ...p, whatsapp: { ...p.whatsapp, [field]: val } })); setIsDirty(true); };
  const setRZ = (field: string, val: any) => { setForm(p => ({ ...p, razorpay: { ...p.razorpay, [field]: val } })); setIsDirty(true); };
  const setSMTP = (field: string, val: any) => { setForm(p => ({ ...p, smtp: { ...p.smtp, [field]: val } })); setIsDirty(true); };
  const setSMTPGeneral = (field: string, val: any) => { setForm(p => ({ ...p, smtpGeneral: { ...p.smtpGeneral, [field]: val } })); setIsDirty(true); };
  const setSMTPBilling = (field: string, val: any) => { setForm(p => ({ ...p, smtpBilling: { ...p.smtpBilling, [field]: val } })); setIsDirty(true); };
  const setSMS = (field: string, val: any) => { setForm(p => ({ ...p, sms: { ...p.sms, [field]: val } })); setIsDirty(true); };
  const setGG = (field: string, val: any) => { setForm(p => ({ ...p, google: { ...p.google, [field]: val } })); setIsDirty(true); };
  const setOR = (field: string, val: any) => { setForm(p => ({ ...p, openrouter: { ...p.openrouter, [field]: val } })); setIsDirty(true); };

  const [orModels, setOrModels] = useState<Array<{ id: string, name: string, isFree?: boolean, badge?: string }>>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [waExtra, setWaExtra] = useState({
    verifyToken: 'shrawello_wa_verify_2026',
    appSecret: '',
    metaAppId: '',
    autoCreateLeads: true,
    aiAutoParseLeads: true,
    hasAccessToken: false,
    hasAppSecret: false,
    accessTokenMasked: '',
    appSecretMasked: '',
    displayPhoneNumber: '',
    verifiedName: '',
    qualityRating: '',
  });
  const [waVerifying, setWaVerifying] = useState(false);
  const [showWaGuide, setShowWaGuide] = useState(false);
  const [benchmarkRunning, setBenchmarkRunning] = useState(false);
  const [benchmarkResults, setBenchmarkResults] = useState<{
    recommendedModel: string;
    results: Array<{ model: string; ok: boolean; jsonValid: boolean; latencyMs: number; error?: string }>;
  } | null>(null);

  useEffect(() => {
    whatsappApi.getConfig()
      .then(cfg => {
        if (!cfg) return;
        setWaExtra(prev => ({
          ...prev,
          verifyToken: cfg.verifyToken || prev.verifyToken,
          metaAppId: cfg.metaAppId || '',
          autoCreateLeads: cfg.autoCreateLeads !== false,
          aiAutoParseLeads: cfg.aiAutoParseLeads !== false,
          hasAccessToken: Boolean(cfg.hasAccessToken),
          hasAppSecret: Boolean(cfg.hasAppSecret),
          accessTokenMasked: cfg.accessTokenMasked || '',
          appSecretMasked: cfg.appSecretMasked || '',
          displayPhoneNumber: cfg.displayPhoneNumber || '',
          verifiedName: cfg.verifiedName || '',
          qualityRating: cfg.qualityRating || '',
        }));
        setForm(p => ({
          ...p,
          whatsapp: {
            ...p.whatsapp,
            enabled: Boolean(cfg.enabled),
            provider: cfg.provider || 'meta',
            metaPhoneNumberId: cfg.phoneNumberId || p.whatsapp.metaPhoneNumberId,
            metaWabaId: cfg.wabaId || p.whatsapp.metaWabaId,
            metaAccessToken: cfg.accessTokenMasked || '',
            defaultGreeting: cfg.defaultGreeting || p.whatsapp.defaultGreeting,
          },
        }));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoadingModels(true);
    api.aiGetFreeModels(false)
      .then(data => {
        const list = (data?.models || CURATED_FREE_MODELS)
          .filter((m: any) => isExplicitFreeModelId(m.id))
          .map((m: any) => ({
            id: m.id,
            name: `✨ [FREE] ${m.name}${m.badge ? ` — ${m.badge}` : ''}`,
            isFree: true,
            badge: m.badge,
          }));
        setOrModels(list);
      })
      .catch(() => {
        setOrModels(
          CURATED_FREE_MODELS.map(m => ({
            id: m.id,
            name: `✨ [FREE] ${m.name} — ${m.badge}`,
            isFree: true,
            badge: m.badge,
          }))
        );
      })
      .finally(() => setLoadingModels(false));
  }, []);

  const handleBenchmarkFreeModels = async () => {
    setBenchmarkRunning(true);
    const toastId = toast.loading('Benchmarking free OpenRouter models (Gemma 4 26B, Gemma 4 31B, Nemotron, OpenRouter Free)...');
    try {
      const res = await api.aiBenchmarkModels(BENCHMARK_DEFAULT_MODELS);
      setBenchmarkResults({ recommendedModel: res.recommendedModel, results: res.results });
      const passedCount = res.results.filter(r => r.ok).length;
      toast.success(`Benchmark finished: ${passedCount}/${res.results.length} free models passed. Recommended: ${res.recommendedModel}`, { id: toastId });
    } catch (err: any) {
      toast.error(err?.message || 'Benchmark failed. Make sure OpenRouter API key is saved.', { id: toastId });
    } finally {
      setBenchmarkRunning(false);
    }
  };


  const handleTestSmtp = async (smtpType: 'general' | 'billing') => {
    const targetEmail = prompt(`Enter recipient email address to send test message from ${smtpType === 'general' ? 'General' : 'Billing'} SMTP:`);
    if (!targetEmail) return;
    
    const credentials = smtpType === 'general' ? form.smtpGeneral : form.smtpBilling;
    if (!credentials.host || !credentials.username || !credentials.password) {
      toast.error('Please configure and save SMTP Host, Username and Password first.');
      return;
    }
    
    const toastId = toast.loading(`Sending test email using ${smtpType} SMTP...`);
    try {
      const res = await fetch('/api/email/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('shravya_jwt') || localStorage.getItem('shrawello_partner_jwt')}`
        },
        body: JSON.stringify({
          type: smtpType,
          targetEmail,
          smtpSettings: credentials
        })
      });
      const data = await res.json();
      toast.dismiss(toastId);
      if (res.ok && data.status === 'success') {
        toast.success(`Test email sent successfully to ${targetEmail}!`);
      } else {
        toast.error(data.error || 'Failed to send test email.');
      }
    } catch (err: any) {
      toast.dismiss(toastId);
      toast.error(err.message || 'Error occurred during SMTP test.');
    }
  };

  const handleSave = async () => {
    try {
      // Save encrypted WhatsApp Cloud API credentials securely on wa_configs (never store raw Meta tokens in plain settings)
      await whatsappApi.saveConfig({
        enabled: form.whatsapp.enabled,
        provider: form.whatsapp.provider,
        phoneNumberId: form.whatsapp.metaPhoneNumberId,
        wabaId: form.whatsapp.metaWabaId,
        metaAppId: waExtra.metaAppId,
        verifyToken: waExtra.verifyToken,
        accessToken: form.whatsapp.metaAccessToken,
        appSecret: waExtra.appSecret,
        defaultGreeting: form.whatsapp.defaultGreeting,
        autoCreateLeads: waExtra.autoCreateLeads,
        aiAutoParseLeads: waExtra.aiAutoParseLeads,
      });
      await updateIntegrations({
        ...form,
        whatsapp: {
          ...form.whatsapp,
          metaAccessToken: form.whatsapp.metaAccessToken?.includes('••••') ? form.whatsapp.metaAccessToken : '',
        },
      });
      toast.success('Integration settings saved (WhatsApp tokens encrypted)');
      setIsDirty(false);
    } catch { toast.error('Failed to save integration settings'); }
  };

  const handleVerifyWhatsApp = async () => {
    setWaVerifying(true);
    try {
      if (isDirty) {
        await whatsappApi.saveConfig({
          enabled: form.whatsapp.enabled,
          provider: form.whatsapp.provider,
          phoneNumberId: form.whatsapp.metaPhoneNumberId,
          wabaId: form.whatsapp.metaWabaId,
          metaAppId: waExtra.metaAppId,
          verifyToken: waExtra.verifyToken,
          accessToken: form.whatsapp.metaAccessToken,
          appSecret: waExtra.appSecret,
          defaultGreeting: form.whatsapp.defaultGreeting,
          autoCreateLeads: waExtra.autoCreateLeads,
          aiAutoParseLeads: waExtra.aiAutoParseLeads,
        });
      }
      const res = await whatsappApi.verifyConfig();
      const h = res?.health || {};
      setWaExtra(p => ({
        ...p,
        displayPhoneNumber: h.display_phone_number || '',
        verifiedName: h.verified_name || '',
        qualityRating: h.quality_rating || '',
      }));
      toast.success(`Verified WhatsApp Number: ${h.display_phone_number || h.verified_name || 'Connected!'}`);
    } catch (err: any) {
      toast.error(err?.message || 'Verification failed');
    } finally {
      setWaVerifying(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Info banner */}
      <div className="flex items-start gap-3 p-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 rounded-xl">
        <span className="material-symbols-outlined text-amber-500 text-[20px] shrink-0 mt-0.5">lock</span>
        <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
          <strong>Security:</strong> API keys and secrets are stored in your database. Never share these credentials.
          Expand each card to configure credentials. Toggle to enable/disable each service.
        </p>
      </div>

      {/* ── WhatsApp ── */}
      <IntegrationCard
        title="WhatsApp Business API"
        description="Send booking confirmations, follow-up reminders, and payment links to customers via WhatsApp"
        icon="chat" color="bg-[#25D366]"
        enabled={form.whatsapp.enabled}
        onToggle={v => setWA('enabled', v)}
        docsUrl="https://developers.facebook.com/docs/whatsapp/cloud-api"
        workflow="Workflow: Lead created → WhatsApp greeting sent → Follow-up due → Automated reminder → Booking confirmed → Confirmation message with invoice link"
      >
        <Field label="Provider">
          <BrandSelect value={form.whatsapp.provider} onChange={e => setWA('provider', e.target.value)}
            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white outline-none">
            <option value="meta">Meta Cloud API (Recommended — free up to 1K conversations/mo)</option>
            <option value="twilio">Twilio WhatsApp (Pay-per-message)</option>
          </BrandSelect>
        </Field>

        {form.whatsapp.provider === 'meta' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Phone Number ID" hint="From Meta Developer Console → App → WhatsApp → API Setup">
              <TextInput value={form.whatsapp.metaPhoneNumberId} onChange={v => setWA('metaPhoneNumberId', v)} placeholder="1234567890" />
            </Field>
            <Field label="WhatsApp Business Account ID (WABA ID)">
              <TextInput value={form.whatsapp.metaWabaId} onChange={v => setWA('metaWabaId', v)} placeholder="9876543210" />
            </Field>
            <div className="md:col-span-2">
              <Field label="Permanent Access Token" hint="Encrypted with AES-256-GCM on save. Leave masked value as-is to keep existing token.">
                <SecretInput value={form.whatsapp.metaAccessToken} onChange={v => setWA('metaAccessToken', v)} placeholder={waExtra.accessTokenMasked || 'EAAxxxxxxxx...'} />
              </Field>
            </div>
            <Field label="Meta App Secret" hint="Used to verify X-Hub-Signature-256 on incoming webhooks">
              <SecretInput value={waExtra.appSecret} onChange={v => { setWaExtra(p => ({ ...p, appSecret: v })); setIsDirty(true); }} placeholder={waExtra.appSecretMasked || 'app_secret_from_meta_settings'} />
            </Field>
            <Field label="Webhook Verify Token" hint="Paste this exact string into Meta → WhatsApp → Configuration → Verify Token">
              <TextInput value={waExtra.verifyToken} onChange={v => { setWaExtra(p => ({ ...p, verifyToken: v })); setIsDirty(true); }} placeholder="shrawello_wa_verify_2026" />
            </Field>
            <div className="md:col-span-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-slate-700 dark:text-slate-200">Webhook Callback URL: </span>
                  <code className="text-primary font-mono break-all">{`${window.location.origin}/api/whatsapp/webhook`}</code>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => { navigator.clipboard.writeText(`${window.location.origin}/api/whatsapp/webhook`); toast.success('Webhook URL copied!'); }}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-[11px]">
                    Copy URL
                  </button>
                  <button type="button" onClick={handleVerifyWhatsApp} disabled={waVerifying}
                    className="px-3 py-1 rounded-lg bg-[#25D366] text-white font-bold text-[11px] disabled:opacity-50">
                    {waVerifying ? 'Checking...' : 'Verify & Test Connection'}
                  </button>
                </div>
              </div>
              {waExtra.displayPhoneNumber && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                  ✓ Connected: {waExtra.displayPhoneNumber} ({waExtra.verifiedName}) · Quality: {waExtra.qualityRating || 'GREEN'}
                </p>
              )}
            </div>
            <div className="md:col-span-2">
              <Toggle checked={waExtra.autoCreateLeads} onChange={v => { setWaExtra(p => ({ ...p, autoCreateLeads: v })); setIsDirty(true); }}
                label="Auto-create CRM Leads from new WhatsApp inquiries"
                description="Automatically extracts destination, travelers & budget into Leads CRM when unknown guests message" />
            </div>
            <div className="md:col-span-2 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  First time setting up Meta WhatsApp Cloud API? Follow our beginner-friendly walkthrough.
                </span>
                <button
                  type="button"
                  onClick={() => setShowWaGuide(v => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition-colors"
                >
                  <span className="material-symbols-outlined text-[16px]">menu_book</span>
                  {showWaGuide ? 'Hide Setup Guide' : 'Open Beginner Setup Guide'}
                </button>
              </div>
              {showWaGuide && (
                <WhatsAppSetupGuide
                  embeddedInSettings
                  onVerifyConnection={handleVerifyWhatsApp}
                  verifying={waVerifying}
                  liveStatus={{
                    enabled: form.whatsapp.enabled,
                    phoneNumberId: form.whatsapp.metaPhoneNumberId,
                    wabaId: form.whatsapp.metaWabaId,
                    hasAccessToken: Boolean(waExtra.hasAccessToken || (form.whatsapp.metaAccessToken && !form.whatsapp.metaAccessToken.includes('••••'))),
                    hasAppSecret: Boolean(waExtra.hasAppSecret || waExtra.appSecret),
                    verifyToken: waExtra.verifyToken,
                    displayPhoneNumber: waExtra.displayPhoneNumber,
                    verifiedName: waExtra.verifiedName,
                  }}
                />
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Account SID">
              <TextInput value={form.whatsapp.twilioAccountSid} onChange={v => setWA('twilioAccountSid', v)} placeholder="ACxxxxxxxxxxxxxxxx" />
            </Field>
            <Field label="Auth Token">
              <SecretInput value={form.whatsapp.twilioAuthToken} onChange={v => setWA('twilioAuthToken', v)} placeholder="your_auth_token" />
            </Field>
            <Field label="From WhatsApp Number" hint="Format: whatsapp:+14155238886">
              <TextInput value={form.whatsapp.twilioFromNumber} onChange={v => setWA('twilioFromNumber', v)} placeholder="whatsapp:+14155238886" />
            </Field>
          </div>
        )}
        <Field label="Default Greeting Message" hint="Sent as the first message when a lead is created">
          <TextInput value={form.whatsapp.defaultGreeting} onChange={v => setWA('defaultGreeting', v)} placeholder="Hello! Thank you for choosing SHRAWELLO Travel Hub." />
        </Field>
      </IntegrationCard>

      {/* ── Razorpay ── */}
      <IntegrationCard
        title="Razorpay"
        description="Generate payment links for bookings, collect deposits, track payments and send receipts automatically"
        icon="payments" color="bg-[#2D9CDB]"
        enabled={form.razorpay.enabled}
        onToggle={v => setRZ('enabled', v)}
        docsUrl="https://razorpay.com/docs/api/"
        workflow="Workflow: Booking created → Generate Razorpay payment link → Link sent via WhatsApp/Email → Customer pays → Webhook fires → Booking payment status auto-updated → Staff notified"
      >
        <Field label="Mode">
          <div className="flex gap-3">
            {(['test', 'live'] as const).map(m => (
              <button key={m} type="button" onClick={() => setRZ('mode', m)}
                className={`flex-1 py-2 rounded-xl text-sm font-bold border transition-all ${
                  form.razorpay.mode === m
                    ? m === 'live' ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-primary text-white border-primary'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:border-primary'
                }`}>
                {m === 'test' ? '🧪 Test Mode' : '🚀 Live Mode'}
              </button>
            ))}
          </div>
        </Field>
        {form.razorpay.mode === 'live' && (
          <div className="flex items-center gap-2 p-3 bg-red-50 dark:bg-red-900/20 rounded-xl">
            <span className="material-symbols-outlined text-red-500 text-[16px]">warning</span>
            <p className="text-xs text-red-700 dark:text-red-300">Live mode — real payments will be processed. Ensure webhooks are configured.</p>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Key ID" hint={`Get from Razorpay Dashboard → Settings → API Keys (${form.razorpay.mode})`}>
            <TextInput value={form.razorpay.keyId} onChange={v => setRZ('keyId', v)} placeholder={form.razorpay.mode === 'test' ? 'rzp_test_xxxx' : 'rzp_live_xxxx'} />
          </Field>
          <Field label="Key Secret">
            <SecretInput value={form.razorpay.keySecret} onChange={v => setRZ('keySecret', v)} placeholder="••••••••••••••" />
          </Field>
          <Field label="Webhook Secret" hint="Set this in Razorpay Dashboard → Webhooks → Secret">
            <SecretInput value={form.razorpay.webhookSecret} onChange={v => setRZ('webhookSecret', v)} placeholder="webhook_secret" />
          </Field>
          <Field label="Payment Link Expiry" hint="Hours before the payment link auto-expires">
            <NumberInput value={form.razorpay.paymentLinkExpiry} onChange={v => setRZ('paymentLinkExpiry', v)} min={1} max={168} step={1} suffix="hrs" />
          </Field>
        </div>
        <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-0">
          <Toggle checked={form.razorpay.notifyCustomerOnPayment} onChange={v => setRZ('notifyCustomerOnPayment', v)}
            label="Notify customer on successful payment"
            description="Sends a WhatsApp/Email receipt automatically after payment" />
          <Toggle checked={form.razorpay.notifyStaffOnPayment} onChange={v => setRZ('notifyStaffOnPayment', v)}
            label="Notify staff on payment received"
            description="Sends a WhatsApp notification to the assigned agent" />
        </div>
      </IntegrationCard>

      {/* ── SMTP Email (General) ── */}
      <IntegrationCard
        title="SMTP Email (General & Marketing)"
        description="Send general emails — lead assignments, agent introductions, proposals, queries, and marketing updates"
        icon="email" color="bg-indigo-500"
        enabled={form.smtpGeneral.enabled}
        onToggle={v => setSMTPGeneral('enabled', v)}
        docsUrl="https://support.google.com/mail/answer/7126229"
        workflow="Workflow: Lead assigned → Agent introduction email → Proposal created → Email proposal link"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="SMTP Host" hint="e.g. smtp.gmail.com / smtp.hostinger.com">
            <TextInput value={form.smtpGeneral.host} onChange={v => setSMTPGeneral('host', v)} placeholder="smtp.hostinger.com" />
          </Field>
          <Field label="Port" hint="587 for TLS, 465 for SSL, 25 for plain">
            <NumberInput value={form.smtpGeneral.port} onChange={v => setSMTPGeneral('port', v)} min={1} max={65535} />
          </Field>
          <Field label="Username / Email">
            <TextInput type="email" value={form.smtpGeneral.username} onChange={v => setSMTPGeneral('username', v)} placeholder="hello@shrawello.com" />
          </Field>
          <Field label="Password / App Password" hint="Use App Password for Gmail or Hostinger SMTP password">
            <SecretInput value={form.smtpGeneral.password} onChange={v => setSMTPGeneral('password', v)} placeholder="app_password_here" />
          </Field>
          <Field label="From Name" hint="Shown in recipient's inbox">
            <TextInput value={form.smtpGeneral.fromName} onChange={v => setSMTPGeneral('fromName', v)} placeholder="SHRAWELLO Travel Hub" />
          </Field>
          <Field label="From Email">
            <TextInput type="email" value={form.smtpGeneral.fromEmail} onChange={v => setSMTPGeneral('fromEmail', v)} placeholder="hello@shrawello.com" />
          </Field>
        </div>
        <Toggle checked={form.smtpGeneral.useTls} onChange={v => setSMTPGeneral('useTls', v)}
          label="Use TLS/STARTTLS" description="Recommended for all modern SMTP servers" />
        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={() => handleTestSmtp('general')}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">send</span> Send Test Email
          </button>
        </div>
      </IntegrationCard>

      {/* ── SMTP Email (Billing) ── */}
      <IntegrationCard
        title="SMTP Email (Billing & Finance)"
        description="Send billing emails — booking confirmations, invoices, receipts, and refund updates"
        icon="payments" color="bg-emerald-500"
        enabled={form.smtpBilling.enabled}
        onToggle={v => setSMTPBilling('enabled', v)}
        docsUrl="https://support.google.com/mail/answer/7126229"
        workflow="Workflow: Booking confirmed → Email invoice PDF → Payment receipt sent"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="SMTP Host" hint="e.g. smtp.gmail.com / smtp.hostinger.com">
            <TextInput value={form.smtpBilling.host} onChange={v => setSMTPBilling('host', v)} placeholder="smtp.hostinger.com" />
          </Field>
          <Field label="Port" hint="587 for TLS, 465 for SSL, 25 for plain">
            <NumberInput value={form.smtpBilling.port} onChange={v => setSMTPBilling('port', v)} min={1} max={65535} />
          </Field>
          <Field label="Username / Email">
            <TextInput type="email" value={form.smtpBilling.username} onChange={v => setSMTPBilling('username', v)} placeholder="billing@shrawello.com" />
          </Field>
          <Field label="Password / App Password" hint="Use App Password for Gmail or Hostinger SMTP password">
            <SecretInput value={form.smtpBilling.password} onChange={v => setSMTPBilling('password', v)} placeholder="app_password_here" />
          </Field>
          <Field label="From Name" hint="Shown in recipient's inbox">
            <TextInput value={form.smtpBilling.fromName} onChange={v => setSMTPBilling('fromName', v)} placeholder="SHRAWELLO Billing" />
          </Field>
          <Field label="From Email">
            <TextInput type="email" value={form.smtpBilling.fromEmail} onChange={v => setSMTPBilling('fromEmail', v)} placeholder="billing@shrawello.com" />
          </Field>
        </div>
        <Toggle checked={form.smtpBilling.useTls} onChange={v => setSMTPBilling('useTls', v)}
          label="Use TLS/STARTTLS" description="Recommended for all modern SMTP servers" />
        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={() => handleTestSmtp('billing')}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">send</span> Send Test Email
          </button>
        </div>
      </IntegrationCard>

      {/* ── SMS ── */}
      <IntegrationCard
        title="SMS Gateway"
        description="Send OTPs, booking confirmations, and payment alerts via SMS for customers without WhatsApp"
        icon="sms" color="bg-orange-500"
        enabled={form.sms.enabled}
        onToggle={v => setSMS('enabled', v)}
        docsUrl="https://docs.msg91.com/"
        workflow="Workflow: New booking → SMS confirmation with booking ID → Payment received → SMS receipt → Departure D-1 → SMS reminder with check-in details"
      >
        <Field label="Provider">
          <BrandSelect value={form.sms.provider} onChange={e => setSMS('provider', e.target.value)}
            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white outline-none">
            <option value="msg91">MSG91 (Indian DLT-registered, recommended for India)</option>
            <option value="twilio">Twilio SMS</option>
            <option value="textlocal">TextLocal</option>
          </BrandSelect>
        </Field>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {form.sms.provider === 'msg91' ? (
            <>
              <Field label="MSG91 Auth Key" hint="From MSG91 Dashboard → API → Auth Key">
                <SecretInput value={form.sms.msg91AuthKey} onChange={v => setSMS('msg91AuthKey', v)} placeholder="xxxxxx@gmail.com" />
              </Field>
              <Field label="DLT Template ID" hint="From TRAI DLT portal — required for all commercial SMS in India">
                <TextInput value={form.sms.msg91TemplateId} onChange={v => setSMS('msg91TemplateId', v)} placeholder="1234567890" />
              </Field>
            </>
          ) : (
            <Field label="API Key">
              <SecretInput value={form.sms.apiKey} onChange={v => setSMS('apiKey', v)} placeholder="your_api_key" />
            </Field>
          )}
          <Field label="Sender ID" hint="6-char DLT approved ID (e.g. SHRVYA)">
            <TextInput value={form.sms.senderId} onChange={v => setSMS('senderId', v)} placeholder="SHRVYA" />
          </Field>
        </div>
      </IntegrationCard>

      {/* ── Google ── */}
      <IntegrationCard
        title="Google Services"
        description="Google Maps on Contact page and Google Analytics for website traffic tracking"
        icon="travel_explore" color="bg-[#4285F4]"
        enabled={!!(form.google.mapsApiKey || form.google.analyticsId)}
        onToggle={() => {}}
        docsUrl="https://console.cloud.google.com/"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="Maps API Key" hint="Enable 'Maps JavaScript API' in Google Cloud Console">
            <SecretInput value={form.google.mapsApiKey} onChange={v => setGG('mapsApiKey', v)} placeholder="AIzaSy..." />
          </Field>
          <Field label="GA4 Measurement ID" hint="From Google Analytics → Admin → Data Streams → Measurement ID">
            <TextInput value={form.google.analyticsId} onChange={v => setGG('analyticsId', v)} placeholder="G-XXXXXXXXXX" />
          </Field>
        </div>
      </IntegrationCard>

      {/* ── OpenRouter (Free Models Only) ── */}
      <IntegrationCard
        title="OpenRouter AI (Free-Only Mode)"
        description="Enable AI features like DMC proposal understanding, validation, and copy generation using 100% Free OpenRouter models only (paid models blocked)."
        icon="smart_toy" color="bg-purple-500"
        enabled={form.openrouter.enabled}
        onToggle={v => setOR('enabled', v)}
        docsUrl="https://openrouter.ai/"
        workflow="Workflow: Upload DMC quote -> Free OpenRouter Model (Gemma 4 26B / 31B / Nemotron) -> Master Itinerary -> Consistency Check -> PDF"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label="OpenRouter API Key" hint="Stored securely on backend server; only :free models are invoked">
            <SecretInput value={form.openrouter.apiKey} onChange={v => setOR('apiKey', v)} placeholder="sk-or-v1-..." />
          </Field>
          <Field label="Default Free Model" hint="Paid models are blocked automatically">
            <BrandSelect
              value={sanitizeFreeModelId(form.openrouter.defaultModel, DEFAULT_FREE_MODEL)}
              onChange={e => setOR('defaultModel', sanitizeFreeModelId(e.target.value, DEFAULT_FREE_MODEL))}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-900 dark:text-white outline-none">
              {loadingModels ? (
                <option value={DEFAULT_FREE_MODEL}>Loading free models...</option>
              ) : (orModels.length > 0 ? orModels : CURATED_FREE_MODELS.map(m => ({ id: m.id, name: `✨ [FREE] ${m.name} — ${m.badge}` }))).map(m => (
                <option key={m.id} value={m.id}>{m.name} ({m.id})</option>
              ))}
            </BrandSelect>
          </Field>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Active policy: <span className="font-bold text-emerald-600 dark:text-emerald-400">Free OpenRouter Models Only</span> (Gemma 4 26B A4B, Gemma 4 31B, Nemotron 3.5, OpenRouter Auto-Free)
          </div>
          <button
            type="button"
            onClick={handleBenchmarkFreeModels}
            disabled={benchmarkRunning}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 dark:bg-purple-900/30 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-300 text-xs font-bold transition-colors disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[16px]">{benchmarkRunning ? 'hourglass_top' : 'speed'}</span>
            {benchmarkRunning ? 'Benchmarking...' : 'Benchmark Free Models'}
          </button>
        </div>

        {benchmarkResults && (
          <div className="mt-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-200">Structured-JSON Benchmark Results</span>
              <button
                type="button"
                onClick={() => {
                  setOR('defaultModel', benchmarkResults.recommendedModel);
                  toast.success(`Selected ${benchmarkResults.recommendedModel} (remember to click Save All Integrations)`);
                }}
                className="text-purple-600 dark:text-purple-400 font-bold hover:underline"
              >
                Use Fastest Recommended ({benchmarkResults.recommendedModel})
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {benchmarkResults.results.map(r => (
                <div key={r.model} className="flex items-center justify-between px-3 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 text-xs">
                  <div className="min-w-0 pr-2">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">{r.model}</div>
                    {r.error && <div className="text-[10px] text-rose-500 truncate">{r.error}</div>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[11px] text-slate-500">{r.latencyMs}ms</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.ok ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                      {r.ok ? 'JSON OK' : 'Fail'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </IntegrationCard>

      {isDirty && (
        <div className="flex justify-end">
          <button onClick={handleSave} disabled={isSaving}
            className="flex items-center gap-2 px-6 py-2.5 bg-primary text-white font-bold rounded-xl shadow-lg shadow-primary/20 hover:bg-primary/90 transition-all disabled:opacity-60">
            {isSaving
              ? <><span className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Saving...</>
              : <><span className="material-symbols-outlined text-[18px]">save</span>Save All Integrations</>}
          </button>
        </div>
      )}
    </div>
  );
};

// ─── Main Settings Page ──────────────────────────────────────────────────────
export const Settings: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTabParam = searchParams.get('tab');
  const validInitialTab = initialTabParam && TABS.some(t => t.id === initialTabParam) ? initialTabParam : 'company';
  const [activeTab, setActiveTab] = useState(validInitialTab);
  const { currentUser, hasPermission } = useAuth();
  const navigate = useNavigate();
  const { isLoading } = useSettings();

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && TABS.some(t => t.id === tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  // Permissions guard
  const canAccessSettings = !currentUser || currentUser.userType === 'Admin' || hasPermission('settings', 'view') || hasPermission('settings', 'manage');
  if (currentUser && !canAccessSettings) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 p-10">
        <span className="material-symbols-outlined text-6xl text-slate-300">lock</span>
        <h2 className="text-xl font-bold text-slate-700 dark:text-slate-300">Access Denied</h2>
        <p className="text-slate-500 text-sm">You do not have permission to view or manage System Settings.</p>
        <button onClick={() => navigate('/admin')} className="mt-2 px-6 py-2 bg-primary text-white rounded-xl font-bold text-sm">
          Back to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col md:flex-row h-full admin-page-bg">
      {/* ── Sidebar (Desktop) / Mobile Top Horizontal Tabs ── */}
      <aside className="w-full md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#151F2A] flex flex-col">
        <div className="px-4 py-3 md:px-5 md:py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between md:block">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[20px]">settings</span>
              Settings
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5 hidden md:block">System Configuration</p>
          </div>
          {isLoading && (
            <div className="flex md:hidden items-center gap-1.5 text-[11px] text-slate-400">
              <span className="size-3 border-2 border-slate-300 border-t-primary rounded-full animate-spin" />
              Loading...
            </div>
          )}
        </div>
        <nav className="flex md:flex-col overflow-x-auto md:overflow-x-visible p-2 md:p-3 gap-1 md:gap-0.5 hide-scrollbar">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 md:gap-3 px-3 py-2 md:py-2.5 rounded-xl text-xs md:text-sm font-medium transition-all text-left whitespace-nowrap shrink-0 md:shrink ${
                activeTab === tab.id
                  ? 'bg-primary/10 text-primary dark:bg-primary/20 font-bold shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span className={`material-symbols-outlined text-[18px] ${activeTab === tab.id ? 'text-primary' : 'text-slate-400'}`}>
                {tab.icon}
              </span>
              {tab.label}
            </button>
          ))}
        </nav>
        <div className="p-3 border-t border-slate-100 dark:border-slate-800 hidden md:block">
          <p className="text-[10px] text-slate-400 text-center">Changes saved to database</p>
        </div>
      </aside>

      {/* ── Content ── */}
      <main className="flex-1 overflow-y-auto min-w-0">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white dark:bg-[#1A2633] border-b border-slate-200 dark:border-slate-800 px-4 md:px-8 py-3 md:py-4 flex items-center justify-between">
          <div>
            <h1 className="text-lg md:text-xl font-bold text-slate-900 dark:text-white">
              {TABS.find(t => t.id === activeTab)?.label}
            </h1>
            <p className="text-[11px] md:text-xs text-slate-400 mt-0.5 line-clamp-1">
              {activeTab === 'company' && 'Your brand identity used across invoices, proposals, and documents'}
              {activeTab === 'finance' && 'Tax configuration, bank details, and revenue targets'}
              {activeTab === 'staff' && 'Session timeouts, permissions, and CRM defaults'}
              {activeTab === 'integrations' && 'Connect WhatsApp, Razorpay, SMTP, SMS, and Google services'}
            </p>
          </div>
          {isLoading && (
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-400">
              <span className="size-3.5 border-2 border-slate-300 border-t-primary rounded-full animate-spin" />
              Loading settings...
            </div>
          )}
        </div>

        {/* Tab content */}
        <div className="p-4 sm:p-8 max-w-4xl">
          {isLoading ? (
            <div className="space-y-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-100 dark:border-slate-800 p-4 md:p-6 animate-pulse">
                  <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-1/3 mb-4" />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[1, 2, 3, 4].map(j => (
                      <div key={j} className="space-y-2">
                        <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-1/2" />
                        <div className="h-10 bg-slate-100 dark:bg-slate-800 rounded-xl" />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <>
              {activeTab === 'company' && <CompanySection />}
              {activeTab === 'finance' && <FinanceSection />}
              {activeTab === 'staff' && <StaffSection />}
              {activeTab === 'integrations' && <IntegrationsSection />}
            </>
          )}
        </div>
      </main>
    </div>
  );
};
