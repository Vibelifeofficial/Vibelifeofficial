import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BadgeCheck,
  Bookmark,
  Clapperboard,
  Copy,
  Edit3,
  Globe,
  Heart,
  LogIn,
  LogOut,
  MessageSquare,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Signal,
  Smartphone,
  User as UserIcon,
} from 'lucide-react';
import { apiUrl, getPublicAppOrigin } from '../lib/apiBase';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import { updateMyPublicProfile } from '../lib/vibeStore';
import { STARTER_VIBES } from '../data/starterData';
import type { DataSaverMode } from '../hooks/useNetworkProfile';
import { VerifiedBadgeIcon } from './MonetizationPanel';
import { VibelifeWebsite } from './VibelifeWebsite';
import {
  formatRelativeTime,
  VIBE_LIMITS,
  type RegisteredMember,
  type VibeAd,
  type VibePost,
  type VibePublicProfile,
  type VibeSocialLinkState,
  type VibeTab,
  type VibeVideoItem,
} from '../types/vibe';

interface ProfileViewProps {
  user: User | null;
  authMember: RegisteredMember | null;
  isAdmin: boolean;
  adminEmail: string;
  getAuthToken: () => Promise<string | null>;
  myProfile: VibePublicProfile | null;
  posts: VibePost[];
  pagesCount: number;
  liveCount: number;
  videoRoomsCount: number;
  ads: VibeAd[];
  friendsCount: number;
  followingIds: string[];
  followerCounts: Record<string, number>;
  savedVibeIds: string[];
  verifiedUserIds: string[];
  leakProtectionEnabled: boolean;
  alertsCount: number;
  dataSaverMode: DataSaverMode;
  isDataSaverActive: boolean;
  networkLabel: string;
  socialLinkState: VibeSocialLinkState | null;
  specialTodayActive: boolean;
  onChangeDataSaverMode: (mode: DataSaverMode) => void;
  onOpenVerification: (targetType?: 'user' | 'page', pageId?: string) => void;
  onOpenPrivacyShield: () => void;
  onOpenSocialCrosspost: () => void;
  onAdCreated: (ad: VibeAd) => void;
  onDeleteAd: (ad: VibeAd) => void;
  onTrackAdClick: (ad: VibeAd) => void;
  onOpenTodayRoom: () => void;
  onOpenInstall: () => void;
  onNavigateTab: (tab: VibeTab) => void;
  onRequireAuth: () => void;
  onSignOut: () => void;
  onNotify: (message: string) => void;
}

type ProfileSubTab = 'vibes' | 'posts' | 'safety' | 'website';

export function ProfileView({
  user,
  authMember,
  isAdmin,
  adminEmail,
  getAuthToken,
  myProfile,
  posts,
  pagesCount,
  liveCount,
  videoRoomsCount,
  ads,
  friendsCount,
  followingIds,
  followerCounts,
  savedVibeIds,
  verifiedUserIds,
  leakProtectionEnabled,
  alertsCount,
  dataSaverMode,
  isDataSaverActive,
  networkLabel,
  socialLinkState,
  specialTodayActive,
  onChangeDataSaverMode,
  onOpenVerification,
  onOpenPrivacyShield,
  onOpenSocialCrosspost,
  onAdCreated,
  onDeleteAd,
  onTrackAdClick,
  onOpenTodayRoom,
  onOpenInstall,
  onNavigateTab,
  onRequireAuth,
  onSignOut,
  onNotify,
}: ProfileViewProps) {
  const actorUid = user?.uid || authMember?.uid || null;
  const [subTab, setSubTab] = useState<ProfileSubTab>('vibes');
  const [serverVibes, setServerVibes] = useState<VibeVideoItem[]>([]);
  const [isEditing, setIsEditing] = useState(false);
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [handleInput, setHandleInput] = useState('');
  const [cityInput, setCityInput] = useState('');
  const [bioInput, setBioInput] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(apiUrl('/api/vibes'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { vibes?: VibeVideoItem[] } | null) => {
        if (active && Array.isArray(data?.vibes)) setServerVibes(data.vibes);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (myProfile) {
      setDisplayNameInput(myProfile.displayName);
      setHandleInput(myProfile.handle);
      setCityInput(myProfile.city || '');
      setBioInput(myProfile.bio || '');
    } else if (authMember) {
      setDisplayNameInput(authMember.displayName);
      setHandleInput(
        authMember.displayName.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20)
      );
    }
  }, [myProfile, authMember]);

  const allVibes = useMemo(() => {
    const merged = [...serverVibes];
    const seen = new Set(merged.map((v) => v.id));
    for (const st of STARTER_VIBES) {
      if (!seen.has(st.id)) merged.push(st);
    }
    return merged;
  }, [serverVibes]);

  const myUploadedVibes = useMemo(
    () => (actorUid ? allVibes.filter((v) => v.authorId === actorUid) : []),
    [allVibes, actorUid]
  );

  const savedVibes = useMemo(
    () => allVibes.filter((v) => savedVibeIds.includes(v.id)),
    [allVibes, savedVibeIds]
  );

  const myPosts = useMemo(
    () => (actorUid ? posts.filter((p) => p.authorId === actorUid) : []),
    [posts, actorUid]
  );

  const myFollowersCount = actorUid ? followerCounts[actorUid] || 0 : 0;
  const isVerified = Boolean(actorUid && verifiedUserIds.includes(actorUid));

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before saving changes to your public profile.');
      return;
    }
    setIsSavingProfile(true);
    try {
      await updateMyPublicProfile(
        user.uid,
        {
          displayName: displayNameInput,
          handle: handleInput,
          city: cityInput,
          bio: bioInput,
        },
        user
      );
      setIsEditing(false);
      onNotify('Profile updated.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Creator & Member Profile Header Card */}
      <section className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 sm:p-6 space-y-5">
        {authMember ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <div className="w-16 h-16 rounded-2xl bg-[#13223A] border-2 border-[#F5C542] text-[#F5C542] font-display font-extrabold text-xl flex items-center justify-center shrink-0">
                {authMember.initials}
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display font-bold text-xl text-[#F4F6FB] truncate">
                    {myProfile?.displayName || authMember.displayName}
                  </h2>
                  {isVerified && <VerifiedBadgeIcon kind="user" sizeClass="w-5 h-5" />}
                </div>
                <div className="text-xs text-[#93A6C4] flex flex-wrap items-center gap-x-2">
                  <span>@{myProfile?.handle || authMember.displayName.toLowerCase().replace(/[^a-z0-9_]/g, '')}</span>
                  {myProfile?.city && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{myProfile.city}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="text-[#10B981]">Free Account ($0)</span>
                </div>
                {myProfile?.bio && (
                  <p className="text-xs text-[#C7D4EA] leading-relaxed max-w-xl">
                    {myProfile.bio}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {user && (
                <button
                  type="button"
                  onClick={() => setIsEditing((prev) => !prev)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F4F6FB] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#F5C542]" />
                  <span>{isEditing ? 'Cancel Edit' : 'Edit Profile'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenVerification('user')}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#13223A] border border-[#F5C542]/50 hover:border-[#F5C542] text-xs font-semibold text-[#F5C542] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <BadgeCheck className="w-4 h-4" />
                <span>{isVerified ? 'Verified ✓' : 'Verify · Free'}</span>
              </button>

              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-red-400 text-xs font-semibold text-red-300 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-[#13223A] border border-[#1E3252] text-[#F5C542] flex items-center justify-center shrink-0">
                <UserIcon className="w-7 h-7" />
              </div>
              <div>
                <h2 className="font-display font-bold text-lg text-[#F4F6FB]">
                  Your VibeLife Creator Profile
                </h2>
                <p className="text-xs text-[#93A6C4]">
                  Sign in free to upload Vibes, save video collections, verify your badge, and host live rooms.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onRequireAuth}
              className="min-h-[44px] px-5 rounded-xl bg-[#F5C542] text-[#070E1A] text-sm font-bold inline-flex items-center gap-2 cursor-pointer shrink-0"
            >
              <LogIn className="w-4 h-4" />
              <span>Log In / Sign In</span>
            </button>
          </div>
        )}

        {/* Editable Public Profile Form */}
        {user && isEditing && (
          <form
            onSubmit={handleSaveProfile}
            className="pt-4 border-t border-[#1E3252] grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            <input
              type="text"
              value={displayNameInput}
              onChange={(e) => setDisplayNameInput(e.target.value)}
              maxLength={VIBE_LIMITS.PUBLIC_DISPLAY_NAME_MAX}
              required
              placeholder="Display Name"
              className="w-full min-h-[42px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] outline-none"
            />
            <input
              type="text"
              value={handleInput}
              onChange={(e) => setHandleInput(e.target.value)}
              maxLength={VIBE_LIMITS.PUBLIC_HANDLE_MAX}
              placeholder="Handle"
              className="w-full min-h-[42px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] outline-none"
            />
            <input
              type="text"
              value={cityInput}
              onChange={(e) => setCityInput(e.target.value)}
              maxLength={VIBE_LIMITS.PUBLIC_CITY_MAX}
              placeholder="City / Area"
              className="w-full min-h-[42px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] outline-none"
            />
            <input
              type="text"
              value={bioInput}
              onChange={(e) => setBioInput(e.target.value)}
              maxLength={VIBE_LIMITS.PUBLIC_BIO_MAX}
              placeholder="Creator bio & interests"
              className="w-full min-h-[42px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] outline-none"
            />
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={isSavingProfile}
                className="min-h-[42px] px-5 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold cursor-pointer"
              >
                {isSavingProfile ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        )}

        {/* Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="bg-[#13223A] border border-[#1E3252] rounded-xl p-3">
            <div className="font-mono-tabular text-lg font-bold text-[#F5C542]">
              {friendsCount}
            </div>
            <div className="text-[11px] text-[#93A6C4]">Friends</div>
          </div>
          <div className="bg-[#13223A] border border-[#1E3252] rounded-xl p-3">
            <div className="font-mono-tabular text-lg font-bold text-[#F4F6FB]">
              {myFollowersCount} · {followingIds.length}
            </div>
            <div className="text-[11px] text-[#93A6C4]">Followers · Following</div>
          </div>
          <div className="bg-[#13223A] border border-[#1E3252] rounded-xl p-3">
            <div className="font-mono-tabular text-lg font-bold text-[#10B981]">
              {myUploadedVibes.length} · {savedVibes.length}
            </div>
            <div className="text-[11px] text-[#93A6C4]">My Vibes · Saved</div>
          </div>
          <div className="bg-[#13223A] border border-[#1E3252] rounded-xl p-3">
            <div className="font-mono-tabular text-lg font-bold text-[#F4F6FB]">
              {myPosts.length}
            </div>
            <div className="text-[11px] text-[#93A6C4]">Published Posts</div>
          </div>
        </div>
      </section>

      {/* Profile Sub-Navigation */}
      <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-3 flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'vibes', label: `Vibes & Collections (${myUploadedVibes.length + savedVibes.length})` },
            { id: 'posts', label: `My Posts (${myPosts.length})` },
            { id: 'safety', label: 'Safety, Data & Badges' },
            { id: 'website', label: 'Website & Cloudflare' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              subTab === tab.id
                ? 'bg-[#F5C542] text-[#070E1A]'
                : 'bg-[#13223A] border border-[#1E3252] text-[#93A6C4] hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Sub-tab 1: Video Collections (Uploaded & Saved Vibes) */}
      {subTab === 'vibes' && (
        <div className="space-y-5">
          <section className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clapperboard className="w-4 h-4 text-[#F5C542]" />
                <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                  Uploaded Vibes ({myUploadedVibes.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('vibes')}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold cursor-pointer"
              >
                Open Vibes Studio
              </button>
            </div>

            {myUploadedVibes.length === 0 ? (
              <p className="text-xs text-[#93A6C4] py-4">
                No uploaded Vibes yet. Open the Vibes tab to upload short vertical videos straight from your phone!
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {myUploadedVibes.map((v) => (
                  <div
                    key={v.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onNavigateTab('vibes')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onNavigateTab('vibes');
                      }
                    }}
                    className="bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] rounded-xl p-3.5 space-y-2 cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#F5C542]">{v.category}</div>
                    <p className="text-xs text-[#F4F6FB] line-clamp-2">{v.caption}</p>
                    <div className="flex items-center gap-3 text-[11px] font-mono-tabular text-[#93A6C4]">
                      <span className="inline-flex items-center gap-1">
                        <Heart className="w-3 h-3 text-[#F5C542]" /> {v.likesCount}
                      </span>
                      <span>{v.viewsCount} views</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-[#10B981]" />
              <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                Saved Video Collection ({savedVibes.length})
              </h3>
            </div>

            {savedVibes.length === 0 ? (
              <p className="text-xs text-[#93A6C4] py-3">
                Tap the Bookmark button on any Vibe to save it to your collection here.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {savedVibes.map((v) => (
                  <div
                    key={v.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onNavigateTab('vibes')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onNavigateTab('vibes');
                      }
                    }}
                    className="bg-[#13223A] border border-[#1E3252] hover:border-[#10B981] rounded-xl p-3.5 space-y-1.5 cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#F5C542]">{v.authorName}</div>
                    <p className="text-xs text-[#E6EBF5] line-clamp-2">{v.caption}</p>
                    <div className="text-[11px] text-[#93A6C4]">
                      {v.hashtags.slice(0, 3).join(' ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Sub-tab 2: My Posts */}
      {subTab === 'posts' && (
        <section className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display font-bold text-base text-[#F4F6FB]">
              Your Posts ({myPosts.length})
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('home')}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold cursor-pointer"
            >
              Go to Home Feed
            </button>
          </div>
          {myPosts.length === 0 ? (
            <p className="text-xs text-[#93A6C4] py-4">
              You haven&apos;t published any posts yet. Head to Home to share a post or 24h story.
            </p>
          ) : (
            <div className="space-y-3">
              {myPosts.map((p) => (
                <div
                  key={p.id}
                  className="bg-[#13223A] border border-[#1E3252] rounded-xl p-4 space-y-2"
                >
                  <div className="text-[11px] text-[#93A6C4]">
                    {formatRelativeTime(p.createdAtMs)}
                  </div>
                  {p.text && <p className="text-sm text-[#F4F6FB]">{p.text}</p>}
                  <div className="flex items-center gap-4 text-xs text-[#93A6C4] font-mono-tabular">
                    <span className="inline-flex items-center gap-1">
                      <Heart className="w-3.5 h-3.5 text-[#F5C542]" /> {p.likesCount}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="w-3.5 h-3.5 text-[#10B981]" /> {p.commentsCount}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Sub-tab 3: Safety, Cellular Data Saver, Crosspost & App Install */}
      {subTab === 'safety' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#F4F6FB]">
              {alertsCount > 0 ? (
                <ShieldAlert className="w-4 h-4 text-amber-400" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#10B981]" />
              )}
              <span>Privacy &amp; Leak Shield</span>
            </div>
            <p className="text-xs text-[#93A6C4] leading-relaxed">
              {leakProtectionEnabled
                ? `Active leak scanning protects your private info before posts or messages go public (${alertsCount} reports).`
                : 'Outgoing leak protection is currently paused.'}
            </p>
            <button
              type="button"
              onClick={onOpenPrivacyShield}
              className="min-h-[40px] px-4 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F5C542] cursor-pointer"
            >
              Open Privacy &amp; Audit Center
            </button>
          </div>

          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#F4F6FB]">
                <Signal className="w-4 h-4 text-[#10B981]" />
                <span>Cellular Data Saver</span>
              </div>
              <span className="text-xs font-mono-tabular text-[#F5C542] uppercase">
                {dataSaverMode} · {networkLabel}
              </span>
            </div>
            <p className="text-xs text-[#93A6C4] leading-relaxed">
              Automatically lowers image &amp; video bandwidth on mobile data while staying 100% free.
            </p>
            <div className="flex gap-2">
              {(['auto', 'on', 'off'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onChangeDataSaverMode(m)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold uppercase cursor-pointer ${
                    dataSaverMode === m
                      ? 'bg-[#F5C542] text-[#070E1A]'
                      : 'bg-[#13223A] border border-[#1E3252] text-[#93A6C4]'
                  }`}
                >
                  {m}
                </button>
              ))}
              {isDataSaverActive && (
                <span className="text-xs text-[#10B981] self-center ml-1">Active</span>
              )}
            </div>
          </div>

          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#F4F6FB]">
              <Share2 className="w-4 h-4 text-[#F5C542]" />
              <span>Facebook &amp; Instagram Crosspost</span>
            </div>
            <p className="text-xs text-[#93A6C4] leading-relaxed">
              {socialLinkState?.fbConnected && socialLinkState.selectedPageName
                ? `Connected to ${socialLinkState.selectedPageName}.`
                : 'Link your Facebook Page and Instagram account for one-tap crossposting.'}
            </p>
            <button
              type="button"
              onClick={onOpenSocialCrosspost}
              className="min-h-[40px] px-4 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F4F6FB] cursor-pointer"
            >
              Configure Social Crosspost
            </button>
          </div>

          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#F4F6FB]">
              <Smartphone className="w-4 h-4 text-[#10B981]" />
              <span>Install App &amp; Share Login Link</span>
            </div>
            <p className="text-xs text-[#93A6C4] leading-relaxed">
              Install VibeLife directly to Android, Huawei, iOS, or Desktop, or copy your member login link.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onOpenInstall}
                className="min-h-[40px] px-4 rounded-xl bg-[#10B981] text-[#070E1A] text-xs font-bold cursor-pointer"
              >
                Install App
              </button>
              <button
                type="button"
                onClick={async () => {
                  const loginLink = `${getPublicAppOrigin()}/login`;
                  try {
                    await navigator.clipboard.writeText(loginLink);
                    onNotify(`Copied login link: ${loginLink}`);
                  } catch {
                    onNotify(`Login link: ${loginLink}`);
                  }
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] text-xs font-semibold text-[#F5C542] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Login Link</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-tab 4: Full Website & Cloudflare Worker/Pages Deployment Hub */}
      {subTab === 'website' && (
        <div className="space-y-3">
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 flex items-center gap-2 text-xs text-[#C7D4EA]">
            <Globe className="w-4 h-4 text-[#F5C542] shrink-0" />
            <span>
              Full Cloudflare Worker (<code className="text-[#F5C542]">vibelife-life.sibusisozungou.workers.dev</code>), Pages ZIP kit, and Host Domain tools:
            </span>
          </div>
          <VibelifeWebsite
            postsCount={posts.length}
            liveCount={liveCount}
            pagesCount={pagesCount}
            videoRoomsCount={videoRoomsCount}
            authMember={authMember}
            firebaseUser={user}
            adminEmail={adminEmail}
            getAuthToken={getAuthToken}
            ads={ads}
            verifiedUserIds={verifiedUserIds}
            onOpenVerification={onOpenVerification}
            onAdCreated={onAdCreated}
            onDeleteAd={onDeleteAd}
            onTrackAdClick={onTrackAdClick}
            specialTodayActive={specialTodayActive}
            onOpenTodayRoom={onOpenTodayRoom}
            onRequireAuth={onRequireAuth}
            onNavigate={onNavigateTab}
            onOpenInstall={onOpenInstall}
            onNotify={onNotify}
          />
        </div>
      )}
    </div>
  );
}
