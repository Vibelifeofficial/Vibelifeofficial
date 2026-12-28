import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import {
  BadgeCheck,
  Bell,
  Clapperboard,
  Copy,
  ExternalLink,
  Home,
  LogIn,
  LogOut,
  Menu,
  MessageCircle,
  PhoneIncoming,
  PhoneOff,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Signal,
  User as UserIcon,
  Users,
  Video,
  X,
} from 'lucide-react';
import { AdCreatorModal } from './components/AdCreatorPanel';
import { AppCenterView } from './components/AppCenterView';
import {
  BiblePlatformView,
  type BibleSection,
} from './components/BiblePlatformView';
import { FeedView } from './components/FeedView';
import { FriendsHubView } from './components/FriendsHubView';
import {
  type LiveFocusRequest,
  type LiveSubTab,
} from './components/LiveLoungeView';
import { MarketplaceView } from './components/MarketplaceView';
import { MessagesHubView, type MessagesSubTab } from './components/MessagesHubView';
import {
  VerificationBadgeModal,
  VerifiedBadgeIcon,
} from './components/MonetizationPanel';
import { NotificationsPanel } from './components/NotificationsPanel';
import { PrivacyShieldModal } from './components/PrivacyShieldModal';
import { ProfileView } from './components/ProfileView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SearchView } from './components/SearchView';
import {
  DEFAULT_FACEBOOK_PROFILE_URL,
  FB_PROFILE_URL_STORAGE_KEY,
  SocialCrosspostModal,
} from './components/SocialCrosspostModal';
import { VibePulseStage } from './components/VibePulseStage';
import { VibesView } from './components/VibesView';
import {
  WorkspaceBottomBar,
  WorkspaceLeftSidebar,
  WorkspaceRightRail,
  type CenterTopSection,
} from './components/WorkspaceChrome';
import { useNetworkProfile } from './hooks/useNetworkProfile';
import {
  DEFAULT_MY_STARTER_FRIENDS,
  STARTER_CHAT_MESSAGES,
  STARTER_LIVE_SESSIONS,
  STARTER_PAGES,
  STARTER_PEOPLE,
  STARTER_POSTS,
  STARTER_STATUSES,
  STARTER_VIDEO_ROOMS,
} from './data/starterData';
import {
  ADMIN_EMAIL,
  auth,
  firebaseProjectId,
  googleProvider,
  isVerifiedFirebaseUser,
  refreshCurrentUser,
  registerWithEmailPassword,
  resendVerificationEmail,
  resetPasswordWithEmail,
  signInWithEmailPassword,
  signOutFirebase,
} from './lib/firebase';
import {
  createPost,
  createVideoRoom,
  deleteAdInFirestore,
  deleteUserNotification,
  endVideoRoom,
  fetchFollowedPageIds,
  fetchLikedPostIds,
  incrementAdClickInFirestore,
  markAllNotificationsRead,
  markNotificationRead,
  publishScheduledPost,
  recordPrivacyAlert,
  subscribeEndedPublicVideoRooms,
  subscribeLiveSessions,
  subscribeMyDirectVideoCalls,
  subscribeMyFriendships,
  subscribeMyVideoRoomHistory,
  subscribePrivacyAlerts,
  subscribePublicAds,
  subscribePublicChatMessages,
  subscribePublicPages,
  subscribePublicPosts,
  subscribePublicProfiles,
  subscribePublicStatuses,
  subscribePublicVideoRooms,
  subscribeUserNotifications,
  subscribeUserScheduledPosts,
  syncPrivateUserProfile,
  syncPublicProfile,
  togglePageFollow,
  togglePostLike,
  type PrivacyAlertRecord,
} from './lib/vibeStore';
import { apiUrl, getPublicAppOrigin, PRIMARY_WEBSITE_APP_URL } from './lib/apiBase';
import { readSavedSocialPlatforms } from './lib/socialShare';
import {
  isSpecialTodayWindow,
  SPECIAL_TODAY_ROOM_ID,
} from './lib/specialToday';
import {
  getInitials,
  VIBE_LIMITS,
  type RegisteredMember,
  type VibeAd,
  type VibeAdPlanId,
  type VibeChatMessage,
  type VibeFriendship,
  type VibeLiveSession,
  type VibeNotification,
  type VibePage,
  type VibePost,
  type VibePublicProfile,
  type VibeSocialLinkState,
  type VibeStatus,
  type VibeTab,
  type VibeVerificationConfig,
  type VibeVerificationTargetType,
  type VibeVideoRoom,
} from './types/vibe';

const STARTER_FRIENDS_STORAGE_KEY = 'vibelife_starter_friends_v1';
const HIDDEN_STARTERS_STORAGE_KEY = 'vibelife_hidden_starters_v1';
const SAVED_VIBES_STORAGE_KEY = 'vibelife_saved_vibes_v1';
const MEMBER_TOKEN_SESSION_KEY = 'vibelife_member_session_v1';
const STATIC_SESSION_STORAGE_KEY = 'vibelife_static_session_v1';
const MEMBER_POSTS_STORAGE_KEY = 'vibelife_member_posts_v1';
const MEMBER_STATUSES_STORAGE_KEY = 'vibelife_member_statuses_v1';

function formatNameFromEmail(email: string): string {
  const localPart = email.split('@')[0] || 'VibeLife Member';
  const cleaned = localPart
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return (cleaned.length >= 2 ? cleaned : 'VibeLife Member').slice(0, 60);
}

function readSavedHiddenStarterIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HIDDEN_STARTERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

function readSavedStarterFriendIds(): string[] {
  if (typeof window === 'undefined') return DEFAULT_MY_STARTER_FRIENDS;
  try {
    const raw = window.localStorage.getItem(STARTER_FRIENDS_STORAGE_KEY);
    if (!raw) return DEFAULT_MY_STARTER_FRIENDS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((id): id is string => typeof id === 'string');
    }
    return DEFAULT_MY_STARTER_FRIENDS;
  } catch {
    return DEFAULT_MY_STARTER_FRIENDS;
  }
}

function readSavedVibeIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_VIBES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

function getInitialTab(): VibeTab {
  if (typeof window === 'undefined') return 'home';
  const params = new URLSearchParams(window.location.search);
  const slug = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (
    slug === 'today' ||
    params.get('special') === 'today' ||
    params.get('join') ||
    params.get('live')
  ) {
    return 'messages';
  }
  if (/^\/j\/[a-zA-Z0-9_-]+/.test(window.location.pathname)) return 'messages';
  const tabParam = (params.get('tab') || '').toLowerCase();
  if (tabParam === 'feed' || tabParam === 'home') return 'home';
  if (tabParam === 'vibes') return 'vibes';
  if (tabParam === 'bible') return 'bible';
  if (tabParam === 'pages' || tabParam === 'friends') return 'friends';
  if (tabParam === 'live' || tabParam === 'messages') return 'messages';
  if (tabParam === 'market') return 'market';
  if (tabParam === 'website' || tabParam === 'profile') return 'profile';
  if (tabParam === 'app' || tabParam === 'install') return 'app';
  if (tabParam === 'search') return 'home';
  if (slug === 'app' || slug === 'feed' || slug === 'home') return 'home';
  if (slug === 'install' || slug === 'download-app' || slug === 'mobile-app') return 'app';
  if (slug === 'vibes') return 'vibes';
  if (slug === 'bible' || slug.startsWith('bible/')) return 'bible';
  if (slug === 'pages' || slug === 'friends') return 'friends';
  if (slug === 'live' || slug === 'messages') return 'messages';
  if (slug === 'market') return 'market';
  if (slug === 'vibelife' || slug === 'site' || slug === 'website' || slug === 'profile') {
    return 'profile';
  }
  return 'home';
}

function getInitialMessagesSubTab(): MessagesSubTab {
  if (typeof window === 'undefined') return 'messenger';
  const params = new URLSearchParams(window.location.search);
  const slug = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (
    slug === 'today' ||
    params.get('special') === 'today' ||
    params.get('join') ||
    /^\/j\/[a-zA-Z0-9_-]+/.test(window.location.pathname)
  ) {
    return 'rooms';
  }
  if (params.get('live') || slug === 'live' || params.get('tab') === 'live') {
    return 'live';
  }
  return 'messenger';
}

function getInitialExploreOpen(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const slug = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  return params.get('tab') === 'search' || slug === 'search';
}

function getInitialLiveFocus(): LiveFocusRequest | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const slug = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (slug === 'today' || params.get('special') === 'today') {
    return { mode: 'rooms', roomId: SPECIAL_TODAY_ROOM_ID };
  }
  const joinRoomId = params.get('join');
  if (joinRoomId) {
    return { mode: 'rooms', roomId: joinRoomId.trim() };
  }
  const joinPathMatch = window.location.pathname.match(/^\/j\/([a-zA-Z0-9_-]+)/);
  if (joinPathMatch && joinPathMatch[1]) {
    return { mode: 'rooms', roomId: joinPathMatch[1] };
  }
  const liveSessionId = params.get('live');
  if (liveSessionId) {
    return { mode: 'streams', sessionId: liveSessionId.trim() };
  }
  return null;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<VibeTab>(getInitialTab);
  const [centerTopSection, setCenterTopSection] = useState<CenterTopSection>('posts');
  const [bibleSection, setBibleSection] = useState<BibleSection>(() => {
    if (typeof window === 'undefined') return 'read';
    const slug = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
    if (slug === 'bible/trivia') return 'trivia';
    if (slug === 'bible/studies') return 'studies';
    if (slug === 'bible/materials') return 'materials';
    if (slug === 'bible/homecell') return 'homecell';
    return 'read';
  });
  const [focusHomecell, setFocusHomecell] = useState<{ id: string; key: number } | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const hc = params.get('homecell');
    return hc ? { id: hc.trim(), key: 1 } : null;
  });
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [feedSearchQuery, setFeedSearchQuery] = useState('');
  const [dismissedSuggestionIds, setDismissedSuggestionIds] = useState<string[]>([]);
  const [externalViewStatus, setExternalViewStatus] = useState<VibeStatus | null>(null);
  const [openStatusComposerSignal, setOpenStatusComposerSignal] = useState(0);
  const [focusedTrendId, setFocusedTrendId] = useState<string | null>(null);
  const [focusedHashtag, setFocusedHashtag] = useState<string | null>(null);
  const [vibeJumpTag, setVibeJumpTag] = useState<string | null>(null);
  const trendingSectionRef = useRef<HTMLDivElement | null>(null);
  const [installModalSignal, setInstallModalSignal] = useState(0);
  const [user, setUser] = useState<User | null>(null);
  const [authRevision, setAuthRevision] = useState(0);
  const [registeredMember, setRegisteredMember] = useState<RegisteredMember | null>(null);
  const [memberSessionToken, setMemberSessionToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Registered Members Login / Sign-In modal state
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authDisplayNameInput, setAuthDisplayNameInput] = useState('');
  const [authEmailInput, setAuthEmailInput] = useState('');
  const [authPasswordInput, setAuthPasswordInput] = useState('');
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [isRefreshingVerification, setIsRefreshingVerification] = useState(false);
  const [authModalError, setAuthModalError] = useState<string | null>(null);

  // Firestore live state
  const [dbStatuses, setDbStatuses] = useState<VibeStatus[]>([]);
  const [dbPosts, setDbPosts] = useState<VibePost[]>([]);
  const [postsLimit, setPostsLimit] = useState(50);
  const [dbScheduledPosts, setDbScheduledPosts] = useState<VibePost[]>([]);
  const [dbPages, setDbPages] = useState<VibePage[]>([]);
  const [dbMessages, setDbMessages] = useState<VibeChatMessage[]>([]);
  const [dbLiveSessions, setDbLiveSessions] = useState<VibeLiveSession[]>([]);
  const [dbVideoRooms, setDbVideoRooms] = useState<VibeVideoRoom[]>([]);
  const [dbEndedPublicRooms, setDbEndedPublicRooms] = useState<VibeVideoRoom[]>([]);
  const [dbMyEndedRooms, setDbMyEndedRooms] = useState<VibeVideoRoom[]>([]);
  const [dbDirectCalls, setDbDirectCalls] = useState<VibeVideoRoom[]>([]);
  const [hiddenStarterIds, setHiddenStarterIds] = useState<string[]>(readSavedHiddenStarterIds);
  const [dbProfiles, setDbProfiles] = useState<VibePublicProfile[]>([]);
  const [dbMyFriendships, setDbMyFriendships] = useState<VibeFriendship[]>([]);
  const [starterFriendIds, setStarterFriendIds] = useState<string[]>(readSavedStarterFriendIds);
  const [followingIds, setFollowingIds] = useState<string[]>([
    'starter_person_1',
    'starter_person_2',
  ]);
  const [followerCounts, setFollowerCounts] = useState<Record<string, number>>({});
  const [savedVibeIds, setSavedVibeIds] = useState<string[]>(readSavedVibeIds);
  const [dbAlerts, setDbAlerts] = useState<PrivacyAlertRecord[]>([]);
  const [dbNotifications, setDbNotifications] = useState<VibeNotification[]>([]);
  const [sessionNotifications, setSessionNotifications] = useState<VibeNotification[]>([]);

  // Live Studio, Messages & Explore deep-link focus
  const [liveFocusRequest, setLiveFocusRequest] = useState<LiveFocusRequest | null>(getInitialLiveFocus);
  const [messagesSubTab, setMessagesSubTab] = useState<MessagesSubTab>(getInitialMessagesSubTab);
  const [dmTargetRequest, setDmTargetRequest] = useState<{
    person: VibePublicProfile;
    key: number;
  } | null>(null);
  const [isExploreOpen, setIsExploreOpen] = useState<boolean>(getInitialExploreOpen);

  // Local session fallback for starter interactions & guest leak alerts
  const [starterLikes, setStarterLikes] = useState<Record<string, boolean>>({});
  const [dbLikes, setDbLikes] = useState<Record<string, boolean>>({});
  const [starterFollows, setStarterFollows] = useState<Record<string, boolean>>({
    starter_page_1: true,
  });
  const [dbFollows, setDbFollows] = useState<Record<string, boolean>>({});
  const [memberPosts, setMemberPosts] = useState<VibePost[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(MEMBER_POSTS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as VibePost[]) : [];
    } catch {
      return [];
    }
  });
  const [memberStatuses, setMemberStatuses] = useState<VibeStatus[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(MEMBER_STATUSES_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? (parsed as VibeStatus[]).filter((s) => s.expiresAtMs > Date.now())
        : [];
    } catch {
      return [];
    }
  });
  const [sessionAlerts, setSessionAlerts] = useState<PrivacyAlertRecord[]>([]);

  // Privacy Shield & Notifications state
  const [leakProtectionEnabled, setLeakProtectionEnabled] = useState(true);
  const [isShieldOpen, setIsShieldOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      'Notification' in window &&
      window.Notification.permission === 'granted'
  );
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isVerificationOpen, setIsVerificationOpen] = useState(false);
  const [quickAdPlanId, setQuickAdPlanId] = useState<VibeAdPlanId | null>(null);
  const [isSocialLinkOpen, setIsSocialLinkOpen] = useState(false);
  const [socialLinkState, setSocialLinkState] = useState<VibeSocialLinkState | null>(null);
  const [verificationTarget, setVerificationTarget] = useState<{
    targetType: VibeVerificationTargetType;
    pageId?: string;
  }>({ targetType: 'user' });
  const [verificationConfig, setVerificationConfig] = useState<VibeVerificationConfig | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [serverAds, setServerAds] = useState<VibeAd[]>([]);
  const [dbAds, setDbAds] = useState<VibeAd[]>([]);
  const [specialTodayActive, setSpecialTodayActive] = useState<boolean>(() =>
    isSpecialTodayWindow()
  );
  const {
    isOnline,
    dataSaverMode,
    setDataSaverMode,
    isDataSaverActive,
    networkLabel,
  } = useNetworkProfile();

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 3200);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFriends = () => setStarterFriendIds(readSavedStarterFriendIds());
    window.addEventListener('vibelife-friends-updated', syncFriends);
    window.addEventListener('storage', syncFriends);
    return () => {
      window.removeEventListener('vibelife-friends-updated', syncFriends);
      window.removeEventListener('storage', syncFriends);
    };
  }, []);

  // Sync Today-Only Open Video Room window with backend + clock
  useEffect(() => {
    let active = true;
    const syncSpecialToday = () => {
      if (!isSpecialTodayWindow()) {
        if (active) setSpecialTodayActive(false);
        return;
      }
      fetch(apiUrl('/api/special-today'))
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!active || !data) return;
          setSpecialTodayActive(Boolean(data.active) && isSpecialTodayWindow());
        })
        .catch(() => {
          if (active) setSpecialTodayActive(isSpecialTodayWindow());
        });
    };
    syncSpecialToday();
    const timer = window.setInterval(syncSpecialToday, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // Load published community ads & free verification badges from backend registry
  useEffect(() => {
    let active = true;
    fetch(apiUrl('/api/ads'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.ads)) {
          setServerAds(data.ads as VibeAd[]);
        }
      })
      .catch(() => {});
    fetch(apiUrl('/api/verification/config'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.verifiedUserIds)) {
          setVerificationConfig(data as VibeVerificationConfig);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const emitBrowserNotification = useCallback(
    (title: string, body: string) => {
      if (
        !browserAlertsEnabled ||
        typeof window === 'undefined' ||
        !('Notification' in window) ||
        window.Notification.permission !== 'granted'
      ) {
        return;
      }
      try {
        new window.Notification(title, {
          body,
          icon: '/pwa-192x192.png',
        });
      } catch {
        // Ignore on environments where direct Notification constructor is restricted
      }
    },
    [browserAlertsEnabled]
  );

  // Auth listener (Firebase Google Sign-In + server-registered member cookie session)
  useEffect(() => {
    // Clean up legacy guest and localStorage session token keys (sessions use HttpOnly cookies)
    try {
      window.localStorage.removeItem('vibelife_guest_logged_in_v1');
      window.localStorage.removeItem('vibelife_guest_uid_v1');
      window.localStorage.removeItem('vibelife_guest_name_v1');
      window.localStorage.removeItem(MEMBER_TOKEN_SESSION_KEY);
      window.sessionStorage.removeItem(MEMBER_TOKEN_SESSION_KEY);
      window.localStorage.removeItem(STATIC_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup error
    }

    const fallbackTimer = window.setTimeout(() => {
      setAuthReady(true);
    }, 1500);

    fetch(apiUrl('/api/auth/me'), {
      credentials: 'include',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user?.uid && data?.sessionToken) {
          setRegisteredMember(data.user as RegisteredMember);
          setMemberSessionToken(String(data.sessionToken));
        } else if (data && data.user === null) {
          setRegisteredMember(null);
          setMemberSessionToken(null);
        }
      })
      .catch(() => {
        // Keep current in-memory auth state on transient network failure
      });

    getRedirectResult(auth)
      .then((res) => {
        if (res?.user) {
          setIsAuthModalOpen(false);
          showToast('Signed in to VibeLife with Google.');
        }
      })
      .catch((err) => {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: string }).code)
            : '';
        if (code === 'auth/unauthorized-domain' && typeof window !== 'undefined') {
          setAuthModalError(
            `Add "${window.location.hostname}" in Firebase Console → Authentication → Settings → Authorized domains for Google Sign-In.`
          );
          setIsAuthModalOpen(true);
        }
      });

    let activeAuthListener = true;
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      window.clearTimeout(fallbackTimer);
      if (nextUser) {
        let resolvedUser: User | null = nextUser;
        if (isVerifiedFirebaseUser(nextUser)) {
          try {
            await nextUser.getIdToken();
          } catch {
            // Proceed so offline/transient network states still hydrate UI safely
          }
          if (!activeAuthListener || auth.currentUser?.uid !== nextUser.uid) {
            return;
          }
          resolvedUser = auth.currentUser ?? nextUser;
        }
        setUser(resolvedUser);
        setAuthReady(true);
        if (resolvedUser && isVerifiedFirebaseUser(resolvedUser)) {
          try {
            await Promise.all([
              syncPrivateUserProfile(resolvedUser),
              syncPublicProfile(resolvedUser),
            ]);
          } catch (syncErr) {
            const msg =
              syncErr instanceof Error ? syncErr.message.toLowerCase() : String(syncErr || '').toLowerCase();
            if (msg.includes('permission') || msg.includes('insufficient')) {
              showToast('Signed in, but Firestore denied access. Please sign out and back in, or check project rules.');
            } else {
              showToast('Signed in, but profile sync is waiting for a stronger connection.');
            }
          }
        }
      } else {
        setUser(null);
        setAuthReady(true);
        setDbStatuses([]);
        setDbPosts([]);
        setDbScheduledPosts([]);
        setDbLiveSessions([]);
        setDbVideoRooms([]);
        setDbDirectCalls([]);
        setDbEndedPublicRooms([]);
        setDbMyEndedRooms([]);
        setDbPages([]);
        setDbMessages([]);
        setDbProfiles([]);
        setDbMyFriendships([]);
        setDbAds([]);
        setDbAlerts([]);
        setDbNotifications([]);
        setDbLikes({});
        setDbFollows({});
        setPostsLimit(50);
      }
    });
    return () => {
      activeAuthListener = false;
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, [showToast]);

  // Verified-member public posts stream with incremental pagination limit
  useEffect(() => {
    if (!authReady || !isVerifiedFirebaseUser(user) || !isOnline) {
      if (authReady && !isVerifiedFirebaseUser(user)) {
        setDbPosts([]);
      }
      return;
    }
    return subscribePublicPosts(setDbPosts, postsLimit);
  }, [authReady, user, authRevision, isOnline, postsLimit]);

  // Verified-member Firestore real-time subscriptions (stagger secondary streams for smooth mobile startup)
  useEffect(() => {
    if (!authReady || !isVerifiedFirebaseUser(user) || !isOnline) {
      if (authReady && !isVerifiedFirebaseUser(user)) {
        setDbStatuses([]);
        setDbLiveSessions([]);
        setDbVideoRooms([]);
        setDbEndedPublicRooms([]);
        setDbPages([]);
        setDbMessages([]);
        setDbProfiles([]);
        setDbAds([]);
      }
      return;
    }
    let active = true;
    const unsubs: Array<() => void> = [
      subscribePublicStatuses(setDbStatuses),
      subscribeLiveSessions(setDbLiveSessions),
      subscribePublicVideoRooms(setDbVideoRooms),
      subscribePublicChatMessages(setDbMessages),
    ];
    const secondaryTimer = window.setTimeout(() => {
      if (!active) return;
      unsubs.push(
        subscribeEndedPublicVideoRooms(setDbEndedPublicRooms),
        subscribePublicPages(setDbPages),
        subscribePublicProfiles(setDbProfiles),
        subscribePublicAds(setDbAds)
      );
    }, 450);
    return () => {
      active = false;
      window.clearTimeout(secondaryTimer);
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, authRevision, isOnline]);

  // Owner/participant-scoped subscriptions (require verified Firebase Auth token per firestore.rules)
  useEffect(() => {
    if (!authReady || !isVerifiedFirebaseUser(user) || !isOnline) return;
    const unsubs = [
      subscribeUserScheduledPosts(user.uid, setDbScheduledPosts),
      subscribeMyDirectVideoCalls(user.uid, setDbDirectCalls),
      subscribeMyVideoRoomHistory(user.uid, setDbMyEndedRooms),
      subscribeMyFriendships(user.uid, setDbMyFriendships),
      subscribePrivacyAlerts(user.uid, setDbAlerts),
      subscribeUserNotifications(user.uid, setDbNotifications),
    ];
    return () => unsubs.forEach((u) => u());
  }, [authReady, user, authRevision, isOnline]);

  // Automatically publish the user's scheduled posts once their target time arrives
  const publishingIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!user || dbScheduledPosts.length === 0) return;
    const checkDue = () => {
      const now = Date.now();
      for (const post of dbScheduledPosts) {
        if (
          post.scheduledAtMs &&
          post.scheduledAtMs <= now &&
          !publishingIdsRef.current.has(post.id)
        ) {
          publishingIdsRef.current.add(post.id);
          publishScheduledPost(post.id)
            .then(async () => {
              let crossposted = false;
              if (
                socialLinkState?.fbConnected &&
                (socialLinkState.autoCrosspostFacebook || socialLinkState.autoCrosspostInstagram)
              ) {
                try {
                  const token = await user.getIdToken();
                  const cpRes = await fetch(apiUrl('/api/social-links/crosspost'), {
                    method: 'POST',
                    credentials: 'include',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      postText: post.text,
                      ...(post.imageData ? { imageData: post.imageData } : {}),
                      scheduledPostId: post.id,
                    }),
                  });
                  const cpData = await cpRes.json().catch(() => null);
                  if (cpData?.state) setSocialLinkState(cpData.state as VibeSocialLinkState);
                  if (
                    cpData?.facebook?.status === 'published' ||
                    cpData?.instagram?.status === 'published'
                  ) {
                    crossposted = true;
                  }
                } catch {
                  // Ignore background crosspost failure
                }
              }
              showToast(
                crossposted
                  ? 'Scheduled post is now live on VibeLife & cross-posted!'
                  : 'Scheduled post is now live on VibeLife.'
              );
            })
            .catch(() => {
              publishingIdsRef.current.delete(post.id);
            });
        }
      }
    };
    checkDue();
    const timer = setInterval(checkDue, 5000);
    return () => clearInterval(timer);
  }, [user, dbScheduledPosts, socialLinkState, showToast]);

  // Fetch user's like & follow state incrementally (only for newly seen IDs per verified session)
  const fetchedLikeIdsRef = useRef<Set<string>>(new Set());
  const likeSessionKeyRef = useRef<string>('');
  useEffect(() => {
    if (!isVerifiedFirebaseUser(user) || !isOnline) {
      fetchedLikeIdsRef.current.clear();
      likeSessionKeyRef.current = '';
      return;
    }
    const sessionKey = `${user.uid}_${authRevision}`;
    if (likeSessionKeyRef.current !== sessionKey) {
      likeSessionKeyRef.current = sessionKey;
      fetchedLikeIdsRef.current.clear();
    }
    const missingPostIds = dbPosts
      .map((p) => p.id)
      .filter((id) => !fetchedLikeIdsRef.current.has(id));
    if (missingPostIds.length === 0) return;

    let cancelled = false;
    fetchLikedPostIds(missingPostIds, user.uid)
      .then((newLikes) => {
        if (cancelled) return;
        for (const id of missingPostIds) {
          fetchedLikeIdsRef.current.add(id);
        }
        setDbLikes((prev) => ({ ...prev, ...newLikes }));
      })
      .catch(() => {
        // Offline or transient Firestore error handled safely
      });
    return () => {
      cancelled = true;
    };
  }, [user, authRevision, dbPosts, isOnline]);

  const fetchedFollowIdsRef = useRef<Set<string>>(new Set());
  const followSessionKeyRef = useRef<string>('');
  useEffect(() => {
    if (!isVerifiedFirebaseUser(user) || !isOnline) {
      fetchedFollowIdsRef.current.clear();
      followSessionKeyRef.current = '';
      return;
    }
    const sessionKey = `${user.uid}_${authRevision}`;
    if (followSessionKeyRef.current !== sessionKey) {
      followSessionKeyRef.current = sessionKey;
      fetchedFollowIdsRef.current.clear();
    }
    const missingPageIds = dbPages
      .map((p) => p.id)
      .filter((id) => !fetchedFollowIdsRef.current.has(id));
    if (missingPageIds.length === 0) return;

    let cancelled = false;
    fetchFollowedPageIds(missingPageIds, user.uid)
      .then((newFollows) => {
        if (cancelled) return;
        for (const id of missingPageIds) {
          fetchedFollowIdsRef.current.add(id);
        }
        setDbFollows((prev) => ({ ...prev, ...newFollows }));
      })
      .catch(() => {
        // Offline or transient Firestore error handled safely
      });
    return () => {
      cancelled = true;
    };
  }, [user, authRevision, dbPages, isOnline]);

  // Merged views (Firestore live items + email-member posts first, followed by curated starter items)
  const statuses = useMemo(
    () => [...memberStatuses.filter((s) => s.expiresAtMs > Date.now()), ...dbStatuses, ...STARTER_STATUSES],
    [memberStatuses, dbStatuses]
  );

  const posts = useMemo(() => {
    const publicMemberPosts = memberPosts
      .filter((p) => p.visibility === 'public')
      .map((p) => ({
        ...p,
        likesCount: p.likesCount + (starterLikes[p.id] ? 1 : 0),
      }));
    const adjustedStarters = STARTER_POSTS.map((p) => ({
      ...p,
      likesCount: p.likesCount + (starterLikes[p.id] ? 1 : 0),
    }));
    return [...publicMemberPosts, ...dbPosts, ...adjustedStarters];
  }, [memberPosts, dbPosts, starterLikes]);

  const combinedScheduledPosts = useMemo(() => {
    const memberScheduled = memberPosts.filter((p) => p.visibility === 'scheduled');
    return [...memberScheduled, ...dbScheduledPosts];
  }, [memberPosts, dbScheduledPosts]);

  const pages = useMemo(() => {
    const adjustedStarters = STARTER_PAGES.map((pg) => {
      const initiallyFollowed = pg.id === 'starter_page_1';
      const nowFollowed = Boolean(starterFollows[pg.id]);
      const delta = (nowFollowed ? 1 : 0) - (initiallyFollowed ? 1 : 0);
      return {
        ...pg,
        followersCount: pg.followersCount + delta,
      };
    });
    return [...dbPages, ...adjustedStarters];
  }, [dbPages, starterFollows]);

  const hiddenStarterSet = useMemo(() => new Set(hiddenStarterIds), [hiddenStarterIds]);

  const dismissStarterIds = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setHiddenStarterIds((prev) => {
      const next = Array.from(new Set([...prev, ...ids]));
      try {
        window.localStorage.setItem(HIDDEN_STARTERS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const chatMessages = useMemo(
    () => [
      ...STARTER_CHAT_MESSAGES.filter((m) => !hiddenStarterSet.has(m.id)),
      ...dbMessages,
    ],
    [dbMessages, hiddenStarterSet]
  );

  const liveSessions = useMemo(
    () => [
      ...dbLiveSessions,
      ...STARTER_LIVE_SESSIONS.filter((s) => !hiddenStarterSet.has(s.id)),
    ],
    [dbLiveSessions, hiddenStarterSet]
  );

  const videoRooms = useMemo(
    () => [
      ...dbVideoRooms,
      ...STARTER_VIDEO_ROOMS.filter((r) => !hiddenStarterSet.has(r.id)),
    ],
    [dbVideoRooms, hiddenStarterSet]
  );

  const endedVideoRooms = useMemo(() => {
    const map = new Map<string, VibeVideoRoom>();
    for (const r of [...dbMyEndedRooms, ...dbEndedPublicRooms]) {
      if (!map.has(r.id)) map.set(r.id, r);
    }
    return Array.from(map.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [dbMyEndedRooms, dbEndedPublicRooms]);

  const isAdmin = Boolean(
    user &&
      user.emailVerified &&
      (user.email || '').toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  // Unified friend directory + connected friends for Live invites & 1-on-1 Video Calls
  const directoryProfiles = useMemo(() => {
    const selfUid = user?.uid || 'guest_self';
    const map = new Map<string, VibePublicProfile>();
    for (const p of STARTER_PEOPLE) {
      map.set(p.uid, p);
    }
    for (const p of dbProfiles) {
      map.set(p.uid, p);
    }
    return Array.from(map.values()).filter((p) => p.uid !== selfUid);
  }, [dbProfiles, user]);

  const myFriendIds = useMemo(() => {
    const ids = new Set<string>(starterFriendIds);
    if (user) {
      for (const edge of dbMyFriendships) {
        if (edge.status !== 'accepted') continue;
        if (edge.userA === user.uid) ids.add(edge.userB);
        if (edge.userB === user.uid) ids.add(edge.userA);
      }
    }
    return Array.from(ids);
  }, [starterFriendIds, dbMyFriendships, user]);

  const friends = useMemo(() => {
    const profileById = new Map(directoryProfiles.map((p) => [p.uid, p]));
    const list: VibePublicProfile[] = [];
    for (const uid of myFriendIds) {
      const profile = profileById.get(uid);
      if (profile) list.push(profile);
    }
    return list.sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [directoryProfiles, myFriendIds]);

  const incomingCalls = useMemo(() => {
    if (!user) return [];
    return dbDirectCalls.filter(
      (call) => call.calleeId === user.uid && call.status === 'active'
    );
  }, [dbDirectCalls, user]);

  const allAlerts = useMemo(
    () => [...dbAlerts, ...sessionAlerts].sort((a, b) => b.createdAtMs - a.createdAtMs),
    [dbAlerts, sessionAlerts]
  );

  const allNotifications = useMemo(
    () =>
      [...dbNotifications, ...sessionNotifications].sort(
        (a, b) => b.createdAtMs - a.createdAtMs
      ),
    [dbNotifications, sessionNotifications]
  );

  const unreadNotificationCount = useMemo(
    () => allNotifications.filter((n) => !n.read).length,
    [allNotifications]
  );

  // Toast + optional browser push when brand-new Firestore notifications arrive
  const seenDbNotifIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!user) {
      seenDbNotifIdsRef.current = null;
      return;
    }
    if (seenDbNotifIdsRef.current === null) {
      seenDbNotifIdsRef.current = new Set(dbNotifications.map((n) => n.id));
      return;
    }
    for (const n of dbNotifications) {
      if (!seenDbNotifIdsRef.current.has(n.id)) {
        seenDbNotifIdsRef.current.add(n.id);
        if (!n.read) {
          const text = `${n.actorName} ${n.message}`;
          showToast(text);
          emitBrowserNotification('Vibelife', text);
        }
      }
    }
  }, [dbNotifications, user, showToast, emitBrowserNotification]);

  // Live notification when someone initiates a direct video call
  const seenCallIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const call of incomingCalls) {
      if (!seenCallIdsRef.current.has(call.id)) {
        seenCallIdsRef.current.add(call.id);
        showToast(`Incoming video call from ${call.hostName}`);
        emitBrowserNotification('Incoming Video Call', `${call.hostName} is calling you on Vibelife`);
      }
    }
  }, [incomingCalls, showToast, emitBrowserNotification]);

  // Live new-post notifications when another community member publishes a post while active
  const seenLivePostIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (seenLivePostIdsRef.current === null) {
      if (dbPosts.length > 0) {
        seenLivePostIdsRef.current = new Set(dbPosts.map((p) => p.id));
      }
      return;
    }
    for (const post of dbPosts) {
      if (!seenLivePostIdsRef.current.has(post.id)) {
        seenLivePostIdsRef.current.add(post.id);
        if (!user || post.authorId !== user.uid) {
          const snippet = post.text ? `: "${post.text.slice(0, 60)}"` : ' shared a new photo/flyer.';
          const notif: VibeNotification = {
            id: `live_post_${post.id}`,
            recipientId: user?.uid || 'guest',
            actorId: post.authorId,
            actorName: post.authorName,
            type: 'new_post',
            targetCollection: 'posts',
            targetId: post.id,
            message: `published a new post${snippet}`,
            read: false,
            createdAtMs: Date.now(),
            isSessionOnly: true,
          };
          setSessionNotifications((prev) => [notif, ...prev].slice(0, 30));
          showToast(`${post.authorName} published a new post`);
          emitBrowserNotification('New post on Vibelife', `${post.authorName}${snippet}`);
        }
      }
    }
  }, [dbPosts, user, showToast, emitBrowserNotification]);

  const likedMap = useMemo(
    () => ({ ...starterLikes, ...dbLikes }),
    [starterLikes, dbLikes]
  );

  const followedMap = useMemo(
    () => ({ ...starterFollows, ...dbFollows }),
    [starterFollows, dbFollows]
  );

  const authMember: RegisteredMember | null = useMemo(() => {
    if (user) {
      const syncedProfile = dbProfiles.find((p) => p.uid === user.uid);
      const displayName =
        syncedProfile?.displayName?.trim() ||
        user.displayName?.trim() ||
        user.email?.split('@')[0] ||
        'Registered Member';
      const isGoogle = user.providerData.some((p) => p.providerId === 'google.com');
      return {
        uid: user.uid,
        displayName,
        email: user.email || '',
        initials: getInitials(displayName),
        provider: isGoogle ? 'google' : 'registered',
      };
    }
    return registeredMember;
  }, [user, dbProfiles, registeredMember]);

  // Direct /login or ?login=1 link handler: auto-open VibeLife sign-in modal for visitors
  const loginLinkCheckedRef = useRef(false);
  useEffect(() => {
    if (!authReady || typeof window === 'undefined') return;
    const slug = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
    const params = new URLSearchParams(window.location.search);
    const wantsLogin = slug === 'login' || slug === 'signin' || params.get('login') === '1';
    const wantsRegister = slug === 'register' || params.get('register') === '1';
    if (!wantsLogin && !wantsRegister) return;

    if (authMember) {
      try {
        window.history.replaceState(null, '', '/app');
      } catch {
        // Ignore history error
      }
      return;
    }

    if (!loginLinkCheckedRef.current) {
      loginLinkCheckedRef.current = true;
      setAuthModalError(null);
      setAuthMode(wantsRegister ? 'register' : 'login');
      setIsAuthModalOpen(true);
    }
  }, [authReady, authMember]);

  const myProfile = useMemo(() => {
    if (!authMember) return null;
    return dbProfiles.find((p) => p.uid === authMember.uid) || null;
  }, [dbProfiles, authMember]);

  const getAuthToken = useCallback(async (): Promise<string | null> => {
    if (user) {
      try {
        return await user.getIdToken();
      } catch {
        return memberSessionToken;
      }
    }
    return memberSessionToken;
  }, [user, memberSessionToken]);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    (async () => {
      try {
        const token = await getAuthToken();
        const res = await fetch(apiUrl('/api/follows'), {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!active || !data) return;
        if (Array.isArray(data.followingIds)) {
          setFollowingIds(
            Array.from(
              new Set([
                ...(data.followingIds as string[]),
                'starter_person_1',
                'starter_person_2',
              ])
            )
          );
        }
        if (data.followerCounts && typeof data.followerCounts === 'object') {
          setFollowerCounts(data.followerCounts as Record<string, number>);
        }
      } catch {
        // Ignore offline error
      }
    })();
    return () => {
      active = false;
    };
  }, [authReady, authMember?.uid, getAuthToken]);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    let savedFbProfileUrl = DEFAULT_FACEBOOK_PROFILE_URL;
    try {
      const localUrl = window.localStorage.getItem(FB_PROFILE_URL_STORAGE_KEY);
      if (localUrl && /^https?:\/\//i.test(localUrl.trim())) {
        savedFbProfileUrl = localUrl.trim();
      }
    } catch {
      // Ignore storage error
    }

    const savedPlatforms = readSavedSocialPlatforms();

    (async () => {
      try {
        const token = await getAuthToken();
        const res = await fetch(apiUrl('/api/social-links/status'), {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) throw new Error('status_failed');
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) throw new Error('non_json');
        const data = (await res.json().catch(() => null)) as VibeSocialLinkState | null;
        if (active && data) {
          setSocialLinkState({
            ...data,
            fbProfileUrl: data.fbProfileUrl || savedFbProfileUrl,
            enabledPlatforms:
              Array.isArray(data.enabledPlatforms) && data.enabledPlatforms.length > 0
                ? data.enabledPlatforms
                : savedPlatforms,
          });
        }
      } catch {
        if (active) {
          setSocialLinkState((prev) =>
            prev
              ? {
                  ...prev,
                  fbProfileUrl: prev.fbProfileUrl || savedFbProfileUrl,
                  enabledPlatforms:
                    prev.enabledPlatforms && prev.enabledPlatforms.length > 0
                      ? prev.enabledPlatforms
                      : savedPlatforms,
                }
              : {
                  configured: false,
                  storageProtected: false,
                  fbConnected: false,
                  fbProfile: null,
                  fbProfileUrl: savedFbProfileUrl,
                  grantedScopes: [],
                  pages: [],
                  selectedPageId: '',
                  selectedPageName: '',
                  selectedIgId: '',
                  selectedIgUsername: '',
                  autoCrosspostFacebook: true,
                  autoCrosspostInstagram: true,
                  autoPromptProfileShare: true,
                  includeVibeLifeLink: true,
                  instagramTextFallbackCard: true,
                  vibeLifeShareUrl: PRIMARY_WEBSITE_APP_URL,
                  enabledPlatforms: savedPlatforms,
                  recentLogs: [],
                  devCallbackUrl: '',
                  sharedCallbackUrl: '',
                }
          );
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [authReady, authMember?.uid, getAuthToken]);

  const ads = useMemo(() => {
    const byId = new Map<string, VibeAd>();
    for (const item of serverAds) byId.set(item.id, item);
    for (const item of dbAds) {
      const prev = byId.get(item.id);
      byId.set(
        item.id,
        prev
          ? {
              ...prev,
              ...item,
              clicksCount: Math.max(prev.clicksCount || 0, item.clicksCount || 0),
            }
          : item
      );
    }
    return Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [serverAds, dbAds]);

  const handleAdCreated = useCallback((ad: VibeAd) => {
    setServerAds((prev) => [ad, ...prev.filter((item) => item.id !== ad.id)]);
  }, []);

  const handleTrackAdClick = useCallback(
    (ad: VibeAd) => {
      setServerAds((prev) =>
        prev.map((item) =>
          item.id === ad.id ? { ...item, clicksCount: item.clicksCount + 1 } : item
        )
      );
      void fetch(apiUrl(`/api/ads/${encodeURIComponent(ad.id)}/click`), {
        method: 'POST',
        credentials: 'include',
      }).catch(() => {});
      if (isVerifiedFirebaseUser(user) && dbAds.some((item) => item.id === ad.id)) {
        void incrementAdClickInFirestore(ad.id, user).catch(() => {});
      }
    },
    [user, dbAds]
  );

  const handleDeleteAd = useCallback(
    async (ad: VibeAd) => {
      try {
        const inFirestore = Boolean(user && dbAds.some((item) => item.id === ad.id));
        const inServer = serverAds.some((item) => item.id === ad.id);
        let removedAny = false;
        let errorMsg = 'Could not remove that ad.';

        if (inServer) {
          const token = await getAuthToken();
          const res = await fetch(apiUrl(`/api/ads/${encodeURIComponent(ad.id)}`), {
            method: 'DELETE',
            credentials: 'include',
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          });
          if (res.ok) {
            setServerAds((prev) => prev.filter((item) => item.id !== ad.id));
            removedAny = true;
          } else {
            const data = await res.json().catch(() => null);
            if (data?.error) errorMsg = String(data.error);
          }
        }

        if (inFirestore) {
          await deleteAdInFirestore(ad.id);
          setDbAds((prev) => prev.filter((item) => item.id !== ad.id));
          removedAny = true;
        }

        if (removedAny) {
          showToast('Ad removed.');
        } else {
          showToast(errorMsg);
        }
      } catch {
        showToast('Network error while removing ad.');
      }
    },
    [getAuthToken, showToast, user, dbAds, serverAds]
  );

  // Firebase Email/Password + Google Authentication handlers
  const openAuthModal = useCallback((mode: 'login' | 'register' = 'login') => {
    setAuthModalError(null);
    setAuthMode(mode);
    setIsAccountMenuOpen(false);
    setIsAuthModalOpen(true);
  }, []);

  const handleRegisteredAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setAuthModalError('You are offline — turn on cellular data or Wi-Fi to sign in.');
      return;
    }
    const email = authEmailInput.trim().toLowerCase();
    const password = authPasswordInput;
    const rawDisplayName = authDisplayNameInput.trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAuthModalError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setAuthModalError('Password must be at least 6 characters.');
      return;
    }

    setAuthModalError(null);
    setIsAuthSubmitting(true);
    try {
      if (authMode === 'register') {
        const displayName = rawDisplayName.length >= 2 ? rawDisplayName : formatNameFromEmail(email);
        const createdUser = await registerWithEmailPassword(email, password, displayName);
        setAuthPasswordInput('');
        setAuthDisplayNameInput('');
        setIsAuthModalOpen(false);
        showToast(
          createdUser.emailVerified
            ? `Signed in to VibeLife as ${displayName}`
            : `Account created for ${displayName}! Verify the link sent to ${email} to unlock Firestore cloud writes.`
        );
      } else {
        const signedInUser = await signInWithEmailPassword(email, password);
        setAuthPasswordInput('');
        setIsAuthModalOpen(false);
        const label = signedInUser.displayName || formatNameFromEmail(email);
        showToast(
          signedInUser.emailVerified
            ? `Welcome back, ${label}`
            : `Welcome back, ${label}. Please verify your email link to enable Cloud Firestore sync.`
        );
      }
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/operation-not-allowed') {
        setAuthModalError(
          'Email/Password sign-in is not enabled yet in Firebase Console → Authentication → Sign-in method.'
        );
      } else if (code === 'auth/email-already-in-use') {
        setAuthModalError('This email is already registered. Switch to Sign In and enter your password.');
      } else if (code === 'auth/weak-password') {
        setAuthModalError('Please choose a stronger password (at least 6 characters).');
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthModalError('Invalid email or password. Please check your details and try again.');
      } else if (code === 'auth/too-many-requests') {
        setAuthModalError('Too many attempts. Please wait a moment and try again.');
      } else if (code === 'auth/verification-email-failed' && err instanceof Error) {
        setAuthPasswordInput('');
        setAuthModalError(err.message);
      } else if (code === 'auth/network-request-failed') {
        setAuthModalError('Network error connecting to Firebase Authentication. Check your connection.');
      } else {
        setAuthModalError('Could not complete sign in. Please check your details and try again.');
      }
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    const email = authEmailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAuthModalError('Enter your email address above first, then tap Forgot Password.');
      return;
    }
    setIsSendingReset(true);
    setAuthModalError(null);
    try {
      await resetPasswordWithEmail(email);
      showToast('If an account exists for that email, a password reset link has been sent.');
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/user-not-found') {
        showToast('If an account exists for that email, a password reset link has been sent.');
      } else {
        setAuthModalError('Could not send password reset email. Check your email and try again.');
      }
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    try {
      await resendVerificationEmail(user);
      showToast(`Verification email sent to ${user.email || 'your inbox'}.`);
    } catch {
      showToast('Please wait a minute before requesting another verification email.');
    }
  };

  const handleRefreshVerification = async () => {
    if (!user) return;
    setIsRefreshingVerification(true);
    try {
      const refreshed = await refreshCurrentUser();
      if (refreshed?.emailVerified) {
        setUser(refreshed);
        setAuthRevision((prev) => prev + 1);
        await Promise.all([
          syncPrivateUserProfile(refreshed),
          syncPublicProfile(refreshed),
        ]);
        showToast('Email verified! Cloud Firestore sync is now active.');
      } else {
        showToast('Email not verified yet — open the verification link in your inbox, then refresh.');
      }
    } catch {
      showToast('Could not refresh verification status. Try again.');
    } finally {
      setIsRefreshingVerification(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!isOnline) {
      setAuthModalError('You are offline — turn on cellular data or Wi-Fi to sign in with Google.');
      return;
    }
    setAuthModalError(null);
    setIsAuthSubmitting(true);
    try {
      await signInWithPopup(auth, googleProvider);
      setIsAuthModalOpen(false);
      showToast('Signed in to VibeLife with Google.');
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      const isInIframe =
        typeof window !== 'undefined' &&
        (() => {
          try {
            return window.self !== window.top;
          } catch {
            return true;
          }
        })();

      if (code === 'auth/unauthorized-domain') {
        setAuthModalError(
          `Google Sign-In is not enabled on "${host}" yet. Add this domain in Firebase Console or use Email & Password above.`
        );
      } else if (code === 'auth/popup-closed-by-user') {
        setAuthModalError(
          'Google Sign-In window was closed. Try again, or use Email & Password above.'
        );
      } else if (
        !isInIframe &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/web-storage-unsupported' ||
          code === 'auth/internal-error' ||
          code === 'auth/cancelled-popup-request')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          setAuthModalError(
            'Google Sign-In could not open here. Use Email & Password above to sign in.'
          );
        }
      } else if (isInIframe) {
        setAuthModalError(
          'This embedded preview blocked Google Sign-In popups. Use Email & Password above to log in, or open VibeLife in a full Chrome tab.'
        );
      } else {
        setAuthModalError(
          `Google Sign-In could not complete (${code || 'browser restriction'}). Use Email & Password above to sign in.`
        );
      }
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    if (user) {
      await signOutFirebase().catch(() => {});
    }
    await fetch(apiUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: 'include',
      headers: memberSessionToken
        ? { Authorization: `Bearer ${memberSessionToken}` }
        : undefined,
    }).catch(() => {});
    try {
      window.localStorage.removeItem(MEMBER_TOKEN_SESSION_KEY);
      window.sessionStorage.removeItem(MEMBER_TOKEN_SESSION_KEY);
      window.localStorage.removeItem(STATIC_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setRegisteredMember(null);
    setMemberSessionToken(null);
    setIsAccountMenuOpen(false);
    showToast('Signed out.');
  };

  // Leak reporting handler
  const handleReportLeak = async (
    surface: PrivacyAlertRecord['surface'],
    categories: string,
    actionTaken: PrivacyAlertRecord['actionTaken'],
    summary: string
  ) => {
    showToast(`Potential leak reported: ${categories}`);
    if (isVerifiedFirebaseUser(user)) {
      await recordPrivacyAlert(user.uid, {
        surface,
        categories,
        actionTaken,
        summary,
      });
    } else {
      setSessionAlerts((prev) => [
        {
          id: `local_${Date.now()}`,
          userId: auth.currentUser?.uid || registeredMember?.uid || 'guest',
          surface,
          categories,
          actionTaken,
          summary,
          createdAtMs: Date.now(),
        },
        ...prev,
      ]);
    }
  };

  const handleToggleLike = async (post: VibePost) => {
    if (post.id.startsWith('starter_') || post.id.startsWith('local_') || !user) {
      setStarterLikes((prev) => ({ ...prev, [post.id]: !prev[post.id] }));
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      showToast('Please verify your email link first to save likes to Cloud Firestore.');
      return;
    }
    const currentlyLiked = Boolean(dbLikes[post.id]);
    setDbLikes((prev) => ({ ...prev, [post.id]: !currentlyLiked }));
    try {
      await togglePostLike(post.id, user.uid, currentlyLiked, {
        recipientId: post.authorId,
        actorUser: user,
        postPreview: post.text,
      });
    } catch {
      setDbLikes((prev) => ({ ...prev, [post.id]: currentlyLiked }));
      showToast('Could not update like right now. Please try again.');
    }
  };

  const handlePublishTrendingPost = async (rawText: string): Promise<boolean> => {
    const cleanText = rawText.trim().slice(0, VIBE_LIMITS.POST_TEXT_MAX);
    if (!cleanText) return false;
    if (user) {
      if (!isVerifiedFirebaseUser(user)) {
        showToast('Please verify your email link first to publish posts to Cloud Firestore.');
        return false;
      }
      const createdId = await createPost(user, cleanText);
      if (createdId) {
        showToast('Trending post published!');
        return true;
      }
      return false;
    }
    if (registeredMember) {
      const localId = `local_post_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const localPost: VibePost = {
        id: localId,
        authorId: registeredMember.uid,
        authorName: registeredMember.displayName,
        authorInitials: registeredMember.initials,
        verified: false,
        text: cleanText,
        likesCount: 0,
        commentsCount: 0,
        visibility: 'public',
        createdAtMs: Date.now(),
      };
      setMemberPosts((prev) => {
        const next = [localPost, ...prev].slice(0, 60);
        try {
          window.localStorage.setItem(MEMBER_POSTS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
      showToast('Trending post published!');
      return true;
    }
    openAuthModal('login');
    return false;
  };

  const handleToggleFollow = async (page: VibePage) => {
    if (page.id.startsWith('starter_') || !user) {
      setStarterFollows((prev) => ({ ...prev, [page.id]: !prev[page.id] }));
      return;
    }
    if (!isVerifiedFirebaseUser(user)) {
      showToast('Please verify your email link first to follow pages in Cloud Firestore.');
      return;
    }
    const currentlyFollowing = Boolean(dbFollows[page.id]);
    setDbFollows((prev) => ({ ...prev, [page.id]: !currentlyFollowing }));
    await togglePageFollow(page.id, user.uid, currentlyFollowing, {
      recipientId: page.ownerId,
      actorUser: user,
      pageName: page.name,
    });
  };

  const handleToggleBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('Browser notifications are not supported on this device.');
      return;
    }
    if (window.Notification.permission === 'granted') {
      setBrowserAlertsEnabled((prev) => !prev);
      return;
    }
    const permission = await window.Notification.requestPermission();
    if (permission === 'granted') {
      setBrowserAlertsEnabled(true);
      showToast('Browser notifications enabled for live streams, calls & posts.');
    } else {
      showToast('Notification permission was declined in your browser settings.');
    }
  };

  const handleMarkNotificationRead = async (notif: VibeNotification) => {
    if (notif.isSessionOnly || !user) {
      setSessionNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n))
      );
      return;
    }
    await markNotificationRead(user.uid, notif.id);
  };

  const handleMarkAllNotificationsRead = async () => {
    setSessionNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (user) {
      const unreadDbIds = dbNotifications.filter((n) => !n.read).map((n) => n.id);
      await markAllNotificationsRead(user.uid, unreadDbIds);
    }
  };

  const handleDeleteNotification = async (notif: VibeNotification) => {
    if (notif.isSessionOnly || !user) {
      setSessionNotifications((prev) => prev.filter((n) => n.id !== notif.id));
      return;
    }
    await deleteUserNotification(user.uid, notif.id);
  };

  const navigateToTab = useCallback((tab: VibeTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const targetPath = tab === 'home' ? '/app' : tab === 'app' ? '/install' : `/${tab}`;
      if (
        window.location.pathname !== targetPath &&
        !window.location.search &&
        !/^\/j\//.test(window.location.pathname) &&
        window.location.pathname !== '/today'
      ) {
        try {
          window.history.replaceState(null, '', targetPath);
        } catch {
          // Ignore history error in restricted contexts
        }
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const verifiedUserIds = verificationConfig?.verifiedUserIds || [];
  const verifiedPageIds = verificationConfig?.verifiedPageIds || [];

  const openVerificationModal = useCallback(
    (targetType: VibeVerificationTargetType = 'user', pageId?: string) => {
      setIsAccountMenuOpen(false);
      setVerificationTarget({ targetType, pageId });
      setIsVerificationOpen(true);
    },
    []
  );

  const jumpToLive = useCallback(
    (mode: LiveSubTab, sessionId?: string, roomId?: string) => {
      setMessagesSubTab(mode === 'rooms' ? 'rooms' : mode === 'calls' ? 'calls' : 'live');
      setLiveFocusRequest({ mode, sessionId, roomId });
      navigateToTab('messages');
    },
    [navigateToTab]
  );

  const openBibleSection = useCallback(
    (section: BibleSection) => {
      setBibleSection(section);
      navigateToTab('bible');
    },
    [navigateToTab]
  );

  const handleHostBibleStudyRoom = useCallback(
    async (roomTitle: string) => {
      const hasFirebaseUser = Boolean(user);
      if (isVerifiedFirebaseUser(user)) {
        const roomId = await createVideoRoom(user, {
          name: roomTitle.slice(0, VIBE_LIMITS.ROOM_NAME_MAX),
          roomType: 'group',
        });
        if (roomId) {
          jumpToLive('rooms', undefined, roomId);
          showToast('Live Bible Study Room opened!');
          return;
        }
      }
      jumpToLive('rooms');
      showToast(
        hasFirebaseUser
          ? 'Please verify your email address before launching a Live Bible Study Room.'
          : 'Log in to create a Live Bible Study Room, or join an open room.'
      );
    },
    [jumpToLive, showToast, user]
  );

  const navigatePath = useCallback(
    (path: string) => {
      if (path === '/today') {
        jumpToLive('rooms', undefined, SPECIAL_TODAY_ROOM_ID);
      } else if (path === '/live') {
        jumpToLive('streams');
      } else if (path === '/bible') {
        openBibleSection('read');
      } else if (path === '/bible/materials') {
        openBibleSection('materials');
      } else if (path === '/bible/trivia') {
        openBibleSection('trivia');
      } else if (path === '/bible/studies') {
        openBibleSection('studies');
      } else if (path === '/bible/homecell') {
        openBibleSection('homecell');
      } else if (path === '/pages' || path === '/friends') {
        navigateToTab('friends');
      } else if (path === '/vibes') {
        navigateToTab('vibes');
      } else if (path === '/market') {
        navigateToTab('market');
      } else if (path === '/messages') {
        navigateToTab('messages');
      } else if (path === '/profile' || path === '/website') {
        navigateToTab('profile');
      } else if (path === '/install' || path === '/download-app') {
        navigateToTab('app');
      } else {
        navigateToTab('home');
      }
    },
    [jumpToLive, navigateToTab, openBibleSection]
  );

  const handleToggleSavedVibe = useCallback(
    (vibeId: string) => {
      setSavedVibeIds((prev) => {
        const exists = prev.includes(vibeId);
        const next = exists ? prev.filter((id) => id !== vibeId) : [vibeId, ...prev];
        try {
          window.localStorage.setItem(SAVED_VIBES_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        showToast(exists ? 'Removed from Saved Vibes.' : 'Saved to your Vibe collection.');
        return next;
      });
    },
    [showToast]
  );

  const handleToggleFollowCreator = useCallback(
    async (targetId: string, targetName?: string) => {
      if (!authMember) {
        openAuthModal('login');
        return;
      }
      const currentlyFollowing = followingIds.includes(targetId);
      setFollowingIds((prev) =>
        currentlyFollowing ? prev.filter((id) => id !== targetId) : [...prev, targetId]
      );
      setFollowerCounts((prev) => ({
        ...prev,
        [targetId]: Math.max(0, (prev[targetId] || 0) + (currentlyFollowing ? -1 : 1)),
      }));
      try {
        const token = await getAuthToken();
        const res = await fetch(apiUrl('/api/follows/toggle'), {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ targetId }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data) {
          if (Array.isArray(data.followingIds)) {
            setFollowingIds(data.followingIds as string[]);
          }
          if (typeof data.targetFollowersCount === 'number') {
            setFollowerCounts((prev) => ({
              ...prev,
              [targetId]: data.targetFollowersCount,
            }));
          }
          showToast(
            data.following
              ? `Following ${targetName || 'creator'}!`
              : `Unfollowed ${targetName || 'creator'}.`
          );
          return;
        }
      } catch {
        // Keep optimistic state when offline
      }
      showToast(
        currentlyFollowing
          ? `Unfollowed ${targetName || 'creator'}.`
          : `Following ${targetName || 'creator'}!`
      );
    },
    [authMember, followingIds, getAuthToken, openAuthModal, showToast]
  );

  const handleStartDirectMessage = useCallback(
    (person: VibePublicProfile) => {
      setMessagesSubTab('messenger');
      setDmTargetRequest({ person, key: Date.now() });
      navigateToTab('messages');
    },
    [navigateToTab]
  );

  const handleStartDirectVideoCall = useCallback(
    (person: VibePublicProfile) => {
      setMessagesSubTab('calls');
      setLiveFocusRequest({ mode: 'calls' });
      navigateToTab('messages');
      showToast(`Tap Call next to ${person.displayName} in Private Video Calls.`);
    },
    [navigateToTab, showToast]
  );

  const handleToggleSpecialToday = useCallback(
    async (nextActive: boolean) => {
      try {
        const token = await getAuthToken();
        const res = await fetch(apiUrl('/api/special-today/toggle'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: 'include',
          body: JSON.stringify({ active: nextActive }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          showToast(data?.error || 'Could not update Today Open Room pass.');
          return;
        }
        const activeNow = Boolean(data?.active);
        setSpecialTodayActive(activeNow);
        showToast(
          activeNow
            ? "Today's Open 45-Min Guest Video Room (/today) is active."
            : 'Open guest pass ended. Video Rooms are back to Registered Members Only.'
        );
      } catch {
        showToast('Network error while updating Today Open Room setting.');
      }
    },
    [getAuthToken, showToast]
  );

  const friendSuggestions = useMemo(
    () =>
      directoryProfiles.filter(
        (p) => !myFriendIds.includes(p.uid) && !dismissedSuggestionIds.includes(p.uid)
      ),
    [directoryProfiles, myFriendIds, dismissedSuggestionIds]
  );

  const handleAcceptFriendSuggestion = useCallback(
    (person: VibePublicProfile) => {
      setStarterFriendIds((prev) => {
        if (prev.includes(person.uid)) return prev;
        const next = [...prev, person.uid];
        try {
          window.localStorage.setItem(STARTER_FRIENDS_STORAGE_KEY, JSON.stringify(next));
          window.dispatchEvent(new Event('vibelife-friends-updated'));
        } catch {
          // Ignore storage errors
        }
        return next;
      });
      showToast(`Connected with ${person.displayName}!`);
    },
    [showToast]
  );

  const handleDismissFriendSuggestion = useCallback((personId: string) => {
    setDismissedSuggestionIds((prev) =>
      prev.includes(personId) ? prev : [...prev, personId]
    );
  }, []);

  const handleSelectTopSection = useCallback(
    (section: CenterTopSection) => {
      setCenterTopSection(section);
      if (section === 'video') {
        navigateToTab('vibes');
      } else if (section === 'communities') {
        navigateToTab('friends');
      } else if (section === 'bible') {
        navigateToTab('bible');
      } else {
        navigateToTab('home');
      }
    },
    [navigateToTab]
  );

  const activeTopSection: CenterTopSection | null =
    activeTab === 'vibes'
      ? 'video'
      : activeTab === 'friends'
        ? 'communities'
        : activeTab === 'bible'
          ? 'bible'
          : activeTab === 'home'
            ? centerTopSection === 'video' ||
              centerTopSection === 'communities' ||
              centerTopSection === 'bible'
              ? 'posts'
              : centerTopSection
            : null;

  const topSubTabs: Array<{ id: CenterTopSection; label: string }> = [
    { id: 'posts', label: 'Posts' },
    { id: 'photos', label: 'Photos' },
    { id: 'video', label: 'Video' },
    { id: 'communities', label: 'Communities' },
    { id: 'bible', label: 'Bible' },
    { id: 'trending', label: 'Trending' },
    { id: 'saved', label: 'Saved' },
  ];

  const navItems: Array<{
    id: VibeTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'vibes', label: 'Vibes', icon: Clapperboard },
    { id: 'friends', label: 'Friends', icon: Users },
    { id: 'messages', label: 'Messages', icon: MessageCircle },
    { id: 'market', label: 'Market', icon: ShoppingBag },
  ];

  return (
    <div className="min-h-screen lg:h-screen bg-[#080E1A] text-[#F4F6FB] flex flex-col lg:overflow-hidden">
      {/* Main 3-Column Social Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Desktop Left Navigation Sidebar */}
        <aside className="hidden lg:block w-[236px] shrink-0 h-full border-r border-[#1C2942]">
          <WorkspaceLeftSidebar
            activeTab={activeTab}
            activeMessagesSubTab={messagesSubTab}
            centerTopSection={centerTopSection}
            bibleSection={bibleSection}
            unreadMessagesCount={incomingCalls.length}
            authMember={authMember}
            friendSuggestions={friendSuggestions}
            onSelectNewsfeed={() => {
              setCenterTopSection('posts');
              navigateToTab('home');
            }}
            onSelectTab={navigateToTab}
            onOpenBibleSection={openBibleSection}
            onJumpToLive={(mode) => jumpToLive(mode)}
            onOpenVibePulse={() => {
              setCenterTopSection('trending');
              navigateToTab('home');
            }}
            onOpenFreePromo={() => setQuickAdPlanId('1_week')}
            onAcceptFriendSuggestion={handleAcceptFriendSuggestion}
            onDismissFriendSuggestion={handleDismissFriendSuggestion}
            onOpenProfileOrAuth={() => {
              if (authMember) {
                navigateToTab('profile');
              } else {
                openAuthModal('login');
              }
            }}
          />
        </aside>

        {/* Center Top Header + Scrollable Feed / Hub Viewport */}
        <div className="flex-1 min-w-0 flex flex-col min-h-0 bg-[#080E1A]">
          {/* Workspace Top Bar */}
          <header className="h-14 lg:h-16 bg-[#0B1220] border-b border-[#1C2942] px-3 sm:px-6 flex items-center justify-between gap-3 shrink-0 z-30">
            {/* Mobile Drawer Button + Brand */}
            <div className="flex items-center gap-2.5 lg:hidden shrink-0">
              <button
                type="button"
                onClick={() => setIsMobileNavOpen(true)}
                aria-label="Open menu"
                className="w-9 h-9 rounded-xl bg-[#131C30] border border-[#1C2942] text-[#F4F6FB] flex items-center justify-center cursor-pointer"
              >
                <Menu className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCenterTopSection('posts');
                  navigateToTab('home');
                }}
                className="inline-flex items-center gap-2 cursor-pointer"
              >
                <img
                  src="/icon.svg"
                  alt="VibeLife"
                  className="w-7 h-7 rounded-full"
                />
                <span className="font-display font-extrabold text-base text-[#F4F6FB]">
                  VibeLife
                </span>
              </button>
            </div>

            {/* Horizontal Section Sub-Nav Tabs */}
            <nav
              aria-label="Workspace view tabs"
              className="hidden md:flex items-center gap-5 lg:gap-7 h-full overflow-x-auto no-scrollbar"
            >
              {topSubTabs.map((tab) => {
                const isActive = activeTopSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectTopSection(tab.id)}
                    className={`h-full px-1 text-[13px] font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'text-[#F4F6FB] border-[#3B82F6]'
                        : 'text-[#8EA3C7] border-transparent hover:text-[#F4F6FB]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            {/* Right User Account & Utilities */}
            <div className="relative shrink-0 flex items-center gap-2 ml-auto">
              <PWAInstallButton
                variant="compact"
                openSignal={installModalSignal}
                onOpenAppCenter={() => navigateToTab('app')}
              />
              <button
                type="button"
                onClick={() => {
                  setIsAccountMenuOpen(false);
                  setIsNotificationsOpen((prev) => !prev);
                }}
                aria-label={`Notifications (${unreadNotificationCount} unread)`}
                className="lg:hidden relative w-9 h-9 rounded-xl bg-[#131C30] border border-[#1C2942] text-[#F4F6FB] flex items-center justify-center cursor-pointer"
              >
                <Bell className="w-4 h-4 text-[#8EA3C7]" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#EF4444] text-white text-[9px] font-bold font-mono-tabular flex items-center justify-center">
                    {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                  </span>
                )}
              </button>

              {authMember ? (
                <div className="relative flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsAccountMenuOpen((prev) => !prev)}
                    className="flex items-center gap-2.5 rounded-xl px-2 py-1 hover:bg-[#131C30] transition-colors text-left cursor-pointer"
                  >
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#3B82F6] to-[#00D2FF] text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
                      {authMember.initials}
                    </div>
                    <div className="hidden sm:block leading-tight">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-semibold text-[#F4F6FB] max-w-[110px] truncate">
                          {authMember.displayName}
                        </span>
                        {verifiedUserIds.includes(authMember.uid) && (
                          <VerifiedBadgeIcon kind="user" sizeClass="w-3.5 h-3.5" />
                        )}
                      </div>
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleSignOut();
                        }}
                        className="text-[11px] text-[#8EA3C7] hover:text-[#F4F6FB] transition-colors"
                      >
                        Log Out
                      </span>
                    </div>
                  </button>

                  {isAccountMenuOpen && (
                    <div className="absolute right-0 top-full mt-2 w-64 bg-[#0D1829] border border-[#1C2942] rounded-2xl p-2 shadow-xl z-50 space-y-1">
                      <div className="px-3 py-2 border-b border-[#1C2942]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-[#F4F6FB] truncate">
                            {authMember.displayName}
                          </span>
                          {verifiedUserIds.includes(authMember.uid) && (
                            <VerifiedBadgeIcon kind="user" sizeClass="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="text-[11px] text-[#8EA3C7] truncate">
                          {authMember.email}
                        </div>
                        <div className="text-[11px] text-emerald-400 mt-0.5">
                          {authMember.provider === 'google'
                            ? 'Google Account · Free Member'
                            : 'Registered Member · Free Member'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAccountMenuOpen(false);
                          navigateToTab('profile');
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-[#3B82F6] hover:bg-[#131C30] flex items-center gap-2 cursor-pointer"
                      >
                        <UserIcon className="w-4 h-4 shrink-0" />
                        <span>Creator Profile &amp; Website</span>
                      </button>
                      <PWAInstallButton
                        variant="menu"
                        onOpenAppCenter={() => navigateToTab('app')}
                        onAfterClick={() => setIsAccountMenuOpen(false)}
                      />
                      <button
                        type="button"
                        onClick={() => openVerificationModal('user')}
                        className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-[#00d2ff] hover:bg-[#131C30] flex items-center gap-2 cursor-pointer"
                      >
                        <BadgeCheck className="w-4 h-4 shrink-0" />
                        <span>
                          {verifiedUserIds.includes(authMember.uid)
                            ? 'Verified Badge (Active)'
                            : 'Get Verified Badge · Free'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setIsAccountMenuOpen(false);
                          const loginLink = `${getPublicAppOrigin()}/login`;
                          try {
                            await navigator.clipboard.writeText(loginLink);
                            showToast(`VibeLife Login Link copied: ${loginLink}`);
                          } catch {
                            showToast(`VibeLife Login Link: ${loginLink}`);
                          }
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-[#00d2ff] hover:bg-[#131C30] flex items-center gap-2 cursor-pointer"
                      >
                        <Copy className="w-4 h-4 shrink-0" />
                        <span>Copy VibeLife Login Link</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAccountMenuOpen(false);
                          setIsSocialLinkOpen(true);
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-[#F4F6FB] hover:bg-[#131C30] flex items-center gap-2 cursor-pointer"
                      >
                        <Share2 className="w-4 h-4 text-[#00d2ff] shrink-0" />
                        <span className="truncate">
                          {socialLinkState?.fbConnected && socialLinkState.selectedPageName
                            ? `FB Auto-Post: ${socialLinkState.selectedPageName}`
                            : socialLinkState?.fbProfileUrl
                              ? 'Facebook Profile Linked ✓'
                              : 'Link Facebook & Instagram'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAccountMenuOpen(false);
                          setIsShieldOpen(true);
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-[#F4F6FB] hover:bg-[#131C30] flex items-center gap-2 cursor-pointer"
                      >
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        <span>Privacy &amp; Leak Shield ({allAlerts.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextMode =
                            dataSaverMode === 'auto'
                              ? 'on'
                              : dataSaverMode === 'on'
                                ? 'off'
                                : 'auto';
                          setDataSaverMode(nextMode);
                          showToast(
                            nextMode === 'on'
                              ? 'Cellular Data Saver: Always On'
                              : nextMode === 'off'
                                ? 'HD Media Mode: Always On'
                                : 'Cellular Data Saver: Auto'
                          );
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-[#F4F6FB] hover:bg-[#131C30] flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Signal
                            className={`w-4 h-4 ${
                              isDataSaverActive ? 'text-emerald-400' : 'text-[#00d2ff]'
                            }`}
                          />
                          <span>Cellular Data Saver</span>
                        </span>
                        <span className="text-[11px] font-mono-tabular text-[#00d2ff] uppercase">
                          {dataSaverMode}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-medium text-red-300 hover:bg-[#131C30] flex items-center gap-2 cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Log In</span>
                </button>
              )}
            </div>
          </header>

          {/* Compact Mobile Horizontal Section Switcher */}
          <div className="md:hidden bg-[#0B1220] border-b border-[#1C2942] px-3 flex items-center gap-4 overflow-x-auto no-scrollbar shrink-0">
            {topSubTabs.map((tab) => {
              const isActive = activeTopSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectTopSection(tab.id)}
                  className={`py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#F4F6FB] border-[#3B82F6]'
                      : 'text-[#8EA3C7] border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Center Scrollable Main Content Viewport */}
          <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-5 pb-20 lg:pb-8">
            <div
              className={
                activeTab === 'vibes' || activeTab === 'bible' || activeTab === 'app'
                  ? 'max-w-5xl mx-auto'
                  : 'max-w-3xl mx-auto'
              }
            >
              {/* Email Verification Reminder for New Firebase Email/Password Accounts */}
              {user && !user.emailVerified && (
                <div className="mb-4 bg-amber-500/12 border border-amber-500/40 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-amber-100 space-y-0.5 min-w-0">
                    <div className="font-semibold text-amber-300">
                      Verify {user.email || 'your email'} to unlock Cloud Firestore sync
                    </div>
                    <p className="text-amber-200/90">
                      Open the verification link sent to your inbox, then tap Refresh Status.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleResendVerification()}
                      className="min-h-[34px] px-3 rounded-xl bg-[#13223A] border border-amber-500/40 text-xs font-semibold text-amber-200 hover:text-white cursor-pointer"
                    >
                      Resend Link
                    </button>
                    <button
                      type="button"
                      disabled={isRefreshingVerification}
                      onClick={() => void handleRefreshVerification()}
                      className="min-h-[34px] px-3 rounded-xl bg-[#F5C542] text-[#070E1A] text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {isRefreshingVerification ? 'Checking...' : 'I Verified — Refresh'}
                    </button>
                  </div>
                </div>
              )}

              {/* Global Incoming 1-on-1 Video Call Banner */}
              {incomingCalls.length > 0 && (
                <div className="mb-4 space-y-2">
                  {incomingCalls.map((call) => (
                    <div
                      key={call.id}
                      className="bg-emerald-500/12 border border-emerald-500/40 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0">
                          <PhoneIncoming className="w-5 h-5 text-emerald-300" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-display font-bold text-sm text-[#F4F6FB] truncate">
                            Incoming video call from {call.hostName}
                          </div>
                          <div className="text-xs text-emerald-300 truncate">
                            {call.name}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => jumpToLive('calls', undefined, call.id)}
                          className="min-h-[40px] px-4 rounded-xl bg-emerald-400 text-[#070E1A] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                        >
                          <Video className="w-4 h-4" />
                          <span>Answer Video Call</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => endVideoRoom(call.id)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <PhoneOff className="w-3.5 h-3.5" />
                          <span>Decline</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Mobile Privacy Shield quick strip */}
              {activeTab !== 'vibes' && activeTab !== 'profile' && (
                <div className="lg:hidden mb-4 flex items-center justify-between gap-3 bg-[#131C30] border border-[#1C2942] rounded-xl px-3.5 py-2.5">
                  <div className="flex items-center gap-2 text-xs text-[#C7D4EA] min-w-0">
                    {allAlerts.length > 0 ? (
                      <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    <span className="truncate">
                      {leakProtectionEnabled
                        ? `Personal info protected · ${allAlerts.length} leak report(s)`
                        : 'Leak guard paused'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsShieldOpen(true)}
                    className="text-xs font-semibold text-[#3B82F6] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Privacy Shield
                  </button>
                </div>
              )}

              {activeTab === 'home' && (
                <FeedView
                  user={user}
                  authMember={authMember}
                  isAdmin={isAdmin}
                  getAuthToken={getAuthToken}
                  statuses={statuses}
                  posts={posts}
                  ads={ads}
                  scheduledPosts={combinedScheduledPosts}
                  liveSessions={liveSessions}
                  likedMap={likedMap}
                  verifiedUserIds={verifiedUserIds}
                  leakProtectionEnabled={leakProtectionEnabled}
                  isDataSaverActive={isDataSaverActive}
                  socialLinkState={socialLinkState}
                  feedFilter={
                    centerTopSection === 'photos' ||
                    centerTopSection === 'trending' ||
                    centerTopSection === 'saved'
                      ? centerTopSection
                      : 'posts'
                  }
                  feedSearchQuery={feedSearchQuery}
                  externalViewStatus={externalViewStatus}
                  onClearExternalViewStatus={() => setExternalViewStatus(null)}
                  openStatusComposerSignal={openStatusComposerSignal}
                  onOpenVideoRoom={() => jumpToLive('rooms')}
                  onMemberPostCreated={(newPost) => {
                    setMemberPosts((prev) => {
                      const next = [newPost, ...prev].slice(0, 60);
                      try {
                        window.localStorage.setItem(MEMBER_POSTS_STORAGE_KEY, JSON.stringify(next));
                      } catch {
                        // Ignore storage quota errors
                      }
                      return next;
                    });
                  }}
                  onMemberPostUpdated={(postId, patch) => {
                    setMemberPosts((prev) => {
                      const next = prev.map((p) =>
                        p.id === postId
                          ? { ...p, text: patch.text, imageData: patch.imageData }
                          : p
                      );
                      try {
                        window.localStorage.setItem(MEMBER_POSTS_STORAGE_KEY, JSON.stringify(next));
                      } catch {
                        // Ignore storage error
                      }
                      return next;
                    });
                  }}
                  onMemberPostDeleted={(postId) => {
                    setMemberPosts((prev) => {
                      const next = prev.filter((p) => p.id !== postId);
                      try {
                        window.localStorage.setItem(MEMBER_POSTS_STORAGE_KEY, JSON.stringify(next));
                      } catch {
                        // Ignore storage error
                      }
                      return next;
                    });
                  }}
                  onMemberPostPublished={(postId) => {
                    setMemberPosts((prev) => {
                      const next = prev.map((p) =>
                        p.id === postId ? { ...p, visibility: 'public' as const } : p
                      );
                      try {
                        window.localStorage.setItem(MEMBER_POSTS_STORAGE_KEY, JSON.stringify(next));
                      } catch {
                        // Ignore storage error
                      }
                      return next;
                    });
                  }}
                  hasMorePosts={dbPosts.length >= postsLimit && postsLimit < 300}
                  onLoadMorePosts={() => setPostsLimit((prev) => Math.min(prev + 50, 300))}
                  onMemberStatusCreated={(newStatus) => {
                    setMemberStatuses((prev) => {
                      const next = [newStatus, ...prev].slice(0, 30);
                      try {
                        window.localStorage.setItem(MEMBER_STATUSES_STORAGE_KEY, JSON.stringify(next));
                      } catch {
                        // Ignore storage error
                      }
                      return next;
                    });
                  }}
                  onOpenSocialLinkModal={() => setIsSocialLinkOpen(true)}
                  onSocialLinkStateUpdated={setSocialLinkState}
                  onAdCreated={handleAdCreated}
                  onDeleteAd={handleDeleteAd}
                  onTrackAdClick={handleTrackAdClick}
                  onOpenVerification={openVerificationModal}
                  onNavigatePath={navigatePath}
                  onReportLeak={handleReportLeak}
                  onToggleLike={handleToggleLike}
                  onJoinLive={(sessionId) => jumpToLive('streams', sessionId)}
                  onSelectHashtag={(tag) => {
                    setFocusedTrendId(null);
                    setFocusedHashtag(tag);
                    setCenterTopSection('trending');
                    window.setTimeout(() => {
                      trendingSectionRef.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      });
                    }, 60);
                  }}
                  pulseStageSection={
                    <div ref={trendingSectionRef}>
                      <VibePulseStage
                        user={user}
                        authMember={authMember}
                        posts={posts}
                        liveSessions={liveSessions}
                        followingIds={followingIds}
                        verifiedUserIds={verifiedUserIds}
                        savedVibeIds={savedVibeIds}
                        likedMap={likedMap}
                        leakProtectionEnabled={leakProtectionEnabled}
                        focusedTrendId={focusedTrendId}
                        focusedHashtag={focusedHashtag}
                        onClearFocus={() => {
                          setFocusedTrendId(null);
                          setFocusedHashtag(null);
                        }}
                        onToggleSavedVibe={handleToggleSavedVibe}
                        onToggleFollow={handleToggleFollowCreator}
                        onToggleLike={handleToggleLike}
                        onPublishPost={handlePublishTrendingPost}
                        onOpenFullscreenVibes={(tag) => {
                          setVibeJumpTag(tag || null);
                          navigateToTab('vibes');
                        }}
                        onJoinLive={(sessionId) => jumpToLive('streams', sessionId)}
                        onRequireAuth={() => openAuthModal('login')}
                        onNotify={showToast}
                      />
                    </div>
                  }
                  onRequireAuth={() => openAuthModal('login')}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'vibes' && (
                <VibesView
                  user={user}
                  authMember={authMember}
                  isAdmin={isAdmin}
                  getAuthToken={getAuthToken}
                  followingIds={followingIds}
                  verifiedUserIds={verifiedUserIds}
                  savedVibeIds={savedVibeIds}
                  initialTagFilter={vibeJumpTag}
                  onToggleSavedVibe={handleToggleSavedVibe}
                  onToggleFollow={handleToggleFollowCreator}
                  onGoLive={() => jumpToLive('streams')}
                  onOpenCreatorProfile={() => navigateToTab('friends')}
                  onRequireAuth={() => openAuthModal('login')}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'friends' && (
                <FriendsHubView
                  user={user}
                  authMember={authMember}
                  isAdmin={isAdmin}
                  getAuthToken={getAuthToken}
                  allPeople={directoryProfiles}
                  myFriendships={dbMyFriendships}
                  myFriendIds={myFriendIds}
                  followingIds={followingIds}
                  followerCounts={followerCounts}
                  pages={pages}
                  followedPagesMap={followedMap}
                  verifiedUserIds={verifiedUserIds}
                  verifiedPageIds={verifiedPageIds}
                  leakProtectionEnabled={leakProtectionEnabled}
                  onToggleFollowCreator={handleToggleFollowCreator}
                  onToggleFollowPage={handleToggleFollow}
                  onOpenVerification={(targetType, pageId) =>
                    openVerificationModal(targetType || 'user', pageId)
                  }
                  onReportLeak={handleReportLeak}
                  onStartDirectMessage={handleStartDirectMessage}
                  onStartDirectVideoCall={handleStartDirectVideoCall}
                  onRequireAuth={() => openAuthModal('login')}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'messages' && (
                <MessagesHubView
                  user={user}
                  authMember={authMember}
                  isAdmin={isAdmin}
                  getAuthToken={getAuthToken}
                  initialSubTab={messagesSubTab}
                  dmTargetRequest={dmTargetRequest}
                  liveSessions={liveSessions}
                  videoRooms={videoRooms}
                  endedVideoRooms={endedVideoRooms}
                  directCalls={dbDirectCalls}
                  chatMessages={chatMessages}
                  allPeople={directoryProfiles}
                  friends={friends}
                  focusRequest={liveFocusRequest}
                  onClearFocusRequest={() => setLiveFocusRequest(null)}
                  leakProtectionEnabled={leakProtectionEnabled}
                  isDataSaverActive={isDataSaverActive}
                  dataSaverMode={dataSaverMode}
                  onChangeDataSaverMode={setDataSaverMode}
                  networkLabel={networkLabel}
                  specialTodayActive={specialTodayActive}
                  onToggleSpecialToday={isAdmin ? handleToggleSpecialToday : undefined}
                  onReportLeak={handleReportLeak}
                  onDismissStarterIds={dismissStarterIds}
                  onRequireAuth={openAuthModal}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'market' && (
                <MarketplaceView
                  user={user}
                  authMember={authMember}
                  isAdmin={isAdmin}
                  getAuthToken={getAuthToken}
                  ads={ads}
                  verifiedUserIds={verifiedUserIds}
                  leakProtectionEnabled={leakProtectionEnabled}
                  isDataSaverActive={isDataSaverActive}
                  onReportLeak={handleReportLeak}
                  onMessageSeller={handleStartDirectMessage}
                  onLaunchAdWithPlan={(planId) => setQuickAdPlanId(planId)}
                  onDeleteAd={handleDeleteAd}
                  onTrackAdClick={handleTrackAdClick}
                  onNavigatePath={navigatePath}
                  onRequireAuth={() => openAuthModal('login')}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'bible' && (
                <BiblePlatformView
                  user={user}
                  authMember={authMember}
                  isAdmin={isAdmin}
                  allProfiles={directoryProfiles}
                  leakProtectionEnabled={leakProtectionEnabled}
                  isDataSaverActive={isDataSaverActive}
                  getAuthToken={getAuthToken}
                  initialSection={bibleSection}
                  focusHomecell={focusHomecell}
                  onChangeSection={setBibleSection}
                  onShareVerseToFeed={handlePublishTrendingPost}
                  onHostBibleStudyRoom={handleHostBibleStudyRoom}
                  onRequireAuth={() => openAuthModal('login')}
                  onNotify={showToast}
                  onReportLeak={handleReportLeak}
                />
              )}

              {activeTab === 'profile' && (
                <ProfileView
                  user={user}
                  authMember={authMember}
                  isAdmin={isAdmin}
                  adminEmail={ADMIN_EMAIL}
                  getAuthToken={getAuthToken}
                  myProfile={myProfile}
                  posts={posts}
                  pagesCount={pages.length}
                  liveCount={liveSessions.length}
                  videoRoomsCount={videoRooms.length}
                  ads={ads}
                  friendsCount={friends.length}
                  followingIds={followingIds}
                  followerCounts={followerCounts}
                  savedVibeIds={savedVibeIds}
                  verifiedUserIds={verifiedUserIds}
                  leakProtectionEnabled={leakProtectionEnabled}
                  alertsCount={allAlerts.length}
                  dataSaverMode={dataSaverMode}
                  isDataSaverActive={isDataSaverActive}
                  networkLabel={networkLabel}
                  socialLinkState={socialLinkState}
                  specialTodayActive={specialTodayActive}
                  onChangeDataSaverMode={setDataSaverMode}
                  onOpenVerification={openVerificationModal}
                  onOpenPrivacyShield={() => setIsShieldOpen(true)}
                  onOpenSocialCrosspost={() => setIsSocialLinkOpen(true)}
                  onAdCreated={handleAdCreated}
                  onDeleteAd={handleDeleteAd}
                  onTrackAdClick={handleTrackAdClick}
                  onOpenTodayRoom={() => jumpToLive('rooms', undefined, SPECIAL_TODAY_ROOM_ID)}
                  onOpenInstall={() => setInstallModalSignal((prev) => prev + 1)}
                  onNavigateTab={navigateToTab}
                  onRequireAuth={() => openAuthModal('login')}
                  onSignOut={handleSignOut}
                  onNotify={showToast}
                />
              )}

              {activeTab === 'app' && (
                <AppCenterView
                  posts={posts}
                  videoRoomsCount={videoRooms.length}
                  liveCount={liveSessions.length}
                  friendsCount={friends.length}
                  onNavigateTab={navigateToTab}
                  onOpenBible={() => openBibleSection('read')}
                  onOpenRooms={() => jumpToLive('rooms')}
                  onNotify={showToast}
                />
              )}
            </div>
          </main>
        </div>

        {/* Desktop Right Stories, Recently Viewed & Chat Contacts Rail */}
        <WorkspaceRightRail
          statuses={statuses}
          contacts={friends.length > 0 ? friends : directoryProfiles}
          liveCount={liveSessions.length}
          roomsCount={videoRooms.length}
          onAddStory={() => {
            setCenterTopSection('posts');
            navigateToTab('home');
            setOpenStatusComposerSignal((s) => s + 1);
          }}
          onViewStory={(st) => {
            setCenterTopSection('posts');
            navigateToTab('home');
            setExternalViewStatus(st);
          }}
          onOpenMarket={() => navigateToTab('market')}
          onOpenVibes={() => navigateToTab('vibes')}
          onStartDirectMessage={handleStartDirectMessage}
          onStartDirectVideoCall={handleStartDirectVideoCall}
          onJumpToLive={(mode) => jumpToLive(mode)}
        />
      </div>

      {/* Desktop Bottom Utility, Search & Sound Lab Bar */}
      <WorkspaceBottomBar
        unreadNotificationCount={unreadNotificationCount}
        unreadMessagesCount={incomingCalls.length}
        searchQuery={feedSearchQuery}
        onChangeSearchQuery={(q) => setFeedSearchQuery(q)}
        onSubmitSearch={() => {
          if (feedSearchQuery.trim()) {
            setCenterTopSection('posts');
            navigateToTab('home');
          } else {
            setIsExploreOpen(true);
          }
        }}
        onOpenNotifications={() => {
          setIsAccountMenuOpen(false);
          setIsNotificationsOpen(true);
        }}
        onOpenMessages={() => {
          setMessagesSubTab('messenger');
          navigateToTab('messages');
        }}
        onOpenPrivacyShield={() => setIsShieldOpen(true)}
        onOpenExplore={() => setIsExploreOpen(true)}
      />

      {/* Mobile Left Navigation Drawer */}
      {isMobileNavOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsMobileNavOpen(false);
          }}
        >
          <div className="w-[268px] max-w-[85vw] h-full border-r border-[#1C2942] shadow-2xl">
            <WorkspaceLeftSidebar
              activeTab={activeTab}
              activeMessagesSubTab={messagesSubTab}
              centerTopSection={centerTopSection}
              bibleSection={bibleSection}
              unreadMessagesCount={incomingCalls.length}
              authMember={authMember}
              friendSuggestions={friendSuggestions}
              onSelectNewsfeed={() => {
                setCenterTopSection('posts');
                navigateToTab('home');
              }}
              onSelectTab={navigateToTab}
              onOpenBibleSection={openBibleSection}
              onJumpToLive={(mode) => jumpToLive(mode)}
              onOpenVibePulse={() => {
                setCenterTopSection('trending');
                navigateToTab('home');
              }}
              onOpenFreePromo={() => setQuickAdPlanId('1_week')}
              onAcceptFriendSuggestion={handleAcceptFriendSuggestion}
              onDismissFriendSuggestion={handleDismissFriendSuggestion}
              onOpenProfileOrAuth={() => {
                if (authMember) {
                  navigateToTab('profile');
                } else {
                  openAuthModal('login');
                }
              }}
              onCloseDrawer={() => setIsMobileNavOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#0B1220]/95 backdrop-blur-md border-t border-[#1C2942] grid grid-cols-5 items-center"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateToTab(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                isActive ? 'text-[#3B82F6]' : 'text-[#8EA3C7]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Discover VibeLife Explore Modal Drawer */}
      {isExploreOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Discover VibeLife Explore"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsExploreOpen(false);
          }}
        >
          <div className="w-full max-w-4xl bg-[#070E1A] border border-[#1E3252] rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#1E3252]">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#34D399]">
                  Discover VibeLife
                </div>
                <h2 className="font-display font-bold text-lg text-[#F4F6FB]">
                  Explore Posts, People, Communities &amp; Web
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsExploreOpen(false)}
                aria-label="Close Explore"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[#0D1829] border border-[#1E3252] hover:border-[#F5C542] text-[#F4F6FB] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <SearchView
              user={user}
              authMember={authMember}
              posts={posts}
              pages={pages}
              videoRooms={videoRooms}
              likedMap={likedMap}
              followedMap={followedMap}
              verifiedUserIds={verifiedUserIds}
              verifiedPageIds={verifiedPageIds}
              onToggleLike={handleToggleLike}
              onToggleFollow={handleToggleFollow}
              onNavigateTab={(tab) => {
                setIsExploreOpen(false);
                navigateToTab(tab);
              }}
              onOpenVerification={(targetType, pageId) => {
                setIsExploreOpen(false);
                openVerificationModal(targetType, pageId);
              }}
              onRequireAuth={() => {
                setIsExploreOpen(false);
                openAuthModal('login');
              }}
              onNotify={showToast}
            />
          </div>
        </div>
      )}

      {/* Privacy & Leak Protection Modal */}
      <PrivacyShieldModal
        isOpen={isShieldOpen}
        onClose={() => setIsShieldOpen(false)}
        user={user}
        leakProtectionEnabled={leakProtectionEnabled}
        onToggleLeakProtection={setLeakProtectionEnabled}
        alerts={allAlerts}
        onRecordAuditAlert={async (categories, summary) => {
          await handleReportLeak('audit', categories, 'flagged', summary);
        }}
        posts={posts}
        statuses={statuses}
        pages={pages}
        chatMessages={chatMessages}
      />

      {/* Notifications Drawer Modal */}
      <NotificationsPanel
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        notifications={allNotifications}
        onMarkRead={handleMarkNotificationRead}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onDelete={handleDeleteNotification}
        onNavigateTab={navigateToTab}
        onSelectNotification={(notif) => {
          if (notif.targetCollection === 'homecells') {
            if (notif.targetId) {
              setFocusHomecell({ id: notif.targetId, key: Date.now() });
            }
            openBibleSection('homecell');
            return;
          }
          if (notif.targetCollection === 'pages' || notif.targetCollection === 'friendships') {
            navigateToTab('friends');
          } else if (
            notif.targetCollection === 'chat_messages' ||
            notif.targetCollection === 'live_sessions' ||
            notif.targetCollection === 'video_rooms'
          ) {
            navigateToTab('messages');
          } else {
            navigateToTab('home');
          }
        }}
        browserAlertsEnabled={browserAlertsEnabled}
        onToggleBrowserAlerts={handleToggleBrowserAlerts}
      />

      {/* Free User & Page Verification Badge Modal */}
      <VerificationBadgeModal
        isOpen={isVerificationOpen}
        initialTargetType={verificationTarget.targetType}
        initialPageId={verificationTarget.pageId}
        authMember={authMember}
        isAdmin={isAdmin}
        pages={pages}
        verifiedUserIds={verifiedUserIds}
        verifiedPageIds={verifiedPageIds}
        getAuthToken={getAuthToken}
        onClose={() => setIsVerificationOpen(false)}
        onRequireAuth={() => openAuthModal('login')}
        onConfigUpdated={(cfg) => setVerificationConfig(cfg)}
        onOpenCreatePage={() => {
          setIsVerificationOpen(false);
          navigateToTab('friends');
        }}
        onNotify={showToast}
      />

      <AdCreatorModal
        isOpen={quickAdPlanId !== null}
        initialPlanId={quickAdPlanId || '1_week'}
        authMember={authMember}
        firebaseUser={user}
        getAuthToken={getAuthToken}
        isDataSaverActive={isDataSaverActive}
        onClose={() => setQuickAdPlanId(null)}
        onRequireAuth={() => openAuthModal('login')}
        onAdCreated={handleAdCreated}
        onNotify={showToast}
      />

      {/* Link Facebook Page & Instagram Auto Cross-Post Modal */}
      <SocialCrosspostModal
        isOpen={isSocialLinkOpen}
        authMember={authMember}
        socialState={socialLinkState}
        getAuthToken={getAuthToken}
        onClose={() => setIsSocialLinkOpen(false)}
        onStateUpdated={setSocialLinkState}
        onRequireAuth={() => {
          setIsSocialLinkOpen(false);
          openAuthModal('login');
        }}
        onNotify={showToast}
      />

      {/* Registered Members Log In / Register Modal */}
      {isAuthModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="VibeLife Member Sign In"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Official VibeLife Icon"
                  className="w-12 h-12 rounded-xl border border-[#F5C542]/40 shrink-0"
                />
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#F5C542]">
                    VibeLife Account
                  </div>
                  <h2 className="font-display font-bold text-lg text-[#F4F6FB]">
                    Log In or Sign In
                  </h2>
                  <p className="text-xs text-[#8EA4C8] mt-0.5">
                    Enter your email &amp; password, or sign in with Google
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAuthModalOpen(false)}
                aria-label="Close sign-in dialog"
                className="min-w-[36px] min-h-[36px] rounded-xl bg-[#13223A] border border-[#1E3252] text-[#F4F6FB] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleRegisteredAuthSubmit}
              className="bg-[#13223A] border border-[#1E3252] rounded-2xl p-4 space-y-3"
              noValidate
            >
              <div className="grid grid-cols-2 gap-1.5 bg-[#0D1829] p-1 rounded-xl border border-[#1E3252]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthModalError(null);
                  }}
                  className={`min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    authMode === 'login'
                      ? 'bg-[#F5C542] text-[#070E1A]'
                      : 'text-[#8EA4C8] hover:text-[#F4F6FB]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setAuthModalError(null);
                  }}
                  className={`min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    authMode === 'register'
                      ? 'bg-[#F5C542] text-[#070E1A]'
                      : 'text-[#8EA4C8] hover:text-[#F4F6FB]'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {authMode === 'register' && (
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#C7D4EA]">Full Name</span>
                  <input
                    type="text"
                    value={authDisplayNameInput}
                    onChange={(e) => setAuthDisplayNameInput(e.target.value)}
                    maxLength={60}
                    placeholder="Your display name"
                    autoComplete="name"
                    className="w-full min-h-[42px] bg-[#0D1829] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] placeholder-[#71809e] outline-none"
                  />
                </label>
              )}

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#C7D4EA]">Email Address</span>
                <input
                  type="email"
                  value={authEmailInput}
                  onChange={(e) => setAuthEmailInput(e.target.value)}
                  maxLength={160}
                  placeholder="you@example.com"
                  autoComplete="email"
                  className="w-full min-h-[42px] bg-[#0D1829] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] placeholder-[#71809e] outline-none"
                />
              </label>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#C7D4EA]">Password</span>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      disabled={isSendingReset}
                      onClick={() => void handlePasswordReset()}
                      className="text-[11px] font-medium text-[#F5C542] hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      {isSendingReset ? 'Sending...' : 'Forgot Password?'}
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  value={authPasswordInput}
                  onChange={(e) => setAuthPasswordInput(e.target.value)}
                  maxLength={128}
                  placeholder="Minimum 6 characters"
                  autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                  className="w-full min-h-[42px] bg-[#0D1829] border border-[#1E3252] focus:border-[#F5C542] rounded-xl px-3.5 text-sm text-[#F4F6FB] placeholder-[#71809e] outline-none"
                />
              </div>

              {authModalError && (
                <div
                  role="alert"
                  className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/35 rounded-xl px-3 py-2.5 space-y-2"
                >
                  <p>{authModalError}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {authModalError.includes('not enabled on') && (
                      <a
                        href={`https://console.firebase.google.com/project/${firebaseProjectId}/authentication/settings`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 rounded-lg bg-[#F5C542] text-[#070E1A] text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <span>Add Domain in Firebase</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {typeof window !== 'undefined' &&
                      (() => {
                        try {
                          return window.self !== window.top;
                        } catch {
                          return true;
                        }
                      })() && (
                        <a
                          href={`${getPublicAppOrigin()}/login/`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-[#0D1829] border border-[#1E3252] text-[#F4F6FB] text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <span>Open in Chrome Tab</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isAuthSubmitting}
                className="w-full min-h-[44px] rounded-xl bg-[#F5C542] text-[#070E1A] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>
                  {isAuthSubmitting
                    ? authMode === 'register'
                      ? 'Creating Account...'
                      : 'Signing In...'
                    : authMode === 'register'
                      ? 'Create Account'
                      : 'Sign In'}
                </span>
              </button>
            </form>

            <div className="space-y-2.5">
              <div className="flex items-center gap-3 text-[11px] text-[#71809e]">
                <span className="flex-1 h-px bg-[#1E3252]" />
                <span>OR</span>
                <span className="flex-1 h-px bg-[#1E3252]" />
              </div>

              <button
                type="button"
                disabled={isAuthSubmitting}
                onClick={handleGoogleSignIn}
                className="w-full min-h-[42px] rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-xs font-semibold text-[#F4F6FB] inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <LogIn className="w-4 h-4 text-[#F5C542]" />
                <span>Sign in with Google</span>
              </button>

              <p className="text-[11px] text-emerald-300/90 leading-relaxed text-center">
                100% Free · Log in or sign in to continue
              </p>

              <button
                type="button"
                onClick={async () => {
                  const loginLink = `${getPublicAppOrigin()}/login`;
                  try {
                    await navigator.clipboard.writeText(loginLink);
                    showToast(`VibeLife Login Link copied: ${loginLink}`);
                  } catch {
                    showToast(`Share link: ${loginLink}`);
                  }
                }}
                className="w-full min-h-[36px] rounded-xl bg-[#13223A] border border-[#1E3252] hover:border-[#F5C542] text-[11px] font-semibold text-[#F5C542] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy VibeLife Login Link to Share</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Offline Status Indicator */}
      <OfflineIndicator />

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed top-16 right-4 z-50 max-w-xs bg-[#13223A] border border-[#F5C542]/50 text-[#F4F6FB] text-xs font-medium px-4 py-2.5 rounded-xl shadow-lg"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
