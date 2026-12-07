import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BookOpen, CheckCircle2, ChevronDown, Circle, Copy,
  ExternalLink, HelpCircle, KeyRound, ShieldCheck, Sparkles, Webhook,
} from 'lucide-react';
import { toast } from 'sonner';
import { whatsappApi } from '../../../src/lib/whatsappApi';

interface WhatsAppSetupGuideProps {
  /** Optional live status passed from Settings form; if omitted, loads via API */
  liveStatus?: {
    enabled?: boolean;
    phoneNumberId?: string;
    wabaId?: string;
    hasAccessToken?: boolean;
    hasAppSecret?: boolean;
    verifyToken?: string;
    displayPhoneNumber?: string;
    verifiedName?: string;
  };
  /** When shown inside Settings, hides redundant "Go to Settings" button */
  embeddedInSettings?: boolean;
  /** Optional callback to trigger Meta health verify right from the guide */
  onVerifyConnection?: () => void;
  verifying?: boolean;
}

export const WhatsAppSetupGuide: React.FC<WhatsAppSetupGuideProps> = ({
  liveStatus,
  embeddedInSettings = false,
  onVerifyConnection,
  verifying = false,
}) => {
  const [fetchedCfg, setFetchedCfg] = useState<any>(null);
  const [allExpanded, setAllExpanded] = useState(false);
  const accordionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (liveStatus) return;
    whatsappApi.getConfig().then(setFetchedCfg).catch(() => {});
  }, [liveStatus]);

  const status = liveStatus || {
    enabled: Boolean(fetchedCfg?.enabled),
    phoneNumberId: fetchedCfg?.phoneNumberId || '',
    wabaId: fetchedCfg?.wabaId || '',
    hasAccessToken: Boolean(fetchedCfg?.hasAccessToken),
    hasAppSecret: Boolean(fetchedCfg?.hasAppSecret),
    verifyToken: fetchedCfg?.verifyToken || 'shrawello_wa_verify_2026',
    displayPhoneNumber: fetchedCfg?.displayPhoneNumber || '',
    verifiedName: fetchedCfg?.verifiedName || '',
  };

  const webhookUrl = `${window.location.origin}/api/whatsapp/webhook`;
  const verifyTokenText = status.verifyToken || 'shrawello_wa_verify_2026';

  const checklist = [
    { label: 'Phone Number ID entered', done: Boolean(status.phoneNumberId?.trim()) },
    { label: 'WABA ID entered', done: Boolean(status.wabaId?.trim()) },
    { label: 'Permanent Access Token saved', done: Boolean(status.hasAccessToken) },
    { label: 'Meta App Secret saved', done: Boolean(status.hasAppSecret) },
    { label: 'Connection verified with Meta', done: Boolean(status.displayPhoneNumber || status.verifiedName) },
  ];
  const readyCount = checklist.filter(c => c.done).length;

  const handleToggleAll = () => {
    const next = !allExpanded;
    setAllExpanded(next);
    const items = accordionRef.current?.querySelectorAll(':scope > details');
    items?.forEach((el) => {
      (el as HTMLDetailsElement).open = next;
    });
  };

  const handleCopy = (value: string, label: string) => {
    navigator.clipboard.writeText(value);
    toast.success(`${label} copied!`);
  };

  return (
    <div className="space-y-5">
      {/* Friendly Header & Live Readiness Tracker */}
      <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/70 dark:from-emerald-950/30 dark:via-[#16202C] dark:to-teal-950/20 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="size-11 rounded-2xl bg-[#25D366] text-white flex items-center justify-center shrink-0 shadow-sm">
              <BookOpen className="size-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                Beginner&apos;s Guide: Connect WhatsApp Business API to Shrawello
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 max-w-2xl">
                Follow these 6 simple steps in order (about 15 minutes total). No coding needed—just copy 4 values from Meta and paste them here.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!embeddedInSettings && (
              <Link
                to="/admin/settings?tab=integrations"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90"
              >
                Open WhatsApp Settings <ExternalLink className="size-3.5" />
              </Link>
            )}
            {onVerifyConnection && (
              <button
                type="button"
                onClick={onVerifyConnection}
                disabled={verifying}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold hover:bg-[#1ebe5a] disabled:opacity-50"
              >
                <ShieldCheck className="size-3.5" /> {verifying ? 'Testing...' : 'Verify Connection'}
              </button>
            )}
          </div>
        </div>

        {/* Live Progress Pills */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-700 dark:text-slate-200">
              Your Setup Checklist: {readyCount} of {checklist.length} completed
            </span>
            <span className={readyCount === checklist.length ? 'text-emerald-600' : 'text-amber-600'}>
              {readyCount === checklist.length ? 'Ready for Live WhatsApp!' : 'In Progress'}
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#25D366] transition-all duration-300"
              style={{ width: `${(readyCount / checklist.length) * 100}%` }}
            />
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {checklist.map((item) => (
              <span
                key={item.label}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  item.done
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-white/90 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                }`}
              >
                {item.done ? <CheckCircle2 className="size-3 text-emerald-600" /> : <Circle className="size-3 text-slate-400" />}
                {item.label}
              </span>
            ))}
          </div>
        </div>

        {/* Ready-to-Copy Webhook Values Box */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Your Webhook Callback URL (For Step 4)</p>
              <code className="text-xs font-mono text-primary break-all">{webhookUrl}</code>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(webhookUrl, 'Webhook Callback URL')}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs font-bold"
            >
              <Copy className="size-3.5" /> Copy
            </button>
          </div>

          <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Your Verify Token (For Step 4)</p>
              <code className="text-xs font-mono text-emerald-600 dark:text-emerald-400 break-all">{verifyTokenText}</code>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(verifyTokenText, 'Verify Token')}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs font-bold"
            >
              <Copy className="size-3.5" /> Copy
            </button>
          </div>
        </div>
      </div>

      {/* Simple Analogy Box */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1A2633] p-4 space-y-2">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <Sparkles className="size-4 text-amber-500" /> Think of it like setting up a Company Post Office
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900">
            <p className="font-bold text-slate-800 dark:text-slate-100">1. Phone Number ID</p>
            <p className="text-slate-500 mt-0.5">Like your exact postbox slot number so Meta knows which number is sending.</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900">
            <p className="font-bold text-slate-800 dark:text-slate-100">2. Permanent Token</p>
            <p className="text-slate-500 mt-0.5">Your permanent master key. Never expires like a 24-hour visitor pass.</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900">
            <p className="font-bold text-slate-800 dark:text-slate-100">3. App Secret</p>
            <p className="text-slate-500 mt-0.5">A digital wax seal that stops fake prank messages from entering your CRM.</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900">
            <p className="font-bold text-slate-800 dark:text-slate-100">4. Webhook URL</p>
            <p className="text-slate-500 mt-0.5">Your office doorbell—Meta rings it immediately whenever a traveler texts you.</p>
          </div>
        </div>
      </div>

      {/* Expand / Collapse All + Native <details> Non-Exclusive Step Accordion */}
      <section ref={accordionRef} className="wa-guide-accordion space-y-2.5" aria-labelledby="wa-setup-steps-heading">
        <div className="flex items-center justify-between">
          <h3 id="wa-setup-steps-heading" className="text-sm font-bold text-slate-900 dark:text-white">
            Step-by-Step Instructions
          </h3>
          <button
            type="button"
            aria-expanded={allExpanded}
            onClick={handleToggleAll}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold hover:bg-slate-50"
          >
            {allExpanded ? 'Collapse All Steps' : 'Expand All Steps'}
          </button>
        </div>

        {/* Before You Begin */}
        <details open className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/20 overflow-hidden">
          <summary className="px-4 py-3.5 flex items-center gap-2.5 text-sm font-bold text-amber-950 dark:text-amber-200">
            <ChevronDown className="wa-guide-chevron size-4 shrink-0" />
            <span>Before You Start — Choose Which Phone Number to Use</span>
          </summary>
          <div className="px-4 pb-4 pt-1 text-xs text-slate-700 dark:text-slate-300 space-y-2 leading-relaxed">
            <p>
              You have two easy choices:
            </p>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Option A — Try First with Meta&apos;s Free Test Number (Fastest):</strong> Meta automatically gives you a free sandbox number to test sending messages to up to 5 phone numbers (yours and your team&apos;s) right away.
              </li>
              <li>
                <strong>Option B — Use Your Real Business Number:</strong> Pick a SIM / business phone number that is <strong>not currently logged into the regular WhatsApp or WhatsApp Business mobile app</strong>. (If it is active on a phone right now, Meta will ask you to either delete that app account first or link via Meta Business Portfolio Coexistence if supported in your region.)
              </li>
            </ul>
            <p className="text-amber-800 dark:text-amber-300 font-semibold">
              Note on Domain: Meta sends live incoming webhooks only to a real HTTPS website (like your live Hostinger domain). If you are testing on <code>localhost</code> on your laptop, use the built-in <strong>Test Simulator</strong> tab inside WhatsApp CRM!
            </p>
          </div>
        </details>

        {/* Step 1 */}
        <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1A2633] overflow-hidden">
          <summary className="px-4 py-3.5 flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <ChevronDown className="wa-guide-chevron size-4 shrink-0 text-slate-400" />
            <span>Step 1: Create Your Free Meta App &amp; Turn On WhatsApp (5 mins)</span>
          </summary>
          <div className="px-4 pb-4 pt-1 text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
            <ol className="list-decimal pl-5 space-y-1.5">
              <li>Open <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer" className="text-primary font-bold underline">developers.facebook.com/apps</a> and sign in with the Facebook account that manages your business.</li>
              <li>Click the green <strong>Create App</strong> button.</li>
              <li>When asked what you want the app to do, choose <strong>Other</strong> → click <strong>Next</strong> → choose <strong>Business</strong> → click <strong>Next</strong>.</li>
              <li>Give it a clear name like <code>Shrawello WhatsApp CRM</code>, pick your <strong>Meta Business Portfolio</strong> (your company&apos;s Business Manager), and click <strong>Create App</strong>.</li>
              <li>On the dashboard that opens, scroll down to <strong>WhatsApp</strong> and click <strong>Set up</strong>.</li>
            </ol>
          </div>
        </details>

        {/* Step 2 */}
        <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1A2633] overflow-hidden">
          <summary className="px-4 py-3.5 flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <ChevronDown className="wa-guide-chevron size-4 shrink-0 text-slate-400" />
            <span>Step 2: Copy Phone Number ID &amp; WABA ID (2 mins)</span>
          </summary>
          <div className="px-4 pb-4 pt-1 text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
            <ol className="list-decimal pl-5 space-y-1.5">
              <li>In the left sidebar of your Meta App, click <strong>WhatsApp → API Setup</strong>.</li>
              <li>In Step 1 on that page, look at the <strong>From</strong> dropdown (either Meta&apos;s Test Number or your registered business number).</li>
              <li>Right underneath that dropdown, copy the two long numbers:
                <ul className="list-disc pl-5 mt-1 space-y-1">
                  <li><strong>Phone number ID</strong> (about 15 digits) → paste into <strong>Phone Number ID</strong> in Shrawello Settings.</li>
                  <li><strong>WhatsApp Business Account ID</strong> → paste into <strong>WhatsApp Business Account ID (WABA ID)</strong> in Shrawello Settings.</li>
                </ul>
              </li>
            </ol>
            <p className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 font-semibold">
              Common Mistake: Do NOT type your mobile number (like +91 9876543210) into Phone Number ID. Meta uses the special 15-digit ID number printed right below it!
            </p>
          </div>
        </details>

        {/* Step 3 */}
        <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1A2633] overflow-hidden">
          <summary className="px-4 py-3.5 flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <ChevronDown className="wa-guide-chevron size-4 shrink-0 text-slate-400" />
            <span>Step 3: Create Your Permanent Access Token (Never Expires!) (4 mins)</span>
          </summary>
          <div className="px-4 pb-4 pt-1 text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
            <p className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 font-semibold flex items-start gap-2">
              <KeyRound className="size-4 shrink-0 mt-0.5" />
              <span>Important: The &quot;Temporary access token&quot; shown on API Setup stops working after 24 hours! Create a Permanent System User token below so your CRM stays connected forever.</span>
            </p>
            <ol className="list-decimal pl-5 space-y-1.5">
              <li>Open <a href="https://business.facebook.com/settings/system-users" target="_blank" rel="noreferrer" className="text-primary font-bold underline">Meta Business Settings → Users → System Users</a>.</li>
              <li>Click <strong>Add</strong>, name it <code>Shrawello CRM Bot</code>, set role to <strong>Admin</strong>, and click <strong>Create</strong>.</li>
              <li>Click <strong>Assign Assets</strong> on that new System User:
                <ul className="list-disc pl-5 mt-1 space-y-1">
                  <li>Under <strong>Apps</strong>: pick your <code>Shrawello WhatsApp CRM</code> app → turn ON <strong>Full control (Manage app)</strong>.</li>
                  <li>Under <strong>WhatsApp Accounts</strong>: pick your WABA → turn ON <strong>Full control</strong> → click <strong>Save Changes</strong>.</li>
                </ul>
              </li>
              <li>Now click <strong>Generate New Token</strong> on that same System User:
                <ul className="list-disc pl-5 mt-1 space-y-1">
                  <li>Select your app → set expiration to <strong>Never</strong>.</li>
                  <li>Check both permissions: <code>whatsapp_business_messaging</code> and <code>whatsapp_business_management</code>.</li>
                  <li>Click <strong>Generate Token</strong> and copy the long code starting with <code>EAA...</code>.</li>
                </ul>
              </li>
              <li>Paste it into <strong>Permanent Access Token</strong> in Shrawello Settings (we automatically lock it with AES-256 encryption).</li>
            </ol>
          </div>
        </details>

        {/* Step 4 */}
        <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1A2633] overflow-hidden">
          <summary className="px-4 py-3.5 flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <ChevronDown className="wa-guide-chevron size-4 shrink-0 text-slate-400" />
            <span>Step 4: Connect App Secret &amp; Webhook Doorbell (Receive Live Messages) (3 mins)</span>
          </summary>
          <div className="px-4 pb-4 pt-1 text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
            <ol className="list-decimal pl-5 space-y-1.5">
              <li>In your Meta App (<a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer" className="text-primary font-bold underline">developers.facebook.com</a>), open <strong>App Settings → Basic</strong> on the left menu.</li>
              <li>Click <strong>Show</strong> next to <strong>App Secret</strong>, copy it, and paste it into <strong>Meta App Secret</strong> in Shrawello Settings.</li>
              <li>In Shrawello Settings, turn ON the <strong>WhatsApp Business API</strong> switch, click <strong>Save All Integrations</strong>, then click <strong>Verify &amp; Test Connection</strong>!</li>
              <li>Now go back to Meta App → left menu <strong>WhatsApp → Configuration</strong> → click <strong>Edit</strong> beside Webhook:
                <ul className="list-disc pl-5 mt-1 space-y-1">
                  <li><strong>Callback URL:</strong> Paste <code>{webhookUrl}</code></li>
                  <li><strong>Verify token:</strong> Paste <code>{verifyTokenText}</code></li>
                  <li>Click <strong>Verify and save</strong>.</li>
                </ul>
              </li>
              <li>Right below Webhook, click <strong>Manage</strong> (Webhook fields) and turn ON <strong>Subscribe</strong> for:
                <ul className="list-disc pl-5 mt-1 space-y-1">
                  <li><code>messages</code> (mandatory — delivers chats &amp; read ticks)</li>
                  <li><code>message_template_status_update</code> (recommended — updates template approvals)</li>
                </ul>
              </li>
            </ol>
          </div>
        </details>

        {/* Step 5 */}
        <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1A2633] overflow-hidden">
          <summary className="px-4 py-3.5 flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <ChevronDown className="wa-guide-chevron size-4 shrink-0 text-slate-400" />
            <span>Step 5: Go Live with Your Real Business Number &amp; Templates (3 mins)</span>
          </summary>
          <div className="px-4 pb-4 pt-1 text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
            <ol className="list-decimal pl-5 space-y-1.5">
              <li>Once testing works on Meta&apos;s sandbox number, go to <strong>WhatsApp → API Setup → Step 5: Add phone number</strong> and verify your real business number via SMS or voice call OTP.</li>
              <li>Switch the App Mode toggle at the very top of Meta Developer Console from <strong>Development</strong> to <strong>Live</strong> (if asked, add your website Privacy Policy URL like <code>https://shrawello.com/privacy</code> in App Settings → Basic).</li>
              <li>In <a href="https://business.facebook.com/billing_hub" target="_blank" rel="noreferrer" className="text-primary font-bold underline">Meta Business Billing</a>, add a credit/debit card so Meta allows Utility &amp; Marketing template messages (remember: replying to customers who message you first within 24 hours is free!).</li>
              <li>Update the new real <strong>Phone Number ID</strong> in Shrawello Settings and click <strong>Verify &amp; Test Connection</strong> again.</li>
            </ol>
          </div>
        </details>

        {/* Step 6 */}
        <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1A2633] overflow-hidden">
          <summary className="px-4 py-3.5 flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <ChevronDown className="wa-guide-chevron size-4 shrink-0 text-slate-400" />
            <span>Step 6: Security Key on Server (Hostinger .env) &amp; First Test</span>
          </summary>
          <div className="px-4 pb-4 pt-1 text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
            <ol className="list-decimal pl-5 space-y-1.5">
              <li>On your Hostinger Node.js environment variables (or <code>backend/.env</code>), set a strong secret for <code>WA_ENCRYPTION_KEY</code> and <code>JWT_SECRET</code> so encrypted Meta tokens remain readable after server restarts.</li>
              <li>Open <strong>WhatsApp CRM → Broadcasts</strong> and click <strong>Sync Meta Templates</strong> to pull your approved WhatsApp templates into Shrawello.</li>
              <li>Send a quick &quot;Hello&quot; from your personal phone to your business WhatsApp number—within 1 second it will appear in <strong>WhatsApp CRM → Inbox</strong> and auto-create a Lead in <strong>Leads CRM</strong>!</li>
            </ol>
          </div>
        </details>

        {/* Troubleshooting */}
        <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1A2633] overflow-hidden">
          <summary className="px-4 py-3.5 flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <ChevronDown className="wa-guide-chevron size-4 shrink-0 text-slate-400" />
            <span>Quick Troubleshooting (If Something Doesn&apos;t Work)</span>
          </summary>
          <div className="px-4 pb-4 pt-1 text-xs text-slate-600 dark:text-slate-300 space-y-2.5 leading-relaxed">
            <div className="flex items-start gap-2">
              <HelpCircle className="size-4 text-primary shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-slate-800 dark:text-slate-100">Meta Webhook says &quot;Callback URL or verify token couldn&apos;t be validated&quot;</p>
                <p>Check that your site is live over <code>https://</code>, your Verify Token in Meta matches Shrawello Settings word-for-word (no extra spaces), and you clicked <strong>Save All Integrations</strong> in Shrawello first.</p>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Webhook className="size-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-slate-800 dark:text-slate-100">I can send messages, but incoming replies don&apos;t appear in Inbox</p>
                <p>In Meta → <strong>WhatsApp → Configuration → Webhook fields → Manage</strong>, verify that the <strong>messages</strong> toggle is turned ON (Subscribed), and confirm your <strong>Meta App Secret</strong> matches App Settings → Basic.</p>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <AlertTriangle className="size-4 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-slate-800 dark:text-slate-100">Error: &quot;24-hour customer service window has expired&quot;</p>
                <p>Meta blocks free-form replies if the traveler hasn&apos;t texted you in the past 24 hours. Click the <strong>Template</strong> button in the chat box to send an approved template first—as soon as they reply, 24h free chat opens again!</p>
              </div>
            </div>
          </div>
        </details>
      </section>
    </div>
  );
};
