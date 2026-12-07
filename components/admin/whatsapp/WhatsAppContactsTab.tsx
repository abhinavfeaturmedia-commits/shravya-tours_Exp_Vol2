import React, { useEffect, useState } from 'react';
import { MessageCircle, Plus, Search, Tag, Upload, UserX, X } from 'lucide-react';
import { toast } from 'sonner';
import { NativeDialog } from '../../ui/NativeDialog';
import { whatsappApi } from '../../../src/lib/whatsappApi';

interface WhatsAppContactsTabProps {
  onOpenChat: (conversationId: string) => void;
}

export const WhatsAppContactsTab: React.FC<WhatsAppContactsTabProps> = ({ onOpenChat }) => {
  const [contacts, setContacts] = useState<any[]>([]);
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [loading, setLoading] = useState(false);

  // Add Contact Dialog
  const [addOpen, setAddOpen] = useState(false);
  const [newForm, setNewForm] = useState({ name: '', phone: '', email: '', tags: '' });

  // CSV Import Dialog
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importTags, setImportTags] = useState('Summer-2026');
  const [importing, setImporting] = useState(false);

  const loadContacts = async () => {
    setLoading(true);
    try {
      const rows = await whatsappApi.getContacts(query, tagFilter);
      setContacts(rows);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load contacts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadContacts();
  }, [tagFilter]);

  const allTags = Array.from(new Set(contacts.flatMap(c => (Array.isArray(c.tags) ? c.tags : []))));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.phone.trim()) return toast.error('Phone number is required');
    try {
      const res = await whatsappApi.createContact({
        name: newForm.name.trim(),
        phone: newForm.phone.trim(),
        email: newForm.email.trim(),
        tags: newForm.tags.split(',').map(t => t.trim()).filter(Boolean),
      });
      toast.success('Contact added');
      setAddOpen(false);
      setNewForm({ name: '', phone: '', email: '', tags: '' });
      await loadContacts();
      if (res?.conversationId) onOpenChat(res.conversationId);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add contact');
    }
  };

  const handleBulkImport = async () => {
    const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return toast.error('Paste at least one row (Name, Phone, Email)');
    setImporting(true);
    try {
      const parsed = lines.map(line => {
        const parts = line.split(/[,\t]/).map(s => s.trim());
        if (parts.length === 1) return { phone: parts[0] };
        return { name: parts[0], phone: parts[1], email: parts[2] || '' };
      });
      const tags = importTags.split(',').map(t => t.trim()).filter(Boolean);
      const res = await whatsappApi.importContacts(parsed, tags);
      toast.success(`Imported ${res.imported} contacts (${res.skipped} skipped)`);
      setImportOpen(false);
      setCsvText('');
      loadContacts();
    } catch (err: any) {
      toast.error(err?.message || 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const handleAddTag = async (contact: any) => {
    const nextTag = prompt(`Add tag for ${contact.display_name || contact.phone_e164}:`);
    if (!nextTag?.trim()) return;
    const merged = Array.from(new Set([...(contact.tags || []), nextTag.trim()]));
    await whatsappApi.updateContact(contact.id, { tags: merged });
    loadContacts();
  };

  const handleToggleOptOut = async (contact: any) => {
    await whatsappApi.updateContact(contact.id, { opted_out: !contact.opted_out });
    toast.success(contact.opted_out ? 'Opted back in for broadcasts' : 'Opted out of marketing broadcasts');
    loadContacts();
  };

  return (
    <div className="p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">WhatsApp Contacts & Tags</h2>
          <p className="text-xs text-slate-500">Auto-deduplicated contacts synced with Shrawello Leads & Customers.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold hover:bg-slate-50"
          >
            <Upload className="size-3.5" /> CSV Import
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#25D366] hover:bg-[#1ebe5a] text-white text-xs font-bold"
          >
            <Plus className="size-3.5" /> New Contact
          </button>
        </div>
      </div>

      {/* Search & Tag Filter */}
      <search className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && loadContacts()}
            placeholder="Search name, phone or email..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
        <button
          type="button"
          onClick={loadContacts}
          className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold"
        >
          Search
        </button>
        {allTags.length > 0 && (
          <select
            value={tagFilter}
            onChange={e => setTagFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
          >
            <option value="">All Tags</option>
            {allTags.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        )}
      </search>

      {/* Contacts Table */}
      <div className="bg-white dark:bg-[#1A2633] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 uppercase tracking-wider text-[10px]">
            <tr>
              <th className="px-4 py-3">Traveler</th>
              <th className="px-4 py-3">Phone / ID</th>
              <th className="px-4 py-3">Tags</th>
              <th className="px-4 py-3">CRM Link</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">Loading contacts...</td></tr>
            ) : contacts.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">No WhatsApp contacts yet.</td></tr>
            ) : (
              contacts.map(c => (
                <tr key={c.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                    {c.display_name || c.profile_name || 'Guest'}
                    {c.email && <div className="text-[11px] font-normal text-slate-400">{c.email}</div>}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">
                    {c.phone_e164 ? `+${c.phone_e164}` : c.bsuid || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1">
                      {(c.tags || []).map((t: string) => (
                        <span key={t} className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold text-[10px]">
                          {t}
                        </span>
                      ))}
                      <button
                        type="button"
                        onClick={() => handleAddTag(c)}
                        className="px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-primary text-[10px]"
                      >
                        <Tag className="size-2.5 inline mr-0.5" />+
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.lead_id && <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">Lead</span>}
                      {c.customer_id && <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-[10px] font-bold">Customer</span>}
                      {Boolean(c.opted_out) && <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-600 text-[10px] font-bold">Opted Out</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleOptOut(c)}
                        title="Toggle broadcast opt-out"
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                      >
                        <UserX className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await whatsappApi.createContact({ phone: c.phone_e164 || c.bsuid, name: c.display_name });
                          if (res?.conversationId) onOpenChat(res.conversationId);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 text-white font-bold hover:bg-emerald-600"
                      >
                        <MessageCircle className="size-3.5" /> Chat
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add Contact Dialog */}
      <NativeDialog isOpen={addOpen} onClose={() => setAddOpen(false)} ariaLabelledBy="wa-add-contact-title" closedBy="any"
        className="w-[calc(100%-2rem)] max-w-md p-0 m-auto bg-white dark:bg-[#1A2633] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <form onSubmit={handleCreate} className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h1 id="wa-add-contact-title" className="text-base font-bold">New WhatsApp Contact</h1>
            <button type="button" onClick={() => setAddOpen(false)} aria-label="Close"><X className="size-4" /></button>
          </div>
          <input required placeholder="Full Name" value={newForm.name} onChange={e => setNewForm({ ...newForm, name: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
          <input required placeholder="Phone (e.g. 9876543210 or +91...)" value={newForm.phone} onChange={e => setNewForm({ ...newForm, phone: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
          <input type="email" placeholder="Email (optional)" value={newForm.email} onChange={e => setNewForm({ ...newForm, email: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
          <input placeholder="Tags comma-separated (e.g. VIP, Kashmir)" value={newForm.tags} onChange={e => setNewForm({ ...newForm, tags: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#25D366] text-white text-xs font-bold">Save & Open Chat</button>
          </div>
        </form>
      </NativeDialog>

      {/* Bulk CSV Import Dialog */}
      <NativeDialog isOpen={importOpen} onClose={() => setImportOpen(false)} ariaLabelledBy="wa-import-title" closedBy="any"
        className="w-[calc(100%-2rem)] max-w-lg p-0 m-auto bg-white dark:bg-[#1A2633] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h1 id="wa-import-title" className="text-base font-bold">Bulk Import Contacts (Auto-Deduplicated)</h1>
            <button type="button" onClick={() => setImportOpen(false)} aria-label="Close"><X className="size-4" /></button>
          </div>
          <p className="text-xs text-slate-500">Paste one contact per line: <code>Name, Phone, Email</code></p>
          <textarea
            rows={6}
            value={csvText}
            onChange={e => setCsvText(e.target.value)}
            placeholder={"Aarav Sharma, 9876543210, aarav@example.com\nPriya Nair, +919811122233"}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs font-mono"
          />
          <input
            value={importTags}
            onChange={e => setImportTags(e.target.value)}
            placeholder="Tags to apply (comma-separated)"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setImportOpen(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500">Cancel</button>
            <button type="button" disabled={importing} onClick={handleBulkImport}
              className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold disabled:opacity-50">
              {importing ? 'Importing...' : 'Import Contacts'}
            </button>
          </div>
        </div>
      </NativeDialog>
    </div>
  );
};
