import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BadgeCheck,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Film,
  Flame,
  Heart,
  MessageCircle,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  Send,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiUrl, getPublicAppOrigin } from '../lib/apiBase';
import { vibeAudioEngine } from '../lib/vibeAudioEngine';
import { STARTER_VIBES, VIBE_SOUNDS } from '../data/starterData';
import {
  formatRelativeTime,
  VIBE_LIMITS,
  type RegisteredMember,
  type VibeInterestCategory,
  type VibeSoundTrack,
  type VibeVideoComment,
  type VibeVideoItem,
} from '../types/vibe';

interface VibesViewProps {
  user: User | null;
  authMember: RegisteredMember | null;
  isAdmin?: boolean;
  getAuthToken: () => Promise<string | null>;
  followingIds: string[];
  verifiedUserIds?: string[];
  savedVibeIds: string[];
  onToggleSavedVibe: (vibeId: string) => void;
  onToggleFollow: (targetId: string, targetName?: string) => Promise<void>;
  onGoLive: () => void;
  onOpenCreatorProfile?: (creatorId: string) => void;
  initialTagFilter?: string | null;
  onRequireAuth: () => void;
  onNotify: (message: string) => void;
}

type VibeFeedFilter = 'for_you' | 'following' | 'trending' | 'saved';

const INTEREST_CATEGORIES: Array<'All' | VibeInterestCategory> = [
  'All',
  'Dance',
  'Comedy',
  'Music',
  'Business',
  'Tech',
  'Community',
  'Lifestyle',
];

const CHALLENGE_PRESETS = [
  '#VibeLifeDanceChallenge',
  '#MzansiLaughs',
  '#SoundLabRemix',
  '#HustleSpotlight',
  '#YourVoiceMatters',
];

export function VibesView({
  user,
  authMember,
  isAdmin = false,
  getAuthToken,
  followingIds,
  verifiedUserIds = [],
  savedVibeIds,
  onToggleSavedVibe,
  onToggleFollow,
  onGoLive,
  initialTagFilter = null,
  onRequireAuth,
  onNotify,
}: VibesViewProps) {
  const actorUid = user?.uid || authMember?.uid || null;
  const [serverVibes, setServerVibes] = useState<VibeVideoItem[]>([]);
  const [sounds, setSounds] = useState<VibeSoundTrack[]>(VIBE_SOUNDS);
  const [feedMode, setFeedMode] = useState<VibeFeedFilter>('for_you');
  const [selectedCategory, setSelectedCategory] = useState<'All' | VibeInterestCategory>('All');
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(initialTagFilter);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [likedLocalIds, setLikedLocalIds] = useState<Record<string, boolean>>({});
  const [commentsOpenFor, setCommentsOpenFor] = useState<string | null>(null);
  const [commentsList, setCommentsList] = useState<VibeVideoComment[]>([]);
  const [starterCommentsMap, setStarterCommentsMap] = useState<Record<string, VibeVideoComment[]>>({});
  const [commentText, setCommentText] = useState('');
  const [isSendingComment, setIsSendingComment] = useState(false);

  // Upload Vibe modal state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState<string | null>(null);
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploadHashtags, setUploadHashtags] = useState('#VibeLife #ForYou');
  const [uploadCategory, setUploadCategory] = useState<VibeInterestCategory>('Community');
  const [uploadChallenge, setUploadChallenge] = useState('');
  const [uploadSoundId, setUploadSoundId] = useState(VIBE_SOUNDS[0].id);
  const [previewingSoundId, setPreviewingSoundId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const uploadPreviewUrlRef = useRef<string | null>(null);
  uploadPreviewUrlRef.current = uploadPreviewUrl;

  useEffect(() => {
    return () => {
      if (uploadPreviewUrlRef.current) {
        URL.revokeObjectURL(uploadPreviewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [vRes, sRes] = await Promise.all([
          fetch(apiUrl('/api/vibes')),
          fetch(apiUrl('/api/vibes/sounds')),
        ]);
        if (!active) return;
        if (vRes.ok) {
          const data = (await vRes.json().catch(() => null)) as { vibes?: VibeVideoItem[] } | null;
          if (Array.isArray(data?.vibes)) setServerVibes(data.vibes);
        }
        if (sRes.ok) {
          const sData = (await sRes.json().catch(() => null)) as { sounds?: VibeSoundTrack[] } | null;
          if (Array.isArray(sData?.sounds) && sData.sounds.length > 0) setSounds(sData.sounds);
        }
      } catch {
        // Starter Vibes still render smoothly offline
      }
    })();

    return () => {
      active = false;
      vibeAudioEngine.stop();
    };
  }, []);

  const allVibes = useMemo(() => {
    const merged = [...serverVibes];
    const seen = new Set(merged.map((v) => v.id));
    for (const st of STARTER_VIBES) {
      if (!seen.has(st.id)) merged.push(st);
    }
    return merged;
  }, [serverVibes]);

  const filteredVibes = useMemo(() => {
    return allVibes.filter((v) => {
      if (feedMode === 'following' && !followingIds.includes(v.authorId)) return false;
      if (feedMode === 'trending' && !v.isTrending && v.likesCount < 200) return false;
      if (feedMode === 'saved' && !savedVibeIds.includes(v.id)) return false;
      if (selectedCategory !== 'All' && v.category !== selectedCategory) return false;
      if (activeTagFilter) {
        const matchTag =
          v.hashtags.some((h) => h.toLowerCase() === activeTagFilter.toLowerCase()) ||
          v.challengeTag?.toLowerCase() === activeTagFilter.toLowerCase();
        if (!matchTag) return false;
      }
      return true;
    });
  }, [allVibes, feedMode, followingIds, savedVibeIds, selectedCategory, activeTagFilter]);

  useEffect(() => {
    setActiveTagFilter(initialTagFilter);
  }, [initialTagFilter]);

  useEffect(() => {
    setActiveIndex(0);
  }, [feedMode, selectedCategory, activeTagFilter]);

  const activeVibe = filteredVibes[activeIndex] || null;
  const activeSound = useMemo(
    () => sounds.find((s) => s.id === activeVibe?.soundId) || sounds[0],
    [sounds, activeVibe?.soundId]
  );

  // Sync audio & video element playback when active slide changes
  useEffect(() => {
    if (!activeVibe || isUploadOpen) {
      vibeAudioEngine.stop();
      return;
    }

    if (activeVibe.videoUrl) {
      vibeAudioEngine.stop();
      const el = videoElRef.current;
      if (el) {
        el.muted = isMuted;
        if (isPlaying) {
          void el.play().catch(() => {});
        } else {
          el.pause();
        }
      }
    } else if (isPlaying && !isMuted && activeSound) {
      vibeAudioEngine.setMuted(false, activeSound);
    } else {
      vibeAudioEngine.stop();
    }

    if (!activeVibe.isStarter) {
      void fetch(apiUrl(`/api/vibes/${encodeURIComponent(activeVibe.id)}/view`), {
        method: 'POST',
      }).catch(() => {});
    }
  }, [activeVibe?.id, activeVibe?.videoUrl, isPlaying, isMuted, isUploadOpen, activeSound]);

  // Keyboard arrow up/down navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isUploadOpen || commentsOpenFor) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => Math.min(filteredVibes.length - 1, prev + 1));
        setIsPlaying(true);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => Math.max(0, prev - 1));
        setIsPlaying(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filteredVibes.length, isUploadOpen, commentsOpenFor]);

  const goNext = () => {
    if (activeIndex < filteredVibes.length - 1) {
      setActiveIndex((prev) => prev + 1);
      setIsPlaying(true);
    }
  };

  const goPrev = () => {
    if (activeIndex > 0) {
      setActiveIndex((prev) => prev - 1);
      setIsPlaying(true);
    }
  };

  const handleTogglePlay = () => {
    setIsPlaying((prev) => {
      const next = !prev;
      if (activeVibe?.videoUrl && videoElRef.current) {
        if (next) void videoElRef.current.play().catch(() => {});
        else videoElRef.current.pause();
      }
      return next;
    });
  };

  const handleToggleMute = () => {
    setIsMuted((prev) => {
      const next = !prev;
      if (activeVibe?.videoUrl && videoElRef.current) {
        videoElRef.current.muted = next;
      } else {
        vibeAudioEngine.setMuted(next, isPlaying ? activeSound : undefined);
      }
      return next;
    });
  };

  const handleLikeVibe = async (vibe: VibeVideoItem) => {
    if (!actorUid) {
      onRequireAuth();
      return;
    }
    if (vibe.isStarter) {
      setLikedLocalIds((prev) => ({ ...prev, [vibe.id]: !prev[vibe.id] }));
      return;
    }
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl(`/api/vibes/${encodeURIComponent(vibe.id)}/like`), {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (res.ok) {
        const data = (await res.json()) as { vibe: VibeVideoItem };
        setServerVibes((prev) => prev.map((v) => (v.id === data.vibe.id ? data.vibe : v)));
      }
    } catch {
      onNotify('Could not update like right now.');
    }
  };

  const handleOpenComments = async (vibe: VibeVideoItem) => {
    setCommentsOpenFor(vibe.id);
    if (vibe.isStarter) {
      setCommentsList(starterCommentsMap[vibe.id] || []);
      return;
    }
    try {
      const res = await fetch(apiUrl(`/api/vibes/${encodeURIComponent(vibe.id)}/comments`));
      if (res.ok) {
        const data = (await res.json()) as { comments?: VibeVideoComment[] };
        setCommentsList(Array.isArray(data.comments) ? data.comments : []);
      }
    } catch {
      setCommentsList([]);
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentsOpenFor) return;
    if (!actorUid) {
      onRequireAuth();
      return;
    }
    const text = commentText.trim().slice(0, 300);
    if (!text) return;

    const targetVibe = allVibes.find((v) => v.id === commentsOpenFor);
    if (!targetVibe) return;

    if (targetVibe.isStarter) {
      const newComment: VibeVideoComment = {
        id: `local_vcmt_${Date.now()}`,
        videoId: targetVibe.id,
        authorId: actorUid,
        authorName: user?.displayName || authMember?.displayName || 'Member',
        authorInitials: authMember?.initials || 'VB',
        text,
        createdAtMs: Date.now(),
      };
      setStarterCommentsMap((prev) => ({
        ...prev,
        [targetVibe.id]: [...(prev[targetVibe.id] || []), newComment],
      }));
      setCommentsList((prev) => [...prev, newComment]);
      setCommentText('');
      return;
    }

    setIsSendingComment(true);
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl(`/api/vibes/${encodeURIComponent(targetVibe.id)}/comments`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ text }),
      });
      if (res.ok) {
        const data = (await res.json()) as { comment: VibeVideoComment };
        setCommentsList((prev) => [...prev, data.comment]);
        setServerVibes((prev) =>
          prev.map((v) =>
            v.id === targetVibe.id ? { ...v, commentsCount: v.commentsCount + 1 } : v
          )
        );
        setCommentText('');
      }
    } finally {
      setIsSendingComment(false);
    }
  };

  const handleShareVibe = async (vibe: VibeVideoItem) => {
    const shareUrl = `${getPublicAppOrigin()}/?tab=vibes`;
    const shareText = `${vibe.authorName} on VibeLife Vibes: "${vibe.caption}"`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'VibeLife Vibes', text: shareText, url: shareUrl });
        return;
      } catch {
        // Fall through to copy
      }
    }
    try {
      await navigator.clipboard.writeText(`${shareText} ${shareUrl}`);
      onNotify('Vibe link copied to share anywhere!');
    } catch {
      onNotify('Share link ready.');
    }
  };

  const handleDeleteVibe = async (vibe: VibeVideoItem) => {
    if (vibe.isStarter) return;
    try {
      const token = await getAuthToken();
      const res = await fetch(apiUrl(`/api/vibes/${encodeURIComponent(vibe.id)}`), {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (res.ok) {
        setServerVibes((prev) => prev.filter((v) => v.id !== vibe.id));
        setActiveIndex(0);
        onNotify('Vibe video deleted.');
      }
    } catch {
      onNotify('Failed to delete Vibe.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      onNotify('Video file must be under 20MB for fast mobile playback.');
      return;
    }
    if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
    setUploadFile(file);
    setUploadPreviewUrl(URL.createObjectURL(file));
  };

  const handlePublishVibe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actorUid) {
      onRequireAuth();
      return;
    }
    const cleanCaption = uploadCaption.trim().slice(0, VIBE_LIMITS.VIBE_CAPTION_MAX);
    if (!cleanCaption) {
      onNotify('Write a short caption for your Vibe video.');
      return;
    }

    setIsUploading(true);
    vibeAudioEngine.stop();
    setPreviewingSoundId(null);

    try {
      const token = await getAuthToken();
      let uploadedVideoUrl: string | undefined;

      if (uploadFile) {
        const buf = await uploadFile.arrayBuffer();
        const upRes = await fetch(apiUrl('/api/vibes/upload'), {
          method: 'POST',
          headers: {
            'Content-Type': uploadFile.type || 'video/mp4',
            'X-File-Mime': uploadFile.type || 'video/mp4',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: buf,
        });
        const upData = (await upRes.json().catch(() => null)) as {
          videoUrl?: string;
          error?: string;
        } | null;
        if (!upRes.ok || !upData?.videoUrl) {
          onNotify(upData?.error || 'Could not upload video file.');
          setIsUploading(false);
          return;
        }
        uploadedVideoUrl = upData.videoUrl;
      }

      const parsedTags = uploadHashtags
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      const res = await fetch(apiUrl('/api/vibes'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          caption: cleanCaption,
          hashtags: parsedTags,
          category: uploadCategory,
          challengeTag: uploadChallenge.trim() || undefined,
          soundId: uploadSoundId,
          videoUrl: uploadedVideoUrl,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        vibe?: VibeVideoItem;
        error?: string;
      } | null;
      if (!res.ok || !data?.vibe) {
        onNotify(data?.error || 'Could not publish Vibe.');
        setIsUploading(false);
        return;
      }

      setServerVibes((prev) => [data.vibe!, ...prev]);
      setFeedMode('for_you');
      setSelectedCategory('All');
      setActiveTagFilter(null);
      setActiveIndex(0);
      setIsPlaying(true);
      setIsUploadOpen(false);
      setUploadFile(null);
      if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
      setUploadPreviewUrl(null);
      setUploadCaption('');
      setUploadChallenge('');
      onNotify('Your Vibe is live on VibeLife!');
    } catch {
      onNotify('Upload failed. Please check your connection.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Feed Mode + Upload + Go Live Toolbar */}
      <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'for_you', label: 'For You' },
                { id: 'following', label: 'Following' },
                { id: 'trending', label: 'Trending & Challenges' },
                { id: 'saved', label: `Saved (${savedVibeIds.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFeedMode(tab.id)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  feedMode === tab.id
                    ? 'bg-[#F5C542] text-[#070E1A]'
                    : 'bg-[#13223A] text-[#93A6C4] hover:text-white border border-[#1E3252]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onGoLive}
              className="min-h-[40px] px-3.5 rounded-xl bg-rose-500/15 border border-rose-500/45 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-rose-500/25 whitespace-nowrap cursor-pointer"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Go Live</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!actorUid) {
                  onRequireAuth();
                  return;
                }
                setIsUploadOpen(true);
              }}
              className="min-h-[40px] px-4 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Video</span>
            </button>
          </div>
        </div>

        {/* Interest Recommendations & Hashtag Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {INTEREST_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[32px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                selectedCategory === cat
                  ? 'bg-[#10B981]/20 border border-[#10B981] text-[#34D399]'
                  : 'bg-[#13223A] border border-[#1E3252] text-[#93A6C4] hover:text-white'
              }`}
            >
              {cat === 'All' ? 'All Interests' : cat}
            </button>
          ))}
          {activeTagFilter && (
            <button
              type="button"
              onClick={() => setActiveTagFilter(null)}
              className="min-h-[32px] px-3 rounded-lg bg-[#F5C542]/15 border border-[#F5C542]/50 text-[#F5C542] text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <span>{activeTagFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Main TikTok-Style Vertical 9:16 Stage + Comments Drawer */}
      <div className="flex flex-col lg:flex-row items-center lg:items-start justify-center gap-5">
        {!activeVibe ? (
          <div className="w-full max-w-[420px] aspect-[9/15] rounded-3xl bg-[#0D1829] border border-[#1E3252] flex flex-col items-center justify-center p-6 text-center space-y-4">
            <Film className="w-12 h-12 text-[#F5C542]" />
            <div className="space-y-1">
              <h3 className="font-display font-bold text-lg text-[#F4F6FB]">
                {feedMode === 'following'
                  ? 'No Vibes from followed creators yet'
                  : feedMode === 'saved'
                    ? 'Your Saved Video Collection is empty'
                    : 'No matching Vibes found'}
              </h3>
              <p className="text-xs text-[#93A6C4]">
                Follow creators on For You, switch interest categories, or upload a vertical video directly from your phone.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFeedMode('for_you');
                setSelectedCategory('All');
                setActiveTagFilter(null);
              }}
              className="min-h-[44px] px-5 rounded-xl bg-[#F5C542] text-[#070E1A] text-sm font-bold cursor-pointer"
            >
              Browse For You
            </button>
          </div>
        ) : (
          <div
            className="relative w-full max-w-[420px] h-[74vh] min-h-[540px] max-h-[760px] rounded-3xl overflow-hidden border border-[#1E3252] shadow-2xl select-none"
            style={{
              background: `linear-gradient(160deg, ${activeVibe.accentFrom || '#102542'} 0%, ${activeVibe.accentTo || '#070E1A'} 100%)`,
            }}
            onTouchStart={(e) => {
              touchStartYRef.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              if (touchStartYRef.current === null) return;
              const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
              const delta = touchStartYRef.current - endY;
              touchStartYRef.current = null;
              if (delta > 55) goNext();
              else if (delta < -55) goPrev();
            }}
          >
            {/* Video or Animated Procedural Stage */}
            {activeVibe.videoUrl ? (
              <video
                ref={videoElRef}
                key={activeVibe.id}
                src={apiUrl(activeVibe.videoUrl)}
                playsInline
                autoPlay
                loop
                muted={isMuted}
                onClick={handleTogglePlay}
                className="w-full h-full object-cover cursor-pointer"
              />
            ) : (
              <div
                onClick={handleTogglePlay}
                className="w-full h-full relative flex flex-col items-center justify-center p-6 cursor-pointer overflow-hidden"
              >
                {/* Ambient kinetic glow rings */}
                <div
                  className={`absolute w-72 h-72 rounded-full blur-3xl opacity-35 transition-transform duration-700 ${
                    isPlaying ? 'scale-110 animate-pulse' : 'scale-95'
                  }`}
                  style={{ backgroundColor: activeSound?.accentHex || '#F5C542' }}
                />
                <div className="relative z-10 flex flex-col items-center text-center space-y-5 max-w-[85%] mb-20">
                  <div className="w-24 h-24 rounded-full bg-[#070E1A]/65 border-2 border-[#F5C542] flex items-center justify-center shadow-lg">
                    <span className="font-display font-extrabold text-2xl text-[#F5C542]">
                      {activeVibe.authorInitials}
                    </span>
                  </div>

                  {activeVibe.challengeTag && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F5C542] uppercase tracking-wider">
                      <Flame className="w-3.5 h-3.5" />
                      {activeVibe.challengeTag}
                    </span>
                  )}

                  <p className="font-display font-bold text-xl sm:text-2xl leading-snug text-white drop-shadow">
                    {activeVibe.caption}
                  </p>

                  <div className="flex items-center gap-3 text-xs text-[#93A6C4] font-mono-tabular">
                    <span>{activeVibe.viewsCount.toLocaleString()} views</span>
                    <span>·</span>
                    <span>{activeVibe.category}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Center Pause Indicator */}
            {!isPlaying && (
              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label="Resume video"
                className="absolute inset-0 z-10 flex items-center justify-center bg-black/25 cursor-pointer"
              >
                <div className="w-16 h-16 rounded-full bg-[#070E1A]/80 border border-[#F5C542] flex items-center justify-center text-[#F5C542]">
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                </div>
              </button>
            )}

            {/* Top Overlay Controls */}
            <div className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
              <div className="pointer-events-auto flex items-center gap-1.5 bg-[#070E1A]/70 backdrop-blur-md border border-[#1E3252] rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#F4F6FB]">
                <Sparkles className="w-3.5 h-3.5 text-[#F5C542]" />
                <span>
                  {activeIndex + 1} / {filteredVibes.length}
                </span>
              </div>

              <div className="pointer-events-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Pause Vibe' : 'Play Vibe'}
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[#070E1A]/75 backdrop-blur-md border border-[#1E3252] text-[#F4F6FB] flex items-center justify-center cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[#070E1A]/75 backdrop-blur-md border border-[#1E3252] text-[#F5C542] flex items-center justify-center cursor-pointer"
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Right-Side TikTok Action Rail */}
            <div className="absolute right-3 bottom-24 z-20 flex flex-col items-center gap-3.5">
              {/* Creator Avatar + Follow */}
              <div className="relative flex flex-col items-center">
                <div className="w-12 h-12 rounded-full bg-[#0D1829] border-2 border-[#F5C542] flex items-center justify-center font-display font-bold text-sm text-[#F5C542]">
                  {activeVibe.authorInitials}
                </div>
                {activeVibe.authorId !== actorUid && (
                  <button
                    type="button"
                    onClick={() => onToggleFollow(activeVibe.authorId, activeVibe.authorName)}
                    aria-label={
                      followingIds.includes(activeVibe.authorId)
                        ? `Unfollow ${activeVibe.authorName}`
                        : `Follow ${activeVibe.authorName}`
                    }
                    className={`-mt-2.5 w-6 h-6 rounded-full flex items-center justify-center border border-[#070E1A] cursor-pointer ${
                      followingIds.includes(activeVibe.authorId)
                        ? 'bg-[#10B981] text-[#070E1A]'
                        : 'bg-[#F5C542] text-[#070E1A]'
                    }`}
                  >
                    {followingIds.includes(activeVibe.authorId) ? (
                      <UserCheck className="w-3.5 h-3.5" />
                    ) : (
                      <UserPlus className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>

              {/* Like */}
              {(() => {
                const isLiked = activeVibe.isStarter
                  ? Boolean(likedLocalIds[activeVibe.id])
                  : Boolean(actorUid && activeVibe.likedByIds.includes(actorUid));
                const likesDisplay =
                  activeVibe.likesCount + (activeVibe.isStarter && likedLocalIds[activeVibe.id] ? 1 : 0);
                return (
                  <button
                    type="button"
                    onClick={() => handleLikeVibe(activeVibe)}
                    className="flex flex-col items-center gap-0.5 min-w-[44px] min-h-[44px] cursor-pointer"
                  >
                    <div
                      className={`w-11 h-11 rounded-full bg-[#070E1A]/70 backdrop-blur-md border border-[#1E3252] flex items-center justify-center ${
                        isLiked ? 'text-rose-400 border-rose-400/60' : 'text-white'
                      }`}
                    >
                      <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
                    </div>
                    <span className="text-[11px] font-mono-tabular font-semibold text-white">
                      {likesDisplay}
                    </span>
                  </button>
                );
              })()}

              {/* Comments */}
              <button
                type="button"
                onClick={() => handleOpenComments(activeVibe)}
                className="flex flex-col items-center gap-0.5 min-w-[44px] min-h-[44px] cursor-pointer"
              >
                <div className="w-11 h-11 rounded-full bg-[#070E1A]/70 backdrop-blur-md border border-[#1E3252] flex items-center justify-center text-white">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-mono-tabular font-semibold text-white">
                  {activeVibe.commentsCount + (starterCommentsMap[activeVibe.id]?.length || 0)}
                </span>
              </button>

              {/* Save to Collection */}
              <button
                type="button"
                onClick={() => onToggleSavedVibe(activeVibe.id)}
                className="flex flex-col items-center gap-0.5 min-w-[44px] min-h-[44px] cursor-pointer"
              >
                <div
                  className={`w-11 h-11 rounded-full bg-[#070E1A]/70 backdrop-blur-md border border-[#1E3252] flex items-center justify-center ${
                    savedVibeIds.includes(activeVibe.id)
                      ? 'text-[#F5C542] border-[#F5C542]'
                      : 'text-white'
                  }`}
                >
                  <Bookmark
                    className={`w-5 h-5 ${savedVibeIds.includes(activeVibe.id) ? 'fill-current' : ''}`}
                  />
                </div>
                <span className="text-[11px] font-semibold text-white">
                  {savedVibeIds.includes(activeVibe.id) ? 'Saved' : 'Save'}
                </span>
              </button>

              {/* Share */}
              <button
                type="button"
                onClick={() => handleShareVibe(activeVibe)}
                className="flex flex-col items-center gap-0.5 min-w-[44px] min-h-[44px] cursor-pointer"
              >
                <div className="w-11 h-11 rounded-full bg-[#070E1A]/70 backdrop-blur-md border border-[#1E3252] flex items-center justify-center text-white">
                  <Share2 className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-mono-tabular font-semibold text-white">
                  {activeVibe.sharesCount}
                </span>
              </button>

              {/* Delete for Owner */}
              {!activeVibe.isStarter &&
                (activeVibe.authorId === actorUid || isAdmin) && (
                  <button
                    type="button"
                    onClick={() => handleDeleteVibe(activeVibe)}
                    aria-label="Delete Vibe"
                    className="w-10 h-10 rounded-full bg-[#070E1A]/75 border border-rose-500/40 text-rose-300 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
            </div>

            {/* Bottom Creator & Sound Overlay */}
            <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-[#070E1A] via-[#070E1A]/85 to-transparent pt-12 pb-4 px-4 pr-20 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display font-bold text-sm text-white">
                  @{activeVibe.authorHandle || activeVibe.authorName.toLowerCase().replace(/\s+/g, '')}
                </span>
                {(activeVibe.verified || verifiedUserIds.includes(activeVibe.authorId)) && (
                  <BadgeCheck className="w-4 h-4 text-[#F5C542]" />
                )}
                <span className="text-[11px] text-[#93A6C4]">
                  · {formatRelativeTime(activeVibe.createdAtMs)}
                </span>
              </div>

              {activeVibe.videoUrl && (
                <p className="text-sm text-[#F4F6FB] line-clamp-2 leading-snug">
                  {activeVibe.caption}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {activeVibe.hashtags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setActiveTagFilter(tag)}
                    className="text-xs font-semibold text-[#F5C542] hover:underline cursor-pointer"
                  >
                    {tag}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-xs text-[#34D399]">
                <Music className={`w-3.5 h-3.5 shrink-0 ${isPlaying && !isMuted ? 'animate-spin' : ''}`} />
                <span className="truncate font-medium">{activeVibe.soundTitle}</span>
              </div>
            </div>
          </div>
        )}

        {/* Right Side Controls: Swipe/Step Navigation + Comments Panel */}
        <div className="w-full lg:w-[340px] space-y-4">
          {filteredVibes.length > 1 && (
            <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={goPrev}
                disabled={activeIndex === 0}
                className="flex-1 min-h-[44px] rounded-xl bg-[#13223A] border border-[#1E3252] text-xs font-semibold text-[#F4F6FB] inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <ChevronUp className="w-4 h-4 text-[#F5C542]" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                onClick={goNext}
                disabled={activeIndex >= filteredVibes.length - 1}
                className="flex-1 min-h-[44px] rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <span>Next Video</span>
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Licensed Sound Library Card */}
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Music className="w-4 h-4 text-[#F5C542]" />
                <h3 className="font-display font-bold text-sm text-[#F4F6FB]">
                  Music &amp; Sound Library
                </h3>
              </div>
              <span className="text-[11px] font-medium text-[#10B981]">Licensed</span>
            </div>
            <div className="space-y-2">
              {sounds.map((track) => {
                const isPreviewing = previewingSoundId === track.id;
                return (
                  <div
                    key={track.id}
                    className="bg-[#13223A] border border-[#1E3252] rounded-xl px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F4F6FB] truncate">
                        {track.title}
                      </div>
                      <div className="text-[11px] text-[#93A6C4] truncate">
                        {track.artist} · {track.bpm} BPM · {track.mood}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (isPreviewing) {
                          vibeAudioEngine.stop();
                          setPreviewingSoundId(null);
                        } else {
                          setIsMuted(false);
                          vibeAudioEngine.setMuted(false, track);
                          setPreviewingSoundId(track.id);
                        }
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg bg-[#0D1829] border border-[#1E3252] text-[11px] font-semibold text-[#F5C542] shrink-0 cursor-pointer"
                    >
                      {isPreviewing ? 'Stop' : 'Play'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Trending Challenges Quick Jump */}
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#F5C542]">
              <Flame className="w-4 h-4" />
              <span>Trending Challenges</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CHALLENGE_PRESETS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setActiveTagFilter(tag)}
                  className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    activeTagFilter === tag
                      ? 'bg-[#F5C542] text-[#070E1A] border-[#F5C542]'
                      : 'bg-[#13223A] border-[#1E3252] text-[#F4F6FB] hover:border-[#F5C542]'
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Comments Drawer Modal */}
      {commentsOpenFor && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setCommentsOpenFor(null)}
        >
          <div
            className="w-full sm:max-w-md bg-[#0D1829] border border-[#1E3252] rounded-t-3xl sm:rounded-2xl p-5 space-y-4 max-h-[80vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#F4F6FB]">
                Video Comments
              </h3>
              <button
                type="button"
                onClick={() => setCommentsOpenFor(null)}
                aria-label="Close comments"
                className="min-w-[40px] min-h-[40px] rounded-xl text-[#93A6C4] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {commentsList.length === 0 ? (
                <p className="text-xs text-[#93A6C4] py-4 text-center">
                  No comments yet — be the first to hype this Vibe!
                </p>
              ) : (
                commentsList.map((c) => (
                  <div
                    key={c.id}
                    className="bg-[#13223A] border border-[#1E3252] rounded-xl p-3 flex items-start gap-2.5"
                  >
                    <div className="w-8 h-8 rounded-full bg-[#070E1A] border border-[#F5C542]/50 text-[#F5C542] text-xs font-bold flex items-center justify-center shrink-0">
                      {c.authorInitials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-[#F4F6FB]">{c.authorName}</span>
                        <span className="text-[#93A6C4]">{formatRelativeTime(c.createdAtMs)}</span>
                      </div>
                      <p className="text-sm text-[#E6EBF5] mt-0.5 break-words">{c.text}</p>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSendComment} className="flex gap-2 pt-2 border-t border-[#1E3252]">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                maxLength={300}
                placeholder={actorUid ? 'Add a comment...' : 'Log in to comment...'}
                className="flex-1 min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] placeholder-[#93A6C4] outline-none"
              />
              <button
                type="submit"
                disabled={isSendingComment || !commentText.trim()}
                className="min-w-[44px] min-h-[44px] px-4 rounded-xl bg-[#F5C542] text-[#070E1A] font-bold flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Upload Video from Phone Modal */}
      {isUploadOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            vibeAudioEngine.stop();
            setPreviewingSoundId(null);
            setIsUploadOpen(false);
          }}
        >
          <form
            onSubmit={handlePublishVibe}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Film className="w-5 h-5 text-[#F5C542]" />
                <h3 className="font-display font-bold text-lg text-[#F4F6FB]">
                  Upload Vibe Video
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  vibeAudioEngine.stop();
                  setPreviewingSoundId(null);
                  setIsUploadOpen(false);
                }}
                aria-label="Close upload modal"
                className="min-w-[40px] min-h-[40px] rounded-xl text-[#93A6C4] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <label className="block border-2 border-dashed border-[#1E3252] hover:border-[#F5C542] rounded-2xl p-4 text-center cursor-pointer bg-[#13223A]/60 transition-colors">
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                onChange={handleFileChange}
                className="hidden"
              />
              {uploadPreviewUrl ? (
                <div className="space-y-2">
                  <video
                    src={uploadPreviewUrl}
                    controls
                    playsInline
                    className="w-full max-h-56 rounded-xl bg-black mx-auto"
                  />
                  <div className="text-xs text-[#10B981] font-semibold">
                    {uploadFile?.name} ready · Tap to choose a different clip
                  </div>
                </div>
              ) : (
                <div className="py-4 space-y-1.5">
                  <Plus className="w-8 h-8 text-[#F5C542] mx-auto" />
                  <div className="text-sm font-semibold text-[#F4F6FB]">
                    Select video directly from phone or gallery
                  </div>
                  <div className="text-xs text-[#93A6C4]">
                    MP4, WebM, or MOV up to 20MB (optional: publish text + sound card too)
                  </div>
                </div>
              )}
            </label>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#93A6C4] mb-1">
                  Caption &amp; Description
                </label>
                <textarea
                  value={uploadCaption}
                  onChange={(e) => setUploadCaption(e.target.value)}
                  maxLength={VIBE_LIMITS.VIBE_CAPTION_MAX}
                  rows={2}
                  required
                  placeholder="Describe your video..."
                  className="w-full bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl p-3 text-sm text-[#F4F6FB] placeholder-[#93A6C4] resize-none outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#93A6C4] mb-1">
                    Interest Category
                  </label>
                  <select
                    value={uploadCategory}
                    onChange={(e) => setUploadCategory(e.target.value as VibeInterestCategory)}
                    className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3 text-sm text-[#F4F6FB] outline-none"
                  >
                    {INTEREST_CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#93A6C4] mb-1">
                    Hashtags
                  </label>
                  <input
                    type="text"
                    value={uploadHashtags}
                    onChange={(e) => setUploadHashtags(e.target.value)}
                    placeholder="#VibeLife #Dance #KZN"
                    className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3 text-sm text-[#F4F6FB] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#93A6C4] mb-1">
                  Sound Library Track (Royalty-Free)
                </label>
                <div className="flex gap-2">
                  <select
                    value={uploadSoundId}
                    onChange={(e) => setUploadSoundId(e.target.value)}
                    className="flex-1 min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3 text-sm text-[#F4F6FB] outline-none"
                  >
                    {sounds.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} — {s.artist} ({s.bpm} BPM)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const track = sounds.find((s) => s.id === uploadSoundId);
                      if (!track) return;
                      if (previewingSoundId === track.id) {
                        vibeAudioEngine.stop();
                        setPreviewingSoundId(null);
                      } else {
                        vibeAudioEngine.setMuted(false, track);
                        setPreviewingSoundId(track.id);
                      }
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#13223A] border border-[#1E3252] text-xs font-semibold text-[#F5C542] cursor-pointer"
                  >
                    {previewingSoundId === uploadSoundId ? 'Stop' : 'Preview'}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#93A6C4] mb-1">
                  Challenge Tag (Optional)
                </label>
                <input
                  type="text"
                  value={uploadChallenge}
                  onChange={(e) => setUploadChallenge(e.target.value)}
                  placeholder="#VibeLifeDanceChallenge"
                  className="w-full min-h-[44px] bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3 text-sm text-[#F4F6FB] outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  vibeAudioEngine.stop();
                  setPreviewingSoundId(null);
                  setIsUploadOpen(false);
                }}
                className="min-h-[44px] px-4 rounded-xl border border-[#1E3252] text-sm font-semibold text-[#93A6C4] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isUploading || !uploadCaption.trim()}
                className="min-h-[44px] px-5 rounded-xl bg-[#F5C542] text-[#070E1A] text-sm font-bold disabled:opacity-40 cursor-pointer"
              >
                {isUploading ? 'Uploading...' : 'Publish Vibe'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
