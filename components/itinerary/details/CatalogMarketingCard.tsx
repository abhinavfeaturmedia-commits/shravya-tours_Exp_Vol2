import React, { useId } from 'react';
import { Image, Sparkles, Tag } from 'lucide-react';
import { useItinerary } from '../ItineraryContext';
import { ImageUpload } from '../../ui/ImageUpload';
import BrandSelect from '../../ui/BrandSelect';
import { Field, GalleryUploader, ListEditor } from './TripDetailsShared';

const THEME_OPTIONS = ['Custom', 'Honeymoon', 'Family', 'Adventure', 'Luxury', 'Spiritual', 'Culture', 'Group', 'Beach', 'Wildlife'];
const TAG_OPTIONS = ['', 'Best Seller', 'Trending', 'Seasonal Special', 'Top Rated', 'Newly Curated', 'Limited Seats'];

export const CatalogMarketingCard: React.FC = () => {
    const { tripDetails, updateTripDetails } = useItinerary();
    const overviewId = useId();
    const descId = useId();
    const themeId = useId();
    const tagId = useId();

    return (
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-stone-200 shadow-xs space-y-5">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3.5">
                <div className="flex items-center gap-2.5">
                    <div className="size-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-200/60">
                        <Image size={17} />
                    </div>
                    <div>
                        <h3 className="text-sm font-black text-stone-900">Visual Presentation, Marketing &amp; Highlights</h3>
                        <p className="text-[11px] text-stone-400">Cover imagery, website overview summary, package theme, and bullet highlights.</p>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Package Theme / Category" htmlFor={themeId} icon={<Sparkles size={12} className="text-amber-500" />}>
                    <BrandSelect
                        id={themeId}
                        value={tripDetails.theme || 'Custom'}
                        onChange={e => updateTripDetails({ theme: e.target.value })}
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-stone-900 focus:ring-2 focus:ring-amber-400 outline-none"
                    >
                        {THEME_OPTIONS.map(t => (
                            <option key={t} value={t}>{t}</option>
                        ))}
                    </BrandSelect>
                </Field>

                <Field label="Promotional Badge / Tag" htmlFor={tagId} icon={<Tag size={12} className="text-rose-500" />}>
                    <BrandSelect
                        id={tagId}
                        value={tripDetails.tag || ''}
                        onChange={e => updateTripDetails({ tag: e.target.value })}
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-stone-900 focus:ring-2 focus:ring-amber-400 outline-none"
                    >
                        {TAG_OPTIONS.map(t => (
                            <option key={t || 'none'} value={t}>{t || 'No Promo Tag'}</option>
                        ))}
                    </BrandSelect>
                </Field>
            </div>

            <Field label="Short Package Overview (Used in Web Proposals & Catalog Cards)" htmlFor={overviewId}>
                <textarea
                    id={overviewId}
                    rows={2}
                    value={tripDetails.overview || ''}
                    onChange={e => updateTripDetails({ overview: e.target.value })}
                    placeholder="e.g. A thoughtfully paced Himalayan escape blending cozy lakefront stays, Gondola panoramas, and private chauffeured comfort."
                    className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5 text-xs font-medium text-stone-800 focus:bg-white focus:ring-2 focus:ring-amber-400 outline-none resize-none"
                />
            </Field>

            {tripDetails.isPublicCatalog && (
                <Field label="Detailed Package Description (Website Detail Page)" htmlFor={descId}>
                    <textarea
                        id={descId}
                        rows={3}
                        value={tripDetails.description || ''}
                        onChange={e => updateTripDetails({ description: e.target.value })}
                        placeholder="Rich narrative shown on the public package landing page..."
                        className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2.5 text-xs font-medium text-stone-800 focus:bg-white focus:ring-2 focus:ring-amber-400 outline-none resize-y"
                    />
                </Field>
            )}

            <ListEditor
                title="Key Trip Highlights (Badges & Hero Bullets)"
                items={tripDetails.highlights || []}
                onChange={highlights => updateTripDetails({ highlights })}
                placeholder="e.g. Private Innova Crysta, Candlelight Shikara Stay, Sunset Desert Safari..."
                color="amber"
            />

            <div className="space-y-4 pt-2 border-t border-stone-100">
                <Field label="Cover Photo (Card Thumbnail Only)" icon={<span className="text-[12px]">🖼</span>}>
                    <ImageUpload
                        label="Cover Image"
                        value={tripDetails.coverImage}
                        onChange={val => updateTripDetails({ coverImage: val })}
                    />
                    <p className="text-[10px] text-stone-400 mt-1">
                        Shown on package listing cards &amp; web proposal hero header.
                    </p>
                </Field>

                <Field label="Photo Gallery Strip (Package Details Photos)" icon={<Image size={13} />}>
                    <GalleryUploader
                        images={tripDetails.gallery || []}
                        onChange={gallery => updateTripDetails({ gallery })}
                    />
                </Field>
            </div>
        </div>
    );
};
