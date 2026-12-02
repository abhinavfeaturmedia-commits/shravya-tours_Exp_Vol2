import React, { useEffect, useId, useRef, useState } from 'react';
import { MapPin, Users, Plus, X, ArrowRight, Check, Image, Upload, ChevronDown, Search, Loader2 } from 'lucide-react';
import { MasterLocation, MasterLocationType } from '../../../types';
import { api } from '../../../src/lib/api';
import { toast } from 'sonner';
import { NativeDialog } from '../../ui/NativeDialog';
import BrandSelect from '../../ui/BrandSelect';

/** Convert HTML templates from Masters into clean, bulleted plain text. */
export function cleanHtmlToPlainText(html: string): string {
    if (!html) return '';
    let text = html;
    text = text.replace(/<li[^>]*>/gi, '• ');
    text = text.replace(/<\/li>/gi, '\n');
    text = text.replace(/<\/(p|div|tr|h[1-6]|ul|ol)>/gi, '\n');
    text = text.replace(/<br\s*\/?>/gi, '\n');
    text = text.replace(/<[^>]+>/g, '');
    text = text.replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
    return text.split('\n').map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const Field: React.FC<{ label: string; htmlFor?: string; icon?: React.ReactNode; children: React.ReactNode }> = ({
    label,
    htmlFor,
    icon,
    children,
}) => (
    <div className="space-y-1.5">
        <label
            htmlFor={htmlFor}
            className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-stone-500"
        >
            {icon} {label}
        </label>
        {children}
    </div>
);

export const Counter: React.FC<{ label: string; icon: string; value: number; onChange: (v: number) => void; min?: number }> = ({
    label,
    icon,
    value,
    onChange,
    min = 0,
}) => (
    <div className="space-y-1.5">
        <span className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-stone-500">
            <span>{icon}</span> {label}
        </span>
        <div className="flex items-center bg-stone-50 border border-stone-200 rounded-xl px-2 py-1.5">
            <button
                type="button"
                aria-label={`Decrease ${label}`}
                onClick={() => onChange(Math.max(min, value - 1))}
                className="size-8 flex items-center justify-center hover:bg-stone-200 rounded-lg transition-colors text-stone-600 font-bold text-lg"
            >
                -
            </button>
            <span className="flex-1 text-center font-black text-base text-stone-900 tabular-nums">{value}</span>
            <button
                type="button"
                aria-label={`Increase ${label}`}
                onClick={() => onChange(value + 1)}
                className="size-8 flex items-center justify-center hover:bg-stone-200 rounded-lg transition-colors text-stone-600 font-bold text-lg"
            >
                +
            </button>
        </div>
    </div>
);

export const GuestSelector: React.FC<{
    adults: number;
    childrenCount: number;
    onChange: (a: number, c: number) => void;
}> = ({ adults, childrenCount, onChange }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const triggerId = useId();

    useEffect(() => {
        const h = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', h);
        return () => document.removeEventListener('mousedown', h);
    }, []);

    const summary = `${adults} Adult${adults !== 1 ? 's' : ''}${
        childrenCount > 0 ? `, ${childrenCount} Child${childrenCount !== 1 ? 'ren' : ''}` : ''
    }`;

    return (
        <div className="space-y-1.5 relative" ref={ref}>
            <label
                htmlFor={triggerId}
                className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-stone-500"
            >
                <Users size={13} /> Guests
            </label>
            <button
                id={triggerId}
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(v => !v)}
                className="w-full bg-stone-50 border border-stone-200 rounded-xl px-4 py-3 font-bold text-sm text-left text-stone-900 focus:ring-2 focus:ring-amber-400 outline-none transition-all flex justify-between items-center"
            >
                <span>{summary}</span>
                <ArrowRight size={14} className={`rotate-90 text-stone-400 transition-transform ${open ? 'rotate-[-90deg]' : ''}`} />
            </button>
            {open && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-2xl shadow-2xl border border-stone-100 p-4 z-50">
                    {[
                        { label: 'Adults', sub: 'Age 13+', val: adults, min: 1, setter: (v: number) => onChange(v, childrenCount) },
                        { label: 'Children', sub: 'Age 2–12', val: childrenCount, min: 0, setter: (v: number) => onChange(adults, v) },
                    ].map(row => (
                        <div key={row.label} className="flex justify-between items-center py-3 border-b border-stone-50 last:border-none">
                            <div>
                                <p className="text-sm font-bold text-stone-900">{row.label}</p>
                                <p className="text-[10px] text-stone-400">{row.sub}</p>
                            </div>
                            <div className="flex items-center gap-3">
                                <button
                                    type="button"
                                    aria-label={`Decrease ${row.label}`}
                                    onClick={() => row.setter(Math.max(row.min, row.val - 1))}
                                    className="size-8 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center text-stone-600 font-bold transition-colors"
                                >
                                    -
                                </button>
                                <span className="w-5 text-center font-black text-stone-900 tabular-nums">{row.val}</span>
                                <button
                                    type="button"
                                    aria-label={`Increase ${row.label}`}
                                    onClick={() => row.setter(row.val + 1)}
                                    className="size-8 rounded-full bg-amber-100 hover:bg-amber-200 flex items-center justify-center text-amber-700 font-bold transition-colors"
                                >
                                    +
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export const ListEditor: React.FC<{
    title: string;
    items: string[];
    onChange: (i: string[]) => void;
    placeholder?: string;
    color: 'emerald' | 'rose' | 'amber';
}> = ({ title, items, onChange, placeholder, color }) => {
    const [val, setVal] = useState('');
    const inputId = useId();
    const add = () => {
        if (val.trim()) {
            onChange([...items, val.trim()]);
            setVal('');
        }
    };
    const cls =
        color === 'emerald'
            ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
            : color === 'amber'
                ? 'bg-amber-50 text-amber-800 border-amber-100'
                : 'bg-rose-50 text-rose-700 border-rose-100';

    return (
        <div className="space-y-2">
            <label htmlFor={inputId} className="text-[11px] font-black uppercase tracking-widest text-stone-500 block">
                {title}
            </label>
            <div className="flex bg-stone-50 border border-stone-200 rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-amber-400 transition-all">
                <input
                    id={inputId}
                    value={val}
                    onChange={e => setVal(e.target.value)}
                    onKeyDown={e => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            add();
                        }
                    }}
                    placeholder={placeholder}
                    className="flex-1 bg-transparent px-3 py-2 text-xs outline-none"
                />
                <button
                    type="button"
                    aria-label={`Add item to ${title}`}
                    onClick={add}
                    className="px-3 bg-stone-100 hover:bg-stone-200 text-stone-600 transition-colors"
                >
                    <Plus size={14} />
                </button>
            </div>
            {items.length > 0 && (
                <ul className="space-y-1">
                    {items.map((item, i) => (
                        <li key={`${i}-${item.slice(0, 12)}`} className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border ${cls}`}>
                            <span className="flex items-center gap-1.5">
                                <Check size={10} className="shrink-0" /> {item}
                            </span>
                            <button
                                type="button"
                                aria-label={`Remove ${item}`}
                                onClick={() => onChange(items.filter((_, j) => j !== i))}
                                className="opacity-60 hover:opacity-100 transition-opacity"
                            >
                                <X size={12} />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

export const GalleryUploader: React.FC<{
    images: string[];
    onChange: (images: string[]) => void;
}> = ({ images, onChange }) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(false);
    const [uploadCount, setUploadCount] = useState(0);

    const handleFiles = async (files: FileList) => {
        const valid = Array.from(files).filter(f => {
            if (f.size > 8 * 1024 * 1024) {
                toast.error(`${f.name} exceeds 8MB limit`);
                return false;
            }
            return true;
        });
        if (!valid.length) return;

        setUploading(true);
        setUploadCount(valid.length);
        const toastId = toast.loading(`Uploading ${valid.length} photo${valid.length > 1 ? 's' : ''}…`);
        const uploaded: string[] = [];

        for (const file of valid) {
            try {
                const url = await api.uploadFile(file, 'documents');
                uploaded.push(url);
            } catch {
                toast.error(`Failed: ${file.name}`);
            }
        }

        onChange([...images, ...uploaded]);
        setUploading(false);
        setUploadCount(0);
        if (fileInputRef.current) fileInputRef.current.value = '';
        toast.dismiss(toastId);
        if (uploaded.length) toast.success(`${uploaded.length} photo${uploaded.length > 1 ? 's' : ''} added to gallery`);
    };

    return (
        <div className="space-y-3">
            {images.length > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {images.map((img, i) => (
                        <div key={`${i}-${img.slice(-10)}`} className="relative group aspect-square rounded-xl overflow-hidden border border-stone-200 bg-stone-100">
                            <img src={img} alt={`Gallery ${i + 1}`} className="w-full h-full object-cover" />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex items-center justify-center">
                                <button
                                    type="button"
                                    onClick={() => onChange(images.filter((_, j) => j !== i))}
                                    className="size-7 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center transition-colors shadow"
                                    title="Remove photo"
                                    aria-label={`Remove gallery photo ${i + 1}`}
                                >
                                    <X size={13} />
                                </button>
                            </div>
                            <div className="absolute bottom-1 right-1 bg-black/60 text-white text-[9px] font-bold px-1 rounded">
                                {i + 1}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={e => e.target.files && handleFiles(e.target.files)}
            />
            <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 py-3 border-2 border-dashed border-stone-300 hover:border-amber-400 hover:bg-amber-50 rounded-xl text-stone-500 hover:text-amber-600 transition-all text-xs font-bold disabled:opacity-50"
            >
                {uploading ? (
                    <>
                        <Upload size={14} className="animate-bounce" />
                        Uploading {uploadCount} photo{uploadCount > 1 ? 's' : ''}…
                    </>
                ) : (
                    <>
                        <Image size={14} />
                        {images.length > 0 ? `Add More Photos (${images.length} added)` : 'Upload Gallery Photos'}
                    </>
                )}
            </button>
        </div>
    );
};

export const LocationCombobox: React.FC<{
    value: string;
    locations: MasterLocation[];
    placeholder?: string;
    onQuickAdd: (name: string) => Promise<string | null>;
    onChange: (locationId: string) => void;
}> = ({ value, locations, placeholder = 'Select or type destination...', onQuickAdd, onChange }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [search, setSearch] = useState('');
    const [isCreating, setIsCreating] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    const selectedLoc = locations.find(l => l.id === value || l.name?.toLowerCase() === value?.toLowerCase());

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const filtered = locations.filter(
        l =>
            l.name?.toLowerCase().includes(search.toLowerCase()) ||
            l.region?.toLowerCase().includes(search.toLowerCase())
    );

    const handleSelect = (locId: string) => {
        onChange(locId);
        setIsOpen(false);
        setSearch('');
    };

    const handleCreateNew = async (name: string) => {
        if (!name.trim()) return;
        setIsCreating(true);
        try {
            const newId = await onQuickAdd(name.trim());
            if (newId) {
                onChange(newId);
                setIsOpen(false);
                setSearch('');
            }
        } finally {
            setIsCreating(false);
        }
    };

    return (
        <div className="relative w-full" ref={containerRef}>
            <div className={`w-full bg-white border ${isOpen ? 'border-amber-400 ring-2 ring-amber-100' : 'border-stone-200 hover:border-amber-300'} text-stone-900 rounded-lg px-2 py-1.5 font-bold text-sm flex items-center justify-between shadow-sm transition-all`}>
                <button
                    type="button"
                    onClick={() => setIsOpen(v => !v)}
                    aria-expanded={isOpen}
                    className="flex-1 flex items-center gap-2 truncate text-left px-1 py-0.5"
                >
                    <MapPin size={14} className={selectedLoc ? 'text-amber-600 shrink-0' : 'text-stone-400 shrink-0'} />
                    <span className={selectedLoc ? 'text-stone-900 truncate' : 'text-stone-400 font-normal truncate'}>
                        {selectedLoc ? (
                            <>
                                <span>{selectedLoc.name}</span>
                                {selectedLoc.region && <span className="text-stone-400 font-normal text-xs ml-1.5">({selectedLoc.region})</span>}
                            </>
                        ) : (
                            value || placeholder
                        )}
                    </span>
                </button>
                <div className="flex items-center gap-1 shrink-0 ml-1">
                    {value && (
                        <button
                            type="button"
                            aria-label="Clear selected destination"
                            onClick={() => onChange('')}
                            className="size-5 rounded hover:bg-stone-100 flex items-center justify-center text-stone-400 hover:text-stone-600"
                        >
                            <X size={11} />
                        </button>
                    )}
                    <button
                        type="button"
                        aria-label="Toggle destinations dropdown"
                        onClick={() => setIsOpen(v => !v)}
                        className="size-5 rounded hover:bg-stone-100 flex items-center justify-center"
                    >
                        <ChevronDown size={14} className={`text-stone-400 transition-transform ${isOpen ? 'rotate-180 text-amber-500' : ''}`} />
                    </button>
                </div>
            </div>

            {isOpen && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-xl shadow-2xl border border-stone-200 p-2 z-50">
                    <div className="relative mb-2">
                        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
                        <input
                            type="text"
                            autoFocus
                            placeholder="Type to search or add..."
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            onKeyDown={e => {
                                if (e.key === 'Enter' && search.trim()) {
                                    e.preventDefault();
                                    const exactMatch = locations.find(l => l.name.toLowerCase() === search.trim().toLowerCase());
                                    if (exactMatch) {
                                        handleSelect(exactMatch.id);
                                    } else {
                                        handleCreateNew(search.trim());
                                    }
                                } else if (e.key === 'Escape') {
                                    setIsOpen(false);
                                }
                            }}
                            className="w-full bg-stone-50 border border-stone-200 rounded-lg pl-8 pr-3 py-1.5 text-xs font-bold text-stone-800 placeholder:font-normal placeholder:text-stone-400 outline-none focus:border-amber-400 focus:bg-white transition-all"
                        />
                    </div>

                    <div className="max-h-48 overflow-y-auto space-y-0.5 custom-scrollbar">
                        {filtered.map(loc => (
                            <button
                                key={loc.id}
                                type="button"
                                onClick={() => handleSelect(loc.id)}
                                className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-bold flex items-center justify-between cursor-pointer transition-colors ${
                                    loc.id === value ? 'bg-amber-50 text-amber-900 font-black' : 'hover:bg-stone-50 text-stone-700'
                                }`}
                            >
                                <div className="flex items-center gap-2 truncate">
                                    <MapPin size={12} className={loc.id === value ? 'text-amber-600' : 'text-stone-400'} />
                                    <span className="truncate">{loc.name}</span>
                                    {loc.region && <span className="text-[10px] text-stone-400 font-normal">· {loc.region}</span>}
                                </div>
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-500 font-bold uppercase tracking-wider">
                                    {loc.type || 'City'}
                                </span>
                            </button>
                        ))}

                        {search.trim() && !locations.some(l => l.name.toLowerCase() === search.trim().toLowerCase()) && (
                            <button
                                type="button"
                                disabled={isCreating}
                                onClick={() => handleCreateNew(search.trim())}
                                className="w-full mt-1 p-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-black flex items-center justify-center gap-1.5 transition-all shadow-sm disabled:opacity-50"
                            >
                                <Plus size={13} strokeWidth={3} />
                                {isCreating ? 'Adding...' : `Add "${search.trim()}" as New Location`}
                            </button>
                        )}

                        {filtered.length === 0 && !search.trim() && (
                            <div className="p-3 text-center text-xs text-stone-400">
                                <p>No locations available yet.</p>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export const QuickAddLocationModal: React.FC<{
    isOpen: boolean;
    onClose: () => void;
    onAdd: (name: string, type: MasterLocationType, region: string, country?: string) => Promise<string | null>;
    onSuccessSelect?: (locId: string) => void;
}> = ({ isOpen, onClose, onAdd, onSuccessSelect }) => {
    const [name, setName] = useState('');
    const [type, setType] = useState<MasterLocationType>('City');
    const [country, setCountry] = useState('India');
    const [region, setRegion] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const titleId = useId();
    const nameId = useId();
    const typeId = useId();
    const regionId = useId();
    const countryId = useId();

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) {
            toast.error('Please enter a location name');
            return;
        }
        setIsSubmitting(true);
        try {
            const newId = await onAdd(name.trim(), type, region.trim() || 'India', country.trim() || 'India');
            if (newId) {
                onSuccessSelect?.(newId);
                onClose();
                setName('');
                setRegion('');
                setCountry('India');
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <NativeDialog
            isOpen={isOpen}
            onClose={onClose}
            ariaLabelledBy={titleId}
            className="max-w-md w-full rounded-2xl bg-white border border-stone-200 shadow-2xl p-6"
        >
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                    <div className="p-2 bg-amber-100 text-amber-700 rounded-xl">
                        <MapPin size={18} />
                    </div>
                    <div>
                        <h3 id={titleId} className="text-base font-black text-stone-900">
                            Add Destination Location
                        </h3>
                        <p className="text-xs text-stone-500">Create a new location for your itineraries</p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close modal"
                    className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-400 hover:text-stone-600"
                >
                    <X size={18} />
                </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label htmlFor={nameId} className="block text-xs font-bold text-stone-700 mb-1">
                        Location Name *
                    </label>
                    <input
                        id={nameId}
                        type="text"
                        autoFocus
                        placeholder="e.g. Delhi, Kashmir, Amalfi Coast"
                        value={name}
                        onChange={e => setName(e.target.value)}
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-stone-900 focus:ring-2 focus:ring-amber-400 focus:bg-white outline-none"
                        required
                    />
                </div>

                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label htmlFor={typeId} className="block text-xs font-bold text-stone-700 mb-1">
                            Type
                        </label>
                        <BrandSelect
                            id={typeId}
                            value={type}
                            onChange={e => setType(e.target.value as MasterLocationType)}
                            className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3 py-2.5 text-xs font-bold text-stone-900 focus:ring-2 focus:ring-amber-400 outline-none"
                        >
                            <option value="City">City</option>
                            <option value="State">State</option>
                            <option value="Country">Country</option>
                        </BrandSelect>
                    </div>
                    <div>
                        <label htmlFor={regionId} className="block text-xs font-bold text-stone-700 mb-1">
                            Region / State
                        </label>
                        <input
                            id={regionId}
                            type="text"
                            placeholder="e.g. North India, Italy"
                            value={region}
                            onChange={e => setRegion(e.target.value)}
                            className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-stone-900 focus:ring-2 focus:ring-amber-400 focus:bg-white outline-none"
                        />
                    </div>
                </div>

                {type !== 'Country' && (
                    <div>
                        <label htmlFor={countryId} className="block text-xs font-bold text-stone-700 mb-1">
                            Country
                        </label>
                        <input
                            id={countryId}
                            type="text"
                            placeholder="e.g. India, UAE, France"
                            value={country}
                            onChange={e => setCountry(e.target.value)}
                            className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-stone-900 focus:ring-2 focus:ring-amber-400 focus:bg-white outline-none"
                        />
                    </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-xs font-bold text-stone-600 hover:bg-stone-100 rounded-xl transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={isSubmitting || !name.trim()}
                        className="px-5 py-2 text-xs font-black bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white rounded-xl shadow transition-all flex items-center gap-1.5"
                    >
                        {isSubmitting ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} strokeWidth={3} />}
                        {isSubmitting ? 'Adding...' : 'Add Location'}
                    </button>
                </div>
            </form>
        </NativeDialog>
    );
};
