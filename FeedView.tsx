import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BadgeCheck,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CornerDownRight,
  ExternalLink,
  Heart,
  ImagePlus,
  Instagram,
  Link2,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  Radio,
  Send,
  Share2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { AdCreatorModal, SponsoredAdCard } from './AdCreatorPanel';
import { VerifiedBadgeIcon } from './MonetizationPanel';
import {
  buildPersonalFacebookShareUrl,
  DEFAULT_FACEBOOK_PROFILE_URL,
} from './SocialCrosspostModal';
import { apiUrl, getPublicAppOrigin, isSafeHttpUrl } from '../lib/apiBase';
import {
  buildPlatformShareUrl,
  buildSocialShareCaption,
  normalizeSocialPlatforms,
  readSavedSocialPlatforms,
  saveSocialPlatforms,
  SOCIAL_PLATFORM_CATALOG,
  triggerNativeSocialShare,
  VIBELIFE_SLOGAN_TEXT,
} from '../lib/socialShare';
import { STARTER_COMMENTS } from '../data/starterData';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import { scanForPersonalInfoLeaks, type LeakScanResult } from '../lib/privacyGuard';
import { ReactionBar, useTargetReactions } from './ReactionBar';
import {
  addPostComment,
  createPost,
  createStatus,
  deletePost,
  deletePostComment,
  publishScheduledPost,
  resizeImageFileToDataUrl,
  subscribePostComments,
  updatePost,
  type PrivacyAlertRecord,
} from '../lib/vibeStore';
import {
  formatRelativeTime,
  getInitials,
  REACTION_OPTIONS,
  VIBE_LIMITS,
  type RegisteredMember,
  type SocialPlatformId,
  type VibeAd,
  type VibeComment,
  type VibeCrosspostResponse,
  type VibeLiveSession,
  type VibePost,
  type VibeSocialLinkState,
  type VibeStatus,
} from '../types/vibe';

interface FeedViewProps {
  user: User | null;
  authMember?: RegisteredMember | null;
  isAdmin?: boolean;
  getAuthToken?: () => Promise<string | null>;
  statuses: VibeStatus[];
  posts: VibePost[];
  ads?: VibeAd[];
  scheduledPosts: VibePost[];
  liveSessions?: VibeLiveSession[];
  likedMap: Record<string, boolean>;
  verifiedUserIds?: string[];
  leakProtectionEnabled: boolean;
  isDataSaverActive?: boolean;
  socialLinkState?: VibeSocialLinkState | null;
  onMemberPostCreated?: (post: VibePost) => void;
  onMemberPostUpdated?: (postId: string, patch: { text: string; imageData?: string }) => void;
  onMemberPostDeleted?: (postId: string) => void;
  onMemberPostPublished?: (postId: string) => void;
  hasMorePosts?: boolean;
  onLoadMorePosts?: () => void;
  onMemberStatusCreated?: (status: VibeStatus) => void;
  onOpenSocialLinkModal?: () => void;
  onSocialLinkStateUpdated?: (nextState: VibeSocialLinkState) => void;
  onAdCreated?: (ad: VibeAd) => void;
  onDeleteAd?: (ad: VibeAd) => void;
  onTrackAdClick?: (ad: VibeAd) => void;
  onNavigatePath?: (path: string) => void;
  onOpenVerification?: (targetType?: 'user' | 'page', pageId?: string) => void;
  onReportLeak: (
    surface: PrivacyAlertRecord['surface'],
    categories: string,
    actionTaken: PrivacyAlertRecord['actionTaken'],
    summary: string
  ) => Promise<void>;
  onToggleLike: (post: VibePost) => Promise<void>;
  onJoinLive?: (sessionId: string) => void;
  pulseStageSection?: React.ReactNode;
  onSelectHashtag?: (tag: string) => void;
  feedFilter?: 'posts' | 'photos' | 'trending' | 'saved';
  feedSearchQuery?: string;
  externalViewStatus?: VibeStatus | null;
  onClearExternalViewStatus?: () => void;
  openStatusComposerSignal?: number;
  onOpenVideoRoom?: () => void;
  onRequireAuth: () => void;
  onNotify: (message: string) => void;
}

interface CommentTreeNode {
  comment: VibeComment;
  replies: CommentTreeNode[];
}

function StatusReactionLine({
  statusId,
  userId,
}: {
  statusId: string;
  userId: string | null;
}) {
  const summary = useTargetReactions('statuses', statusId, userId);
  if (summary.total === 0) {
    return (
      <span className="text-[11px] text-[#71809e] leading-none">
        React
      </span>
    );
  }

  const topEmojis = REACTION_OPTIONS.filter(
    (opt) => (summary.counts[opt.id] || 0) > 0
  )
    .sort((a, b) => (summary.counts[b.id] || 0) - (summary.counts[a.id] || 0))
    .slice(0, 2)
    .map((opt) => opt.emoji)
    .join('');

  return (
    <span className="text-[11px] text-[#c7d0e2] font-mono-tabular tabular-nums leading-none">
      {topEmojis} {summary.total}
    </span>
  );
}

function buildCommentTree(flat: VibeComment[]): CommentTreeNode[] {
  const nodeMap = new Map<string, CommentTreeNode>();
  for (const comment of flat) {
    nodeMap.set(comment.id, { comment, replies: [] });
  }
  const roots: CommentTreeNode[] = [];
  for (const comment of flat) {
    const node = nodeMap.get(comment.id)!;
    if (comment.parentCommentId && nodeMap.has(comment.parentCommentId)) {
      nodeMap.get(comment.parentCommentId)!.replies.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

function toLocalDateTimeInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatScheduledDateTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function FeedView({
  user,
  authMember = null,
  isAdmin = false,
  getAuthToken,
  statuses,
  posts,
  ads = [],
  scheduledPosts,
  liveSessions = [],
  likedMap,
  verifiedUserIds = [],
  leakProtectionEnabled,
  isDataSaverActive = false,
  socialLinkState = null,
  onMemberPostCreated,
  onMemberPostUpdated,
  onMemberPostDeleted,
  onMemberPostPublished,
  hasMorePosts = false,
  onLoadMorePosts,
  onMemberStatusCreated,
  onOpenSocialLinkModal,
  onSocialLinkStateUpdated,
  onAdCreated,
  onDeleteAd,
  onTrackAdClick,
  onNavigatePath,
  onOpenVerification,
  onReportLeak,
  onToggleLike,
  onJoinLive,
  pulseStageSection,
  onSelectHashtag,
  feedFilter = 'posts',
  feedSearchQuery = '',
  externalViewStatus = null,
  onClearExternalViewStatus,
  openStatusComposerSignal = 0,
  onOpenVideoRoom,
  onRequireAuth,
  onNotify,
}: FeedViewProps) {
  const activeActor = user
    ? {
        uid: user.uid,
        displayName: user.displayName || user.email?.split('@')[0] || 'VibeLife Member',
        initials: getInitials(user.displayName || user.email?.split('@')[0] || 'VibeLife Member'),
      }
    : authMember;

  const [postText, setPostText] = useState('');
  const [isComposerExpanded, setIsComposerExpanded] = useState(false);
  const [postLeakWarning, setPostLeakWarning] = useState<LeakScanResult | null>(null);
  const [imagePreview, setImagePreview] = useState<string | undefined>(undefined);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isAdCreatorOpen, setIsAdCreatorOpen] = useState(false);

  // Social cross-post toggles & post-publish Multi-Platform Share Hub
  const [crosspostFb, setCrosspostFb] = useState<boolean>(true);
  const [crosspostIg, setCrosspostIg] = useState<boolean>(false);
  const [crosspostProfile, setCrosspostProfile] = useState<boolean>(true);
  const [selectedSharePlatforms, setSelectedSharePlatforms] = useState<SocialPlatformId[]>(() =>
    readSavedSocialPlatforms()
  );
  const [crosspostingPostId, setCrosspostingPostId] = useState<string | null>(null);
  const [activeCardSharePostId, setActiveCardSharePostId] = useState<string | null>(null);
  const [lastCrosspostSummary, setLastCrosspostSummary] = useState<{
    fbStatus: 'published' | 'skipped' | 'failed';
    fbUrl?: string;
    fbError?: string;
    igStatus: 'published' | 'skipped' | 'failed';
    igError?: string;
    profileShareUrl: string;
    sharedCaption: string;
    vibeLifeShareUrl: string;
    imageData?: string;
    platforms: SocialPlatformId[];
  } | null>(null);

  useEffect(() => {
    if (!socialLinkState) return;
    setCrosspostFb(
      Boolean(socialLinkState.fbConnected && socialLinkState.pages.length > 0 && socialLinkState.autoCrosspostFacebook)
    );
    setCrosspostIg(
      Boolean(socialLinkState.fbConnected && socialLinkState.selectedIgId && socialLinkState.autoCrosspostInstagram)
    );
    setCrosspostProfile(socialLinkState.autoPromptProfileShare);
    if (Array.isArray(socialLinkState.enabledPlatforms) && socialLinkState.enabledPlatforms.length > 0) {
      setSelectedSharePlatforms(normalizeSocialPlatforms(socialLinkState.enabledPlatforms));
    }
  }, [socialLinkState]);

  const toggleComposerPlatform = (platformId: SocialPlatformId) => {
    setSelectedSharePlatforms((prev) => {
      const next = prev.includes(platformId)
        ? prev.length > 1
          ? prev.filter((id) => id !== platformId)
          : prev
        : [...prev, platformId];
      saveSocialPlatforms(next);
      return next;
    });
  };

  // Post scheduling state
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduledDateTime, setScheduledDateTime] = useState(() =>
    toLocalDateTimeInputValue(Date.now() + 15 * 60 * 1000)
  );
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [showScheduledList, setShowScheduledList] = useState(true);

  const [viewingStatus, setViewingStatus] = useState<VibeStatus | null>(null);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [statusInput, setStatusInput] = useState('');
  const [statusMedia, setStatusMedia] = useState<{ url: string; type: 'image' | 'video' } | null>(null);
  const [isUploadingStatusMedia, setIsUploadingStatusMedia] = useState(false);
  const [statusLeakWarning, setStatusLeakWarning] = useState<LeakScanResult | null>(null);
  const [isSavingStatus, setIsSavingStatus] = useState(false);

  // Comments & nested replies state
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [comments, setComments] = useState<VibeComment[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [commentLeakWarning, setCommentLeakWarning] = useState<LeakScanResult | null>(null);
  const [starterAddedComments, setStarterAddedComments] = useState<
    Record<string, VibeComment[]>
  >({});
  const [replyingTo, setReplyingTo] = useState<{
    postId: string;
    commentId: string;
    authorName: string;
  } | null>(null);
  const [replyInput, setReplyInput] = useState('');
  const [replyLeakWarning, setReplyLeakWarning] = useState<LeakScanResult | null>(null);
  const [collapsedThreads, setCollapsedThreads] = useState<Record<string, boolean>>({});
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingPostText, setEditingPostText] = useState('');
  const [editingPostImage, setEditingPostImage] = useState<string | undefined>(undefined);
  const [editingPostRemoveImage, setEditingPostRemoveImage] = useState(false);
  const [isSavingPostEdit, setIsSavingPostEdit] = useState(false);

  useEffect(() => {
    if (externalViewStatus) {
      setViewingStatus(externalViewStatus);
    }
  }, [externalViewStatus]);

  useEffect(() => {
    if (openStatusComposerSignal > 0) {
      if (!activeActor) {
        onRequireAuth();
      } else {
        setIsStatusModalOpen(true);
      }
    }
  }, [openStatusComposerSignal, activeActor, onRequireAuth]);

  useEffect(() => {
    if (
      !isVerifiedFirebaseUser(user) ||
      !expandedPostId ||
      expandedPostId.startsWith('starter_') ||
      expandedPostId.startsWith('local_')
    ) {
      setComments([]);
      return;
    }
    const unsub = subscribePostComments(expandedPostId, (items) => {
      setComments(items);
    });
    return () => unsub();
  }, [expandedPostId, user]);

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = isDataSaverActive
        ? await resizeImageFileToDataUrl(file, 720, 0.62)
        : await resizeImageFileToDataUrl(file, 1080, 0.82);
      setImagePreview(dataUrl);
      if (isDataSaverActive) {
        onNotify('Photo compressed for cellular Data Saver.');
      }
    } catch {
      onNotify('Could not process that image. Please try another file.');
    }
    e.target.value = '';
  };

  const applySchedulePreset = (offsetMs: number, tomorrowNineAm = false) => {
    let targetMs = Date.now() + offsetMs;
    if (tomorrowNineAm) {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      targetMs = d.getTime();
    }
    setScheduledDateTime(toLocalDateTimeInputValue(targetMs));
    setScheduleError(null);
  };

  const triggerServerCrosspost = async (
    textToShare: string,
    imgToShare?: string,
    opts?: {
      targetFacebook?: boolean;
      targetInstagram?: boolean;
      scheduledPostId?: string;
    }
  ): Promise<VibeCrosspostResponse | null> => {
    try {
      const token = getAuthToken ? await getAuthToken() : null;
      if (!token) return null;
      const res = await fetch(apiUrl('/api/social-links/crosspost'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          postText: textToShare,
          ...(imgToShare ? { imageData: imgToShare } : {}),
          includeVibeLifeLink: socialLinkState?.includeVibeLifeLink ?? true,
          targetFacebook: opts?.targetFacebook ?? crosspostFb,
          targetInstagram: opts?.targetInstagram ?? crosspostIg,
          ...(opts?.scheduledPostId ? { scheduledPostId: opts.scheduledPostId } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as VibeCrosspostResponse | null;
      if (json?.state) {
        onSocialLinkStateUpdated?.(json.state);
      }
      return res.ok && json ? json : null;
    } catch {
      return null;
    }
  };

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeActor) {
      onRequireAuth();
      return;
    }
    if (!postText.trim() && !imagePreview) return;

    let targetScheduledMs: number | undefined;
    if (isScheduling) {
      const parsed = new Date(scheduledDateTime).getTime();
      if (!Number.isFinite(parsed) || parsed <= Date.now() + 30_000) {
        setScheduleError('Please choose a date and time at least 1 minute in the future.');
        return;
      }
      targetScheduledMs = parsed;
      setScheduleError(null);
    }

    if (leakProtectionEnabled && postText.trim()) {
      const scan = scanForPersonalInfoLeaks(postText);
      if (scan.hasLeak) {
        setPostLeakWarning(scan);
        await onReportLeak(
          'post',
          scan.categoriesLabel,
          'blocked',
          `Blocked outgoing feed post containing potential ${scan.categoriesLabel}.`
        );
        return;
      }
    }

    const rawTextSnapshot = postText;
    const rawImgSnapshot = imagePreview;
    const hasLinkedPages = Boolean(socialLinkState?.fbConnected && socialLinkState.pages.length > 0);
    const shouldAutoFb = Boolean(hasLinkedPages && crosspostFb);
    const shouldAutoIg = Boolean(
      socialLinkState?.fbConnected && socialLinkState.selectedIgId && crosspostIg
    );
    const activePlatforms = normalizeSocialPlatforms(selectedSharePlatforms);

    if (user && !isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address first (check your inbox or tap "I Verified — Refresh").');
      return;
    }

    setIsPublishing(true);
    try {
      const shareUrl = socialLinkState?.vibeLifeShareUrl || `${getPublicAppOrigin()}/login`;
      const includeLink = socialLinkState?.includeVibeLifeLink ?? true;
      const fallbackCaption = buildSocialShareCaption(rawTextSnapshot, shareUrl, includeLink);

      const publishVibePostPromise = (async (): Promise<string | null> => {
        if (isVerifiedFirebaseUser(user)) {
          return await createPost(user, rawTextSnapshot, rawImgSnapshot, targetScheduledMs);
        }
        if (authMember) {
          const localId = `local_post_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const localPost: VibePost = {
            id: localId,
            authorId: authMember.uid,
            authorName: authMember.displayName,
            authorInitials: authMember.initials,
            verified: false,
            text: rawTextSnapshot.trim().slice(0, VIBE_LIMITS.POST_TEXT_MAX),
            ...(rawImgSnapshot ? { imageData: rawImgSnapshot } : {}),
            likesCount: 0,
            commentsCount: 0,
            ...(targetScheduledMs ? { scheduledAtMs: targetScheduledMs } : {}),
            visibility: targetScheduledMs ? 'scheduled' : 'public',
            createdAtMs: Date.now(),
          };
          onMemberPostCreated?.(localPost);
          return localId;
        }
        return null;
      })();

      const shouldRunSimultaneousCrosspost = !targetScheduledMs && (shouldAutoFb || shouldAutoIg);
      const crosspostPromise = shouldRunSimultaneousCrosspost
        ? triggerServerCrosspost(rawTextSnapshot, rawImgSnapshot, {
            targetFacebook: shouldAutoFb,
            targetInstagram: shouldAutoIg,
          })
        : Promise.resolve(null);

      const [createdId, cpRes] = await Promise.all([publishVibePostPromise, crosspostPromise]);

      setPostText('');
      setPostLeakWarning(null);
      setImagePreview(undefined);

      if (targetScheduledMs) {
        if (createdId && (shouldAutoFb || shouldAutoIg || crosspostProfile)) {
          const token = getAuthToken ? await getAuthToken() : null;
          if (token) {
            void fetch(apiUrl('/api/social-links/schedule-intent'), {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                postId: createdId,
                targetFacebook: shouldAutoFb,
                targetInstagram: shouldAutoIg,
                targetProfileShare: crosspostProfile,
                includeVibeLifeLink: includeLink,
              }),
            }).catch(() => {});
          }
        }
        setIsScheduling(false);
        setShowScheduledList(true);
        onNotify(`Post scheduled for ${formatScheduledDateTime(targetScheduledMs)}.`);
      } else if (shouldRunSimultaneousCrosspost) {
        if (cpRes) {
          setLastCrosspostSummary({
            fbStatus: cpRes.facebook.status,
            fbUrl: cpRes.facebook.postUrl,
            fbError: cpRes.facebook.error,
            igStatus: cpRes.instagram.status,
            igError: cpRes.instagram.error || cpRes.instagram.detail,
            profileShareUrl: cpRes.profileShareUrl,
            sharedCaption: cpRes.sharedCaption,
            vibeLifeShareUrl: cpRes.vibeLifeShareUrl,
            imageData: rawImgSnapshot,
            platforms: activePlatforms,
          });
          const targetsOk: string[] = [];
          if (cpRes.facebook.status === 'published') targetsOk.push('Facebook Page');
          if (cpRes.instagram.status === 'published') targetsOk.push('Instagram');
          if (targetsOk.length > 0) {
            onNotify(`Posted on VibeLife & cross-posted to ${targetsOk.join(' + ')}!`);
          } else {
            onNotify(
              cpRes.facebook.error ||
                cpRes.instagram.error ||
                'Published on VibeLife — tap a platform below to cross-post.'
            );
          }
        } else {
          setLastCrosspostSummary({
            fbStatus: 'skipped',
            igStatus: 'skipped',
            profileShareUrl: buildPersonalFacebookShareUrl(shareUrl, fallbackCaption),
            sharedCaption: fallbackCaption,
            vibeLifeShareUrl: shareUrl,
            imageData: rawImgSnapshot,
            platforms: activePlatforms,
          });
          onNotify('Published on VibeLife — tap below to cross-post to your social platforms!');
        }
      } else {
        onNotify('Post published to VibeLife! Choose a social platform below to cross-post.');
        if (crosspostProfile || activePlatforms.length > 0) {
          setLastCrosspostSummary({
            fbStatus: 'skipped',
            igStatus: 'skipped',
            profileShareUrl: buildPersonalFacebookShareUrl(shareUrl, fallbackCaption),
            sharedCaption: fallbackCaption,
            vibeLifeShareUrl: shareUrl,
            imageData: rawImgSnapshot,
            platforms: activePlatforms,
          });
        }
      }
    } finally {
      setIsPublishing(false);
    }
  };

  const handleStatusMediaSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (file.type.startsWith('video/')) {
      if (file.size > 20 * 1024 * 1024) {
        onNotify('Story video must be under 20MB.');
        return;
      }
      setIsUploadingStatusMedia(true);
      try {
        const token = getAuthToken ? await getAuthToken() : null;
        const buf = await file.arrayBuffer();
        const res = await fetch(apiUrl('/api/vibes/upload'), {
          method: 'POST',
          headers: {
            'Content-Type': file.type || 'video/mp4',
            'X-File-Mime': file.type || 'video/mp4',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: buf,
        });
        const data = (await res.json().catch(() => null)) as { videoUrl?: string; error?: string } | null;
        if (!res.ok || !data?.videoUrl) {
          onNotify(data?.error || 'Could not upload story video.');
        } else {
          setStatusMedia({ url: data.videoUrl, type: 'video' });
        }
      } catch {
        onNotify('Video upload failed.');
      } finally {
        setIsUploadingStatusMedia(false);
      }
      return;
    }

    try {
      const dataUrl = isDataSaverActive
        ? await resizeImageFileToDataUrl(file, 720, 0.62)
        : await resizeImageFileToDataUrl(file, 1080, 0.8);
      setStatusMedia({ url: dataUrl, type: 'image' });
    } catch {
      onNotify('Could not process that story image.');
    }
  };

  const handleCreateStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeActor) {
      onRequireAuth();
      return;
    }
    if (!statusInput.trim()) return;

    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(statusInput);
      if (scan.hasLeak) {
        setStatusLeakWarning(scan);
        await onReportLeak(
          'status',
          scan.categoriesLabel,
          'blocked',
          `Blocked outgoing 24h status containing potential ${scan.categoriesLabel}.`
        );
        return;
      }
    }

    if (user && !isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before sharing a 24-hour story.');
      return;
    }

    setIsSavingStatus(true);
    try {
      if (isVerifiedFirebaseUser(user)) {
        await createStatus(user, statusInput, statusMedia || undefined);
      } else if (authMember) {
        const cleanText = statusInput.trim().slice(0, VIBE_LIMITS.STATUS_TEXT_MAX);
        onMemberStatusCreated?.({
          id: `local_status_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          authorId: authMember.uid,
          authorName: authMember.displayName,
          authorInitials: authMember.initials,
          text: cleanText,
          ...(statusMedia ? { mediaUrl: statusMedia.url, mediaType: statusMedia.type } : {}),
          visibility: 'public',
          createdAtMs: Date.now(),
          expiresAtMs: Date.now() + 24 * 3600 * 1000,
        });
      }
      setStatusInput('');
      setStatusMedia(null);
      setStatusLeakWarning(null);
      setIsStatusModalOpen(false);
      onNotify('24-hour story updated.');
    } finally {
      setIsSavingStatus(false);
    }
  };

  const handleAddComment = async (post: VibePost) => {
    if (!activeActor) {
      onRequireAuth();
      return;
    }
    const clean = commentInput.trim().slice(0, VIBE_LIMITS.COMMENT_TEXT_MAX);
    if (!clean) return;

    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(clean);
      if (scan.hasLeak) {
        setCommentLeakWarning(scan);
        await onReportLeak(
          'comment',
          scan.categoriesLabel,
          'blocked',
          `Blocked comment containing potential ${scan.categoriesLabel}.`
        );
        return;
      }
    }

    if (user && !isVerifiedFirebaseUser(user) && !post.id.startsWith('starter_') && !post.id.startsWith('local_post_')) {
      onNotify('Please verify your email address before commenting on Cloud posts.');
      return;
    }

    if (post.id.startsWith('starter_') || post.id.startsWith('local_post_') || !isVerifiedFirebaseUser(user)) {
      const newCmt: VibeComment = {
        id: `local_${Date.now()}`,
        postId: post.id,
        authorId: activeActor.uid,
        authorName: activeActor.displayName || 'You',
        text: clean,
        createdAtMs: Date.now(),
      };
      setStarterAddedComments((prev) => ({
        ...prev,
        [post.id]: [...(prev[post.id] || []), newCmt],
      }));
      setCommentInput('');
      return;
    }

    await addPostComment(post.id, user, clean, undefined, post.authorId);
    setCommentInput('');
  };

  const handleSubmitReply = async (post: VibePost, parentComment: VibeComment) => {
    if (!activeActor) {
      onRequireAuth();
      return;
    }
    const clean = replyInput.trim().slice(0, VIBE_LIMITS.COMMENT_TEXT_MAX);
    if (!clean) return;

    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(clean);
      if (scan.hasLeak) {
        setReplyLeakWarning(scan);
        await onReportLeak(
          'comment',
          scan.categoriesLabel,
          'blocked',
          `Blocked reply containing potential ${scan.categoriesLabel}.`
        );
        return;
      }
    }

    if (user && !isVerifiedFirebaseUser(user) && !post.id.startsWith('starter_') && !post.id.startsWith('local_post_')) {
      onNotify('Please verify your email address before replying on Cloud posts.');
      return;
    }

    if (post.id.startsWith('starter_') || post.id.startsWith('local_post_') || !isVerifiedFirebaseUser(user)) {
      const newReply: VibeComment = {
        id: `local_reply_${Date.now()}`,
        postId: post.id,
        authorId: activeActor.uid,
        authorName: activeActor.displayName || 'You',
        text: clean,
        parentCommentId: parentComment.id,
        replyToAuthorName: parentComment.authorName,
        createdAtMs: Date.now(),
      };
      setStarterAddedComments((prev) => ({
        ...prev,
        [post.id]: [...(prev[post.id] || []), newReply],
      }));
      setReplyInput('');
      setReplyLeakWarning(null);
      setReplyingTo(null);
      setCollapsedThreads((prev) => ({ ...prev, [parentComment.id]: false }));
      return;
    }

    await addPostComment(
      post.id,
      user,
      clean,
      {
        parentCommentId: parentComment.id,
        replyToAuthorName: parentComment.authorName,
        parentAuthorId: parentComment.authorId,
      },
      post.authorId
    );
    setReplyInput('');
    setReplyLeakWarning(null);
    setReplyingTo(null);
    setCollapsedThreads((prev) => ({ ...prev, [parentComment.id]: false }));
  };

  const handleSharePost = async (post: VibePost) => {
    const joinUrl = socialLinkState?.vibeLifeShareUrl || `${getPublicAppOrigin()}/login`;
    const shareText = `${post.authorName} on VibeLife: ${post.text || 'Shared a flyer'}\n\nJoin VibeLife: ${joinUrl}`;
    if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(shareText);
        onNotify('Post text + VibeLife join link copied to clipboard.');
        return;
      } catch {
        // Fallback below
      }
    }
    onNotify('Ready to share.');
  };

  const handleCrosspostExistingPost = async (post: VibePost) => {
    setActiveCardSharePostId((prev) => (prev === post.id ? null : post.id));
    if (socialLinkState?.fbConnected && socialLinkState.pages.length > 0 && getAuthToken) {
      setCrosspostingPostId(post.id);
      const cpRes = await triggerServerCrosspost(post.text || '', post.imageData, {
        targetFacebook: true,
        targetInstagram: Boolean(socialLinkState.selectedIgId && socialLinkState.autoCrosspostInstagram),
      });
      setCrosspostingPostId(null);
      if (cpRes) {
        if (cpRes.facebook.status === 'published' || cpRes.instagram.status === 'published') {
          onNotify('Cross-posted to your linked Facebook / Instagram!');
        }
      }
    }
  };

  const handleDeletePost = async (post: VibePost) => {
    if (post.id.startsWith('starter_')) return;
    if (post.id.startsWith('local_post_')) {
      onMemberPostDeleted?.(post.id);
      if (editingPostId === post.id) setEditingPostId(null);
      onNotify('Post removed.');
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before modifying Cloud posts.');
      return;
    }
    try {
      await deletePost(post.id);
      if (editingPostId === post.id) setEditingPostId(null);
      onNotify('Post removed.');
    } catch {
      onNotify('Could not delete that post right now. Please try again.');
    }
  };

  const handleStartEditingPost = (post: VibePost) => {
    setEditingPostId(post.id);
    setEditingPostText(post.text);
    setEditingPostImage(post.imageData);
    setEditingPostRemoveImage(false);
  };

  const handleEditImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = isDataSaverActive
        ? await resizeImageFileToDataUrl(file, 720, 0.62)
        : await resizeImageFileToDataUrl(file, 1080, 0.82);
      setEditingPostImage(dataUrl);
      setEditingPostRemoveImage(false);
    } catch {
      onNotify('Could not process that image.');
    }
    e.target.value = '';
  };

  const handleSavePostEdit = async (post: VibePost) => {
    const cleanText = editingPostText.trim().slice(0, VIBE_LIMITS.POST_TEXT_MAX);
    const hasImageAfterEdit = !editingPostRemoveImage && Boolean(editingPostImage);
    if (!cleanText && !hasImageAfterEdit) {
      onNotify('Please keep text or an image on your post.');
      return;
    }
    if (leakProtectionEnabled && cleanText) {
      const scan = scanForPersonalInfoLeaks(cleanText);
      if (scan.hasLeak) {
        await onReportLeak(
          'post',
          scan.categoriesLabel,
          'blocked',
          `Blocked edited post containing potential ${scan.categoriesLabel}.`
        );
        onNotify(`Potential personal info (${scan.categoriesLabel}) blocked before saving.`);
        return;
      }
    }
    if (post.id.startsWith('local_post_')) {
      onMemberPostUpdated?.(post.id, {
        text: cleanText,
        imageData: editingPostRemoveImage ? undefined : editingPostImage,
      });
      setEditingPostId(null);
      onNotify('Post updated.');
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before editing Cloud posts.');
      return;
    }
    setIsSavingPostEdit(true);
    try {
      await updatePost(post.id, {
        text: cleanText,
        imageData: editingPostRemoveImage
          ? null
          : editingPostImage !== post.imageData
          ? editingPostImage
          : undefined,
      });
      setEditingPostId(null);
      onNotify('Post updated.');
    } catch {
      onNotify('Could not save your edits right now. Please try again.');
    } finally {
      setIsSavingPostEdit(false);
    }
  };

  const handleDeleteComment = async (post: VibePost, comment: VibeComment) => {
    if (comment.id.startsWith('starter_')) return;
    if (
      comment.id.startsWith('local_') ||
      post.id.startsWith('starter_') ||
      post.id.startsWith('local_post_')
    ) {
      setStarterAddedComments((prev) => ({
        ...prev,
        [post.id]: (prev[post.id] || []).filter(
          (c) => c.id !== comment.id && c.parentCommentId !== comment.id
        ),
      }));
      onNotify('Comment removed.');
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      onNotify('Please verify your email address before deleting Cloud comments.');
      return;
    }
    try {
      await deletePostComment(post.id, comment.id);
      onNotify('Comment removed.');
    } catch {
      onNotify('Could not remove comment right now. Please try again.');
    }
  };

  const handlePublishNow = async (post: VibePost) => {
    if (post.id.startsWith('local_post_')) {
      onMemberPostPublished?.(post.id);
    } else {
      if (!isVerifiedFirebaseUser(user)) {
        onNotify('Please verify your email address before publishing scheduled Cloud posts.');
        return;
      }
      await publishScheduledPost(post.id);
    }
    if (socialLinkState?.fbConnected && (socialLinkState.autoCrosspostFacebook || socialLinkState.autoCrosspostInstagram)) {
      const cpRes = await triggerServerCrosspost(post.text, post.imageData, {
        scheduledPostId: post.id,
      });
      if (cpRes?.facebook.status === 'published' || cpRes?.instagram.status === 'published') {
        onNotify('Scheduled post published & cross-posted!');
        return;
      }
    }
    onNotify('Scheduled post published immediately.');
  };

  const renderCommentNode = (
    post: VibePost,
    node: CommentTreeNode,
    depth: number
  ): React.ReactNode => {
    const { comment, replies } = node;
    const isReplyingHere =
      replyingTo?.postId === post.id && replyingTo?.commentId === comment.id;
    const isCollapsed = Boolean(collapsedThreads[comment.id]);
    const canDeleteComment =
      !comment.id.startsWith('starter_') &&
      Boolean(
        isAdmin ||
          (activeActor && comment.authorId === activeActor.uid) ||
          (activeActor && post.authorId === activeActor.uid)
      );

    return (
      <div key={comment.id} className="space-y-2">
        <div className="bg-[#161c2c] border border-[#21293e]/80 rounded-xl px-3 py-2.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#93a0ba] mb-1">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="font-semibold text-[#f4f6fb] truncate">
                {comment.authorName}
              </span>
              {comment.replyToAuthorName && (
                <span className="inline-flex items-center gap-1 text-[11px] text-[#00d2ff]">
                  <CornerDownRight className="w-3 h-3" />
                  <span>@{comment.replyToAuthorName}</span>
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span>{formatRelativeTime(comment.createdAtMs)}</span>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (!activeActor) {
                    onRequireAuth();
                    return;
                  }
                  if (isReplyingHere) {
                    setReplyingTo(null);
                    setReplyInput('');
                    setReplyLeakWarning(null);
                  } else {
                    setReplyingTo({
                      postId: post.id,
                      commentId: comment.id,
                      authorName: comment.authorName,
                    });
                    setReplyInput('');
                    setReplyLeakWarning(null);
                  }
                }}
                className="text-xs font-medium text-[#93a0ba] hover:text-[#00d2ff] inline-flex items-center gap-1 cursor-pointer"
              >
                <CornerDownRight className="w-3.5 h-3.5" />
                <span>{isReplyingHere ? 'Cancel' : 'Reply'}</span>
              </button>
              {canDeleteComment && (
                <button
                  type="button"
                  onClick={() => handleDeleteComment(post, comment)}
                  aria-label="Delete comment"
                  className="text-xs font-medium text-[#93a0ba] hover:text-red-400 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          </div>

          <p className="text-[#e6ebf5] break-words leading-relaxed">{comment.text}</p>

          {replies.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setCollapsedThreads((prev) => ({
                  ...prev,
                  [comment.id]: !prev[comment.id],
                }))
              }
              className="mt-1.5 text-[11px] font-medium text-[#00d2ff] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              {isCollapsed ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>
                    View {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
                  </span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>
                    Hide {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
                  </span>
                </>
              )}
            </button>
          )}
        </div>

        {isReplyingHere && (
          <div className="ml-3 sm:ml-5 pl-3 border-l-2 border-[#00d2ff]/50 space-y-2">
            {replyLeakWarning && (
              <div
                role="alert"
                className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-2.5 text-xs text-amber-200 space-y-2"
              >
                <div className="flex items-center gap-2 font-semibold text-amber-300">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    Potential leak detected ({replyLeakWarning.categoriesLabel})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setReplyInput(replyLeakWarning.redactedText);
                      await onReportLeak(
                        'comment',
                        replyLeakWarning.categoriesLabel,
                        'redacted',
                        `Redacted ${replyLeakWarning.categoriesLabel} from reply draft.`
                      );
                      setReplyLeakWarning(null);
                    }}
                    className="min-h-[30px] px-2.5 rounded-lg bg-amber-400 text-[#050811] font-semibold cursor-pointer"
                  >
                    Redact &amp; Protect
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplyLeakWarning(null)}
                    className="min-h-[30px] px-2.5 rounded-lg border border-amber-500/40 text-amber-200 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={replyInput}
                onChange={(e) => {
                  setReplyInput(e.target.value);
                  if (replyLeakWarning) setReplyLeakWarning(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSubmitReply(post, comment);
                  }
                }}
                maxLength={VIBE_LIMITS.COMMENT_TEXT_MAX}
                placeholder={`Reply to ${comment.authorName}...`}
                autoFocus
                className="flex-1 min-h-[40px] bg-[#101420] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-xs sm:text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
              />
              <button
                type="button"
                onClick={() => handleSubmitReply(post, comment)}
                disabled={!replyInput.trim()}
                aria-label={`Send reply to ${comment.authorName}`}
                className="min-w-[40px] min-h-[40px] px-3 rounded-xl bg-[#00d2ff] text-[#050811] font-semibold text-xs inline-flex items-center justify-center hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {replies.length > 0 && !isCollapsed && (
          <div
            className={
              depth < 3
                ? 'ml-3 sm:ml-5 pl-3 border-l-2 border-[#21293e] space-y-2'
                : 'space-y-2'
            }
          >
            {replies.map((child) => renderCommentNode(post, child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const normalizedSearch = feedSearchQuery.trim().toLowerCase();
  const visibleFeedPosts = posts.filter((post) => {
    if (feedFilter === 'photos' && !post.imageData) return false;
    if (normalizedSearch) {
      const hay = `${post.authorName} ${post.text || ''}`.toLowerCase();
      if (!hay.includes(normalizedSearch)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-5">
      {/* 24h Stories Strip (visible on < xl viewports where Right Rail is hidden) */}
      <section aria-label="24-hour stories" className="xl:hidden pb-4 border-b border-[#1C2942]">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-[#8EA3C7]">24-Hour Stories</h2>
          <span className="text-xs text-[#8EA3C7] font-mono-tabular">
            {statuses.length} active
          </span>
        </div>
        <div className="flex gap-4 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => {
              if (!activeActor) {
                onRequireAuth();
              } else {
                setIsStatusModalOpen(true);
              }
            }}
            className="flex flex-col items-center gap-1.5 min-w-[68px] shrink-0 group cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F5C542]"
          >
            <div className="w-15 h-15 rounded-full border border-dashed border-[#F5C542]/80 bg-[#0D1829] flex items-center justify-center text-[#F5C542] group-hover:bg-[#13223A] transition-colors">
              <Plus className="w-5 h-5" />
            </div>
            <span className="text-xs text-[#f4f6fb] font-medium truncate max-w-[68px]">
              Add Story
            </span>
          </button>

          {statuses.map((status) => (
            <button
              key={status.id}
              type="button"
              onClick={() => setViewingStatus(status)}
              className="flex flex-col items-center gap-1 min-w-[72px] shrink-0 group cursor-pointer focus-visible:outline-2 focus-visible:outline-[#F5C542]"
            >
              <div className="w-15 h-15 rounded-full p-[2px] bg-gradient-to-tr from-[#F5C542] to-[#10B981]">
                <div className="w-full h-full rounded-full bg-[#0D1829] border-2 border-[#070E1A] flex items-center justify-center font-display font-bold text-sm text-[#f4f6fb] group-hover:bg-[#13223A] transition-colors overflow-hidden">
                  {status.mediaUrl && status.mediaType === 'image' ? (
                    <img
                      src={status.mediaUrl}
                      alt={status.authorName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    status.authorInitials
                  )}
                </div>
              </div>
              <span className="text-xs text-[#93A6C4] group-hover:text-[#f4f6fb] truncate max-w-[72px] transition-colors">
                {status.authorName}
              </span>
              <StatusReactionLine
                statusId={status.id}
                userId={isVerifiedFirebaseUser(user) ? user.uid : null}
              />
            </button>
          ))}
        </div>
      </section>

      {/* Active Live Broadcasts Quick Jump */}
      {liveSessions.length > 0 && onJoinLive && feedFilter === 'posts' && (
        <section
          aria-label="Live broadcasts happening now"
          className="bg-[#131C30] border border-[#1C2942] rounded-2xl p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#f4f6fb]">
              <Radio className="w-4 h-4 text-rose-400" />
              <span>Live Now ({liveSessions.length})</span>
            </div>
            <span className="text-[#8EA3C7]">Watch as spectator or request to participate</span>
          </div>
          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-0.5">
            {liveSessions.slice(0, 4).map((live) => (
              <button
                key={live.id}
                type="button"
                onClick={() => onJoinLive(live.id)}
                className="min-w-[230px] max-w-[260px] shrink-0 text-left bg-[#0B1220] border border-[#1C2942] hover:border-[#3B82F6] rounded-xl p-3 space-y-1 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-rose-400">LIVE · {live.hostName}</span>
                  <span className="text-[#8EA3C7] font-mono-tabular">
                    {live.spectatorCount} watching
                  </span>
                </div>
                <div className="text-xs font-semibold text-[#f4f6fb] truncate">
                  {live.title}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Sleek Inline Post Composer ("What's on your mind?") */}
      <form
        onSubmit={handlePublishPost}
        className="bg-[#131C30] border border-[#1C2942] rounded-2xl p-3.5 sm:p-4 space-y-3"
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#F5C542] to-[#3B82F6] text-[#080E1A] font-display font-bold text-xs flex items-center justify-center shrink-0">
            {activeActor ? activeActor.initials : 'VL'}
          </div>
          <label htmlFor="post-composer" className="sr-only">
            Share a post or flyer
          </label>
          <input
            id="post-composer"
            type="text"
            value={postText}
            onFocus={() => setIsComposerExpanded(true)}
            onChange={(e) => {
              setPostText(e.target.value);
              if (!isComposerExpanded) setIsComposerExpanded(true);
              if (postLeakWarning) setPostLeakWarning(null);
            }}
            maxLength={VIBE_LIMITS.POST_TEXT_MAX}
            placeholder={
              activeActor
                ? "What's on your mind? Add #hashtags to trend..."
                : "What's on your mind? Log in to share posts..."
            }
            className="flex-1 min-w-0 bg-transparent text-sm text-[#f4f6fb] placeholder-[#7C91B6] outline-none"
          />

          <div className="flex items-center gap-1 shrink-0">
            <label
              title="Add Photo or Flyer"
              className="w-8 h-8 rounded-lg hover:bg-[#19243D] text-[#8EA3C7] hover:text-[#3B82F6] flex items-center justify-center cursor-pointer transition-colors"
            >
              <ImagePlus className="w-4 h-4" />
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  setIsComposerExpanded(true);
                  void handleImageSelect(e);
                }}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                if (!activeActor) {
                  onRequireAuth();
                } else {
                  setIsStatusModalOpen(true);
                }
              }}
              title="Share 24h Story"
              aria-label="Share 24h Story"
              className="w-8 h-8 rounded-lg hover:bg-[#19243D] text-[#8EA3C7] hover:text-[#F5C542] flex items-center justify-center cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (onOpenVideoRoom) onOpenVideoRoom();
                else setIsComposerExpanded((p) => !p);
              }}
              title="Open Group Video Room"
              aria-label="Open Group Video Room"
              className="w-8 h-8 rounded-lg hover:bg-[#19243D] text-[#8EA3C7] hover:text-[#00D2FF] flex items-center justify-center cursor-pointer transition-colors"
            >
              <Radio className="w-4 h-4" />
            </button>
            {!isComposerExpanded && (
              <button
                type="button"
                onClick={() => setIsComposerExpanded(true)}
                className="hidden sm:inline-flex h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold items-center cursor-pointer transition-colors"
              >
                Compose
              </button>
            )}
          </div>
        </div>

        {postLeakWarning && (
          <div
            role="alert"
            className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3.5 text-xs text-amber-200 space-y-2.5"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-amber-300">
                  Potential personal information leak detected ({postLeakWarning.categoriesLabel})
                </p>
                <p className="text-[#d6deee] mt-0.5">
                  Publishing sensitive personal details publicly can expose your account.
                  Redact them automatically before posting.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  setPostText(postLeakWarning.redactedText);
                  await onReportLeak(
                    'post',
                    postLeakWarning.categoriesLabel,
                    'redacted',
                    `Redacted ${postLeakWarning.categoriesLabel} from post draft.`
                  );
                  setPostLeakWarning(null);
                  onNotify('Sensitive details redacted.');
                }}
                className="min-h-[36px] px-3 rounded-lg bg-amber-400 text-[#050811] font-semibold cursor-pointer"
              >
                Redact &amp; Protect
              </button>
              <button
                type="button"
                onClick={() => setPostLeakWarning(null)}
                className="min-h-[36px] px-3 rounded-lg border border-amber-500/40 text-amber-200 cursor-pointer"
              >
                Edit Manually
              </button>
            </div>
          </div>
        )}

        {imagePreview && (
          <div className="relative rounded-xl overflow-hidden border border-[#21293e] bg-[#07090f]">
            <img
              src={imagePreview}
              alt="Selected upload preview"
              referrerPolicy="no-referrer"
              className="w-full max-h-64 object-cover"
            />
            <button
              type="button"
              onClick={() => setImagePreview(undefined)}
              aria-label="Remove attached photo"
              className="absolute top-2 right-2 min-w-[40px] min-h-[40px] rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-black cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Post Scheduling Picker */}
        {isScheduling && (
          <div className="rounded-xl bg-[#161c2c] border border-[#00d2ff]/40 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#00d2ff]">
                <CalendarClock className="w-4 h-4" />
                <span>Schedule Post for Future Date &amp; Time</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsScheduling(false);
                  setScheduleError(null);
                }}
                className="text-xs text-[#93a0ba] hover:text-white cursor-pointer"
              >
                Clear
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <label htmlFor="post-schedule-datetime" className="sr-only">
                Scheduled date and time
              </label>
              <input
                id="post-schedule-datetime"
                type="datetime-local"
                value={scheduledDateTime}
                min={toLocalDateTimeInputValue(Date.now() + 60_000)}
                onChange={(e) => {
                  setScheduledDateTime(e.target.value);
                  setScheduleError(null);
                }}
                className="min-h-[40px] bg-[#101420] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-xs sm:text-sm text-[#f4f6fb] font-mono-tabular outline-none"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applySchedulePreset(15 * 60 * 1000)}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#101420] border border-[#21293e] hover:border-[#00d2ff] text-xs text-[#c7d0e2] cursor-pointer"
                >
                  +15 min
                </button>
                <button
                  type="button"
                  onClick={() => applySchedulePreset(60 * 60 * 1000)}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#101420] border border-[#21293e] hover:border-[#00d2ff] text-xs text-[#c7d0e2] cursor-pointer"
                >
                  +1 hour
                </button>
                <button
                  type="button"
                  onClick={() => applySchedulePreset(0, true)}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#101420] border border-[#21293e] hover:border-[#00d2ff] text-xs text-[#c7d0e2] cursor-pointer"
                >
                  Tomorrow 09:00
                </button>
              </div>
            </div>

            {scheduleError && (
              <p className="text-xs text-red-400" role="alert">
                {scheduleError}
              </p>
            )}
          </div>
        )}

        {(isComposerExpanded || Boolean(imagePreview) || isScheduling) && (
          <>
            {/* Cross-Post to Facebook & Social Media Strip */}
            <div className="rounded-xl bg-[#0B1220] border border-[#1C2942] px-3 py-2.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Share2 className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
                  <span className="text-xs font-semibold text-[#f4f6fb] truncate">
                    {socialLinkState?.fbConnected && socialLinkState.selectedPageName
                      ? `Cross-posting with: ${socialLinkState.selectedPageName}`
                      : 'Cross-post to Facebook & Social Media'}
                  </span>
                </div>
                {onOpenSocialLinkModal && (
                  <button
                    type="button"
                    onClick={onOpenSocialLinkModal}
                    className="text-[11px] font-semibold text-[#3B82F6] hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Link2 className="w-3 h-3" />
                    <span>
                      {socialLinkState?.fbConnected ? 'Manage Social Links' : 'Configure Platforms & FB'}
                    </span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {SOCIAL_PLATFORM_CATALOG.map((plat) => {
                  const isSelected = selectedSharePlatforms.includes(plat.id);
                  return (
                    <button
                      key={plat.id}
                      type="button"
                      onClick={() => toggleComposerPlatform(plat.id)}
                      aria-pressed={isSelected}
                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                        isSelected
                          ? plat.activeClass
                          : 'bg-[#131C30] border-[#1C2942] text-[#8EA3C7] hover:text-[#f4f6fb]'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3 shrink-0" />}
                      <span>{plat.shortLabel}</span>
                    </button>
                  );
                })}

                {socialLinkState?.fbConnected && socialLinkState.pages.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setCrosspostFb((prev) => !prev)}
                    aria-pressed={crosspostFb}
                    className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      crosspostFb
                        ? 'bg-[#1877F2]/20 border-[#1877F2]/60 text-[#7cc0ff]'
                        : 'bg-[#131C30] border-[#1C2942] text-[#8EA3C7]'
                    }`}
                  >
                    {crosspostFb && <Check className="w-3 h-3" />}
                    <span>
                      {crosspostFb
                        ? `Auto-Post: ${socialLinkState.selectedPageName || 'FB Page'}`
                        : 'Auto FB Page (Off)'}
                    </span>
                  </button>
                ) : (
                  onOpenSocialLinkModal && (
                    <button
                      type="button"
                      onClick={onOpenSocialLinkModal}
                      className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border border-emerald-500/45 bg-emerald-500/10 text-emerald-300 hover:border-[#3B82F6] hover:text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Check className="w-3 h-3" />
                      <span>FB Quick-Link: Ready</span>
                    </button>
                  )
                )}

                {socialLinkState?.selectedIgId && (
                  <button
                    type="button"
                    onClick={() => setCrosspostIg((prev) => !prev)}
                    aria-pressed={crosspostIg}
                    className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      crosspostIg
                        ? 'bg-pink-500/20 border-pink-500/60 text-pink-200'
                        : 'bg-[#131C30] border-[#1C2942] text-[#8EA3C7]'
                    }`}
                  >
                    <Instagram className="w-3 h-3" />
                    <span>@{socialLinkState.selectedIgUsername}</span>
                  </button>
                )}

                <a
                  href={
                    isSafeHttpUrl(socialLinkState?.fbProfileUrl)
                      ? socialLinkState!.fbProfileUrl
                      : DEFAULT_FACEBOOK_PROFILE_URL
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold bg-[#1877F2]/15 border border-[#1877F2]/45 text-[#7cc0ff] hover:text-white inline-flex items-center gap-1"
                >
                  <span>FB Profile</span>
                  <ExternalLink className="w-3 h-3" />
                </a>

                <span className="text-[11px] text-[#8EA3C7] ml-auto">
                  {(socialLinkState?.includeVibeLifeLink ?? true)
                    ? '+ VibeLife link attached'
                    : 'No invite link'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#1C2942]">
              <div className="flex flex-wrap items-center gap-1">
                <label className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-xl text-xs font-medium text-[#3B82F6] hover:bg-[#19243D] cursor-pointer transition-colors">
                  <ImagePlus className="w-4 h-4" />
                  <span>Photo / Flyer</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageSelect}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setPostText(VIBELIFE_SLOGAN_TEXT);
                    if (postLeakWarning) setPostLeakWarning(null);
                    onNotify('VibeLife slogan loaded — tap Post to share!');
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-xl text-xs font-medium text-[#C7D4EA] hover:text-[#3B82F6] hover:bg-[#19243D] transition-colors cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#3B82F6]" />
                  <span>Slogan</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!activeActor) {
                      onRequireAuth();
                      return;
                    }
                    setIsScheduling((prev) => {
                      const next = !prev;
                      if (next) {
                        setScheduledDateTime(
                          toLocalDateTimeInputValue(Date.now() + 15 * 60 * 1000)
                        );
                        setScheduleError(null);
                      }
                      return next;
                    });
                  }}
                  aria-pressed={isScheduling}
                  className={`inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                    isScheduling
                      ? 'bg-[#3B82F6]/15 text-[#3B82F6] border border-[#3B82F6]/50'
                      : 'text-[#8EA3C7] hover:text-[#F4F6FB] hover:bg-[#19243D]'
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>Schedule</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAdCreatorOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-xl text-xs font-medium text-[#F5C542] hover:bg-[#19243D] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                  <span>Free Promo</span>
                </button>

                {onOpenVerification && (
                  <button
                    type="button"
                    onClick={() => onOpenVerification('user')}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-xl text-xs font-medium text-[#00d2ff] hover:bg-[#19243D] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <BadgeCheck className="w-3.5 h-3.5" />
                    <span>
                      {authMember && verifiedUserIds.includes(authMember.uid)
                        ? 'Verified'
                        : 'Verify Free'}
                    </span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {!postText.trim() && !imagePreview && !isScheduling && (
                  <button
                    type="button"
                    onClick={() => setIsComposerExpanded(false)}
                    className="min-h-[38px] px-3 rounded-xl text-xs font-medium text-[#8EA3C7] hover:text-white cursor-pointer"
                  >
                    Collapse
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isPublishing || (!postText.trim() && !imagePreview)}
                  className="min-h-[38px] px-5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white font-semibold text-xs inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isScheduling && <CalendarClock className="w-3.5 h-3.5" />}
                  <span>
                    {isPublishing
                      ? isScheduling
                        ? 'Scheduling...'
                        : 'Posting...'
                      : isScheduling
                      ? 'Schedule Post'
                      : 'Post'}
                  </span>
                </button>
              </div>
            </div>
          </>
        )}
      </form>

      {/* Post-Publish Multi-Platform Cross-Post Hub */}
      {lastCrosspostSummary && (
        <div className="bg-[#101420] border border-[#00d2ff]/45 rounded-2xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-bold text-[#00d2ff] uppercase tracking-wider">
                Cross-Post to Facebook &amp; Social Media
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                {lastCrosspostSummary.fbStatus === 'published' && (
                  <span className="text-emerald-400 font-semibold">
                    ✓ Auto-posted to Facebook Page
                  </span>
                )}
                {lastCrosspostSummary.fbStatus === 'failed' && lastCrosspostSummary.fbError && (
                  <span className="text-amber-300">
                    FB Page: {lastCrosspostSummary.fbError}
                  </span>
                )}
                {lastCrosspostSummary.igStatus === 'published' && (
                  <span className="text-pink-300 font-semibold">
                    ✓ Auto-posted to Instagram
                  </span>
                )}
                {lastCrosspostSummary.igStatus === 'failed' && lastCrosspostSummary.igError && (
                  <span className="text-amber-300">
                    Instagram: {lastCrosspostSummary.igError}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLastCrosspostSummary(null)}
              aria-label="Dismiss cross-post share bar"
              className="text-[#93a0ba] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {lastCrosspostSummary.fbStatus !== 'published' && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(lastCrosspostSummary.sharedCaption);
                  } catch {
                    // Ignore clipboard permission errors
                  }
                  const outcome = await triggerNativeSocialShare({
                    title: 'VibeLife Post',
                    text: lastCrosspostSummary.sharedCaption,
                    url: lastCrosspostSummary.vibeLifeShareUrl,
                    imageData: lastCrosspostSummary.imageData,
                  });
                  if (outcome === 'shared') {
                    onNotify('Shared directly from VibeLife!');
                  } else if (outcome === 'unsupported') {
                    onNotify('Caption copied! Tap Facebook below to paste and publish.');
                  }
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#1877F2] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer shadow-sm"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Send to Facebook App (with Photo)</span>
              </button>
            )}

            {SOCIAL_PLATFORM_CATALOG.filter((p) =>
              lastCrosspostSummary.platforms.includes(p.id)
            ).map((plat) => {
              if (plat.id === 'instagram') {
                return (
                  <button
                    key={plat.id}
                    type="button"
                    onClick={async () => {
                      const shared = await triggerNativeSocialShare({
                        title: 'VibeLife Post',
                        text: lastCrosspostSummary.sharedCaption,
                        url: lastCrosspostSummary.vibeLifeShareUrl,
                        imageData: lastCrosspostSummary.imageData,
                      });
                      if (shared !== 'unsupported') return;
                      try {
                        await navigator.clipboard.writeText(lastCrosspostSummary.sharedCaption);
                        onNotify('Caption copied! Opening Instagram — paste it in your new post.');
                      } catch {
                        onNotify('Opening Instagram...');
                      }
                      window.location.assign('https://www.instagram.com/');
                    }}
                    className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${plat.buttonClass}`}
                  >
                    <Instagram className="w-3.5 h-3.5" />
                    <span>Instagram</span>
                  </button>
                );
              }
              const targetUrl = buildPlatformShareUrl(
                plat.id,
                lastCrosspostSummary.vibeLifeShareUrl,
                lastCrosspostSummary.sharedCaption
              );
              if (!targetUrl) return null;
              return (
                <a
                  key={plat.id}
                  href={targetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    navigator.clipboard
                      ?.writeText(lastCrosspostSummary.sharedCaption)
                      .then(() => {
                        if (plat.id === 'facebook') {
                          onNotify('Post text copied! Paste if needed in Facebook.');
                        }
                      })
                      .catch(() => {});
                  }}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${plat.buttonClass}`}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{plat.shortLabel}</span>
                </a>
              );
            })}

            <button
              type="button"
              onClick={async () => {
                const outcome = await triggerNativeSocialShare({
                  title: 'VibeLife Post',
                  text: lastCrosspostSummary.sharedCaption,
                  url: lastCrosspostSummary.vibeLifeShareUrl,
                  imageData: lastCrosspostSummary.imageData,
                });
                if (outcome === 'shared') {
                  onNotify('Shared to your chosen app!');
                } else if (outcome === 'unsupported') {
                  try {
                    await navigator.clipboard.writeText(lastCrosspostSummary.sharedCaption);
                    onNotify('Caption & VibeLife link copied — paste into TikTok, IG, or any app!');
                  } catch {
                    onNotify('Use the platform buttons above to share directly.');
                  }
                }
              }}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share via Phone Apps (TikTok, IG, FB)</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(lastCrosspostSummary.sharedCaption);
                  onNotify('Post caption + VibeLife link copied!');
                } catch {
                  onNotify('Copy failed.');
                }
              }}
              className="min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-[#00d2ff]" />
              <span>Copy Caption</span>
            </button>

            <a
              href={
                isSafeHttpUrl(socialLinkState?.fbProfileUrl)
                  ? socialLinkState!.fbProfileUrl
                  : DEFAULT_FACEBOOK_PROFILE_URL
              }
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#1877F2]/45 hover:border-[#00d2ff] text-xs font-semibold text-[#7cc0ff] inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>My Facebook Profile</span>
            </a>

            {isSafeHttpUrl(lastCrosspostSummary.fbUrl) && (
              <a
                href={lastCrosspostSummary.fbUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>View Facebook Page Post</span>
              </a>
            )}
          </div>
        </div>
      )}

      {/* VibeLife Signature Element: VibePulse Unified Dual-Stage (top when Trending tab active) */}
      {feedFilter === 'trending' && pulseStageSection}

      {/* Author's Scheduled Posts Queue */}
      {activeActor && scheduledPosts.length > 0 && (
        <section
          aria-label="Scheduled posts"
          className="bg-[#101420] border border-[#00d2ff]/40 rounded-2xl p-4 space-y-3"
        >
          <button
            type="button"
            onClick={() => setShowScheduledList((prev) => !prev)}
            className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-sm font-display font-bold text-[#00d2ff]">
              <CalendarClock className="w-4 h-4" />
              <span>Scheduled Posts ({scheduledPosts.length})</span>
            </div>
            {showScheduledList ? (
              <ChevronUp className="w-4 h-4 text-[#93a0ba]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#93a0ba]" />
            )}
          </button>

          {showScheduledList && (
            <div className="space-y-2.5">
              {scheduledPosts.map((sp) => (
                <div
                  key={sp.id}
                  className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs font-mono-tabular font-semibold text-[#f5c542]">
                      Scheduled for{' '}
                      {sp.scheduledAtMs
                        ? formatScheduledDateTime(sp.scheduledAtMs)
                        : 'Upcoming'}
                    </div>
                    {sp.text && (
                      <p className="text-sm text-[#e6ebf5] line-clamp-2 break-words">
                        {sp.text}
                      </p>
                    )}
                    {sp.imageData && !sp.text && (
                      <p className="text-xs text-[#93a0ba]">Photo / flyer attached</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePublishNow(sp)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-semibold hover:opacity-90 cursor-pointer"
                    >
                      Publish Now
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePost(sp)}
                      aria-label="Cancel scheduled post"
                      className="min-h-[36px] px-3 rounded-lg border border-[#21293e] text-xs text-red-300 hover:bg-red-500/10 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Published Community Promos (highlighted in Saved / Promos tab or after feed) */}
      {feedFilter === 'saved' && (
        ads.length > 0 ? (
          <section aria-label="Community promos" className="space-y-4">
            {ads.map((ad) => (
              <SponsoredAdCard
                key={ad.id}
                ad={ad}
                canDelete={Boolean(
                  authMember && (isAdmin || ad.ownerId === authMember.uid)
                )}
                isOwnerVerified={verifiedUserIds.includes(ad.ownerId)}
                onTrackClick={(item) => onTrackAdClick?.(item)}
                onDelete={(item) => onDeleteAd?.(item)}
                onNavigateInternal={onNavigatePath}
              />
            ))}
          </section>
        ) : (
          <div className="bg-[#131C30] border border-[#1C2942] rounded-2xl p-8 text-center space-y-3">
            <div className="font-display font-semibold text-sm text-[#F4F6FB]">
              No community promos published yet
            </div>
            <p className="text-xs text-[#8EA3C7]">
              Create a free 9:16 promo card to showcase your page, room, or business.
            </p>
            <button
              type="button"
              onClick={() => setIsAdCreatorOpen(true)}
              className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold cursor-pointer"
            >
              Create Free Promo
            </button>
          </div>
        )
      )}

      {/* Community Posts Feed */}
      {feedFilter !== 'saved' && (
        <div className="space-y-4">
          {visibleFeedPosts.length === 0 ? (
            <div className="bg-[#131C30] border border-[#1C2942] rounded-2xl p-8 text-center space-y-2">
              <div className="font-display font-semibold text-sm text-[#F4F6FB]">
                {feedFilter === 'photos'
                  ? 'No photo posts match yet'
                  : 'No posts match your search'}
              </div>
              <p className="text-xs text-[#8EA3C7]">
                {feedFilter === 'photos'
                  ? 'Share a photo or flyer above to see it in the Photos gallery.'
                  : 'Try another keyword or share a new post above.'}
              </p>
            </div>
          ) : (
            visibleFeedPosts.map((post) => {
              const isLiked = Boolean(likedMap[post.id]);
              const isOwner = Boolean(
                (user && post.authorId === user.uid) || (authMember && post.authorId === authMember.uid)
              );
              const isVerifiedAuthor = post.verified || verifiedUserIds.includes(post.authorId);
              const isExpanded = expandedPostId === post.id;
              const isStarterPost = post.id.startsWith('starter_');
              const isLocalPost = post.id.startsWith('local_post_');
              const useLocalComments = isStarterPost || isLocalPost;
              const activeComments = useLocalComments
                ? [
                    ...(STARTER_COMMENTS[post.id] || []),
                    ...(starterAddedComments[post.id] || []),
                  ]
                : isExpanded
                ? comments
                : [];
              const displayedCommentCount = useLocalComments
                ? (STARTER_COMMENTS[post.id]?.length || 0) +
                  (starterAddedComments[post.id]?.length || 0)
                : post.commentsCount;
              const commentTree = isExpanded ? buildCommentTree(activeComments) : [];
              const cardShareUrl = socialLinkState?.vibeLifeShareUrl || `${getPublicAppOrigin()}/login`;
              const cardShareCaption = buildSocialShareCaption(
                post.text || '',
                cardShareUrl,
                socialLinkState?.includeVibeLifeLink ?? true
              );
              const isCardShareOpen = activeCardSharePostId === post.id;

              return (
                <article
                  key={post.id}
                  className="bg-[#131C30] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2563EB] to-[#00D2FF] text-white font-display font-bold text-sm flex items-center justify-center shrink-0">
                        {post.authorInitials}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-[15px] text-[#f4f6fb] truncate">
                            {post.authorName}
                          </span>
                          {isVerifiedAuthor && (
                            <VerifiedBadgeIcon kind="user" sizeClass="w-4 h-4" />
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-[#8EA3C7]">
                          <span>
                            {formatRelativeTime(post.scheduledAtMs ?? post.createdAtMs)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{post.scheduledAtMs ? 'Scheduled Drop' : 'Feed'}</span>
                        </div>
                      </div>
                    </div>

                {(isOwner || (isAdmin && !isStarterPost)) && !isStarterPost && (
                  <div className="flex items-center gap-1 shrink-0">
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() =>
                          editingPostId === post.id
                            ? setEditingPostId(null)
                            : handleStartEditingPost(post)
                        }
                        aria-label="Edit post"
                        className="min-w-[40px] min-h-[40px] rounded-xl text-[#93A6C4] hover:text-[#00d2ff] hover:bg-[#13223A] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeletePost(post)}
                      aria-label="Delete post"
                      className="min-w-[40px] min-h-[40px] rounded-xl text-[#93A6C4] hover:text-red-400 hover:bg-[#13223A] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              {editingPostId === post.id ? (
                <div className="rounded-xl bg-[#0D1829] border border-[#00d2ff]/45 p-3.5 space-y-3">
                  <textarea
                    value={editingPostText}
                    onChange={(e) => setEditingPostText(e.target.value)}
                    maxLength={VIBE_LIMITS.POST_TEXT_MAX}
                    rows={3}
                    placeholder="Update your post..."
                    className="w-full bg-[#13223A] border border-[#1E3252] focus:border-[#00d2ff] rounded-xl p-3 text-sm text-[#f4f6fb] placeholder-[#71809e] resize-none outline-none"
                  />
                  {!editingPostRemoveImage && editingPostImage && (
                    <div className="relative rounded-xl overflow-hidden border border-[#1E3252] bg-[#070E1A]">
                      <img
                        src={editingPostImage}
                        alt="Edited post preview"
                        className="w-full max-h-56 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPostRemoveImage(true);
                          setEditingPostImage(undefined);
                        }}
                        className="absolute top-2 right-2 px-2.5 py-1 rounded-lg bg-black/75 text-xs text-rose-200 hover:text-white cursor-pointer"
                      >
                        Remove photo
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="min-h-[36px] px-3 rounded-lg bg-[#13223A] border border-[#1E3252] hover:border-[#00d2ff] text-xs font-medium text-[#c7d0e2] inline-flex items-center gap-1.5 cursor-pointer">
                      <ImagePlus className="w-3.5 h-3.5 text-[#00d2ff]" />
                      <span>{editingPostImage ? 'Replace Photo' : 'Add Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleEditImageSelect}
                        className="hidden"
                      />
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingPostId(null)}
                        className="min-h-[36px] px-3 rounded-lg border border-[#1E3252] text-xs font-medium text-[#93A6C4] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isSavingPostEdit}
                        onClick={() => handleSavePostEdit(post)}
                        className="min-h-[36px] px-4 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-bold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isSavingPostEdit ? 'Saving...' : 'Save Changes'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {post.text && (
                    <p className="text-[15px] leading-relaxed text-[#e6ebf5] whitespace-pre-wrap break-words">
                      {onSelectHashtag
                        ? post.text.split(/(#[a-zA-Z0-9_]{2,40})/g).map((part, idx) =>
                            /^#[a-zA-Z0-9_]{2,40}$/.test(part) ? (
                              <button
                                key={`${post.id}_tag_${idx}`}
                                type="button"
                                onClick={() => onSelectHashtag(part)}
                                className="text-[#F5C542] hover:underline font-semibold cursor-pointer"
                              >
                                {part}
                              </button>
                            ) : (
                              <React.Fragment key={`${post.id}_txt_${idx}`}>{part}</React.Fragment>
                            )
                          )
                        : post.text}
                    </p>
                  )}

                  {post.imageData && !brokenImages[post.id] && (
                    <div className="rounded-xl overflow-hidden border border-[#1E3252] bg-[#070E1A]">
                      <img
                        src={post.imageData}
                        alt={`Post media by ${post.authorName}`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [post.id]: true }))
                        }
                        className="w-full max-h-[380px] object-cover"
                      />
                    </div>
                  )}
                </>
              )}

              {/* Social Reaction Picker & Counts (7 Facebook-style reactions) */}
              <div className="pt-1">
                <ReactionBar
                  user={user}
                  targetCollection="posts"
                  targetId={post.id}
                  recipientId={post.authorId}
                  targetLabel={post.text || 'your post'}
                  quickReactionIds={['like', 'love', 'care']}
                  showTotalSummary
                  onRequireAuth={onRequireAuth}
                  onLocalReaction={(emoji) =>
                    onNotify(`Reacted ${emoji} to ${post.authorName}'s post`)
                  }
                  onError={onNotify}
                />
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-between gap-1 pt-2 border-t border-[#21293e]">
                <button
                  type="button"
                  onClick={() => onToggleLike(post)}
                  className={`min-h-[44px] px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                    isLiked
                      ? 'text-[#f5c542] bg-[#f5c542]/10'
                      : 'text-[#93a0ba] hover:text-[#f4f6fb] hover:bg-[#161c2c]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`} />
                  <span className="font-mono-tabular">
                    {post.likesCount} {post.likesCount === 1 ? 'Like' : 'Likes'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setExpandedPostId(isExpanded ? null : post.id);
                    if (replyingTo?.postId === post.id && isExpanded) {
                      setReplyingTo(null);
                    }
                  }}
                  className="min-h-[44px] px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#93a0ba] hover:text-[#f4f6fb] hover:bg-[#161c2c] transition-colors cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span className="font-mono-tabular">
                    {displayedCommentCount}{' '}
                    {displayedCommentCount === 1 ? 'Comment' : 'Comments'}
                  </span>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={crosspostingPostId === post.id}
                    onClick={() => handleCrosspostExistingPost(post)}
                    aria-expanded={isCardShareOpen}
                    className={`min-h-[44px] px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                      isCardShareOpen
                        ? 'bg-[#00d2ff]/15 text-[#00d2ff]'
                        : 'text-[#00d2ff] hover:bg-[#161c2c]'
                    }`}
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>
                      {crosspostingPostId === post.id ? 'Posting...' : 'Cross-Post'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSharePost(post)}
                    className="min-h-[44px] px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#93a0ba] hover:text-[#f4f6fb] hover:bg-[#161c2c] transition-colors cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    <span>Copy</span>
                  </button>
                </div>
              </div>

              {isCardShareOpen && (
                <div className="rounded-xl bg-[#161c2c] border border-[#00d2ff]/35 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#00d2ff]">
                      Cross-Post to Social Media
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveCardSharePostId(null)}
                      aria-label="Close post cross-post tray"
                      className="text-[#93a0ba] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {SOCIAL_PLATFORM_CATALOG.filter((p) =>
                      selectedSharePlatforms.includes(p.id)
                    ).map((plat) => {
                      if (plat.id === 'instagram') {
                        return (
                          <button
                            key={plat.id}
                            type="button"
                            onClick={async () => {
                              const outcome = await triggerNativeSocialShare({
                                title: `${post.authorName} on VibeLife`,
                                text: cardShareCaption,
                                url: cardShareUrl,
                                imageData: post.imageData,
                              });
                              if (outcome !== 'unsupported') return;
                              try {
                                await navigator.clipboard.writeText(cardShareCaption);
                                onNotify('Caption copied — paste it into Instagram.');
                              } catch {
                                onNotify('Opening Instagram...');
                              }
                            }}
                            className={`min-h-[34px] px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${plat.buttonClass}`}
                          >
                            <Instagram className="w-3 h-3" />
                            <span>Instagram</span>
                          </button>
                        );
                      }
                      const shareHref = buildPlatformShareUrl(plat.id, cardShareUrl, cardShareCaption);
                      if (!shareHref) return null;
                      return (
                        <a
                          key={plat.id}
                          href={shareHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`min-h-[34px] px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${plat.buttonClass}`}
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>{plat.shortLabel}</span>
                        </a>
                      );
                    })}
                    <button
                      type="button"
                      onClick={async () => {
                        const outcome = await triggerNativeSocialShare({
                          title: `${post.authorName} on VibeLife`,
                          text: cardShareCaption,
                          url: cardShareUrl,
                          imageData: post.imageData,
                        });
                        if (outcome === 'unsupported') {
                          await handleSharePost(post);
                        }
                      }}
                      className="min-h-[34px] px-3 rounded-lg bg-[#00d2ff] text-[#050811] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Share2 className="w-3 h-3" />
                      <span>Phone Apps (TikTok, IG, FB)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Expandable Nested Comment Threads */}
              {isExpanded && (
                <div className="pt-3 border-t border-[#21293e] space-y-3">
                  {commentTree.length === 0 ? (
                    <p className="text-xs text-[#93a0ba]">
                      No comments yet. Start the conversation below.
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                      {commentTree.map((node) => renderCommentNode(post, node, 0))}
                    </div>
                  )}

                  {commentLeakWarning && (
                    <div
                      role="alert"
                      className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3 text-xs text-amber-200 space-y-2"
                    >
                      <div className="flex items-center gap-2 font-semibold text-amber-300">
                        <ShieldAlert className="w-4 h-4 shrink-0" />
                        <span>
                          Potential leak detected ({commentLeakWarning.categoriesLabel})
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            setCommentInput(commentLeakWarning.redactedText);
                            await onReportLeak(
                              'comment',
                              commentLeakWarning.categoriesLabel,
                              'redacted',
                              `Redacted ${commentLeakWarning.categoriesLabel} from comment draft.`
                            );
                            setCommentLeakWarning(null);
                          }}
                          className="min-h-[32px] px-2.5 rounded-lg bg-amber-400 text-[#050811] font-semibold cursor-pointer"
                        >
                          Redact &amp; Protect
                        </button>
                        <button
                          type="button"
                          onClick={() => setCommentLeakWarning(null)}
                          className="min-h-[32px] px-2.5 rounded-lg border border-amber-500/40 text-amber-200 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={commentInput}
                      onChange={(e) => {
                        setCommentInput(e.target.value);
                        if (commentLeakWarning) setCommentLeakWarning(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddComment(post);
                        }
                      }}
                      maxLength={VIBE_LIMITS.COMMENT_TEXT_MAX}
                      placeholder={
                        activeActor ? 'Write a comment...' : 'Log in or sign in to comment or reply...'
                      }
                      className="flex-1 min-h-[44px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddComment(post)}
                      aria-label="Send comment"
                      className="min-w-[44px] min-h-[44px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] font-semibold text-sm flex items-center justify-center hover:opacity-90 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </article>
              );
            })
          )}
          {hasMorePosts && onLoadMorePosts && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                onClick={onLoadMorePosts}
                className="min-h-[42px] px-5 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#00d2ff] text-xs sm:text-sm font-semibold text-[#c7d0e2] hover:text-white transition-colors cursor-pointer"
              >
                Load older posts
              </button>
            </div>
          )}
        </div>
      )}

      {/* VibePulse Stage + Community Promos below top feed posts on main Newsfeed */}
      {feedFilter === 'posts' && (
        <div className="space-y-5">
          {pulseStageSection}
          {ads.length > 0 && (
            <section aria-label="Community promos" className="space-y-4">
              {ads.slice(0, 3).map((ad) => (
                <SponsoredAdCard
                  key={ad.id}
                  ad={ad}
                  canDelete={Boolean(
                    authMember && (isAdmin || ad.ownerId === authMember.uid)
                  )}
                  isOwnerVerified={verifiedUserIds.includes(ad.ownerId)}
                  onTrackClick={(item) => onTrackAdClick?.(item)}
                  onDelete={(item) => onDeleteAd?.(item)}
                  onNavigateInternal={onNavigatePath}
                />
              ))}
            </section>
          )}
        </div>
      )}

      {/* View Story Modal */}
      {viewingStatus && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            setViewingStatus(null);
            onClearExternalViewStatus?.();
          }}
        >
          <div
            className="w-full max-w-md bg-[#131C30] border border-[#1C2942] rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#F5C542] to-[#10B981] text-[#070E1A] font-display font-bold text-sm flex items-center justify-center">
                  {viewingStatus.authorInitials}
                </div>
                <div>
                  <h3 className="font-semibold text-[#f4f6fb]">
                    {viewingStatus.authorName}
                  </h3>
                  <p className="text-xs text-[#93A6C4]">
                    24h Story · {formatRelativeTime(viewingStatus.createdAtMs)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setViewingStatus(null);
                  onClearExternalViewStatus?.();
                }}
                aria-label="Close story"
                className="min-w-[40px] min-h-[40px] rounded-xl text-[#93A6C4] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {viewingStatus.mediaUrl && viewingStatus.mediaType === 'video' && (
              <video
                src={apiUrl(viewingStatus.mediaUrl)}
                controls
                autoPlay
                playsInline
                className="w-full max-h-72 rounded-xl bg-black border border-[#1E3252]"
              />
            )}
            {viewingStatus.mediaUrl && viewingStatus.mediaType === 'image' && (
              <img
                src={viewingStatus.mediaUrl}
                alt={`Story by ${viewingStatus.authorName}`}
                className="w-full max-h-72 object-cover rounded-xl border border-[#1E3252]"
              />
            )}
            <p className="text-base leading-relaxed text-[#f4f6fb] py-2">
              {viewingStatus.text}
            </p>
            <div className="pt-3 border-t border-[#1E3252] space-y-2">
              <div className="text-xs font-medium text-[#93A6C4]">
                Story Reactions
              </div>
              <ReactionBar
                user={user}
                targetCollection="statuses"
                targetId={viewingStatus.id}
                recipientId={viewingStatus.authorId}
                targetLabel={viewingStatus.text}
                quickReactionIds={['like', 'love', 'laugh']}
                showTotalSummary
                onRequireAuth={onRequireAuth}
                onLocalReaction={(emoji) =>
                  onNotify(`Reacted ${emoji} to ${viewingStatus.authorName}'s story`)
                }
                onError={onNotify}
              />
            </div>
          </div>
        </div>
      )}

      {/* Add Story Modal (24h Photo, Video or Text) */}
      {isStatusModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsStatusModalOpen(false)}
        >
          <form
            onSubmit={handleCreateStatus}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#0D1829] border border-[#1E3252] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-[#f4f6fb]">
                Share 24-Hour Story
              </h3>
              <button
                type="button"
                onClick={() => setIsStatusModalOpen(false)}
                aria-label="Close modal"
                className="min-w-[40px] min-h-[40px] rounded-xl text-[#93A6C4] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <textarea
              value={statusInput}
              onChange={(e) => {
                setStatusInput(e.target.value);
                if (statusLeakWarning) setStatusLeakWarning(null);
              }}
              maxLength={VIBE_LIMITS.STATUS_TEXT_MAX}
              placeholder="Share a photo, short video, or quick update that disappears in 24h..."
              rows={3}
              required
              className="w-full bg-[#13223A] border border-[#1E3252] focus:border-[#F5C542] rounded-xl p-3 text-sm text-[#f4f6fb] placeholder-[#71809e] resize-none outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="min-h-[40px] px-3 rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F5C542] inline-flex items-center gap-1.5 cursor-pointer">
                <ImagePlus className="w-4 h-4" />
                <span>{isUploadingStatusMedia ? 'Uploading...' : 'Add Photo or Video'}</span>
                <input
                  type="file"
                  accept="image/*,video/mp4,video/webm,video/quicktime"
                  onChange={handleStatusMediaSelect}
                  className="hidden"
                />
              </label>
              {statusMedia && (
                <button
                  type="button"
                  onClick={() => setStatusMedia(null)}
                  className="text-xs text-rose-300 hover:underline cursor-pointer"
                >
                  Remove {statusMedia.type}
                </button>
              )}
            </div>
            {statusMedia && (
              <div className="rounded-xl overflow-hidden border border-[#1E3252] bg-[#070E1A]">
                {statusMedia.type === 'video' ? (
                  <video src={apiUrl(statusMedia.url)} controls playsInline className="w-full max-h-48" />
                ) : (
                  <img src={statusMedia.url} alt="Story attachment preview" className="w-full max-h-48 object-cover" />
                )}
              </div>
            )}
            {statusLeakWarning && (
              <div
                role="alert"
                className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3 text-xs text-amber-200 space-y-2"
              >
                <div className="flex items-center gap-2 font-semibold text-amber-300">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    Potential leak detected ({statusLeakWarning.categoriesLabel})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setStatusInput(statusLeakWarning.redactedText);
                      await onReportLeak(
                        'status',
                        statusLeakWarning.categoriesLabel,
                        'redacted',
                        `Redacted ${statusLeakWarning.categoriesLabel} from 24h status draft.`
                      );
                      setStatusLeakWarning(null);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg bg-amber-400 text-[#050811] font-semibold cursor-pointer"
                  >
                    Redact &amp; Protect
                  </button>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsStatusModalOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#1E3252] text-sm font-medium text-[#93A6C4] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingStatus || isUploadingStatusMedia || !statusInput.trim()}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#F5C542] text-[#070E1A] font-bold text-sm hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                {isSavingStatus ? 'Sharing...' : 'Share Story'}
              </button>
            </div>
          </form>
        </div>
      )}

      <AdCreatorModal
        isOpen={isAdCreatorOpen}
        authMember={authMember}
        firebaseUser={user}
        getAuthToken={getAuthToken || (async () => null)}
        isDataSaverActive={isDataSaverActive}
        onClose={() => setIsAdCreatorOpen(false)}
        onRequireAuth={onRequireAuth}
        onAdCreated={(ad) => onAdCreated?.(ad)}
        onNotify={onNotify}
      />
    </div>
  );
}
