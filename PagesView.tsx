import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { BadgeCheck, Building2, Check, Plus, Search, ShieldAlert, UserPlus, X } from 'lucide-react';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import { scanForPersonalInfoLeaks, type LeakScanResult } from '../lib/privacyGuard';
import { createPage, type PrivacyAlertRecord } from '../lib/vibeStore';
import { VerifiedBadgeIcon } from './MonetizationPanel';
import { VIBE_LIMITS, type RegisteredMember, type VibePage } from '../types/vibe';

interface PagesViewProps {
  user: User | null;
  authMember?: RegisteredMember | null;
  isAdmin?: boolean;
  pages: VibePage[];
  followedMap: Record<string, boolean>;
  verifiedPageIds?: string[];
  leakProtectionEnabled: boolean;
  onReportLeak: (
    surface: PrivacyAlertRecord['surface'],
    categories: string,
    actionTaken: PrivacyAlertRecord['actionTaken'],
    summary: string
  ) => Promise<void>;
  onToggleFollow: (page: VibePage) => Promise<void>;
  onOpenVerification?: (targetType: 'user' | 'page', pageId?: string) => void;
  onRequireAuth: () => void;
  onNotify: (message: string) => void;
}

export function PagesView({
  user,
  authMember = null,
  isAdmin = false,
  pages,
  followedMap,
  verifiedPageIds = [],
  leakProtectionEnabled,
  onReportLeak,
  onToggleFollow,
  onOpenVerification,
  onRequireAuth,
  onNotify,
}: PagesViewProps) {
  const [filterText, setFilterText] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState('Creator & Community');
  const [description, setDescription] = useState('');
  const [pageLeakWarning, setPageLeakWarning] = useState<LeakScanResult | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const filteredPages = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
    );
  }, [pages, filterText]);

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before creating a Creator Page.');
      return;
    }
    if (!name.trim()) return;

    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(`${name}\n${description}`);
      if (scan.hasLeak) {
        setPageLeakWarning(scan);
        await onReportLeak(
          'page',
          scan.categoriesLabel,
          'blocked',
          `Blocked creator page creation containing potential ${scan.categoriesLabel}.`
        );
        return;
      }
    }

    setIsSaving(true);
    try {
      await createPage(user, { name, category, description });
      setName('');
      setCategory('Creator & Community');
      setDescription('');
      setPageLeakWarning(null);
      setIsCreateOpen(false);
      onNotify('Creator page created.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl text-[#f4f6fb]">
            Creator &amp; Business Pages
          </h2>
          <p className="text-xs text-[#93a0ba]">
            {pages.length} community pages · Follow local creators, venues, or verify your Page for free
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenVerification && (
            <button
              type="button"
              onClick={() => onOpenVerification('page')}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0D1829] border border-[#F5C542]/55 hover:border-[#F5C542] text-[#F5C542] font-semibold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <BadgeCheck className="w-4 h-4" />
              <span>Verify Page · Free</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!user) {
                onRequireAuth();
              } else if (!isVerifiedFirebaseUser(user)) {
                onNotify('Please verify your email address before creating a Creator Page.');
              } else {
                setIsCreateOpen(true);
              }
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#f5c542] text-[#070E1A] font-semibold text-sm inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Create Page</span>
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-[#93A6C4] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter pages by name or category..."
          className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl pl-10 pr-4 text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
        />
      </div>

      <div className="space-y-3">
        {filteredPages.map((page) => {
          const isFollowing = Boolean(followedMap[page.id]);
          const isPageVerified = verifiedPageIds.includes(page.id);
          const canManageVerification = Boolean(
            authMember && (page.ownerId === authMember.uid || isAdmin)
          );
          return (
            <div
              key={page.id}
              className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[#13223A] border border-[#1E3252] text-[#F5C542] flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="font-semibold text-[15px] text-[#f4f6fb] truncate">
                      {page.name}
                    </h3>
                    {isPageVerified && (
                      <VerifiedBadgeIcon kind="page" sizeClass="w-4 h-4" />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#93A6C4]">
                    <span>{page.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">
                      {page.followersCount.toLocaleString()} followers
                    </span>
                    {isPageVerified && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#f5c542] font-semibold">Verified Page</span>
                      </>
                    )}
                  </div>
                  {page.description && (
                    <p className="text-sm text-[#c7d4ea] leading-relaxed">
                      {page.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canManageVerification && !isPageVerified && onOpenVerification && (
                  <button
                    type="button"
                    onClick={() => onOpenVerification('page', page.id)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#f5c542]/60 text-[#f5c542] hover:bg-[#f5c542]/10 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <BadgeCheck className="w-4 h-4" />
                    <span>Verify Free</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleFollow(page)}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isFollowing
                      ? 'bg-[#10B981] text-[#070E1A]'
                      : 'border border-[#F5C542] text-[#F5C542] hover:bg-[#F5C542]/10'
                  }`}
                >
                  {isFollowing ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Following</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      <span>Follow</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create Page Modal */}
      {isCreateOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsCreateOpen(false)}
        >
          <form
            onSubmit={handleCreatePage}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-[#f4f6fb]">
                Create Creator or Business Page
              </h3>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                aria-label="Close modal"
                className="min-w-[40px] min-h-[40px] rounded-xl text-[#93a0ba] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#93a0ba] mb-1">
                  Page Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={VIBE_LIMITS.PAGE_NAME_MAX}
                  placeholder="e.g. Coastal Sound Collective"
                  required
                  className="w-full min-h-[44px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#93a0ba] mb-1">
                  Category
                </label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  maxLength={VIBE_LIMITS.PAGE_CATEGORY_MAX}
                  placeholder="Creator, Hospitality, Events..."
                  required
                  className="w-full min-h-[44px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#93a0ba] mb-1">
                  Description (Optional)
                </label>
                <textarea
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    if (pageLeakWarning) setPageLeakWarning(null);
                  }}
                  maxLength={VIBE_LIMITS.PAGE_DESC_MAX}
                  placeholder="Tell people what your page shares..."
                  rows={3}
                  className="w-full bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl p-3 text-sm text-[#f4f6fb] resize-none outline-none"
                />
              </div>

              {pageLeakWarning && (
                <div
                  role="alert"
                  className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3 text-xs text-amber-200 space-y-2"
                >
                  <div className="flex items-center gap-2 font-semibold text-amber-300">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>
                      Potential leak detected ({pageLeakWarning.categoriesLabel})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setName(scanForPersonalInfoLeaks(name).redactedText);
                      setDescription(scanForPersonalInfoLeaks(description).redactedText);
                      await onReportLeak(
                        'page',
                        pageLeakWarning.categoriesLabel,
                        'redacted',
                        `Redacted ${pageLeakWarning.categoriesLabel} from creator page draft.`
                      );
                      setPageLeakWarning(null);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg bg-amber-400 text-[#050811] font-semibold cursor-pointer"
                  >
                    Redact &amp; Protect
                  </button>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#21293e] text-sm font-medium text-[#93a0ba] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#f5c542] text-[#050811] font-semibold text-sm hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                {isSaving ? 'Creating...' : 'Create Page'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
