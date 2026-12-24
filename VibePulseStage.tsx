import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  Heart,
  Maximize2,
  MessageCircle,
  Music,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  Send,
  Share2,
  Sparkles,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiUrl, getPublicAppOrigin, isSafeHttpUrl } from '../lib/apiBase';
import { scanForPersonalInfoLeaks } from '../lib/privacyGuard';
import { vibeAudioEngine } from '../lib/vibeAudioEngine';
import { STARTER_VIBES, VIBE_SOUNDS } from '../data/starterData';
import {
  formatRelativeTime,
  type RegisteredMember,
  type VibeLiveSession,
  type VibePost,
  type VibeSoundTrack,
  type VibeTrendingCategory,
  type VibeTrendingStory,
  type VibeVideoItem,
} from '../types/vibe';
import { ReactionBar } from './ReactionBar';

interface VibePulseStageProps {
  user: User | null;
  authMember: RegisteredMember | null;
  posts: VibePost[];
  liveSessions?: VibeLiveSession[];
  followingIds: string[];
  verifiedUserIds?: string[];
  savedVibeIds: string[];
  likedMap: Record<string, boolean>;
  leakProtectionEnabled?: boolean;
  focusedTrendId?: string | null;
  focusedHashtag?: string | null;
  onClearFocus?: () => void;
  onToggleSavedVibe: (vibeId: string) => void;
  onToggleFollow: (targetId: string, targetName?: string) => Promise<void>;
  onToggleLike: (post: VibePost) => Promise<void>;
  onPublishPost: (text: string) => Promise<boolean>;
  onOpenFullscreenVibes: (tag?: string) => void;
  onJoinLive?: (sessionId: string) => void;
  onRequireAuth: () => void;
  onNotify: (message: string) => void;
}

const PULSE_CATEGORIES: VibeTrendingCategory[] = [
  'For You',
  'Trending',
  'News',
  'Entertainment',
  'Sports',
  'Business',
];

const CURATED_PULSE_TOPICS: Omit<VibeTrendingStory, 'rank'>[] = [
  {
    id: 'pulse_topic_vibelife',
    category: 'Trending',
    regionLabel: 'Community · South Africa',
    headline: '#VibeLifeMeetup & Coastal Creators',
    summary:
      'Creators across KwaZulu-Natal and Johannesburg are dropping sunset meetup clips, live Q&As, and stage jams.',
    hashtag: '#VibeLifeMeetup',
    postsCount: 4920,
    sourceLabel: 'VibeLife Pulse',
    relatedVibeId: 'starter_vibe_1',
    createdAtMs: Date.now() - 1000 * 60 * 14,
  },
  {
    id: 'pulse_topic_amapiano',
    category: 'Entertainment',
    regionLabel: 'Music & Motion · Live',
    headline: '#VibeLifeDanceChallenge — Amapiano Gold',
    summary:
      'Dancers and beatmakers are remixing the 112 BPM Amapiano Gold Groove across the vertical motion stage.',
    hashtag: '#VibeLifeDanceChallenge',
    postsCount: 3680,
    sourceLabel: 'Sound Lab',
    relatedVibeId: 'starter_vibe_1',
    createdAtMs: Date.now() - 1000 * 60 * 28,
  },
  {
    id: 'pulse_topic_business',
    category: 'Business',
    regionLabel: 'Creators & Hustle · South Africa',
    headline: '#HustleSpotlight — Local Brands Growing Online',
    summary:
      'Small businesses, guest houses, and independent creators are launching storefronts and weekly community campaigns.',
    hashtag: '#HustleSpotlight',
    postsCount: 2410,
    sourceLabel: 'Market Desk',
    createdAtMs: Date.now() - 1000 * 60 * 46,
  },
  {
    id: 'pulse_topic_sports',
    category: 'Sports',
    regionLabel: 'Sports · Live Matchday',
    headline: '#MzansiMatchday — Weekend Fixtures & Highlights',
    summary:
      'Supporters are sharing pre-match picks, stadium moments, and live watch-room locations.',
    hashtag: '#MzansiMatchday',
    postsCount: 5340,
    sourceLabel: 'Matchday Pulse',
    createdAtMs: Date.now() - 1000 * 60 * 65,
  },
  {
    id: 'pulse_topic_tech',
    category: 'News',
    regionLabel: 'Culture & Tech · Community',
    headline: '#DataSaverSocial — Low-Data Live Rooms & Clips',
    summary:
      'Members are testing Data Saver mode for smoother evening live audio & video conversations on mobile.',
    hashtag: '#DataSaverSocial',
    postsCount: 1890,
    sourceLabel: 'VibeLife Desk',
    createdAtMs: Date.now() - 1000 * 60 * 90,
  },
];

function extractHashtags(text: string): string[] {
  const matches = text.match(/#[a-zA-Z0-9_]{2,40}/g);
  return matches ? Array.from(new Set(matches)) : [];
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

export function VibePulseStage({
  user,
  authMember,
  posts,
  liveSessions = [],
  followingIds,
  verifiedUserIds = [],
  savedVibeIds,
  likedMap,
  leakProtectionEnabled = true,
  focusedTrendId = null,
  focusedHashtag = null,
  onClearFocus,
  onToggleSavedVibe,
  onToggleFollow,
  onToggleLike,
  onPublishPost,
  onOpenFullscreenVibes,
  onJoinLive,
  onRequireAuth,
  onNotify,
}: VibePulseStageProps) {
  const actorUid = user?.uid || authMember?.uid || null;
  const isSignedIn = Boolean(actorUid);

  // Live Clips State
  const [serverVibes, setServerVibes] = useState<VibeVideoItem[]>([]);
  const [sounds] = useState<VibeSoundTrack[]>(VIBE_SOUNDS);
  const [activeClipIndex, setActiveClipIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [likedClipIds, setLikedClipIds] = useState<Record<string, boolean>>({});

  // Live Pulse Topics & Threads State
  const [serverTopics, setServerTopics] = useState<VibeTrendingStory[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeCategory, setActiveCategory] = useState<VibeTrendingCategory>('For You');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(focusedTrendId);
  const [showAllTopics, setShowAllTopics] = useState(false);
  const [takeText, setTakeText] = useState('');
  const [isPublishingTake, setIsPublishingTake] = useState(false);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const loadPulseData = useCallback(
    async (notifyUser = false) => {
      setIsRefreshing(true);
      try {
        const [vibesRes, trendsRes] = await Promise.all([
          fetch(apiUrl('/api/vibes')),
          fetch(apiUrl('/api/trending')),
        ]);
        if (vibesRes.ok) {
          const vData = (await vibesRes.json().catch(() => null)) as {
            vibes?: VibeVideoItem[];
          } | null;
          if (Array.isArray(vData?.vibes)) {
            setServerVibes(vData.vibes);
          }
        }
        if (trendsRes.ok) {
          const tData = (await trendsRes.json().catch(() => null)) as {
            stories?: VibeTrendingStory[];
          } | null;
          if (Array.isArray(tData?.stories)) {
            setServerTopics(tData.stories);
          }
        }
        if (notifyUser) {
          onNotify('VibePulse refreshed.');
        }
      } catch {
        if (notifyUser) {
          onNotify('Showing live community clips & topics offline.');
        }
      } finally {
        setIsRefreshing(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    void loadPulseData(false);
    return () => {
      vibeAudioEngine.stop();
    };
  }, [loadPulseData]);

  // Unified Clips list
  const allClips = useMemo(() => {
    const merged = [...serverVibes];
    const seen = new Set(merged.map((v) => v.id));
    for (const st of STARTER_VIBES) {
      if (!seen.has(st.id)) merged.push(st);
    }
    return merged;
  }, [serverVibes]);

  // Unified Pulse Topics (Post Hashtags + Live News/Server Topics + Live Broadcasts + Curated)
  const allTopics = useMemo<VibeTrendingStory[]>(() => {
    const byKey = new Map<string, VibeTrendingStory>();
    const addTopic = (topic: VibeTrendingStory) => {
      const tagKey = topic.hashtag.toLowerCase();
      const headKey = topic.headline.toLowerCase();
      if (byKey.has(tagKey) || byKey.has(headKey)) return;
      byKey.set(tagKey, topic);
    };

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
        const rawTag =
          extractHashtags(info.latestPost.text).find((t) => t.toLowerCase() === key) || key;
        addTopic({
          id: `post_pulse_${key.replace(/[^a-z0-9]/g, '')}`,
          rank: idx + 1,
          category: 'Trending',
          regionLabel: 'Community · Live Voices',
          headline: `${rawTag} — Live Conversation`,
          summary: info.latestPost.text.slice(0, 145),
          hashtag: rawTag,
          postsCount: info.count,
          sourceLabel: info.latestPost.authorName,
          createdAtMs: info.latestPost.createdAtMs,
        });
      });

    for (const st of serverTopics) {
      addTopic(st);
    }

    if (liveSessions.length > 0) {
      const topLive = liveSessions[0];
      addTopic({
        id: `live_pulse_${topLive.id}`,
        rank: 1,
        category: 'Entertainment',
        regionLabel: 'Live Now · Stage Room',
        headline: topLive.title,
        summary: `${topLive.hostName} is hosting a live room with ${topLive.spectatorCount} watching.`,
        hashtag: '#VibeLifeLive',
        postsCount: 950 + topLive.spectatorCount * 40,
        sourceLabel: topLive.hostName,
        createdAtMs: topLive.createdAtMs,
      });
    }

    for (const base of CURATED_PULSE_TOPICS) {
      addTopic({ ...base, rank: 99 });
    }

    return Array.from(byKey.values())
      .sort((a, b) => b.postsCount - a.postsCount)
      .map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [posts, serverTopics, liveSessions]);

  // Respond to external focus requests (e.g., clicking a #hashtag in a post or clicking a story in the right sidebar)
  useEffect(() => {
    if (focusedTrendId) {
      setSelectedTopicId(focusedTrendId);
    }
  }, [focusedTrendId]);

  useEffect(() => {
    if (!focusedHashtag) return;
    const lower = focusedHashtag.toLowerCase();
    const matchedTopic = allTopics.find(
      (t) => t.hashtag.toLowerCase() === lower || t.headline.toLowerCase().includes(lower)
    );
    if (matchedTopic) {
      setSelectedTopicId(matchedTopic.id);
    } else {
      setSearchQuery(focusedHashtag);
      setSelectedTopicId(null);
    }
    const matchedClipIdx = allClips.findIndex((c) =>
      c.hashtags.some((h) => h.toLowerCase() === lower)
    );
    if (matchedClipIdx >= 0) {
      setActiveClipIndex(matchedClipIdx);
    }
  }, [focusedHashtag, allTopics, allClips]);

  // Synchronize Vertical Stage clip when a user taps a Pulse Topic or filters category
  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTopics.filter((topic) => {
      if (activeCategory !== 'For You' && topic.category !== activeCategory) return false;
      if (q) {
        const hay = `${topic.headline} ${topic.summary} ${topic.hashtag} ${topic.regionLabel} ${topic.sourceLabel || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allTopics, activeCategory, searchQuery]);

  const selectedTopic = useMemo(
    () => allTopics.find((t) => t.id === selectedTopicId) || null,
    [allTopics, selectedTopicId]
  );

  // Sync left clip whenever a Pulse Topic is opened
  const handleSelectTopic = (topic: VibeTrendingStory) => {
    setSelectedTopicId(topic.id);
    const tagLower = topic.hashtag.toLowerCase();
    const matchingClipIdx = allClips.findIndex(
      (c) =>
        c.id === topic.relatedVibeId ||
        c.hashtags.some((h) => h.toLowerCase() === tagLower) ||
        c.category.toLowerCase() === topic.category.toLowerCase()
    );
    if (matchingClipIdx >= 0) {
      setActiveClipIndex(matchingClipIdx);
    }
  };

  const activeClip = allClips[activeClipIndex] || allClips[0] || null;
  const activeSound = useMemo(
    () => sounds.find((s) => s.id === activeClip?.soundId) || sounds[0],
    [sounds, activeClip?.soundId]
  );

  // Audio/Video Playback Sync
  useEffect(() => {
    if (!activeClip) {
      vibeAudioEngine.stop();
      return;
    }
    if (activeClip.videoUrl) {
      vibeAudioEngine.stop();
      const el = videoElRef.current;
      if (el) {
        el.muted = isMuted;
        if (isPlaying) void el.play().catch(() => {});
        else el.pause();
      }
    } else if (isPlaying && !isMuted && activeSound) {
      vibeAudioEngine.setMuted(false, activeSound);
    } else {
      vibeAudioEngine.stop();
    }
  }, [activeClip, activeSound, isPlaying, isMuted]);

  const topicMatchingPosts = useMemo(() => {
    if (!selectedTopic) return [];
    const tagLower = selectedTopic.hashtag.toLowerCase();
    const words = selectedTopic.headline
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const direct = posts.filter((p) => {
      const txt = p.text.toLowerCase();
      return txt.includes(tagLower) || words.some((w) => txt.includes(w));
    });
    return direct.length > 0 ? direct.slice(0, 8) : posts.slice(0, 3);
  }, [selectedTopic, posts]);

  const goPrevClip = () =>
    setActiveClipIndex((idx) => (idx <= 0 ? allClips.length - 1 : idx - 1));
  const goNextClip = () => setActiveClipIndex((idx) => (idx + 1) % allClips.length);

  const handleLikeActiveClip = () => {
    if (!actorUid || !activeClip) {
      onRequireAuth();
      return;
    }
    const currentlyLiked =
      Boolean(likedClipIds[activeClip.id]) || activeClip.likedByIds.includes(actorUid);
    setLikedClipIds((prev) => ({ ...prev, [activeClip.id]: !currentlyLiked }));
  };

  const handleShareActiveClip = async () => {
    if (!activeClip) return;
    const url = `${getPublicAppOrigin()}/vibes`;
    const text = `${activeClip.caption} — Join us on VibeLife: ${url}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: `${activeClip.authorName} · VibeLife`, text, url });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      onNotify('VibeClip link copied to clipboard!');
    } catch {
      onNotify('Open Fullscreen Stage to share.');
    }
  };

  const handleSubmitTake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onRequireAuth();
      return;
    }
    let draft = takeText.trim();
    if (!draft) {
      onNotify('Write your take before posting.');
      return;
    }
    if (selectedTopic && !draft.toLowerCase().includes(selectedTopic.hashtag.toLowerCase())) {
      draft = `${draft} ${selectedTopic.hashtag}`;
    }
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(draft);
      if (scan.hasLeak) {
        onNotify(
          `Privacy Shield blocked sensitive info (${scan.categoriesLabel}). Remove it before posting.`
        );
        return;
      }
    }
    setIsPublishingTake(true);
    try {
      const ok = await onPublishPost(draft);
      if (ok) {
        setTakeText('');
      }
    } finally {
      setIsPublishingTake(false);
    }
  };

  const isClipLiked = activeClip
    ? Boolean(likedClipIds[activeClip.id]) ||
      (actorUid ? activeClip.likedByIds.includes(actorUid) : false)
    : false;
  const isClipSaved = activeClip ? savedVibeIds.includes(activeClip.id) : false;
  const isClipAuthorFollowing = activeClip ? followingIds.includes(activeClip.authorId) : false;
  const isClipAuthorVerified = activeClip
    ? activeClip.verified || verifiedUserIds.includes(activeClip.authorId)
    : false;

  const visibleTopics = showAllTopics ? filteredTopics : filteredTopics.slice(0, 4);

  return (
    <section
      aria-label="VibePulse Interactive Dual-Stage"
      className="bg-[#131C30] border border-[#1C2942] rounded-2xl overflow-hidden"
    >
      {/* Unified VibePulse Signature Header */}
      <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-[#1C2942] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#192642] border border-[#2A3B5E] flex items-center justify-center text-[#F5C542] shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display font-extrabold text-base sm:text-lg text-[#F4F6FB] truncate">
              VibePulse
            </h2>
            <p className="text-xs text-[#9BB0CF] truncate">
              Vertical motion clips · Live conversations · Community reactions in one stage
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadPulseData(true)}
            disabled={isRefreshing}
            className="min-h-[38px] px-3 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F4F6FB] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-[#F5C542] ${isRefreshing ? 'animate-spin' : ''}`}
            />
            <span>{isRefreshing ? 'Updating' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenFullscreenVibes(selectedTopic?.hashtag)}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#F5C542] hover:bg-[#eab82e] text-[#070E1A] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Full Stage</span>
          </button>
        </div>
      </div>

      {/* Synchronized Single-Line Topic Bar */}
      <div className="px-4 sm:px-5 border-b border-[#1E3252] bg-[#091220]/70 flex items-center gap-1 overflow-x-auto no-scrollbar">
        {PULSE_CATEGORIES.map((category) => {
          const isActive = activeCategory === category;
          return (
            <button
              key={category}
              type="button"
              onClick={() => {
                setActiveCategory(category);
                setSelectedTopicId(null);
              }}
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

      {/* Synchronized Dual-Panel Body: Left Vertical Stage + Right Live Pulse Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#1E3252]">
        {/* LEFT: Vertical 9:16 Swipeable Motion Stage */}
        <div className="lg:col-span-5 p-4 sm:p-5 flex flex-col gap-3">
          {activeClip && (
            <div
              className="relative aspect-[9/14] max-h-[520px] w-full max-w-[360px] mx-auto rounded-2xl overflow-hidden border border-[#1E3252] shadow-xl select-none"
              style={{
                background: `linear-gradient(160deg, ${activeClip.accentFrom || '#102542'} 0%, ${activeClip.accentTo || '#070E1A'} 100%)`,
              }}
              onTouchStart={(e) => {
                touchStartYRef.current = e.touches[0]?.clientY ?? null;
                touchStartXRef.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                const startY = touchStartYRef.current;
                const startX = touchStartXRef.current;
                touchStartYRef.current = null;
                touchStartXRef.current = null;
                if (startY === null || startX === null) return;
                const endY = e.changedTouches[0]?.clientY ?? startY;
                const endX = e.changedTouches[0]?.clientX ?? startX;
                const dy = startY - endY;
                const dx = startX - endX;
                if (Math.abs(dy) >= Math.abs(dx)) {
                  if (dy > 45) goNextClip();
                  else if (dy < -45) goPrevClip();
                } else {
                  if (dx > 45) goNextClip();
                  else if (dx < -45) goPrevClip();
                }
              }}
            >
              {activeClip.videoUrl ? (
                <video
                  ref={videoElRef}
                  key={activeClip.id}
                  src={apiUrl(activeClip.videoUrl)}
                  playsInline
                  autoPlay
                  loop
                  muted={isMuted}
                  onClick={() => setIsPlaying((p) => !p)}
                  className="w-full h-full object-cover cursor-pointer"
                />
              ) : (
                <div
                  onClick={() => setIsPlaying((p) => !p)}
                  className="w-full h-full relative flex flex-col items-center justify-center p-5 cursor-pointer"
                >
                  <div className="w-20 h-20 rounded-full bg-[#070E1A]/75 border-2 border-[#F5C542] flex items-center justify-center mb-4 shadow-lg">
                    <span className="font-display font-extrabold text-xl text-[#F5C542]">
                      {activeClip.authorInitials}
                    </span>
                  </div>

                  {activeClip.challengeTag && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#F5C542] uppercase tracking-wider mb-2">
                      <Flame className="w-3.5 h-3.5" />
                      <span>{activeClip.challengeTag}</span>
                    </span>
                  )}

                  <p className="font-display font-bold text-lg leading-snug text-white text-center max-w-[88%] mb-12">
                    {activeClip.caption}
                  </p>
                </div>
              )}

              {/* Top Stage Controls */}
              <div className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={goPrevClip}
                    aria-label="Previous clip"
                    className="min-w-[34px] min-h-[34px] rounded-lg bg-[#070E1A]/75 border border-[#1E3252] hover:border-[#F5C542] text-[#F4F6FB] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={goNextClip}
                    aria-label="Next clip"
                    className="min-w-[34px] min-h-[34px] rounded-lg bg-[#070E1A]/75 border border-[#1E3252] hover:border-[#F5C542] text-[#F4F6FB] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                  <span className="px-2 py-1 rounded-lg bg-[#070E1A]/75 border border-[#1E3252] text-[11px] font-mono-tabular font-semibold text-[#F4F6FB]">
                    {activeClipIndex + 1}/{allClips.length}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    aria-label={isPlaying ? 'Pause clip' : 'Play clip'}
                    className="min-w-[34px] min-h-[34px] rounded-lg bg-[#070E1A]/75 border border-[#1E3252] text-[#F4F6FB] flex items-center justify-center cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    aria-label={isMuted ? 'Unmute clip sound' : 'Mute clip sound'}
                    className="min-w-[34px] min-h-[34px] rounded-lg bg-[#070E1A]/75 border border-[#1E3252] text-[#F5C542] flex items-center justify-center cursor-pointer"
                  >
                    {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Floating VibeAction Rail */}
              <div className="absolute right-2.5 bottom-16 z-20 flex flex-col items-center gap-2.5">
                {activeClip.authorId !== actorUid && (
                  <button
                    type="button"
                    onClick={() => void onToggleFollow(activeClip.authorId, activeClip.authorName)}
                    aria-label={isClipAuthorFollowing ? 'Following creator' : 'Follow creator'}
                    className={`w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer transition-colors ${
                      isClipAuthorFollowing
                        ? 'bg-[#10B981] border-[#10B981] text-[#070E1A]'
                        : 'bg-[#070E1A]/80 border-[#F5C542] text-[#F5C542]'
                    }`}
                  >
                    {isClipAuthorFollowing ? (
                      <UserCheck className="w-4 h-4" />
                    ) : (
                      <UserPlus className="w-4 h-4" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleLikeActiveClip}
                  aria-label="Heart clip"
                  className="flex flex-col items-center gap-0.5 cursor-pointer"
                >
                  <div
                    className={`w-10 h-10 rounded-full bg-[#070E1A]/80 border border-[#1E3252] flex items-center justify-center ${
                      isClipLiked ? 'text-rose-400' : 'text-white'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isClipLiked ? 'fill-current' : ''}`} />
                  </div>
                  <span className="text-[11px] font-mono-tabular font-semibold text-white">
                    {activeClip.likesCount + (likedClipIds[activeClip.id] ? 1 : 0)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const firstTag = activeClip.hashtags[0];
                    if (firstTag) {
                      const match = allTopics.find(
                        (t) => t.hashtag.toLowerCase() === firstTag.toLowerCase()
                      );
                      if (match) {
                        setSelectedTopicId(match.id);
                        return;
                      }
                    }
                    onOpenFullscreenVibes(firstTag);
                  }}
                  aria-label="Open topic discussion"
                  className="flex flex-col items-center gap-0.5 cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-full bg-[#070E1A]/80 border border-[#1E3252] text-white flex items-center justify-center">
                    <MessageCircle className="w-4 h-4" />
                  </div>
                  <span className="text-[11px] font-mono-tabular font-semibold text-white">
                    {activeClip.commentsCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleSavedVibe(activeClip.id)}
                  aria-label="Save clip to vault"
                  className="w-10 h-10 rounded-full bg-[#070E1A]/80 border border-[#1E3252] flex items-center justify-center cursor-pointer"
                >
                  <Bookmark
                    className={`w-4 h-4 ${isClipSaved ? 'text-[#F5C542] fill-current' : 'text-white'}`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => void handleShareActiveClip()}
                  aria-label="Share clip"
                  className="w-10 h-10 rounded-full bg-[#070E1A]/80 border border-[#1E3252] text-white flex items-center justify-center cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              </div>

              {/* Bottom Signature Creator & Sound Wave Ribbon */}
              <div className="absolute left-3 right-14 bottom-3 z-20 space-y-1 bg-gradient-to-t from-[#070E1A]/95 via-[#070E1A]/70 to-transparent pt-6 pb-1 px-1 rounded-b-xl">
                <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                  <span>
                    @{activeClip.authorHandle || activeClip.authorName.toLowerCase().replace(/\s+/g, '')}
                  </span>
                  {isClipAuthorVerified && <BadgeCheck className="w-3.5 h-3.5 text-[#F5C542]" />}
                  <span className="text-[11px] font-normal text-[#9BB0CF] font-mono-tabular">
                    · {formatCompactCount(activeClip.viewsCount)} views
                  </span>
                </div>
                <p className="text-xs text-[#E4ECF7] line-clamp-2">{activeClip.caption}</p>
                <button
                  type="button"
                  onClick={() => setIsMuted((m) => !m)}
                  className="flex items-center gap-2 text-[11px] text-[#F5C542] truncate cursor-pointer"
                >
                  <Music className="w-3 h-3 shrink-0" />
                  <span className="truncate">{activeClip.soundTitle}</span>
                  <span className="text-[#34D399] font-semibold shrink-0">
                    {isMuted ? 'Tap for sound' : 'Sound on'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Compact Clip Switcher Strip under the Stage */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
            {allClips.slice(0, 5).map((clip, idx) => {
              const selected = idx === activeClipIndex;
              return (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => {
                    setActiveClipIndex(idx);
                    setIsPlaying(true);
                  }}
                  className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#F5C542] border-[#F5C542] text-[#070E1A]'
                      : 'bg-[#13223A] border-[#1E3252] text-[#C7D4EA] hover:border-[#F5C542]/70'
                  }`}
                >
                  {clip.authorName.split(' ')[0]} · {clip.category}
                </button>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Real-Time Pulse Headlines, Instant Threads & Community Reactions */}
        <div className="lg:col-span-7 flex flex-col min-w-0">
          {/* Search Bar or Active Topic Thread Header */}
          {!selectedTopic ? (
            <div className="px-4 sm:px-5 py-3 border-b border-[#1E3252]">
              <div className="relative">
                <Search className="w-4 h-4 text-[#8EA6C8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter live stories, #topics, or news..."
                  className="w-full min-h-[40px] pl-10 pr-4 rounded-xl bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] focus:outline-none text-xs sm:text-sm text-[#F4F6FB] placeholder:text-[#7E96B8]"
                />
              </div>
            </div>
          ) : (
            <div className="px-4 sm:px-5 py-3 border-b border-[#1E3252] bg-[#101E35] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTopicId(null);
                    onClearFocus?.();
                  }}
                  aria-label="Back to all Pulse topics"
                  className="min-w-[36px] min-h-[36px] rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-[#F4F6FB] flex items-center justify-center cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm sm:text-base text-[#F5C542] truncate">
                    {selectedTopic.hashtag}
                  </div>
                  <div className="text-[11px] text-[#9BB0CF] truncate">
                    #{selectedTopic.rank} Pulse · {selectedTopic.regionLabel} ·{' '}
                    {formatCompactCount(selectedTopic.postsCount)} voices
                  </div>
                </div>
              </div>

              {isSafeHttpUrl(selectedTopic.externalUrl) && (
                <a
                  href={selectedTopic.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[34px] px-3 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F4F6FB] inline-flex items-center gap-1.5 shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#F5C542]" />
                  <span>Source</span>
                </a>
              )}
            </div>
          )}

          {/* Topic List OR Synchronized Thread Stream */}
          {!selectedTopic ? (
            <div className="divide-y divide-[#1E3252] flex-1">
              {visibleTopics.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#9BB0CF]">
                  No Pulse topics match &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                visibleTopics.map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => handleSelectTopic(topic)}
                    className="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-[#13223A]/75 transition-colors cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-[#9BB0CF]">
                      <span className="truncate">
                        {topic.rank} · {topic.regionLabel}
                        {topic.sourceLabel ? ` · ${topic.sourceLabel}` : ''}
                      </span>
                      <span className="font-mono-tabular text-[#8EA6C8] shrink-0">
                        {formatRelativeTime(topic.createdAtMs)}
                      </span>
                    </div>

                    <div className="font-display font-bold text-sm sm:text-base text-[#F4F6FB] leading-snug">
                      {topic.headline}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
                      <span className="font-semibold text-[#F5C542]">
                        {topic.hashtag}{' '}
                        <span className="font-mono-tabular text-[#9BB0CF] font-normal">
                          · {formatCompactCount(topic.postsCount)} voices
                        </span>
                      </span>
                      <span className="text-[#34D399] font-semibold">Join thread</span>
                    </div>
                  </button>
                ))
              )}

              {filteredTopics.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllTopics((prev) => !prev)}
                  className="w-full text-left px-4 sm:px-5 py-3 text-xs font-semibold text-[#F5C542] hover:bg-[#13223A] transition-colors cursor-pointer"
                >
                  {showAllTopics
                    ? 'Show compact Pulse list'
                    : `Explore all ${filteredTopics.length} Pulse stories`}
                </button>
              )}

              {liveSessions.length > 0 && onJoinLive && (
                <div className="px-4 sm:px-5 py-3.5 bg-[#091220]/70 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-[#34D399] flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5" />
                      <span>Live Broadcast Stage</span>
                    </div>
                    <div className="text-xs sm:text-sm font-semibold text-[#F4F6FB] truncate">
                      {liveSessions[0].title} · {liveSessions[0].hostName}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onJoinLive(liveSessions[0].id)}
                    className="min-h-[36px] px-3.5 rounded-xl bg-[#10B981] text-[#070E1A] text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Join Live
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col flex-1 divide-y divide-[#1E3252]">
              <div className="px-4 sm:px-5 py-3 bg-[#0D1829] space-y-1">
                <h3 className="font-display font-bold text-sm sm:text-base text-[#F4F6FB]">
                  {selectedTopic.headline}
                </h3>
                <p className="text-xs text-[#C7D4EA] leading-relaxed">{selectedTopic.summary}</p>
              </div>

              {/* Instant "Drop a Take" Micro-Composer */}
              <form
                onSubmit={handleSubmitTake}
                className="px-4 sm:px-5 py-3 bg-[#091220] space-y-2"
              >
                <div className="flex items-start gap-2.5">
                  <textarea
                    rows={2}
                    value={takeText}
                    onChange={(e) => setTakeText(e.target.value)}
                    placeholder={`Drop your voice on ${selectedTopic.hashtag}...`}
                    maxLength={400}
                    className="flex-1 rounded-xl bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] focus:outline-none px-3 py-2 text-xs sm:text-sm text-[#F4F6FB] placeholder:text-[#7E96B8] resize-none"
                  />
                  <button
                    type="submit"
                    disabled={isPublishingTake}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#F5C542] hover:bg-[#eab82e] text-[#070E1A] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isPublishingTake ? 'Sending' : 'Drop Take'}</span>
                  </button>
                </div>
              </form>

              {/* Matching Community Voices with 7 Reactions + Quote */}
              <div className="divide-y divide-[#1E3252] max-h-[340px] overflow-y-auto">
                {topicMatchingPosts.map((post) => {
                  const isLiked = Boolean(likedMap[post.id]);
                  const isVerified = post.verified || verifiedUserIds.includes(post.authorId);
                  return (
                    <article key={post.id} className="px-4 sm:px-5 py-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 rounded-full bg-[#13223A] border border-[#1E3252] text-[#F5C542] font-bold text-[11px] flex items-center justify-center shrink-0">
                            {post.authorInitials}
                          </div>
                          <span className="font-bold text-[#F4F6FB] truncate">
                            {post.authorName}
                          </span>
                          {isVerified && <BadgeCheck className="w-3.5 h-3.5 text-[#F5C542] shrink-0" />}
                        </div>
                        <span className="text-[#8EA6C8] shrink-0">
                          {formatRelativeTime(post.createdAtMs)}
                        </span>
                      </div>

                      <p className="text-xs sm:text-sm text-[#E4ECF7] leading-relaxed whitespace-pre-line">
                        {post.text}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <ReactionBar
                          user={user}
                          targetCollection="posts"
                          targetId={post.id}
                          recipientId={post.authorId}
                          compact
                          showTotalSummary={false}
                          onRequireAuth={onRequireAuth}
                          onError={onNotify}
                        />
                        <div className="flex items-center gap-3 text-xs text-[#9BB0CF]">
                          <button
                            type="button"
                            onClick={() => void onToggleLike(post)}
                            className={`inline-flex items-center gap-1 cursor-pointer ${
                              isLiked ? 'text-rose-400 font-semibold' : 'hover:text-rose-300'
                            }`}
                          >
                            <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
                            <span className="font-mono-tabular">
                              {post.likesCount + (isLiked ? 1 : 0)}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setTakeText(`@${post.authorName} `)}
                            className="hover:text-[#F5C542] cursor-pointer"
                          >
                            Reply
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
