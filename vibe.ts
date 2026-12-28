export type VibeTab = 'home' | 'vibes' | 'bible' | 'friends' | 'messages' | 'market' | 'profile' | 'app';

export type HomeFeedStyle = 'facebook' | 'tiktok' | 'trending';

export interface RegisteredMember {
  uid: string;
  displayName: string;
  email: string;
  initials: string;
  provider: 'google' | 'registered';
}

export type ReactionType =
  | 'like'
  | 'love'
  | 'care'
  | 'laugh'
  | 'wow'
  | 'sad'
  | 'angry'
  | 'fire'
  | 'mind_blown'
  | 'clap';

export interface ReactionOption {
  id: ReactionType;
  emoji: string;
  label: string;
}

export const REACTION_OPTIONS: ReactionOption[] = [
  { id: 'like', emoji: '👍', label: 'Like' },
  { id: 'love', emoji: '❤️', label: 'Love' },
  { id: 'care', emoji: '🤗', label: 'Care' },
  { id: 'laugh', emoji: '😂', label: 'Haha' },
  { id: 'wow', emoji: '😮', label: 'Wow' },
  { id: 'sad', emoji: '😢', label: 'Sad' },
  { id: 'angry', emoji: '😡', label: 'Angry' },
];

export interface ReactionSummary {
  counts: Partial<Record<ReactionType, number>>;
  userReaction: ReactionType | null;
  total: number;
}

export const VIBE_LIMITS = {
  ID_MAX: 128,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  AUTHOR_NAME_MAX: 60,
  INITIALS_MAX: 4,
  STATUS_TEXT_MAX: 280,
  POST_TEXT_MAX: 2000,
  POST_IMAGE_MAX: 450000,
  COMMENT_TEXT_MAX: 500,
  PAGE_NAME_MAX: 100,
  PAGE_CATEGORY_MAX: 80,
  PAGE_DESC_MAX: 400,
  CHAT_TEXT_MAX: 600,
  PUBLIC_DISPLAY_NAME_MAX: 80,
  PUBLIC_HANDLE_MAX: 40,
  PUBLIC_CITY_MAX: 80,
  PUBLIC_BIO_MAX: 280,
  NOTIF_ACTOR_NAME_MAX: 80,
  NOTIF_MSG_MAX: 240,
  NOTIF_EMOJI_MAX: 16,
  LIVE_TITLE_MAX: 120,
  LIVE_TOPIC_MAX: 80,
  LIVE_MSG_MAX: 400,
  ROOM_NAME_MAX: 100,
  ROOM_MSG_MAX: 400,
  AD_BRAND_MAX: 60,
  AD_HEADLINE_MAX: 100,
  AD_BODY_MAX: 320,
  AD_CTA_MAX: 32,
  AD_CATEGORY_MAX: 40,
  AD_URL_MAX: 500,
  AD_IMAGE_MAX: 450000,
  VIBE_CAPTION_MAX: 300,
  GROUP_NAME_MAX: 100,
  GROUP_DESC_MAX: 400,
  MARKET_TITLE_MAX: 100,
  MARKET_DESC_MAX: 500,
  DM_TEXT_MAX: 1000,
  HOMECELL_NAME_MAX: 100,
  HOMECELL_DESC_MAX: 600,
  HOMECELL_TOPIC_MAX: 140,
  HOMECELL_POST_MAX: 1500,
  HOMECELL_PRAYER_TITLE_MAX: 120,
  HOMECELL_PRAYER_TEXT_MAX: 1500,
  HOMECELL_ANSWER_NOTE_MAX: 400,
  HOMECELL_IMAGE_MAX: 450000,
} as const;

export type VibeNotificationType =
  | 'reaction'
  | 'like'
  | 'comment'
  | 'reply'
  | 'follow'
  | 'friend_request'
  | 'friend_accept'
  | 'new_post'
  | 'live_started'
  | 'stage_request'
  | 'stage_approved'
  | 'video_call'
  | 'homecell_invite'
  | 'homecell_approved'
  | 'homecell_meeting'
  | 'homecell_live'
  | 'homecell_discussion'
  | 'homecell_prayer_reply'
  | 'homecell_announcement';

export type VibeNotificationTarget =
  | 'posts'
  | 'statuses'
  | 'pages'
  | 'chat_messages'
  | 'friendships'
  | 'live_sessions'
  | 'video_rooms'
  | 'homecells';

export interface VibeNotification {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  type: VibeNotificationType;
  reactionEmoji?: string;
  targetCollection: VibeNotificationTarget;
  targetId: string;
  message: string;
  read: boolean;
  createdAtMs: number;
  isSessionOnly?: boolean;
}

export interface VibePublicProfile {
  uid: string;
  displayName: string;
  handle: string;
  initials: string;
  city?: string;
  bio?: string;
  visibility: 'public';
  createdAtMs: number;
  isStarter?: boolean;
}

export type FriendshipStatus = 'pending' | 'accepted';

export interface VibeFriendship {
  id: string;
  userA: string;
  userB: string;
  requestedBy: string;
  status: FriendshipStatus;
  createdAtMs: number;
}

export interface VibePeopleRecommendation {
  profile: VibePublicProfile;
  mutualFriends: VibePublicProfile[];
  degree: 1 | 2 | 3;
}

export interface VibeStatus {
  id: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video';
  visibility: 'public';
  createdAtMs: number;
  expiresAtMs: number;
}

export interface VibePost {
  id: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  verified: boolean;
  text: string;
  imageData?: string;
  likesCount: number;
  commentsCount: number;
  visibility: 'public' | 'scheduled';
  scheduledAtMs?: number;
  createdAtMs: number;
}

export interface VibeComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  text: string;
  parentCommentId?: string;
  replyToAuthorName?: string;
  createdAtMs: number;
}

export interface VibePage {
  id: string;
  name: string;
  category: string;
  description?: string;
  ownerId: string;
  ownerName: string;
  followersCount: number;
  visibility: 'public';
  createdAtMs: number;
}

export interface VibeChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  visibility: 'public';
  createdAtMs: number;
}

export type LiveParticipantRole = 'host' | 'spectator' | 'requested' | 'participant';

export interface VibeLiveSession {
  id: string;
  title: string;
  topic?: string;
  hostId: string;
  hostName: string;
  hostInitials: string;
  status: 'live' | 'ended';
  spectatorCount: number;
  participantCount: number;
  visibility: 'public' | 'private';
  homecellId?: string;
  sermonNotes?: string;
  createdAtMs: number;
  isStarter?: boolean;
}

export interface VibeLiveParticipant {
  sessionId: string;
  userId: string;
  displayName: string;
  initials: string;
  role: LiveParticipantRole;
  camOn: boolean;
  micOn: boolean;
  joinedAtMs: number;
  updatedAtMs: number;
  isStarter?: boolean;
}

export interface VibeLiveMessage {
  id: string;
  sessionId: string;
  senderId: string;
  senderName: string;
  senderRole: 'host' | 'participant' | 'spectator';
  text: string;
  createdAtMs: number;
}

export type VibeVideoRoomType = 'group' | 'direct_call' | 'homecell_call';

export interface VibeVideoRoom {
  id: string;
  name: string;
  roomType: VibeVideoRoomType;
  hostId: string;
  hostName: string;
  calleeId?: string;
  calleeName?: string;
  homecellId?: string;
  audioOnly?: boolean;
  status: 'active' | 'ended';
  participantCount: number;
  visibility: 'public' | 'private';
  createdAtMs: number;
  isStarter?: boolean;
}

export interface VibeVideoRoomParticipant {
  roomId: string;
  userId: string;
  displayName: string;
  initials: string;
  camOn: boolean;
  micOn: boolean;
  joinedAtMs: number;
  updatedAtMs: number;
  isStarter?: boolean;
}

export interface VibeVideoRoomMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAtMs: number;
}

export type VibeAdFormat = 'portrait_9_16' | 'portrait_4_5' | 'square_1_1' | 'cover_16_9';
export type VibeAdTheme = 'obsidian_cyan' | 'gold_prestige' | 'emerald_live' | 'midnight_violet';
export type VibeAdPlanId = '1_week' | '2_weeks' | '3_weeks' | '4_weeks';
export type VibeAdBillingStatus = 'paid' | 'pending_payment' | 'preview_test';

export interface VibeAdPlan {
  id: VibeAdPlanId;
  weeks: 1 | 2 | 3 | 4;
  days: 7 | 14 | 21 | 28;
  label: string;
  priceZar: number;
  priceCents: number;
  currency: 'ZAR';
  savingsLabel?: string;
}

export interface VibeAdBillingOrder {
  id: string;
  adId: string;
  ownerId: string;
  ownerName: string;
  brandName: string;
  headline: string;
  planId: VibeAdPlanId;
  durationWeeks: 1 | 2 | 3 | 4;
  durationDays: number;
  priceZar: number;
  amountCents: number;
  currency: 'ZAR';
  status: 'paid' | 'pending' | 'preview_test';
  provider: 'payfast' | 'yoco' | 'stripe' | 'preview';
  createdAtMs: number;
  paidAtMs?: number;
  expiresAtMs: number;
}

export interface VibeAdBillingConfig {
  currency: 'ZAR';
  plans: VibeAdPlan[];
  gateways: {
    payfast: boolean;
    yoco: boolean;
    stripe: boolean;
  };
}

export interface VibeAd {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerInitials: string;
  brandName: string;
  headline: string;
  body: string;
  ctaLabel: string;
  targetUrl: string;
  category: string;
  format: VibeAdFormat;
  theme: VibeAdTheme;
  imageData?: string;
  clicksCount: number;
  createdAtMs: number;
  planId?: VibeAdPlanId;
  durationWeeks?: 1 | 2 | 3 | 4;
  priceZar?: number;
  billingStatus?: VibeAdBillingStatus;
  expiresAtMs?: number;
}

export type VibeVerificationTargetType = 'user' | 'page';

export interface VibeVerificationConfig {
  verifiedUserIds: string[];
  verifiedPageIds: string[];
}

export interface VibeGiftItem {
  id: 'rose' | 'crown' | 'vip_mic' | 'diamond' | 'trophy';
  emoji: string;
  name: string;
  accentHex: string;
}

export interface WebSearchResult {
  id: string;
  source: 'Web';
  platform?: string;
  title: string;
  subtitle: string;
  snippet: string;
  url: string;
  imageUrl?: string;
}

export interface VibeMetaIgAccount {
  id: string;
  username: string;
  name?: string;
  profilePictureUrl?: string;
}

export interface VibeMetaPageOption {
  id: string;
  name: string;
  pictureUrl?: string;
  igAccount?: VibeMetaIgAccount | null;
}

export interface VibeCrosspostPlatformStatus {
  status: 'published' | 'skipped' | 'failed';
  postId?: string;
  postUrl?: string;
  mediaId?: string;
  error?: string;
  detail?: string;
}

export interface VibeCrosspostLog {
  id: string;
  createdAtMs: number;
  postExcerpt: string;
  hasImage: boolean;
  facebookPageName?: string;
  facebookStatus: 'published' | 'skipped' | 'failed';
  facebookPostUrl?: string;
  facebookError?: string;
  instagramUsername?: string;
  instagramStatus: 'published' | 'skipped' | 'failed';
  instagramError?: string;
}

export type SocialPlatformId =
  | 'facebook'
  | 'instagram'
  | 'whatsapp'
  | 'x'
  | 'linkedin'
  | 'telegram'
  | 'threads';

export interface VibeSocialLinkState {
  configured: boolean;
  storageProtected: boolean;
  fbConnected: boolean;
  fbProfile: { id: string; name: string; pictureUrl?: string } | null;
  fbProfileUrl?: string;
  grantedScopes: string[];
  pages: VibeMetaPageOption[];
  selectedPageId: string;
  selectedPageName: string;
  selectedIgId: string;
  selectedIgUsername: string;
  autoCrosspostFacebook: boolean;
  autoCrosspostInstagram: boolean;
  autoPromptProfileShare: boolean;
  includeVibeLifeLink: boolean;
  instagramTextFallbackCard: boolean;
  vibeLifeShareUrl: string;
  enabledPlatforms?: SocialPlatformId[];
  recentLogs: VibeCrosspostLog[];
  devCallbackUrl: string;
  sharedCallbackUrl: string;
}

export interface VibeCrosspostResponse {
  ok: boolean;
  sharedCaption: string;
  vibeLifeShareUrl: string;
  profileShareUrl: string;
  facebook: VibeCrosspostPlatformStatus;
  instagram: VibeCrosspostPlatformStatus;
  state: VibeSocialLinkState;
}

export type VibeInterestCategory =
  | 'Dance'
  | 'Comedy'
  | 'Music'
  | 'Business'
  | 'Tech'
  | 'Community'
  | 'Lifestyle';

export interface VibeSoundTrack {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  durationSec: number;
  licenseLabel: string;
  mood: string;
  accentHex: string;
  synthPreset: 'amapiano' | 'afropop' | 'lofi' | 'acoustic' | 'trap';
}

export interface VibeVideoItem {
  id: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  authorHandle?: string;
  verified: boolean;
  caption: string;
  hashtags: string[];
  category: VibeInterestCategory;
  challengeTag?: string;
  soundId: string;
  soundTitle: string;
  videoUrl?: string;
  accentFrom?: string;
  accentTo?: string;
  likesCount: number;
  likedByIds: string[];
  commentsCount: number;
  sharesCount: number;
  viewsCount: number;
  isTrending?: boolean;
  createdAtMs: number;
  isStarter?: boolean;
}

export interface VibeVideoComment {
  id: string;
  videoId: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  text: string;
  createdAtMs: number;
}

export interface VibeGroup {
  id: string;
  name: string;
  category: string;
  description: string;
  city?: string;
  ownerId: string;
  ownerName: string;
  memberIds: string[];
  membersCount: number;
  createdAtMs: number;
  isStarter?: boolean;
}

export interface VibeGroupPost {
  id: string;
  groupId: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  text: string;
  createdAtMs: number;
}

export type VibeMarketCategory =
  | 'Electronics'
  | 'Fashion'
  | 'Vehicles'
  | 'Home & Garden'
  | 'Services'
  | 'Digital';

export interface VibeMarketItem {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerInitials: string;
  title: string;
  description: string;
  priceZar: number;
  category: VibeMarketCategory;
  condition: 'New' | 'Like New' | 'Good' | 'Service';
  city: string;
  imageData?: string;
  status: 'available' | 'sold';
  createdAtMs: number;
  isStarter?: boolean;
}

export interface VibeDirectMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderInitials: string;
  text: string;
  createdAtMs: number;
}

export interface VibeDirectMessageThread {
  id: string;
  title: string;
  isGroup: boolean;
  createdBy?: string;
  participantIds: string[];
  participantNames: string[];
  lastMessageText: string;
  lastMessageAtMs: number;
  createdAtMs: number;
}

export type VibeTrendingCategory =
  | 'For You'
  | 'Trending'
  | 'News'
  | 'Entertainment'
  | 'Sports'
  | 'Business';

export interface VibeTrendingStory {
  id: string;
  rank: number;
  category: VibeTrendingCategory;
  regionLabel: string;
  headline: string;
  summary: string;
  hashtag: string;
  postsCount: number;
  sourceLabel?: string;
  externalUrl?: string;
  relatedVibeId?: string;
  createdAtMs: number;
}

export type BibleTranslationId = 'kjv' | 'web' | 'asv' | 'bbe';

export type BibleTestament = 'Old' | 'New';

export interface BibleBookMeta {
  id: string;
  name: string;
  testament: BibleTestament;
  division: string;
  chapters: number;
  author: string;
  era: string;
  summary: string;
  keyVerseRef: string;
}

export interface BibleVerseItem {
  bookId: string;
  bookName: string;
  chapter: number;
  verse: number;
  text: string;
}

export interface BiblePassageData {
  reference: string;
  bookName: string;
  chapter: number;
  translationId: BibleTranslationId;
  translationName: string;
  verses: BibleVerseItem[];
  source: 'api' | 'cache' | 'offline_pack';
}

export type BibleHighlightColor = 'gold' | 'blue' | 'emerald' | 'rose';

export interface BibleNoteRecord {
  id: string;
  userId: string;
  reference: string;
  bookName: string;
  chapter: number;
  verse: number;
  verseText: string;
  noteText: string;
  highlightColor?: BibleHighlightColor;
  bookmarked: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface BibleProgressRecord {
  id: string;
  userId: string;
  itemType: 'chapter' | 'plan_day' | 'study_lesson';
  itemKey: string;
  label: string;
  completed: boolean;
  updatedAtMs: number;
}

export interface BibleTopicItem {
  id: string;
  title: string;
  category: string;
  summary: string;
  references: Array<{
    ref: string;
    book: string;
    chapter: number;
    preview: string;
  }>;
}

export interface BibleReadingPlanDay {
  day: number;
  title: string;
  book: string;
  chapter: number;
  reference: string;
  focusQuestion: string;
}

export interface BibleReadingPlan {
  id: string;
  title: string;
  subtitle: string;
  durationDays: number;
  days: BibleReadingPlanDay[];
}

export interface BibleStudyLesson {
  id: string;
  lessonNumber: number;
  title: string;
  book: string;
  chapter: number;
  reference: string;
  keyVerseText: string;
  historicalContext: string;
  takeaways: string[];
  discussionQuestions: string[];
  prayerFocus: string;
}

export interface BibleStudyCourse {
  id: string;
  title: string;
  category: string;
  level: 'Foundations' | 'Intermediate' | 'Deep Dive';
  summary: string;
  lessons: BibleStudyLesson[];
}

export interface BibleCommunityStudy {
  id: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  title: string;
  passageRef: string;
  book: string;
  chapter: number;
  category: string;
  summary: string;
  questions: string[];
  visibility: 'public';
  createdAtMs: number;
}

export interface BibleStudyDiscussionComment {
  id: string;
  studyId: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  text: string;
  createdAtMs: number;
}

export type BibleTriviaCategory =
  | 'All'
  | 'Old Testament'
  | 'Gospels & Jesus'
  | 'Prophets & Kings'
  | 'Parables & Miracles'
  | 'Apostles & Epistles';

export type BibleTriviaDifficulty = 'Easy' | 'Medium' | 'Hard';

export interface BibleTriviaQuestion {
  id: string;
  category: Exclude<BibleTriviaCategory, 'All'>;
  difficulty: BibleTriviaDifficulty;
  question: string;
  options: [string, string, string, string];
  correctIndex?: number;
  reference: string;
  book: string;
  chapter: number;
  explanation?: string;
  authorId?: string;
  authorName?: string;
  isCommunity?: boolean;
}

export interface BibleTriviaScoreRecord {
  id: string;
  userId: string;
  userName: string;
  userInitials: string;
  category: string;
  difficulty: string;
  score: number;
  totalQuestions: number;
  streakBest: number;
  visibility: 'public';
  verifiedByServer?: boolean;
  createdAtMs: number;
}

export type HomecellRole = 'owner' | 'leader' | 'moderator' | 'member';

export type HomecellVisibility = 'public' | 'private';

export interface HomecellRoom {
  id: string;
  name: string;
  description: string;
  studyTopic: string;
  leaderId: string;
  leaderName: string;
  ownerId: string;
  ownerName: string;
  imageUrl?: string;
  visibility: HomecellVisibility;
  maxParticipants: number;
  nextMeetingAtMs: number;
  nextMeetingTitle?: string;
  memberCount: number;
  activeLiveSessionId?: string;
  activeCallRoomId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface HomecellMember {
  homecellId: string;
  userId: string;
  displayName: string;
  initials: string;
  photoUrl?: string;
  role: HomecellRole;
  joinedAtMs: number;
  updatedAtMs: number;
}

export interface HomecellJoinRequest {
  homecellId: string;
  userId: string;
  displayName: string;
  initials: string;
  photoUrl?: string;
  kind: 'request' | 'invite';
  invitedBy?: string;
  invitedByName?: string;
  message: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAtMs: number;
  updatedAtMs: number;
}

export type HomecellMeetingMode = 'live_stream' | 'group_video' | 'audio_only';

export interface HomecellMeeting {
  id: string;
  homecellId: string;
  title: string;
  topic: string;
  scheduledAtMs: number;
  meetingMode: HomecellMeetingMode;
  announcementNote?: string;
  createdBy: string;
  createdByName: string;
  status: 'scheduled' | 'live' | 'ended';
  linkedRoomId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type HomecellDiscussionCategory =
  | 'verse'
  | 'question'
  | 'testimony'
  | 'study_note'
  | 'encouragement'
  | 'prayer_note';

export interface HomecellDiscussionPost {
  id: string;
  homecellId: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  authorPhotoUrl?: string;
  category: HomecellDiscussionCategory;
  verseRef?: string;
  parentPostId?: string;
  replyToAuthorName?: string;
  text: string;
  createdAtMs: number;
}

export type HomecellPrayerCategory = 'prayer_request' | 'testimony' | 'praise_report';

export interface HomecellPrayerRequest {
  id: string;
  homecellId: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  authorPhotoUrl?: string;
  category: HomecellPrayerCategory;
  title: string;
  text: string;
  isPrivate: boolean;
  isAnswered: boolean;
  answeredNote?: string;
  supportCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface HomecellPrayerComment {
  id: string;
  prayerId: string;
  authorId: string;
  authorName: string;
  authorInitials: string;
  text: string;
  createdAtMs: number;
}

export function makeSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'doc';
  const rand = Math.random().toString(36).slice(2, 9);
  return `${cleanPrefix}_${Date.now()}_${rand}`;
}

export function makeFriendshipId(uidOne: string, uidTwo: string): string {
  const [userA, userB] = uidOne < uidTwo ? [uidOne, uidTwo] : [uidTwo, uidOne];
  return `${userA}__${userB}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'VB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}
