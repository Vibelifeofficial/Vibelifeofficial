import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  ImagePlus,
  MapPin,
  Megaphone,
  MessageCircle,
  Plus,
  Search,
  ShieldAlert,
  ShoppingBag,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { apiUrl } from '../lib/apiBase';
import { resizeImageFileToDataUrl, type PrivacyAlertRecord } from '../lib/vibeStore';
import { scanForPersonalInfoLeaks, type LeakScanResult } from '../lib/privacyGuard';
import { STARTER_MARKET_ITEMS } from '../data/starterData';
import { SponsoredAdCard } from './AdCreatorPanel';
import { VerifiedBadgeIcon } from './MonetizationPanel';
import {
  formatRelativeTime,
  VIBE_LIMITS,
  type RegisteredMember,
  type VibeAd,
  type VibeAdPlanId,
  type VibeMarketCategory,
  type VibeMarketItem,
  type VibePublicProfile,
} from '../types/vibe';

interface MarketplaceViewProps {
  user: User | null;
  authMember: RegisteredMember | null;
  isAdmin?: boolean;
  getAuthToken: () => Promise<string | null>;
  ads: VibeAd[];
  verifiedUserIds?: string[];
  leakProtectionEnabled: boolean;
  isDataSaverActive?: boolean;
  onReportLeak: (
    surface: PrivacyAlertRecord['surface'],
    categories: string,
    actionTaken: PrivacyAlertRecord['actionTaken'],
    summary: string
  ) => Promise<void>;
  onMessageSeller: (seller: VibePublicProfile) => void;
  onLaunchAdWithPlan: (planId: VibeAdPlanId) => void;
  onDeleteAd: (ad: VibeAd) => void;
  onTrackAdClick: (ad: VibeAd) => void;
  onNavigatePath?: (path: string) => void;
  onRequireAuth: () => void;
  onNotify: (message: string) => void;
}

const MARKET_CATEGORIES: Array<'All' | VibeMarketCategory> = [
  'All',
  'Electronics',
  'Fashion',
  'Vehicles',
  'Home & Garden',
  'Services',
  'Digital',
];

const CONDITIONS: VibeMarketItem['condition'][] = ['New', 'Like New', 'Good', 'Service'];

export function MarketplaceView({
  user,
  authMember,
  isAdmin = false,
  getAuthToken,
  ads,
  verifiedUserIds = [],
  leakProtectionEnabled,
  isDataSaverActive = false,
  onReportLeak,
  onMessageSeller,
  onLaunchAdWithPlan,
  onDeleteAd,
  onTrackAdClick,
  onNavigatePath,
  onRequireAuth,
  onNotify,
}: MarketplaceViewProps) {
  const actorUid = user?.uid || authMember?.uid || null;
  const [subView, setSubView] = useState<'shop' | 'ads'>('shop');
  const [serverItems, setServerItems] = useState<VibeMarketItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<'All' | VibeMarketCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Create Listing Modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [priceZar, setPriceZar] = useState('');
  const [category, setCategory] = useState<VibeMarketCategory>('Electronics');
  const [condition, setCondition] = useState<VibeMarketItem['condition']>('New');
  const [city, setCity] = useState('Richards Bay, KZN');
  const [description, setDescription] = useState('');
  const [imageData, setImageData] = useState<string | undefined>(undefined);
  const [leakWarning, setLeakWarning] = useState<LeakScanResult | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    fetch(apiUrl('/api/marketplace'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: VibeMarketItem[] } | null) => {
        if (active && Array.isArray(data?.items)) {
          setServerItems(data.items);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const allItems = useMemo(() => {
    const merged = [...serverItems];
    const seen = new Set(merged.map((i) => i.id));
    for (const starter of STARTER_MARKET_ITEMS) {
      if (!seen.has(starter.id)) merged.push(starter);
    }
    return merged.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [serverItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.city.toLowerCase().includes(q) ||
        item.sellerName.toLowerCase().includes(q)
      );
    });
  }, [allItems, selectedCategory, searchQuery]);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const resized = isDataSaverActive
        ? await resizeImageFileToDataUrl(file, 720, 0.65)
        : await resizeImageFileToDataUrl(file, 1080, 0.8);
      setImageData(resized);
    } catch {
      onNotify('Could not read that product photo.');
    }
    e.target.value = '';
  };

  const submitListing = async (bypassLeakCheck: boolean) => {
    if (!actorUid) {
      onRequireAuth();
      return;
    }
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    const cleanCity = city.trim() || 'South Africa';
    const parsedPrice = Number(priceZar || 0);
    const numericPrice = Number.isFinite(parsedPrice) ? Math.max(0, Math.round(parsedPrice)) : 0;

    if (cleanTitle.length < 3 || cleanDesc.length < 5) {
      onNotify('Enter an item title and short description.');
      return;
    }

    if (leakProtectionEnabled && !bypassLeakCheck) {
      const scan = scanForPersonalInfoLeaks(`${cleanTitle} ${cleanDesc}`);
      if (scan.hasLeak) {
        setLeakWarning(scan);
        await onReportLeak(
          'post',
          scan.categoriesLabel,
          'flagged',
          `Detected ${scan.categoriesLabel} in marketplace listing draft`
        );
        return;
      }
    }

    setIsSaving(true);
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl('/api/marketplace'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        body: JSON.stringify({
          title: cleanTitle,
          description: cleanDesc,
          priceZar: numericPrice,
          category,
          condition,
          city: cleanCity,
          ...(imageData ? { imageData } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        item?: VibeMarketItem;
        error?: string;
      } | null;
      if (res.status === 401) {
        onRequireAuth();
        return;
      }
      if (!res.ok || !data?.item) {
        onNotify(data?.error || 'Could not publish marketplace listing.');
        return;
      }
      setServerItems((prev) => [data.item!, ...prev]);
      setTitle('');
      setPriceZar('');
      setDescription('');
      setImageData(undefined);
      setLeakWarning(null);
      setIsCreateOpen(false);
      onNotify(`Listed "${data.item.title}" in VibeLife Market!`);
    } catch {
      onNotify('Network error publishing listing.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleSold = async (item: VibeMarketItem) => {
    if (item.isStarter) return;
    try {
      const token = await getAuthToken();
      const nextStatus = item.status === 'available' ? 'sold' : 'available';
      const res = await fetch(apiUrl(`/api/marketplace/${encodeURIComponent(item.id)}`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        const data = (await res.json()) as { item: VibeMarketItem };
        setServerItems((prev) => prev.map((i) => (i.id === data.item.id ? data.item : i)));
        onNotify(nextStatus === 'sold' ? 'Marked as Sold.' : 'Marked as Available.');
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        onNotify(data?.error || 'Could not update listing status.');
      }
    } catch {
      onNotify('Could not update listing status.');
    }
  };

  const handleDeleteListing = async (item: VibeMarketItem) => {
    if (item.isStarter) return;
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl(`/api/marketplace/${encodeURIComponent(item.id)}`), {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
      });
      if (res.ok) {
        setServerItems((prev) => prev.filter((i) => i.id !== item.id));
        onNotify('Marketplace listing removed.');
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        onNotify(data?.error || 'Could not remove listing.');
      }
    } catch {
      onNotify('Could not remove listing.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-[#F5C542] inline-flex items-center gap-1.5">
            <ShoppingBag className="w-4 h-4" />
            <span>VibeLife Market &amp; Business Promotions</span>
          </div>
          <h2 className="font-display font-bold text-xl text-[#F4F6FB]">
            Buy, Sell &amp; Advertise in Your Community
          </h2>
          <p className="text-xs text-[#93A6C4]">
            Browse items and local services free, message sellers in one tap, or publish free community promos while VibeLife grows.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!actorUid) {
                onRequireAuth();
                return;
              }
              setIsCreateOpen(true);
            }}
            className="min-h-[42px] px-4 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Sell an Item</span>
          </button>

          <button
            type="button"
            onClick={() => onLaunchAdWithPlan('1_week')}
            className="min-h-[42px] px-4 rounded-xl bg-[#13223A] border border-[#F5C542]/50 hover:border-[#F5C542] text-[#F5C542] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Megaphone className="w-4 h-4" />
            <span>Promote Free</span>
          </button>
        </div>
      </section>

      {/* Sub-navigation: Buy & Sell vs Free Community Promos */}
      <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('shop')}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              subView === 'shop'
                ? 'bg-[#F5C542] text-[#070E1A]'
                : 'bg-[#13223A] border border-[#1E3252] text-[#93A6C4] hover:text-white'
            }`}
          >
            Marketplace ({allItems.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('ads')}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              subView === 'ads'
                ? 'bg-[#F5C542] text-[#070E1A]'
                : 'bg-[#13223A] border border-[#1E3252] text-[#93A6C4] hover:text-white'
            }`}
          >
            Community Promos ({ads.length})
          </button>
        </div>

        <span className="text-xs text-[#34D399] font-medium px-2">
          Free Community Access · No Ad Fees
        </span>
      </div>

      {subView === 'shop' ? (
        <div className="space-y-4">
          {/* Search & Category Chips */}
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#93A6C4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search products, gear, local services, or city..."
                className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl pl-10 pr-4 text-sm text-[#F4F6FB] placeholder-[#93A6C4] outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {MARKET_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-[#F5C542] border-[#F5C542] text-[#070E1A]'
                      : 'bg-[#13223A] border-[#1E3252] text-[#C7D4EA] hover:border-[#F5C542]/60'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Items Grid */}
          {isLoading && filteredItems.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-56 rounded-2xl bg-[#0D1829] border border-[#1E3252] animate-pulse" />
              <div className="h-56 rounded-2xl bg-[#0D1829] border border-[#1E3252] animate-pulse" />
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-8 text-center space-y-3">
              <ShoppingBag className="w-8 h-8 text-[#F5C542] mx-auto" />
              <p className="text-sm font-medium text-[#F4F6FB]">
                No Marketplace items match this filter yet.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setSearchQuery('');
                }}
                className="min-h-[38px] px-4 rounded-xl bg-[#13223A] border border-[#1E3252] text-xs font-semibold text-[#F5C542] cursor-pointer"
              >
                Show All Listings
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredItems.map((item) => {
                const isOwner = Boolean(actorUid && item.sellerId === actorUid);
                const canManage = !item.isStarter && (isOwner || isAdmin);
                const isSold = item.status === 'sold';

                return (
                  <article
                    key={item.id}
                    className="bg-[#0D1829] border border-[#1E3252] hover:border-[#F5C542]/50 rounded-2xl overflow-hidden flex flex-col justify-between transition-colors"
                  >
                    <div>
                      {item.imageData ? (
                        <div className="aspect-video w-full bg-[#070E1A] relative overflow-hidden border-b border-[#1E3252]">
                          <img
                            src={item.imageData}
                            alt={item.title}
                            className={`w-full h-full object-cover ${isSold ? 'opacity-45 grayscale' : ''}`}
                          />
                          {isSold && (
                            <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-red-500 text-white text-xs font-bold">
                              SOLD
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="px-4 pt-4 flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#F5C542] inline-flex items-center gap-1.5">
                            <Tag className="w-3.5 h-3.5" />
                            <span>{item.category}</span>
                          </span>
                          <span className="text-xs font-medium text-[#93A6C4]">
                            {isSold ? 'SOLD' : item.condition}
                          </span>
                        </div>
                      )}

                      <div className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-display font-bold text-base text-[#F4F6FB] leading-snug">
                            {item.title}
                          </h3>
                          <span className="font-mono-tabular font-extrabold text-base text-[#F5C542] shrink-0">
                            R{item.priceZar.toLocaleString()}
                          </span>
                        </div>

                        <p className="text-xs text-[#C7D4EA] leading-relaxed line-clamp-3">
                          {item.description}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#93A6C4] pt-1">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#F5C542]" />
                            <span>{item.city}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{item.condition}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatRelativeTime(item.createdAtMs)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="px-4 py-3 bg-[#13223A]/70 border-t border-[#1E3252] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-[#0D1829] border border-[#F5C542]/50 text-[#F5C542] text-[11px] font-bold flex items-center justify-center shrink-0">
                          {item.sellerInitials}
                        </div>
                        <span className="text-xs font-medium text-[#F4F6FB] truncate">
                          {item.sellerName}
                        </span>
                        {verifiedUserIds.includes(item.sellerId) && (
                          <VerifiedBadgeIcon kind="user" sizeClass="w-3.5 h-3.5" />
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isOwner && !isSold && (
                          <button
                            type="button"
                            onClick={() =>
                              onMessageSeller({
                                uid: item.sellerId,
                                displayName: item.sellerName,
                                handle: item.sellerName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20),
                                initials: item.sellerInitials,
                                city: item.city,
                                visibility: 'public',
                                createdAtMs: item.createdAtMs,
                                isStarter: item.isStarter,
                              })
                            }
                            className="min-h-[36px] px-3 rounded-lg bg-[#10B981] text-[#070E1A] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Message</span>
                          </button>
                        )}

                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleSold(item)}
                              className="min-h-[36px] px-2.5 rounded-lg bg-[#0D1829] border border-[#1E3252] hover:border-[#10B981] text-xs font-semibold text-[#C7D4EA] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                              <span>{isSold ? 'Relist' : 'Mark Sold'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteListing(item)}
                              aria-label={`Delete ${item.title}`}
                              className="min-h-[36px] min-w-[36px] rounded-lg bg-[#0D1829] border border-[#1E3252] text-[#93A6C4] hover:text-red-400 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Free Community Promos while VibeLife grows */
        <div className="space-y-5">
          <div className="bg-[#0D1829] border border-[#F5C542]/40 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-bold text-lg text-[#F4F6FB]">
                Free Community Promos
              </h3>
              <p className="text-xs text-[#93A6C4] mt-1">
                Promote your business, live event, or Marketplace drop across VibeLife Feed &amp; Market — free with zero ad payment fees while our community grows.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onLaunchAdWithPlan('1_week')}
              className="min-h-[42px] px-5 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer shrink-0"
            >
              <Megaphone className="w-4 h-4" />
              <span>Create Free Promo</span>
            </button>
          </div>

          {ads.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                Active Sponsored Campaigns ({ads.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {ads.map((ad) => (
                  <SponsoredAdCard
                    key={ad.id}
                    ad={ad}
                    isOwnerVerified={verifiedUserIds.includes(ad.ownerId)}
                    canDelete={Boolean(
                      authMember && (isAdmin || ad.ownerId === authMember.uid)
                    )}
                    onTrackClick={onTrackAdClick}
                    onDelete={onDeleteAd}
                    onNavigateInternal={onNavigatePath}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create Marketplace Listing Modal */}
      {isCreateOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Marketplace Listing"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setIsCreateOpen(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitListing(false);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 space-y-4 my-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-[#F5C542]" />
                <h3 className="font-display font-bold text-lg text-[#F4F6FB]">
                  Sell on VibeLife Market
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                aria-label="Close listing dialog"
                className="min-w-[40px] min-h-[40px] rounded-xl text-[#93A6C4] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={VIBE_LIMITS.MARKET_TITLE_MAX}
                required
                placeholder="What are you selling or offering?"
                className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] outline-none"
              />

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  min={0}
                  value={priceZar}
                  onChange={(e) => setPriceZar(e.target.value)}
                  required
                  placeholder="Price in ZAR (e.g. 450)"
                  className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] font-mono-tabular outline-none"
                />
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  maxLength={80}
                  placeholder="City / Area"
                  className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as VibeMarketCategory)}
                  className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3 text-sm text-[#F4F6FB] outline-none"
                >
                  {MARKET_CATEGORIES.filter((c): c is VibeMarketCategory => c !== 'All').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as VibeMarketItem['condition'])}
                  className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3 text-sm text-[#F4F6FB] outline-none"
                >
                  {CONDITIONS.map((cond) => (
                    <option key={cond} value={cond}>
                      {cond}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={VIBE_LIMITS.MARKET_DESC_MAX}
                rows={3}
                required
                placeholder="Describe condition, features, or delivery/pickup options..."
                className="w-full bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl p-3 text-sm text-[#F4F6FB] resize-none outline-none"
              />

              <div className="flex items-center gap-2">
                <label className="min-h-[40px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F5C542] inline-flex items-center gap-1.5 cursor-pointer">
                  <ImagePlus className="w-4 h-4" />
                  <span>{imageData ? 'Change Photo' : 'Add Product Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImagePick}
                    className="hidden"
                  />
                </label>
                {imageData && (
                  <button
                    type="button"
                    onClick={() => setImageData(undefined)}
                    className="min-h-[40px] px-3 rounded-xl border border-[#1E3252] text-xs text-red-300 cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>

              {leakWarning && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3 space-y-2 text-xs text-amber-200">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                    <ShieldAlert className="w-4 h-4" />
                    <span>Privacy Shield detected: {leakWarning.categoriesLabel}</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setLeakWarning(null)}
                      className="px-3 py-1.5 rounded-lg bg-[#13223A] text-white font-semibold cursor-pointer"
                    >
                      Edit Listing
                    </button>
                    <button
                      type="button"
                      onClick={() => void submitListing(true)}
                      className="px-3 py-1.5 rounded-lg bg-[#F5C542] text-[#070E1A] font-bold cursor-pointer"
                    >
                      Publish Anyway
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="min-h-[44px] px-4 rounded-xl border border-[#1E3252] text-sm font-semibold text-[#93A6C4] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="min-h-[44px] px-5 rounded-xl bg-[#F5C542] text-[#070E1A] text-sm font-bold disabled:opacity-50 cursor-pointer"
              >
                {isSaving ? 'Publishing...' : 'Publish Listing'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
