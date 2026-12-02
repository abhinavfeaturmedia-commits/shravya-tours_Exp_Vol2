import React, { useState } from 'react';
import { toast } from 'sonner';
import { CUSTOMER_JWT_KEY } from '../../../context/CustomerAuthContext';
import { BrandDatePicker } from '../../ui/BrandDatePicker';
import { BrandSelect } from '../../ui/BrandSelect';
import { confirmAction } from '../../ui/ConfirmDialog';
import { PortalDialog } from '../PortalDialog';
import { API_BASE, CoTraveler } from '../customerPortalTypes';

export interface CoTravelersTabProps {
  coTravelers: CoTraveler[];
  onRefreshCoTravelers: () => Promise<void> | void;
}

interface TravelerFormState {
  name: string;
  relation: string;
  gender: string;
  dob: string;
  phone: string;
  nationality: string;
  passport_no: string;
  passport_expiry: string;
  meal_preference: string;
  emergency_contact: string;
}

const EMPTY_FORM: TravelerFormState = {
  name: '',
  relation: 'Family Member',
  gender: '',
  dob: '',
  phone: '',
  nationality: 'Indian',
  passport_no: '',
  passport_expiry: '',
  meal_preference: '',
  emergency_contact: '',
};

const RELATION_OPTIONS = [
  { value: 'Spouse', label: 'Spouse' },
  { value: 'Child', label: 'Child' },
  { value: 'Parent', label: 'Parent' },
  { value: 'Sibling', label: 'Sibling' },
  { value: 'Family Member', label: 'Family Member' },
  { value: 'Friend', label: 'Friend' },
  { value: 'Colleague', label: 'Colleague' },
  { value: 'Other', label: 'Other' },
];

const GENDER_OPTIONS = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
  { value: 'Other', label: 'Other' },
  { value: 'Prefer not to say', label: 'Prefer not to say' },
];

const MEAL_OPTIONS = [
  { value: 'Standard', label: 'Standard / No Restriction' },
  { value: 'Vegetarian', label: 'Vegetarian' },
  { value: 'Jain', label: 'Jain (No Onion/Garlic)' },
  { value: 'Vegan', label: 'Vegan' },
  { value: 'Non-Vegetarian', label: 'Non-Vegetarian' },
  { value: 'Halal', label: 'Halal' },
  { value: 'Gluten Free', label: 'Gluten Free' },
];

const getPassportStatus = (expiry?: string) => {
  if (!expiry) return null;
  const expDate = new Date(expiry);
  if (isNaN(expDate.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const sixMonths = new Date(now);
  sixMonths.setDate(sixMonths.getDate() + 180);

  if (expDate < now) {
    return { label: 'Passport Expired', classes: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  if (expDate <= sixMonths) {
    return { label: 'Renew Soon (<6 mo)', classes: 'bg-amber-50 text-amber-800 border-amber-200' };
  }
  return { label: 'Passport Valid', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
};

export const CoTravelersTab: React.FC<CoTravelersTabProps> = ({
  coTravelers,
  onRefreshCoTravelers,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<TravelerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const todayIso = new Date().toISOString().split('T')[0];

  const openAddModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEditModal = (t: CoTraveler) => {
    setEditingId(t.id);
    setForm({
      name: t.name || '',
      relation: t.relation || 'Family Member',
      gender: t.gender || '',
      dob: t.dob ? String(t.dob).slice(0, 10) : '',
      phone: t.phone || '',
      nationality: t.nationality || 'Indian',
      passport_no: t.passport_no || '',
      passport_expiry: t.passport_expiry ? String(t.passport_expiry).slice(0, 10) : '',
      meal_preference: t.meal_preference || '',
      emergency_contact: t.emergency_contact || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('Full name is required.');
      return;
    }

    setSaving(true);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const isEdit = editingId !== null;
      const endpoint = isEdit
        ? `${API_BASE}/api/customer/co-travelers/${editingId}`
        : `${API_BASE}/api/customer/co-travelers`;
      const res = await fetch(endpoint, {
        method: isEdit ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: form.name.trim(),
          relation: form.relation.trim(),
          gender: form.gender.trim(),
          dob: form.dob || null,
          phone: form.phone.trim(),
          nationality: form.nationality.trim(),
          passport_no: form.passport_no.trim().toUpperCase(),
          passport_expiry: form.passport_expiry || null,
          meal_preference: form.meal_preference.trim(),
          emergency_contact: form.emergency_contact.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save co-traveler');

      toast.success(isEdit ? 'Co-traveler updated.' : 'Co-traveler added to your profile.');
      setModalOpen(false);
      await onRefreshCoTravelers();
    } catch (err: any) {
      toast.error(err.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (t: CoTraveler) => {
    const ok = await confirmAction(`Remove ${t.name} from your saved co-travelers?`);
    if (!ok) return;
    setDeletingId(t.id);
    try {
      const token = localStorage.getItem(CUSTOMER_JWT_KEY);
      const res = await fetch(`${API_BASE}/api/customer/co-travelers/${t.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Delete failed');
      }
      toast.success(`${t.name} removed.`);
      await onRefreshCoTravelers();
    } catch (err: any) {
      toast.error(err.message || 'Could not remove co-traveler');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-3xl border border-[#EDE8DF] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#FDF3E7] text-[#C9732A] border border-[#F2DFC6] flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-2xl" aria-hidden="true">group</span>
          </div>
          <div>
            <h2 className="font-display font-bold text-lg sm:text-xl text-slate-900">
              Co-Travelers &amp; Family Members
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Save passport, dietary, and emergency profiles once for rapid flight ticketing and group visa filings.
            </p>
          </div>
        </div>
        {coTravelers.length > 0 && (
          <button
            type="button"
            onClick={openAddModal}
            className="shrink-0 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs sm:text-sm font-bold shadow-sm transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">person_add</span>
            Add Co-Traveler
          </button>
        )}
      </div>

      {/* Traveler Cards Grid or Single Focused Empty State */}
      {coTravelers.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {coTravelers.map(t => {
            const passportBadge = getPassportStatus(t.passport_expiry);
            return (
              <div
                key={t.id}
                className="bg-white rounded-3xl border border-[#EDE8DF] p-5 shadow-sm flex flex-col justify-between gap-4 hover:shadow-md transition-shadow"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-[#FDF3E7] text-[#C9732A] font-display font-black text-base flex items-center justify-center shrink-0">
                        {(t.name || 'T').slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display font-bold text-base text-slate-900 truncate">
                          {t.name}
                        </h3>
                        <p className="text-xs text-slate-500 truncate">
                          {[t.relation || 'Companion', t.gender, t.nationality]
                            .filter(Boolean)
                            .join(' • ')}
                        </p>
                      </div>
                    </div>
                  </div>

                  {passportBadge && (
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${passportBadge.classes}`}
                    >
                      {passportBadge.label}
                    </span>
                  )}

                  <div className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EDE8DF] space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Passport No</span>
                      <span className="font-mono font-bold text-slate-800">
                        {t.passport_no || '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Passport Expiry</span>
                      <span className="font-semibold text-slate-800">
                        {t.passport_expiry
                          ? new Date(t.passport_expiry).toLocaleDateString('en-IN')
                          : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Date of Birth</span>
                      <span className="font-semibold text-slate-800">
                        {t.dob ? new Date(t.dob).toLocaleDateString('en-IN') : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Meal Pref</span>
                      <span className="font-semibold text-slate-800">
                        {t.meal_preference || 'Standard'}
                      </span>
                    </div>
                    {t.phone && (
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">Phone</span>
                        <span className="font-semibold text-slate-800">{t.phone}</span>
                      </div>
                    )}
                    {t.emergency_contact && (
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-400">Emergency</span>
                        <span className="font-semibold text-slate-800 truncate max-w-[160px]">
                          {t.emergency_contact}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-[#F4EFE7]">
                  <button
                    type="button"
                    onClick={() => openEditModal(t)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#FDFBF7] hover:bg-[#F5EFE6] border border-[#EDE8DF] text-slate-800 text-xs font-bold transition-colors"
                  >
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">edit</span>
                    Edit Details
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === t.id}
                    onClick={() => handleDelete(t)}
                    aria-label={`Remove ${t.name}`}
                    className="p-2 rounded-xl bg-white hover:bg-rose-50 border border-[#EDE8DF] hover:border-rose-200 text-slate-400 hover:text-rose-600 transition-colors disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">delete</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-[#EDE8DF] p-10 text-center shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FDF3E7] text-[#C9732A] flex items-center justify-center mb-3">
            <span className="material-symbols-outlined text-3xl" aria-hidden="true">diversity_3</span>
          </div>
          <h3 className="font-display font-bold text-base text-slate-900">
            No Co-Travelers Saved Yet
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
            Add spouse, children, parents, or friends once so every upcoming flight, hotel, and visa form auto-fills faster.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold shadow-sm transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">person_add</span>
            Add First Co-Traveler
          </button>
        </div>
      )}

      {/* Add / Edit Co-Traveler Dialog */}
      <PortalDialog
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editingId !== null ? 'Edit Co-Traveler Details' : 'Add New Co-Traveler'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Full Name (As on Passport) *
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={e => setForm(prev => ({ ...prev, name: e.target.value }))}
                placeholder="e.g. Priya Sharma"
                className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-[#C9732A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Relationship
              </label>
              <BrandSelect
                value={form.relation}
                onChange={e => setForm(prev => ({ ...prev, relation: e.target.value }))}
                options={RELATION_OPTIONS}
                placeholder="Select relation"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Gender
              </label>
              <BrandSelect
                value={form.gender}
                onChange={e => setForm(prev => ({ ...prev, gender: e.target.value }))}
                options={GENDER_OPTIONS}
                placeholder="Select gender"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Date of Birth
              </label>
              <BrandDatePicker
                value={form.dob}
                onChange={e => setForm(prev => ({ ...prev, dob: e.target.value }))}
                max={todayIso}
                placeholder="Select birth date"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Passport Number
              </label>
              <input
                type="text"
                autoCapitalize="characters"
                spellCheck={false}
                value={form.passport_no}
                onChange={e => setForm(prev => ({ ...prev, passport_no: e.target.value }))}
                placeholder="e.g. Z1234567"
                className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:outline-none focus:border-[#C9732A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Passport Expiry Date
              </label>
              <BrandDatePicker
                value={form.passport_expiry}
                onChange={e => setForm(prev => ({ ...prev, passport_expiry: e.target.value }))}
                placeholder="Select expiry date"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Nationality
              </label>
              <input
                type="text"
                value={form.nationality}
                onChange={e => setForm(prev => ({ ...prev, nationality: e.target.value }))}
                placeholder="e.g. Indian"
                className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-[#C9732A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Meal Preference
              </label>
              <BrandSelect
                value={form.meal_preference}
                onChange={e => setForm(prev => ({ ...prev, meal_preference: e.target.value }))}
                options={MEAL_OPTIONS}
                placeholder="Select preference"
                className="w-full px-3.5 py-2.5 text-sm bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl font-medium"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Phone Number
              </label>
              <input
                type="tel"
                value={form.phone}
                onChange={e => setForm(prev => ({ ...prev, phone: e.target.value }))}
                placeholder="+91 98765 43210"
                className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-[#C9732A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Emergency Contact
              </label>
              <input
                type="text"
                value={form.emergency_contact}
                onChange={e => setForm(prev => ({ ...prev, emergency_contact: e.target.value }))}
                placeholder="Name & Phone"
                className="w-full bg-[#FDFBF7] border border-[#EDE8DF] rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-[#C9732A]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#F4EFE7]">
            <button
              type="button"
              disabled={saving}
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 rounded-xl bg-white border border-[#EDE8DF] text-slate-700 text-xs font-bold hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold shadow-sm transition-colors disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingId !== null ? 'Update Companion' : 'Save Co-Traveler'}
            </button>
          </div>
        </form>
      </PortalDialog>
    </div>
  );
};
