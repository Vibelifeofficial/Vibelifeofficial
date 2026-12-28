import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Building2,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { apiUrl } from '../lib/apiBase';
import type {
  RegisteredMember,
  VibePage,
  VibeVerificationConfig,
  VibeVerificationTargetType,
} from '../types/vibe';

export const VerifiedBadgeIcon: React.FC<{
  kind?: VibeVerificationTargetType;
  sizeClass?: string;
  label?: string;
}> = ({ kind = 'user', sizeClass = 'w-4 h-4', label }) => {
  const defaultLabel = kind === 'page' ? 'Verified VibeLife Page' : 'Verified VibeLife User';
  const colorClass = kind === 'page' ? 'text-[#f5c542]' : 'text-[#00d2ff]';
  return (
    <span
      title={label || defaultLabel}
      aria-label={label || defaultLabel}
      className="inline-flex items-center shrink-0"
    >
      <BadgeCheck className={`${sizeClass} ${colorClass}`} />
    </span>
  );
};

interface VerificationBadgeModalProps {
  isOpen: boolean;
  initialTargetType?: VibeVerificationTargetType;
  initialPageId?: string;
  authMember: RegisteredMember | null;
  isAdmin?: boolean;
  pages: VibePage[];
  verifiedUserIds: string[];
  verifiedPageIds: string[];
  getAuthToken: () => Promise<string | null>;
  onClose: () => void;
  onRequireAuth: () => void;
  onConfigUpdated: (config: VibeVerificationConfig) => void;
  onOpenCreatePage?: () => void;
  onNotify: (message: string) => void;
}

export const VerificationBadgeModal: React.FC<VerificationBadgeModalProps> = ({
  isOpen,
  initialTargetType = 'user',
  initialPageId = '',
  authMember,
  isAdmin = false,
  pages,
  verifiedUserIds,
  verifiedPageIds,
  getAuthToken,
  onClose,
  onRequireAuth,
  onConfigUpdated,
  onOpenCreatePage,
  onNotify,
}) => {
  const [targetType, setTargetType] = useState<VibeVerificationTargetType>(initialTargetType);
  const [selectedPageId, setSelectedPageId] = useState(initialPageId);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const eligiblePages = useMemo(() => {
    if (!authMember) return [];
    if (isAdmin) return pages;
    return pages.filter((p) => p.ownerId === authMember.uid);
  }, [authMember, isAdmin, pages]);

  useEffect(() => {
    if (!isOpen) return;
    setTargetType(initialTargetType);
    setErrorMsg(null);
    if (initialPageId) {
      setSelectedPageId(initialPageId);
    } else if (eligiblePages.length > 0) {
      const firstUnverified = eligiblePages.find((p) => !verifiedPageIds.includes(p.id));
      setSelectedPageId((firstUnverified || eligiblePages[0]).id);
    } else {
      setSelectedPageId('');
    }
  }, [isOpen, initialTargetType, initialPageId, eligiblePages, verifiedPageIds]);

  if (!isOpen) return null;

  const isUserAlreadyVerified = Boolean(authMember && verifiedUserIds.includes(authMember.uid));
  const selectedPage = eligiblePages.find((p) => p.id === selectedPageId) || null;
  const isPageAlreadyVerified = Boolean(selectedPage && verifiedPageIds.includes(selectedPage.id));

  const handleClaimFreeBadge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authMember) {
      onClose();
      onRequireAuth();
      return;
    }
    setErrorMsg(null);

    if (targetType === 'user') {
      if (isUserAlreadyVerified) {
        setErrorMsg('Your personal VibeLife account already has an active Verification Badge.');
        return;
      }
    } else {
      if (!selectedPage) {
        setErrorMsg('Select or create a VibeLife Page first to verify it.');
        return;
      }
      if (isPageAlreadyVerified) {
        setErrorMsg(`"${selectedPage.name}" is already verified.`);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const token = await getAuthToken();
      const targetId = targetType === 'user' ? authMember.uid : selectedPage!.id;
      const targetName = targetType === 'user' ? authMember.displayName : selectedPage!.name;
      const res = await fetch(apiUrl('/api/verification/claim'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          targetType,
          targetId,
          targetName,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) {
        onClose();
        onRequireAuth();
        return;
      }
      if (!res.ok) {
        setErrorMsg(data?.error || 'Could not activate your free Verification Badge right now.');
        return;
      }
      if (data?.config) {
        onConfigUpdated(data.config as VibeVerificationConfig);
      }
      onNotify(
        targetType === 'user'
          ? 'Your Free VibeLife Verification Badge is now active!'
          : `"${targetName}" Free Page Verification Badge is now active!`
      );
      onClose();
    } catch {
      setErrorMsg('Network error while activating Verification Badge.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevokeOwnBadge = async () => {
    if (!authMember || !isAdmin) return;
    const targetId = targetType === 'user' ? authMember.uid : selectedPage?.id || '';
    if (!targetId) return;
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl('/api/verification/owner-manage'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          targetType,
          targetId,
          action: 'revoke',
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMsg(data?.error || 'Could not update badge status.');
        return;
      }
      if (data?.config) {
        onConfigUpdated(data.config as VibeVerificationConfig);
      }
      onNotify('Verification badge removed.');
    } catch {
      setErrorMsg('Network error while updating verification badge.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Get VibeLife Free Verified Badge"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#101420] border border-[#00d2ff]/45 rounded-2xl p-5 sm:p-6 my-auto space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#21293e] pb-4">
          <div className="space-y-1">
            <div className="text-xs font-bold text-[#00d2ff] inline-flex items-center gap-1.5">
              <BadgeCheck className="w-4 h-4" />
              <span>Official VibeLife Verification · 100% Free</span>
            </div>
            <h2 className="font-display font-bold text-xl text-[#f4f6fb]">
              Get Verified Badge (User or Page)
            </h2>
            <p className="text-xs text-[#93a0ba]">
              Stand out across Feed posts, People Search, Live Broadcasts, and Pages — completely{' '}
              <strong className="text-emerald-400">free</strong> for every VibeLife member and page.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Verification dialog"
            className="min-w-[38px] min-h-[38px] rounded-xl bg-[#161c2c] border border-[#21293e] text-[#93a0ba] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Target Switcher: User vs Page */}
        <div className="grid grid-cols-2 gap-2 bg-[#161c2c] border border-[#21293e] p-1 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setTargetType('user');
              setErrorMsg(null);
            }}
            className={`min-h-[42px] px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              targetType === 'user'
                ? 'bg-[#00d2ff] text-[#050811]'
                : 'text-[#93a0ba] hover:text-white'
            }`}
          >
            <UserCheck className="w-4 h-4" />
            <span>Verify User · Free</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTargetType('page');
              setErrorMsg(null);
            }}
            className={`min-h-[42px] px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              targetType === 'page'
                ? 'bg-[#f5c542] text-[#050811]'
                : 'text-[#93a0ba] hover:text-white'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Verify Page · Free</span>
          </button>
        </div>

        <form onSubmit={handleClaimFreeBadge} className="space-y-4">
          {targetType === 'user' ? (
            <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#93a0ba]">User Account Preview</span>
                <span className="text-xs font-bold text-emerald-400">Free</span>
              </div>
              {authMember ? (
                <div className="flex items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#00d2ff] to-[#f5c542] text-[#050811] font-display font-bold text-sm flex items-center justify-center shrink-0">
                      {authMember.initials}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-sm text-[#f4f6fb] truncate">
                          {authMember.displayName}
                        </span>
                        <VerifiedBadgeIcon kind="user" />
                      </div>
                      <div className="text-[11px] text-[#93a0ba] truncate">
                        {isUserAlreadyVerified
                          ? 'Already verified on VibeLife'
                          : 'Displays cyan verification badge everywhere you post'}
                      </div>
                    </div>
                  </div>
                  {isUserAlreadyVerified && (
                    <span className="text-[11px] font-bold text-emerald-400 shrink-0">
                      Verified
                    </span>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#c7d0e2]">
                  Sign in with your VibeLife member or Google account to claim your free verification badge.
                </p>
              )}
            </div>
          ) : (
            <div className="bg-[#161c2c] border border-[#21293e] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#93a0ba]">Select Your Page</span>
                <span className="text-xs font-bold text-emerald-400">Free</span>
              </div>
              {!authMember ? (
                <p className="text-xs text-[#c7d0e2]">
                  Sign in first to select one of your Creator or Business Pages for free verification.
                </p>
              ) : eligiblePages.length === 0 ? (
                <div className="space-y-2.5">
                  <p className="text-xs text-[#c7d0e2]">
                    You haven&apos;t created a Creator or Business Page yet. Create a free Page first, then verify it instantly.
                  </p>
                  {onOpenCreatePage && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenCreatePage();
                      }}
                      className="min-h-[36px] px-3.5 rounded-xl bg-[#101420] border border-[#f5c542]/60 text-xs font-semibold text-[#f5c542] cursor-pointer"
                    >
                      Go to Pages Tab to Create Page
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <select
                    value={selectedPageId}
                    onChange={(e) => setSelectedPageId(e.target.value)}
                    className="w-full min-h-[42px] bg-[#101420] border border-[#21293e] focus:border-[#f5c542] rounded-xl px-3 text-xs text-[#f4f6fb] outline-none"
                  >
                    {eligiblePages.map((pg) => (
                      <option key={pg.id} value={pg.id}>
                        {pg.name} ({pg.category}) {verifiedPageIds.includes(pg.id) ? '— Verified' : ''}
                      </option>
                    ))}
                  </select>
                  {selectedPage && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Building2 className="w-4 h-4 text-[#f5c542] shrink-0" />
                        <span className="font-semibold text-xs text-[#f4f6fb] truncate">
                          {selectedPage.name}
                        </span>
                        <VerifiedBadgeIcon kind="page" />
                      </div>
                      {isPageAlreadyVerified && (
                        <span className="text-[11px] font-bold text-emerald-400 shrink-0">
                          Already Verified
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="rounded-xl bg-[#161c2c] border border-emerald-500/30 p-3 text-[11px] text-[#c7d0e2] flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-emerald-300">
                VibeLife is 100% Free — No Fees or Billing
              </div>
              <div className="text-[#93a0ba] mt-0.5">
                Verification badges, ads, live rooms, and training broadcasts are completely free for the community.
              </div>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-red-500/10 border border-red-500/40 px-3 py-2 text-xs text-red-200"
            >
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {isAdmin &&
              ((targetType === 'user' && isUserAlreadyVerified) ||
                (targetType === 'page' && isPageAlreadyVerified)) && (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleRevokeOwnBadge}
                  className="min-h-[42px] px-3.5 rounded-xl border border-red-500/40 text-xs font-semibold text-red-300 hover:bg-red-500/10 mr-auto cursor-pointer"
                >
                  Revoke Badge
                </button>
              )}

            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl border border-[#21293e] text-xs font-semibold text-[#93a0ba] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                isSubmitting ||
                (targetType === 'user' && isUserAlreadyVerified) ||
                (targetType === 'page' && Boolean(authMember) && (!selectedPage || isPageAlreadyVerified))
              }
              className={`min-h-[42px] px-5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-45 cursor-pointer ${
                targetType === 'page'
                  ? 'bg-[#f5c542] text-[#050811]'
                  : 'bg-[#00d2ff] text-[#050811]'
              }`}
            >
              <BadgeCheck className="w-4 h-4" />
              <span>
                {!authMember
                  ? 'Sign In to Verify Free'
                  : isSubmitting
                    ? 'Verifying...'
                    : targetType === 'user'
                      ? isUserAlreadyVerified
                        ? 'Account Verified'
                        : 'Activate Free Badge'
                      : isPageAlreadyVerified
                        ? 'Page Verified'
                        : 'Verify Page Free'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
