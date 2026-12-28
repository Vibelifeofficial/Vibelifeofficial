import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  BadgeCheck,
  Clapperboard,
  ExternalLink,
  Flame,
  Heart,
  MessageSquarePlus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { apiUrl, isSafeHttpUrl } from '../lib/apiBase';
import { scanForPersonalInfoLeaks } from '../lib/privacyGuard';
import { STARTER_VIBES } from '../data/starterData';
import {
  formatRelativeTime,
  type RegisteredMember,
  type VibeLiveSession,
  type VibePost,
  type VibeTrendingCategory,
  type VibeTrendingStory,
} from '../types/vibe';

interface TrendingStoriesViewProps {
  variant: 'full' | 'sidebar' | 'inline';
  user: User | null;
  authMember: RegisteredMember | null;
  posts: VibePost[];
  liveSessions?: VibeLiveSession[];
  verifiedUserIds?: string[];
  likedMap: Record<string, boolean>;
  leakProtectionEnabled?: boolean;
  initialFocusedStoryId?: string | null;
  onClearFocusedStory?: () => void;
  onToggleLike?: (post: VibePost) => Promise<void>;
  onPublishPost?: (text: string) => Promise<boolean>;
  onOpenFullTrending?: (storyId?: string) => void;
  onJumpToVibes?: (tag?: string) => void;
  onJoinLive?: (sessionId: string) => void;
  onRequireAuth: () => void;
  onNotify: (message: string) => void;
}

const CATEGORIES: VibeTrendingCategory[] = [
  'For You',
  'Trending',
  'News',
  'Entertainment',
  'Sports',
  'Business',
];

const CURATED_TRENDING_BASE: Omit<VibeTrendingStory, 'rank'>[] = [
  {
    id: 'curated_trend_vibelife',
    category: 'Trending',
    regionLabel: 'Trending in South Africa',
    headline: '#VibeLifeMeetup & Coastal Creators',
    summary:
      'Creators across KwaZulu-Natal and Johannesburg are dropping sunset meetup clips, live Q&As, and stage jams.',
    hashtag: '#VibeLifeMeetup',
    postsCount: 4920,
    sourceLabel: 'VibeLife Trends',
    relatedVibeId: 'starter_vibe_1',
    createdAtMs: Date.now() - 1000 * 60 * 14,
  },
  {
    id: 'curated_trend_amapiano',
    category: 'Entertainment',
    regionLabel: 'Entertainment · Trending',
    headline: '#VibeLifeDanceChallenge — Amapiano Gold',
    summary:
      'Dancers and beatmakers are remixing the 112 BPM Amapiano Gold Groove in vertical Vibes clips.',
    hashtag: '#VibeLifeDanceChallenge',
    postsCount: 3680,
    sourceLabel: 'VibeLife Vibes',
    relatedVibeId: 'starter_vibe_1',
    createdAtMs: Date.now() - 1000 * 60 * 28,
  },
  {
    id: 'curated_trend_business',
    category: 'Business',
    regionLabel: 'Business & Hustle · South Africa',
    headline: '#HustleSpotlight — Local Brands Growing Online',
    summary:
      'Small businesses, guest houses, and digital creators are launching verified Marketplace storefronts and free community promos.',
    hashtag: '#HustleSpotlight',
    postsCount: 2410,
    sourceLabel: 'VibeLife Business',
    createdAtMs: Date.now() - 1000 * 60 * 46,
  },
  {
    id: 'curated_trend_sports',
    category: 'Sports',
    regionLabel: 'Sports · Trending',
    headline: '#MzansiMatchday — Weekend Fixtures & Highlights',
    summary:
      'Supporters are debating weekend rugby, PSL derbies, and fan watch-party locations across SA.',
    hashtag: '#MzansiMatchday',
    postsCount: 5340,
    sourceLabel: 'Sports Desk',
    createdAtMs: Date.now() - 1000 * 60 * 65,
  },
  {
    id: 'curated_trend_tech',
    category: 'News',
    regionLabel: 'Technology & Community · Trending',
    headline: '#DataSaverSocial — Low-Data Live Rooms & Reels',
    summary:
      'Members are testing Data Saver mode for smoother evening live audio & video chats on mobile networks.',
    hashtag: '#DataSaverSocial',
    postsCount: 1890,
    sourceLabel: 'VibeLife Pulse',
    createdAtMs: Date.now() - 1000 * 60 * 90,
  },
];

function extractHashtags(text: string): string[] {
  const matches = text.match(/#[a-zA-Z0-9_]{2,40}/g);
  return matches ? Array.from(new Set(matches)) : [];
}

function formatCompactCount(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return n.toLocaleString();
}

export function TrendingStoriesView({
  variant,
  user,
  authMember,
  posts,
  liveSessions = [],
  verifiedUserIds = [],
  likedMap,
  leakProtectionEnabled = true,
  initialFocusedStoryId = null,
  onClearFocusedStory,
  onToggleLike,
  onPublishPost,
  onOpenFullTrending,
  onJumpToVibes,
  onJoinLive,
  onRequireAuth,
  onNotify,
}: TrendingStoriesViewProps) {
  const isSignedIn = Boolean(user || authMember);
  const [serverStories, setServerStories] = useState<VibeTrendingStory[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeCategory, setActiveCategory] = useState<VibeTrendingCategory>('For You');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(initialFocusedStoryId);
  const [expandedInline, setExpandedInline] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);

  const loadTrending = useCallback(async (showFeedback = false) => {
    setIsRefreshing(true);
    try {
      const res = await fetch(apiUrl('/api/trending'));
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as {
          stories?: VibeTrendingStory[];
        } | null;
        if (Array.isArray(data?.stories)) {
          setServerStories(data.stories);
          if (showFeedback) {
            onNotify('Trending stories refreshed.');
          }
        }
      }
    } catch {
      if (showFeedback) {
        onNotify('Showing live community trends offline.');
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadTrending(false);
  }, [loadTrending]);

  useEffect(() => {
    if (initialFocusedStoryId) {
      setSelectedStoryId(initialFocusedStoryId);
    }
  }, [initialFocusedStoryId]);

  // Merge server RSS/Vibes trends + live community post hashtags + curated stories
  const allStories = useMemo<VibeTrendingStory[]>(() => {
    const byKey = new Map<string, VibeTrendingStory>();
    const addStory = (story: VibeTrendingStory) => {
      const normKey = story.hashtag.toLowerCase();
      const headlineKey = story.headline.toLowerCase();
      if (byKey.has(normKey) || byKey.has(headlineKey)) return;
      byKey.set(normKey, story);
    };

    // 1. Live posts hashtags first (so real user posts immediately elevate topics)
    const postTagStats = new Map<string, { count: number; latestPost: VibePost }>();
    for (const p of posts) {
      for (const tag of extractHashtags(p.text)) {
        const key = tag.toLowerCase();
        const prev = postTagStats.get(key);
        const weight = 1 + (p.likesCount || 0) * 5 + (p.commentsCount || 0) * 3;
        if (!prev) {
          postTagStats.set(key, { count: 420 + weight, latestPost: p });
        } else {
          postTagStats.set(key, {
            count: prev.count + weight,
            latestPost: p.createdAtMs > prev.latestPost.createdAtMs ? p : prev.latestPost,
          });
        }
      }
    }
    Array.from(postTagStats.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 4)
      .forEach(([key, info], idx) => {
        const rawTag = extractHashtags(info.latestPost.text).find(
          (t) => t.toLowerCase() === key
        ) || key;
        addStory({
          id: `post_trend_${key.replace(/[^a-z0-9]/g, '')}`,
          rank: idx + 1,
          category: 'Trending',
          regionLabel: 'Community · Live Posts',
          headline: `${rawTag} — Live Conversation`,
          summary: info.latestPost.text.slice(0, 145),
          hashtag: rawTag,
          postsCount: info.count,
          sourceLabel: info.latestPost.authorName,
          createdAtMs: info.latestPost.createdAtMs,
        });
      });

    // 2. Server RSS headlines + Vibes engagement trends
    for (const s of serverStories) {
      addStory(s);
    }

    // 3. Live broadcast highlight if rooms are running
    if (liveSessions.length > 0) {
      const topLive = liveSessions[0];
      addStory({
        id: `live_trend_${topLive.id}`,
        rank: 1,
        category: 'Entertainment',
        regionLabel: 'Live Now · Video Stage',
        headline: topLive.title,
        summary: `${topLive.hostName} is live now with ${topLive.spectatorCount} watching. Tap to join the stage.`,
        hashtag: '#VibeLifeLive',
        postsCount: 950 + topLive.spectatorCount * 40,
        sourceLabel: topLive.hostName,
        createdAtMs: topLive.createdAtMs,
      });
    }

    // 4. Curated SA & community pillars so every category tab is rich
    for (const base of CURATED_TRENDING_BASE) {
      addStory({ ...base, rank: 99 });
    }

    return Array.from(byKey.values())
      .sort((a, b) => b.postsCount - a.postsCount)
      .map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [posts, serverStories, liveSessions]);

  const filteredStories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allStories.filter((story) => {
      if (activeCategory !== 'For You' && story.category !== activeCategory) {
        return false;
      }
      if (q) {
        const hay = `${story.headline} ${story.summary} ${story.hashtag} ${story.regionLabel} ${story.sourceLabel || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allStories, activeCategory, searchQuery]);

  const selectedStory = useMemo(
    () => allStories.find((s) => s.id === selectedStoryId) || null,
    [allStories, selectedStoryId]
  );

  // Matching VibeLife posts & TikTok Vibes for the focused story thread
  const storyMatchingPosts = useMemo(() => {
    if (!selectedStory) return [];
    const tagLower = selectedStory.hashtag.toLowerCase();
    const words = selectedStory.headline
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const direct = posts.filter((p) => {
      const t = p.text.toLowerCase();
      return t.includes(tagLower) || words.some((w) => t.includes(w));
    });
    return direct.length > 0 ? direct.slice(0, 12) : posts.slice(0, 4);
  }, [selectedStory, posts]);

  const storyMatchingVibes = useMemo(() => {
    if (!selectedStory) return [];
    const tagLower = selectedStory.hashtag.toLowerCase();
    const matches = STARTER_VIBES.filter(
      (v) =>
        v.id === selectedStory.relatedVibeId ||
        v.hashtags.some((h) => h.toLowerCase() === tagLower) ||
        v.caption.toLowerCase().includes(tagLower)
    );
    return matches.length > 0 ? matches : STARTER_VIBES.slice(0, 2);
  }, [selectedStory]);

  const handlePublishQuickPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onRequireAuth();
      return;
    }
    if (!onPublishPost) return;
    let draft = composerText.trim();
    if (!draft) {
      onNotify('Write what is happening before posting.');
      return;
    }
    if (selectedStory && !draft.toLowerCase().includes(selectedStory.hashtag.toLowerCase())) {
      draft = `${draft} ${selectedStory.hashtag}`;
    }
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(draft);
      if (scan.hasLeak) {
        onNotify(`Privacy Shield blocked sensitive info (${scan.categoriesLabel}). Remove it before posting.`);
        return;
      }
    }
    setIsPublishing(true);
    try {
      const ok = await onPublishPost(draft);
      if (ok) {
        setComposerText('');
      }
    } finally {
      setIsPublishing(false);
    }
  };

  // ================= SIDEBAR COMPACT WIDGET (X.COM RIGHT RAIL) =================
  if (variant === 'sidebar') {
    const topFive = allStories.slice(0, 5);
    return (
      <section
        aria-label="What's happening on VibeLife"
        className="bg-[#0D1829] border border-[#1E3252] rounded-2xl overflow-hidden"
      >
        <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-2 border-b border-[#1E3252]">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#F5C542]" />
            <h2 className="font-display font-bold text-base text-[#F4F6FB]">
              VibePulse
            </h2>
          </div>
          <span className="text-[11px] font-semibold text-[#9BB0CF]">
            Live Now
          </span>
        </div>

        <div className="divide-y divide-[#1E3252]">
          {topFive.map((story) => (
            <button
              key={story.id}
              type="button"
              onClick={() => onOpenFullTrending?.(story.id)}
              className="w-full text-left px-5 py-3 hover:bg-[#13223A] transition-colors cursor-pointer space-y-1"
            >
              <div className="text-[11px] text-[#9BB0CF] truncate">
                {story.rank} · {story.regionLabel}
              </div>
              <div className="text-sm font-bold text-[#F4F6FB] leading-snug line-clamp-2">
                {story.headline}
              </div>
              <div className="text-[11px] font-mono-tabular text-[#8EA6C8]">
                {formatCompactCount(story.postsCount)} posts
              </div>
            </button>
          ))}
        </div>

        {onOpenFullTrending && (
          <button
            type="button"
            onClick={() => onOpenFullTrending()}
            className="w-full text-left px-5 py-3.5 border-t border-[#1E3252] text-xs font-semibold text-[#F5C542] hover:bg-[#13223A] transition-colors cursor-pointer"
          >
            Show more trending stories
          </button>
        )}
      </section>
    );
  }

  // ================= FULL X.COM-STYLE TRENDING STORIES TIMELINE =================
  return (
    <div className="space-y-5">
      {/* Main Header & Search Bar */}
      <section className="bg-[#0D1829] border border-[#1E3252] rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3252]">
          <div className="flex items-center gap-2.5">
            {selectedStory && (
              <button
                type="button"
                onClick={() => {
                  setSelectedStoryId(null);
                  onClearFocusedStory?.();
                }}
                aria-label="Back to all trending stories"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-[#F4F6FB] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h2 className="font-display font-extrabold text-lg sm:text-xl text-[#F4F6FB] flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-[#F5C542]" />
                <span>{selectedStory ? selectedStory.hashtag : "What's happening"}</span>
              </h2>
              <p className="text-xs text-[#9BB0CF]">
                {selectedStory
                  ? `${selectedStory.regionLabel} · ${formatCompactCount(selectedStory.postsCount)} posts`
                  : 'Real-time conversations, breaking stories & viral hashtags'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadTrending(true)}
            disabled={isRefreshing}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F4F6FB] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#F5C542] ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Updating...' : 'Refresh Trends'}</span>
          </button>
        </div>

        {/* Search + Single-line X Category Tabs */}
        {!selectedStory && (
          <div className="px-4 sm:px-5 pt-3 pb-0 space-y-3 border-b border-[#1E3252]">
            {variant === 'full' && (
              <div className="relative">
                <Search className="w-4 h-4 text-[#8EA6C8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search trending topics, #hashtags, or news..."
                  className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] focus:outline-none text-sm text-[#F4F6FB] placeholder:text-[#7E96B8]"
                />
              </div>
            )}

            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-1 px-1">
              {CATEGORIES.map((category) => {
                const isActive = activeCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setActiveCategory(category)}
                    className={`min-h-[42px] px-3.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'border-[#F5C542] text-[#F5C542]'
                        : 'border-transparent text-[#9BB0CF] hover:text-[#F4F6FB]'
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick X-Style Composer (always visible in full mode or inside a focused thread) */}
        {(variant === 'full' || Boolean(selectedStory)) && (
        <form
          onSubmit={handlePublishQuickPost}
          className="px-4 sm:px-5 py-3.5 bg-[#091220] border-b border-[#1E3252] space-y-2.5"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-[#13223A] border border-[#1E3252] text-[#F5C542] font-bold text-xs flex items-center justify-center shrink-0">
              {user?.displayName?.[0]?.toUpperCase() || authMember?.initials || 'VL'}
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <textarea
                rows={2}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                placeholder={
                  selectedStory
                    ? `Post your take on ${selectedStory.hashtag}...`
                    : "What's happening? Add a #hashtag to join Trending..."
                }
                maxLength={500}
                className="w-full rounded-xl bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] focus:outline-none px-3.5 py-2.5 text-sm text-[#F4F6FB] placeholder:text-[#7E96B8] resize-none"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#8EA6C8]">
                  {selectedStory
                    ? `Auto-tags ${selectedStory.hashtag}`
                    : 'Tip: Include #hashtags to surface in Trends'}
                </span>
                <button
                  type="submit"
                  disabled={isPublishing}
                  className="min-h-[38px] px-4 rounded-xl bg-[#F5C542] hover:bg-[#eab82e] text-[#070E1A] font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isPublishing ? 'Posting...' : 'Post Story'}</span>
                </button>
              </div>
            </div>
          </div>
        </form>
        )}

        {/* Ranked Trending List OR Focused Story Thread */}
        {!selectedStory ? (
          <div className="divide-y divide-[#1E3252]">
            {filteredStories.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#9BB0CF]">
                No trending stories match &ldquo;{searchQuery}&rdquo;. Try another keyword or clear your filter.
              </div>
            ) : (
              (variant === 'inline' && !expandedInline
                ? filteredStories.slice(0, 4)
                : filteredStories
              ).map((story) => (
                <div
                  key={story.id}
                  onClick={() => setSelectedStoryId(story.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedStoryId(story.id);
                    }
                  }}
                  className="px-4 sm:px-5 py-3.5 hover:bg-[#13223A]/75 transition-colors cursor-pointer space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-[#9BB0CF]">
                    <span className="truncate">
                      {story.rank} · {story.regionLabel}
                      {story.sourceLabel ? ` · ${story.sourceLabel}` : ''}
                    </span>
                    <span className="font-mono-tabular text-[#8EA6C8] shrink-0">
                      {formatRelativeTime(story.createdAtMs)}
                    </span>
                  </div>

                  <h3 className="font-display font-bold text-base text-[#F4F6FB] leading-snug">
                    {story.headline}
                  </h3>

                  {variant === 'full' && (
                    <p className="text-xs sm:text-sm text-[#C7D4EA] leading-relaxed line-clamp-2">
                      {story.summary}
                    </p>
                  )}

                  <div className="pt-0.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#F5C542]">
                      {story.hashtag} · <span className="font-mono-tabular text-[#9BB0CF] font-normal">{formatCompactCount(story.postsCount)} posts</span>
                    </span>
                    <span className="text-[#34D399] font-semibold inline-flex items-center gap-1">
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      <span>Open thread</span>
                    </span>
                  </div>
                </div>
              ))
            )}
            {variant === 'inline' && filteredStories.length > 4 && (
              <button
                type="button"
                onClick={() => setExpandedInline((prev) => !prev)}
                className="w-full text-left px-4 sm:px-5 py-3 text-xs font-semibold text-[#F5C542] hover:bg-[#13223A] transition-colors cursor-pointer"
              >
                {expandedInline
                  ? 'Show fewer trending stories'
                  : `Show all ${filteredStories.length} trending stories`}
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#1E3252]">
            {/* Story Overview Banner */}
            <div className="px-4 sm:px-5 py-4 bg-[#101E35] space-y-2.5">
              <div className="text-xs text-[#9BB0CF]">
                #{selectedStory.rank} Trending · {selectedStory.category}
                {selectedStory.sourceLabel ? ` · ${selectedStory.sourceLabel}` : ''}
              </div>
              <h3 className="font-display font-extrabold text-lg sm:text-xl text-[#F4F6FB]">
                {selectedStory.headline}
              </h3>
              <p className="text-sm text-[#C7D4EA] leading-relaxed">
                {selectedStory.summary}
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-3">
                {isSafeHttpUrl(selectedStory.externalUrl) && (
                  <a
                    href={selectedStory.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F4F6FB] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#F5C542]" />
                    <span>Read full news article</span>
                  </a>
                )}
                {onJumpToVibes && (
                  <button
                    type="button"
                    onClick={() => onJumpToVibes(selectedStory.hashtag)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#10B981]/20 border border-[#10B981]/50 hover:bg-[#10B981] hover:text-[#070E1A] text-xs font-semibold text-[#34D399] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>Watch related VibeClips</span>
                  </button>
                )}
              </div>
            </div>

            {/* Related Vibes Reels */}
            {storyMatchingVibes.length > 0 && (
              <div className="px-4 sm:px-5 py-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#9BB0CF] flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-[#F5C542]" />
                    <span>Trending Vibes Clips</span>
                  </div>
                  {onJumpToVibes && (
                    <button
                      type="button"
                      onClick={() => onJumpToVibes()}
                      className="text-xs font-semibold text-[#F5C542] hover:underline cursor-pointer"
                    >
                      Open Vibes Player
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {storyMatchingVibes.map((vibe) => (
                    <button
                      key={vibe.id}
                      type="button"
                      onClick={() => onJumpToVibes?.(vibe.hashtags[0])}
                      className="text-left p-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] transition-colors cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#F4F6FB] truncate">
                          {vibe.authorName} · <span className="text-[#9BB0CF] font-normal">@{vibe.authorHandle || 'creator'}</span>
                        </span>
                        <span className="text-[11px] font-mono-tabular text-[#34D399] shrink-0">
                          {formatCompactCount(vibe.viewsCount)} views
                        </span>
                      </div>
                      <p className="text-xs text-[#C7D4EA] line-clamp-2">{vibe.caption}</p>
                      <div className="text-[11px] text-[#F5C542] truncate">{vibe.soundTitle}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live Broadcast Spotlight if active */}
            {liveSessions.length > 0 && onJoinLive && (
              <div className="px-4 sm:px-5 py-3.5 bg-[#091220] flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#34D399] flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5" />
                    <span>Live Stage Happening Now</span>
                  </div>
                  <div className="text-sm font-semibold text-[#F4F6FB] truncate">
                    {liveSessions[0].title} · {liveSessions[0].hostName}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onJoinLive(liveSessions[0].id)}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Join Live
                </button>
              </div>
            )}

            {/* X-Style Posts in this Story Thread */}
            {storyMatchingPosts.map((post) => {
              const isLiked = Boolean(likedMap[post.id]);
              const isVerified = post.verified || verifiedUserIds.includes(post.authorId);
              const likeDisplay = post.likesCount + (isLiked ? 1 : 0);
              return (
                <article key={post.id} className="px-4 sm:px-5 py-4 space-y-2.5 hover:bg-[#13223A]/45 transition-colors">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-full bg-[#13223A] border border-[#1E3252] text-[#F5C542] font-bold text-xs flex items-center justify-center shrink-0">
                      {post.authorInitials}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-bold text-[#F4F6FB]">{post.authorName}</span>
                        {isVerified && <BadgeCheck className="w-3.5 h-3.5 text-[#F5C542]" />}
                        <span className="text-[#8EA6C8]">· {formatRelativeTime(post.createdAtMs)}</span>
                      </div>
                      <p className="text-sm text-[#E4ECF7] leading-relaxed whitespace-pre-line">
                        {post.text}
                      </p>
                      {post.imageData && (
                        <img
                          src={post.imageData}
                          alt="Post media"
                          className="mt-2 w-full max-h-72 object-cover rounded-xl border border-[#1E3252]"
                        />
                      )}
                      <div className="pt-1 flex items-center gap-5 text-xs text-[#9BB0CF]">
                        <button
                          type="button"
                          onClick={() => void onToggleLike?.(post)}
                          className={`min-h-[34px] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                            isLiked ? 'text-rose-400 font-semibold' : 'hover:text-rose-300'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                          <span className="font-mono-tabular">{likeDisplay}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setComposerText(`Replying to @${post.authorName}: `);
                          }}
                          className="min-h-[34px] inline-flex items-center gap-1.5 hover:text-[#F5C542] cursor-pointer transition-colors"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>Quote / Reply</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
