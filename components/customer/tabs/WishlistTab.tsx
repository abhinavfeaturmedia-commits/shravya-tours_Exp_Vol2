import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useData } from '../../../context/DataContext';
import { Package } from '../../../types';
import { formatPrice } from '../../../utils/packageUtils';
import { formatPackageDisplayTitle, resolvePackageLocationLabel } from '../customerPortalTypes';

export interface WishlistRow {
  id?: string | number;
  package_id?: string;
  title?: string;
  location?: string;
  price?: number;
  original_price?: number;
  days?: number;
  image?: string;
  created_at?: string;
}

export interface WishlistTabProps {
  wishlistRows: WishlistRow[];
  packages: Package[];
  onRemoveWishlist: (packageId: string) => Promise<void> | void;
  onOpenQuoteModal: (destination?: string, packageId?: string) => void;
}

export const WishlistTab: React.FC<WishlistTabProps> = ({
  wishlistRows,
  packages,
  onRemoveWishlist,
  onOpenQuoteModal,
}) => {
  const [removingId, setRemovingId] = useState<string | null>(null);

  const { masterLocations } = useData();

  const resolvedItems = wishlistRows.map(row => {
    const pkgId = String(row.package_id || row.id || '');
    const livePkg = packages.find(p => p.id === pkgId);
    const cleanTitle = formatPackageDisplayTitle(livePkg?.title || row.title) || 'Saved Holiday Package';
    const resolvedLocation = resolvePackageLocationLabel(
      livePkg || { location: row.location, title: cleanTitle },
      masterLocations
    );
    return {
      packageId: pkgId,
      title: cleanTitle,
      location: resolvedLocation,
      price: livePkg?.price ?? row.price ?? 0,
      originalPrice: livePkg?.originalPrice ?? row.original_price,
      days: livePkg?.days ?? row.days ?? 5,
      image: livePkg?.image || row.image || '',
    };
  });

  const handleRemove = async (packageId: string) => {
    setRemovingId(packageId);
    try {
      await onRemoveWishlist(packageId);
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-3xl border border-[#EDE8DF] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#FDF3E7] text-[#C9732A] border border-[#F2DFC6] flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-2xl" aria-hidden="true">favorite</span>
          </div>
          <div>
            <h2 className="font-display font-bold text-lg sm:text-xl text-slate-900">
              Saved Escapes &amp; Shortlist
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Your shortlisted holiday itineraries. Request a tailored quote or customize travel dates anytime.
            </p>
          </div>
        </div>
        <Link
          to="/packages"
          className="shrink-0 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-[#FDFBF7] border border-[#EDE8DF] text-slate-800 text-xs sm:text-sm font-bold shadow-xs transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">flight_takeoff</span>
          Discover More
        </Link>
      </div>

      {/* Items Grid or Empty State */}
      {resolvedItems.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {resolvedItems.map(item => (
            <div
              key={item.packageId}
              className="bg-white rounded-3xl border border-[#EDE8DF] overflow-hidden shadow-sm hover:shadow-md transition-shadow flex flex-col"
            >
              <div className="relative h-48 bg-slate-100">
                {item.image ? (
                  <img
                    src={item.image}
                    alt={item.title}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : null}
                <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-slate-900/80 text-white text-[11px] font-bold">
                  {item.days} Days / {Math.max(0, item.days - 1)} Nights
                </span>
                <button
                  type="button"
                  disabled={removingId === item.packageId}
                  onClick={() => handleRemove(item.packageId)}
                  aria-label={`Remove ${item.title} from wishlist`}
                  className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/95 hover:bg-rose-50 text-rose-500 border border-rose-200 flex items-center justify-center shadow-sm transition-colors disabled:opacity-50"
                >
                  <span
                    className="material-symbols-outlined text-[19px]"
                    style={{ fontVariationSettings: "'FILL' 1" }}
                    aria-hidden="true"
                  >
                    favorite
                  </span>
                </button>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#C9732A]">
                    {item.location}
                  </p>
                  <h3 className="font-display font-bold text-base text-slate-900 mt-1 line-clamp-2">
                    {item.title}
                  </h3>
                </div>

                <div className="space-y-3">
                  <div>
                    <span className="text-[11px] text-slate-400 block">Package Price</span>
                    <div className="flex items-baseline gap-2">
                      <span className="text-lg font-black text-slate-900">
                        {formatPrice(item.price)}
                      </span>
                      {item.originalPrice && item.originalPrice > item.price && (
                        <span className="text-xs text-slate-400 line-through">
                          {formatPrice(item.originalPrice)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      to={`/packages/${item.packageId}`}
                      className="text-center py-2.5 px-3 rounded-xl bg-[#FDFBF7] hover:bg-[#F5EFE6] border border-[#EDE8DF] text-slate-800 text-xs font-bold transition-colors"
                    >
                      View Itinerary
                    </Link>
                    <button
                      type="button"
                      onClick={() => onOpenQuoteModal(item.title, item.packageId)}
                      className="py-2.5 px-3 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold transition-colors"
                    >
                      Inquire Quote
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-[#EDE8DF] p-10 text-center shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mb-3">
            <span className="material-symbols-outlined text-3xl" aria-hidden="true">favorite_border</span>
          </div>
          <h3 className="font-display font-bold text-base text-slate-900">
            Your Wishlist is Empty
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
            Explore our premier destinations and click the heart icon on any package to save it here for later.
          </p>
          <Link
            to="/packages"
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C9732A] hover:bg-[#A85E1E] text-white text-xs font-bold shadow-sm transition-colors"
          >
            Browse Destinations
          </Link>
        </div>
      )}
    </div>
  );
};
