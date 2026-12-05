import React, { useId, useMemo, useState } from 'react';
import { Briefcase, CalendarClock, Globe, Lock, Search, UserCheck, Users, X } from 'lucide-react';
import { useItinerary } from '../ItineraryContext';
import { useData } from '../../../context/DataContext';
import { LeadBriefContext } from '../ItineraryWizard';
import BrandSelect from '../../ui/BrandSelect';
import { toast } from 'sonner';
import { GuestPreferencesDisplay } from '../../admin/GuestPreferencesDisplay';

interface ClientLeadQuoteCardProps {
    leadBrief?: LeadBriefContext | null;
}

export const ClientLeadQuoteCard: React.FC<ClientLeadQuoteCardProps> = ({ leadBrief }) => {
    const { tripDetails, updateTripDetails } = useItinerary();
    const { leads, customers } = useData();
    const [searchClient, setSearchClient] = useState('');
    const [showPicker, setShowPicker] = useState(false);

    const statusId = useId();
    const validityId = useId();
    const clientSearchId = useId();

    const matchedPeople = useMemo(() => {
        const q = searchClient.trim().toLowerCase();
        const leadMatches = (leads || [])
            .filter(l => !q || l.name?.toLowerCase().includes(q) || l.destination?.toLowerCase().includes(q) || l.phone?.includes(q))
            .slice(0, 6)
            .map(l => ({
                kind: 'Lead' as const,
                id: String(l.id),
                name: l.name,
                sub: [l.destination, l.phone].filter(Boolean).join(' · '),
                adults: l.paxAdult ?? 2,
                children: l.paxChild ?? 0,
                startDate: l.startDate,
            }));

        const custMatches = (customers || [])
            .filter(c => !q || c.name?.toLowerCase().includes(q) || c.phone?.includes(q) || c.email?.toLowerCase().includes(q))
            .slice(0, 6)
            .map(c => ({
                kind: 'Customer' as const,
                id: String(c.id),
                name: c.name,
                sub: [c.phone, c.email].filter(Boolean).join(' · '),
                adults: 2,
                children: 0,
                startDate: undefined,
            }));

        return [...leadMatches, ...custMatches];
    }, [leads, customers, searchClient]);

    return (
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3.5">
                <div className="flex items-center gap-2.5">
                    <div className="size-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-200/60">
                        <Briefcase size={17} />
                    </div>
                    <div>
                        <h3 className="text-sm font-black text-stone-900">Client Quote Settings &amp; Catalog Visibility</h3>
                        <p className="text-[11px] text-stone-400">Link this quote to a CRM lead/client, control validity, and set public catalog visibility.</p>
                    </div>
                </div>
            </div>

            {/* Lead Brief Context Banner (from ?leadId=) */}
            {leadBrief && (
                <div className="p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
                            <UserCheck size={12} /> Lead Brief Connected: {leadBrief.name}
                        </span>
                        {leadBrief.budget && (
                            <span className="text-[11px] font-black text-indigo-900 bg-white px-2 py-0.5 rounded-md border border-indigo-200">
                                Budget: {leadBrief.budget}
                            </span>
                        )}
                    </div>
                    <div className="text-xs text-indigo-900/80 flex flex-wrap gap-x-4 gap-y-1">
                        {leadBrief.destination && <span>Destination: <strong>{leadBrief.destination}</strong></span>}
                        {leadBrief.pax && <span>Party: <strong>{leadBrief.pax}</strong></span>}
                        {leadBrief.startDate && <span>Preferred Dates: <strong>{leadBrief.startDate}{leadBrief.endDate ? ` → ${leadBrief.endDate}` : ''}</strong></span>}
                    </div>
                    {leadBrief.preferences && (
                        <div className="bg-white/70 rounded-lg px-2.5 py-1.5 border border-indigo-100">
                            <GuestPreferencesDisplay value={leadBrief.preferences} variant="compact" />
                        </div>
                    )}
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Linked Client / Lead */}
                <div className="relative space-y-1.5">
                    <label htmlFor={clientSearchId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
                        <Users size={12} className="text-indigo-500" /> Client / Lead (Optional)
                    </label>
                    <div className="flex items-center gap-1.5">
                        <div className="relative flex-1">
                            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                            <input
                                id={clientSearchId}
                                type="text"
                                value={tripDetails.clientName ? (showPicker ? searchClient : tripDetails.clientName) : searchClient}
                                onFocus={() => {
                                    setSearchClient(tripDetails.clientName || '');
                                    setShowPicker(true);
                                }}
                                onChange={e => {
                                    setSearchClient(e.target.value);
                                    if (!showPicker) setShowPicker(true);
                                    updateTripDetails({ clientName: e.target.value, clientId: '' });
                                }}
                                placeholder="Search lead / customer or type name..."
                                className="w-full pl-8 pr-8 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-xs font-bold text-stone-900 focus:bg-white focus:ring-2 focus:ring-indigo-400 outline-none"
                            />
                            {tripDetails.clientName && (
                                <button
                                    type="button"
                                    aria-label="Clear linked client"
                                    onClick={() => {
                                        setSearchClient('');
                                        setShowPicker(false);
                                        updateTripDetails({ clientName: '', clientId: '' });
                                    }}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
                                >
                                    <X size={13} />
                                </button>
                            )}
                        </div>
                    </div>

                    {showPicker && matchedPeople.length > 0 && (
                        <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-xl shadow-2xl border border-stone-200 p-1.5 z-40 max-h-56 overflow-y-auto">
                            {matchedPeople.map(p => (
                                <button
                                    key={`${p.kind}-${p.id}`}
                                    type="button"
                                    onClick={() => {
                                        updateTripDetails({
                                            clientName: p.name,
                                            clientId: p.id,
                                            ...(p.kind === 'Lead' ? { adults: p.adults, children: p.children, ...(p.startDate ? { startDate: p.startDate } : {}) } : {}),
                                            isPublicCatalog: false,
                                        });
                                        setSearchClient(p.name);
                                        setShowPicker(false);
                                        toast.success(`Linked to ${p.kind}: ${p.name}`);
                                    }}
                                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-indigo-50 flex items-center justify-between gap-2 transition-colors"
                                >
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-stone-900 truncate">{p.name}</p>
                                        {p.sub && <p className="text-[10px] text-stone-400 truncate">{p.sub}</p>}
                                    </div>
                                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 shrink-0">
                                        {p.kind}
                                    </span>
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={() => setShowPicker(false)}
                                className="w-full py-1 text-[10px] font-bold text-stone-400 hover:text-stone-700 border-t border-stone-100 mt-1"
                            >
                                Close Suggestions
                            </button>
                        </div>
                    )}
                </div>

                {/* Quote Status */}
                <div className="space-y-1.5">
                    <label htmlFor={statusId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 block">
                        Proposal Status
                    </label>
                    <BrandSelect
                        id={statusId}
                        value={tripDetails.itineraryStatus || 'Draft'}
                        onChange={e => updateTripDetails({ itineraryStatus: e.target.value })}
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-stone-900 focus:ring-2 focus:ring-amber-400 outline-none"
                    >
                        <option value="Draft">Draft (Work in Progress)</option>
                        <option value="Sent">Sent to Client</option>
                        <option value="Confirmed">Confirmed / Accepted</option>
                    </BrandSelect>
                </div>

                {/* Quote Validity Days */}
                <div className="space-y-1.5">
                    <label htmlFor={validityId} className="text-[10px] font-black uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
                        <CalendarClock size={12} className="text-amber-500" /> Price Validity
                    </label>
                    <BrandSelect
                        id={validityId}
                        value={String(tripDetails.validityDays ?? 7)}
                        onChange={e => updateTripDetails({ validityDays: parseInt(e.target.value, 10) })}
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-stone-900 focus:ring-2 focus:ring-amber-400 outline-none"
                    >
                        <option value="3">Valid for 3 Days</option>
                        <option value="7">Valid for 7 Days</option>
                        <option value="15">Valid for 15 Days</option>
                        <option value="30">Valid for 30 Days</option>
                        <option value="0">No Expiry Date</option>
                    </BrandSelect>
                </div>
            </div>

            {/* Visibility & Pricing Mode toggles */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            {tripDetails.isPublicCatalog ? <Globe size={13} className="text-emerald-600" /> : <Lock size={13} className="text-stone-500" />}
                            <span className="text-xs font-black text-stone-900">
                                {tripDetails.isPublicCatalog ? 'Public Website Package' : 'Private Client Quote'}
                            </span>
                        </div>
                        <p className="text-[10px] text-stone-500 mt-0.5">
                            {tripDetails.isPublicCatalog
                                ? 'Shown on public website Tours catalog when saved.'
                                : 'Only visible via private client proposal link (/itinerary/:id).'}
                        </p>
                    </div>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(tripDetails.isPublicCatalog)}
                        aria-label="Toggle public catalog visibility"
                        onClick={() => updateTripDetails({ isPublicCatalog: !tripDetails.isPublicCatalog })}
                        className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                            tripDetails.isPublicCatalog ? 'bg-emerald-500' : 'bg-stone-300'
                        }`}
                    >
                        <span
                            className={`absolute top-0.5 left-0.5 size-5 bg-white rounded-full shadow transition-transform ${
                                tripDetails.isPublicCatalog ? 'translate-x-5' : 'translate-x-0'
                            }`}
                        />
                    </button>
                </div>

                <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <span className="text-xs font-black text-stone-900 block">Proposal Price Display</span>
                        <p className="text-[10px] text-stone-500 mt-0.5">
                            {tripDetails.pricingMode === 'per_person'
                                ? 'Showcase divided per-person rate prominently.'
                                : 'Showcase total group price as the primary quote figure.'}
                        </p>
                    </div>
                    <div className="flex bg-white border border-stone-200 rounded-lg p-0.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => updateTripDetails({ pricingMode: 'group' })}
                            className={`px-2.5 py-1 rounded-md text-[10px] font-black transition-all ${
                                (tripDetails.pricingMode || 'group') === 'group'
                                    ? 'bg-stone-900 text-white'
                                    : 'text-stone-500 hover:text-stone-800'
                            }`}
                        >
                            Group
                        </button>
                        <button
                            type="button"
                            onClick={() => updateTripDetails({ pricingMode: 'per_person' })}
                            className={`px-2.5 py-1 rounded-md text-[10px] font-black transition-all ${
                                tripDetails.pricingMode === 'per_person'
                                    ? 'bg-amber-500 text-white'
                                    : 'text-stone-500 hover:text-stone-800'
                            }`}
                        >
                            Per Person
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
