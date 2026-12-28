import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock,
  Copy,
  Download,
  Eye,
  Film,
  Gift,
  Hand,
  Lock,
  LogIn,
  MessageCircle,
  Mic,
  MicOff,
  Monitor,
  MonitorUp,
  Music,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Pin,
  Play,
  Plus,
  Presentation,
  Radio,
  RefreshCw,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Signal,
  Smartphone,
  Square,
  StopCircle,
  Trash2,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  STARTER_LIVE_MESSAGES,
  STARTER_LIVE_PARTICIPANTS,
} from '../data/starterData';
import type { DataSaverMode } from '../hooks/useNetworkProfile';
import { useLiveMediaRoom, type VideoOrientation } from '../hooks/useLiveMediaRoom';
import { useSessionRecorder } from '../hooks/useSessionRecorder';
import {
  HostMusicControlBar,
  PresentationStudioModal,
  type SlideStreamStatus,
} from './LiveRoomTools';
import {
  buildRecordingFileName,
  deleteRecordingFromVault,
  formatRecordingBytes,
  formatRecordingDuration,
  getRecordingExtension,
  listRecordingsFromVault,
  type SavedSessionRecording,
} from '../lib/recordingVault';
import { scanForPersonalInfoLeaks, type LeakScanResult } from '../lib/privacyGuard';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import { apiUrl, getPublicAppOrigin } from '../lib/apiBase';
import {
  getSpecialTodayUrl,
  SPECIAL_GUEST_PASS_MS,
  SPECIAL_TODAY_ROOM_ID,
} from '../lib/specialToday';
import {
  approveLiveParticipant,
  clearChatMessages,
  clearLiveSessionMessages,
  clearVideoRoomMessages,
  createLiveSession,
  createVideoRoom,
  deleteChatMessage,
  deleteLiveSessionAndHistory,
  deleteLiveSessionMessage,
  deleteVideoRoomAndHistory,
  deleteVideoRoomMessage,
  endLiveSession,
  endVideoRoom,
  fetchLiveSessionById,
  fetchVideoRoomById,
  joinLiveSessionAsSpectator,
  joinVideoRoom,
  leaveLiveSession,
  leaveVideoRoom,
  moveLiveParticipantToSpectators,
  requestToParticipateLive,
  sendChatMessage,
  sendLiveSessionMessage,
  sendVideoRoomMessage,
  subscribeLiveSessionMessages,
  subscribeLiveSessionParticipants,
  subscribeVideoRoomMessages,
  subscribeVideoRoomParticipants,
  updateLiveParticipantMedia,
  updateVideoRoomParticipantMedia,
  type PrivacyAlertRecord,
} from '../lib/vibeStore';
import {
  formatRelativeTime,
  getInitials,
  VIBE_LIMITS,
  type LiveParticipantRole,
  type RegisteredMember,
  type VibeChatMessage,
  type VibeGiftItem,
  type VibeLiveMessage,
  type VibeLiveParticipant,
  type VibeLiveSession,
  type VibePublicProfile,
  type VibeVideoRoom,
  type VibeVideoRoomMessage,
  type VibeVideoRoomParticipant,
} from '../types/vibe';
import { ReactionBar } from './ReactionBar';

export type LiveSubTab = 'streams' | 'rooms' | 'calls' | 'recordings';

export interface LiveFocusRequest {
  mode: LiveSubTab;
  sessionId?: string;
  roomId?: string;
}

interface LiveLoungeViewProps {
  user: User | null;
  authMember: RegisteredMember | null;
  isAdmin?: boolean;
  getAuthToken: () => Promise<string | null>;
  messages: VibeChatMessage[];
  liveSessions: VibeLiveSession[];
  videoRooms: VibeVideoRoom[];
  endedVideoRooms?: VibeVideoRoom[];
  directCalls: VibeVideoRoom[];
  friends: VibePublicProfile[];
  directoryProfiles: VibePublicProfile[];
  focusRequest?: LiveFocusRequest | null;
  onClearFocusRequest?: () => void;
  leakProtectionEnabled: boolean;
  isDataSaverActive?: boolean;
  dataSaverMode?: DataSaverMode;
  onChangeDataSaverMode?: (mode: DataSaverMode) => void;
  networkLabel?: string;
  specialTodayActive?: boolean;
  onToggleSpecialToday?: (active: boolean) => Promise<void> | void;
  onReportLeak: (
    surface: PrivacyAlertRecord['surface'],
    categories: string,
    actionTaken: PrivacyAlertRecord['actionTaken'],
    summary: string
  ) => Promise<void>;
  onDismissStarterIds?: (ids: string[]) => void;
  onRequireAuth: (mode?: 'login' | 'register') => void;
  onNotify: (message: string) => void;
}

function VideoStreamElement({
  stream,
  muted,
  mirrored = false,
  className = '',
}: {
  stream: MediaStream | null;
  muted?: boolean;
  mirrored?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = Boolean(muted);
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    const tryPlay = () => {
      if (stream) {
        void el.play().catch(() => {});
      }
    };
    tryPlay();
    if (!stream) return;
    stream.addEventListener('addtrack', tryPlay);
    return () => {
      stream.removeEventListener('addtrack', tryPlay);
    };
  }, [stream, muted]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      className={`${className} ${mirrored ? '-scale-x-100' : ''}`}
    />
  );
}

function RemoteAudioElement({
  stream,
  muted,
  unlockNonce,
  onAudioBlocked,
}: {
  stream: MediaStream | null;
  muted: boolean;
  unlockNonce: number;
  onAudioBlocked: () => void;
}) {
  const ref = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = muted;
    el.volume = 1;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }

    const attemptAudioPlay = () => {
      if (!stream || muted || stream.getAudioTracks().length === 0) return;
      el.muted = false;
      el.volume = 1;
      void el.play().catch((err: unknown) => {
        if (err instanceof Error && err.name === 'NotAllowedError') {
          onAudioBlocked();
        }
      });
    };

    attemptAudioPlay();
    if (!stream) return;
    stream.addEventListener('addtrack', attemptAudioPlay);
    return () => {
      stream.removeEventListener('addtrack', attemptAudioPlay);
    };
  }, [stream, muted, unlockNonce, onAudioBlocked]);

  return <audio ref={ref} autoPlay playsInline className="hidden" />;
}

const BURST_EMOJIS = ['❤️', '🔥', '👏', '😂', '😮'];
const MAX_CONFERENCE_SEATS = 250;

function formatElapsedMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function LiveLoungeView({
  user,
  authMember,
  isAdmin = false,
  getAuthToken,
  messages,
  liveSessions,
  videoRooms,
  endedVideoRooms = [],
  directCalls,
  friends,
  directoryProfiles,
  focusRequest,
  onClearFocusRequest,
  leakProtectionEnabled,
  isDataSaverActive = false,
  dataSaverMode = 'auto',
  onChangeDataSaverMode,
  networkLabel = 'Connected',
  specialTodayActive = false,
  onToggleSpecialToday,
  onReportLeak,
  onDismissStarterIds,
  onRequireAuth,
  onNotify,
}: LiveLoungeViewProps) {
  const [subTab, setSubTab] = useState<LiveSubTab>('streams');

  // --- Go Live & Broadcast State ---
  const [activeLiveId, setActiveLiveId] = useState<string | null>(null);
  const [liveTitle, setLiveTitle] = useState('');
  const [liveTopic, setLiveTopic] = useState('');
  const [isCreatingLive, setIsCreatingLive] = useState(false);
  const [liveParticipants, setLiveParticipants] = useState<VibeLiveParticipant[]>([]);
  const [liveMessages, setLiveMessages] = useState<VibeLiveMessage[]>([]);
  const [liveChatInput, setLiveChatInput] = useState('');
  const [liveLeakWarning, setLiveLeakWarning] = useState<LeakScanResult | null>(null);

  // Local session overrides for exploring starter broadcasts
  const [starterRoleBySession, setStarterRoleBySession] = useState<
    Record<string, LiveParticipantRole>
  >({});
  const [starterMessagesBySession, setStarterMessagesBySession] = useState<
    Record<string, VibeLiveMessage[]>
  >({});

  // --- Video Chat Rooms & Direct Video Calls State ---
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [roomNameInput, setRoomNameInput] = useState('');
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [roomParticipants, setRoomParticipants] = useState<VibeVideoRoomParticipant[]>([]);
  const [roomMessages, setRoomMessages] = useState<VibeVideoRoomMessage[]>([]);
  const [roomChatInput, setRoomChatInput] = useState('');
  const [roomLeakWarning, setRoomLeakWarning] = useState<LeakScanResult | null>(null);
  const [starterRoomMessages, setStarterRoomMessages] = useState<
    Record<string, VibeVideoRoomMessage[]>
  >({});
  const [pinnedTileId, setPinnedTileId] = useState<string | null>(null);
  const [syndicateAllChats, setSyndicateAllChats] = useState(true);
  const [chatStreamView, setChatStreamView] = useState<'room' | 'all'>('room');
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [callSearch, setCallSearch] = useState('');

  // --- Social Lounge Public Chat State ---
  const [chatText, setChatText] = useState('');
  const [chatLeakWarning, setChatLeakWarning] = useState<LeakScanResult | null>(null);
  const [isSendingLounge, setIsSendingLounge] = useState(false);
  const loungeEndRef = useRef<HTMLDivElement | null>(null);

  // --- Saved Session Recordings Vault State ---
  const [savedRecordings, setSavedRecordings] = useState<SavedSessionRecording[]>([]);
  const [isLoadingRecordings, setIsLoadingRecordings] = useState(true);
  const [previewRecordingId, setPreviewRecordingId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);

  // --- Authenticated Member Rooms, History, Live Streams, Lounge & Removal State ---
  const [memberRooms, setMemberRooms] = useState<VibeVideoRoom[]>([]);
  const [memberRoomsHistory, setMemberRoomsHistory] = useState<VibeVideoRoom[]>([]);
  const [memberLiveSessions, setMemberLiveSessions] = useState<VibeLiveSession[]>([]);
  const [memberLoungeMessages, setMemberLoungeMessages] = useState<VibeChatMessage[]>([]);
  const [hiddenLocalMsgIds, setHiddenLocalMsgIds] = useState<string[]>([]);
  const [confirmClearAction, setConfirmClearAction] = useState<
    'clear_lounge' | 'clear_room_history' | 'clear_room_chat' | 'clear_live_chat' | null
  >(null);
  const [isDeletingAction, setIsDeletingAction] = useState(false);
  const [pendingRoomChecked, setPendingRoomChecked] = useState(false);
  const [roomRetryNonce, setRoomRetryNonce] = useState(0);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [audioUnlockNonce, setAudioUnlockNonce] = useState(0);
  const [guestUid] = useState(() => `guest_${Math.random().toString(36).slice(2, 10)}`);
  const [guestDisplayName, setGuestDisplayName] = useState('Mobile Guest');
  const [guestJoinedAtMs, setGuestJoinedAtMs] = useState<number | null>(null);
  const [videoOrientation, setVideoOrientation] = useState<VideoOrientation>('portrait');
  const [isPresentationModalOpen, setIsPresentationModalOpen] = useState(false);
  const [slideStreamStatus, setSlideStreamStatus] = useState<SlideStreamStatus | null>(null);
  const slideDeckControlRef = useRef<{ prev: () => void; next: () => void } | null>(null);
  const sawActiveRoomRef = useRef(false);
  const sawActiveLiveRef = useRef(false);
  const [giftCatalog, setGiftCatalog] = useState<VibeGiftItem[]>([]);
  const [sendingGiftId, setSendingGiftId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(apiUrl('/api/verification/config'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.giftCatalog)) {
          setGiftCatalog(data.giftCatalog as VibeGiftItem[]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const getAuthHeaders = async (includeJson = false): Promise<Record<string, string>> => {
    const token = await getAuthToken();
    return {
      ...(includeJson ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const unlockGuestAudio = () => {
    setAudioPlaybackBlocked(false);
    setSpeakerMuted(false);
    setAudioUnlockNonce((n) => n + 1);
    if (typeof document !== 'undefined') {
      document.querySelectorAll('audio').forEach((el) => {
        el.muted = false;
        el.volume = 1;
        void el.play().catch(() => {});
      });
    }
  };

  useEffect(() => {
    if (!authMember && !specialTodayActive) {
      setMemberRooms([]);
      setMemberRoomsHistory([]);
      setMemberLiveSessions([]);
      setMemberLoungeMessages([]);
      return;
    }
    let active = true;
    const fetchMemberRegistries = async () => {
      try {
        const headers = authMember ? await getAuthHeaders(false) : undefined;
        const roomsPromise = fetch(apiUrl('/api/rooms'), { headers, credentials: 'include' });
        if (!authMember) {
          const roomsRes = await roomsPromise;
          if (active && roomsRes.ok) {
            const data = await roomsRes.json();
            if (Array.isArray(data.rooms)) {
              setMemberRooms(data.rooms as VibeVideoRoom[]);
            }
          }
          if (active) {
            setMemberRoomsHistory([]);
            setMemberLiveSessions([]);
            setMemberLoungeMessages([]);
          }
          return;
        }
        const [roomsRes, historyRes, liveRes, loungeRes] = await Promise.all([
          roomsPromise,
          fetch(apiUrl('/api/rooms-history'), { headers, credentials: 'include' }),
          fetch(apiUrl('/api/live-sessions'), { headers, credentials: 'include' }),
          fetch(apiUrl('/api/lounge-messages'), { headers, credentials: 'include' }),
        ]);
        if (active && roomsRes.ok) {
          const data = await roomsRes.json();
          if (Array.isArray(data.rooms)) {
            setMemberRooms(data.rooms as VibeVideoRoom[]);
          }
        }
        if (active && historyRes.ok) {
          const data = await historyRes.json();
          if (Array.isArray(data.rooms)) {
            setMemberRoomsHistory(data.rooms as VibeVideoRoom[]);
          }
        }
        if (active && liveRes.ok) {
          const data = await liveRes.json();
          if (Array.isArray(data.sessions)) {
            setMemberLiveSessions(data.sessions as VibeLiveSession[]);
          }
        }
        if (active && loungeRes.ok) {
          const data = await loungeRes.json();
          if (Array.isArray(data.messages)) {
            setMemberLoungeMessages(data.messages as VibeChatMessage[]);
          }
        }
      } catch {
        // Ignore transient network poll error
      }
    };
    void fetchMemberRegistries();
    const timer = window.setInterval(() => {
      void fetchMemberRegistries();
    }, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [authMember, specialTodayActive, activeRoomId, activeLiveId, subTab]);

  // Fast direct lookup when joining a room by deep link (?join=..., /j/..., or /today)
  useEffect(() => {
    if (!activeRoomId || (!authMember && !specialTodayActive)) {
      setPendingRoomChecked(false);
      return;
    }
    let active = true;
    setPendingRoomChecked(false);

    const resolveRoom = async () => {
      const headers = authMember ? await getAuthHeaders(false) : undefined;
      const [apiRes, fsRes] = await Promise.allSettled([
        fetch(apiUrl(`/api/rooms/${encodeURIComponent(activeRoomId)}`), {
          headers,
          credentials: 'include',
        }).then((r) => (r.ok ? r.json() : null)),
        authMember ? fetchVideoRoomById(activeRoomId) : Promise.resolve(null),
      ]);
      if (!active) return;
      const apiRoom =
        apiRes.status === 'fulfilled' && apiRes.value?.room?.id
          ? (apiRes.value.room as VibeVideoRoom)
          : null;
      const fsRoom = fsRes.status === 'fulfilled' && fsRes.value?.id ? fsRes.value : null;
      const fallbackTodayRoom: VibeVideoRoom | null =
        !apiRoom && !fsRoom && specialTodayActive && activeRoomId === SPECIAL_TODAY_ROOM_ID
          ? {
              id: SPECIAL_TODAY_ROOM_ID,
              name: 'Today Special Open Video Room · Free 45-Min Guest Pass',
              roomType: 'group',
              visibility: 'public',
              hostId: 'vibelife_host',
              hostName: 'Vibelife Host',
              status: 'active',
              participantCount: 1,
              createdAtMs: Date.now(),
            }
          : null;
      const resolved = apiRoom || fsRoom || fallbackTodayRoom;
      if (resolved) {
        setMemberRooms((prev) => [resolved, ...prev.filter((r) => r.id !== resolved.id)]);
      }
      setPendingRoomChecked(true);
    };

    void resolveRoom();
    return () => {
      active = false;
    };
  }, [activeRoomId, authMember, specialTodayActive, roomRetryNonce]);

  // Fast direct lookup when opening a live stream by deep link (?live=...)
  useEffect(() => {
    if (!activeLiveId || !authMember) return;
    let active = true;
    setPendingRoomChecked(false);

    const resolveLive = async () => {
      const headers = await getAuthHeaders(false);
      const [apiRes, fsRes] = await Promise.allSettled([
        fetch(apiUrl(`/api/live-sessions/${encodeURIComponent(activeLiveId)}`), {
          headers,
          credentials: 'include',
        }).then((r) => (r.ok ? r.json() : null)),
        fetchLiveSessionById(activeLiveId),
      ]);
      if (!active) return;
      const apiSess =
        apiRes.status === 'fulfilled' && apiRes.value?.session?.id
          ? (apiRes.value.session as VibeLiveSession)
          : null;
      const fsSess = fsRes.status === 'fulfilled' && fsRes.value?.id ? fsRes.value : null;
      const resolved = apiSess || fsSess;
      if (resolved) {
        setMemberLiveSessions((prev) => [resolved, ...prev.filter((s) => s.id !== resolved.id)]);
      }
      setPendingRoomChecked(true);
    };

    void resolveLive();
    return () => {
      active = false;
    };
  }, [activeLiveId, authMember, roomRetryNonce]);

  useEffect(() => {
    let active = true;
    listRecordingsFromVault()
      .then((rows) => {
        if (active) setSavedRecordings(rows);
      })
      .finally(() => {
        if (active) setIsLoadingRecordings(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!previewRecordingId) {
      setPreviewUrl(null);
      return;
    }
    const target = savedRecordings.find((r) => r.id === previewRecordingId);
    if (!target) {
      setPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(target.blob);
    setPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [previewRecordingId, savedRecordings]);

  useEffect(() => {
    if (!activeRoomId) return;
    setNowTickMs(Date.now());
    const timer = window.setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeRoomId]);

  // Consume external navigation focus (e.g. from Feed "Watch Live" or incoming Video Call alert)
  useEffect(() => {
    if (!focusRequest) return;
    setSubTab(focusRequest.mode);
    if (focusRequest.sessionId) {
      setActiveRoomId(null);
      setActiveLiveId(focusRequest.sessionId);
    } else if (focusRequest.roomId) {
      setActiveLiveId(null);
      setActiveRoomId(focusRequest.roomId);
    }
    onClearFocusRequest?.();
  }, [focusRequest, onClearFocusRequest]);

  useEffect(() => {
    loungeEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const allLiveSessions = useMemo(() => {
    const seen = new Set<string>();
    const combined: VibeLiveSession[] = [];
    for (const s of [...memberLiveSessions, ...liveSessions]) {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        combined.push(s);
      }
    }
    return combined.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [memberLiveSessions, liveSessions]);

  const allVideoRooms = useMemo(() => {
    const seen = new Set<string>();
    const combined: VibeVideoRoom[] = [];
    for (const r of [...memberRooms, ...videoRooms]) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        combined.push(r);
      }
    }
    return combined.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [memberRooms, videoRooms]);

  const allEndedVideoRooms = useMemo(() => {
    const seen = new Set<string>();
    const combined: VibeVideoRoom[] = [];
    for (const r of [...memberRoomsHistory, ...endedVideoRooms]) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        combined.push(r);
      }
    }
    return combined.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [memberRoomsHistory, endedVideoRooms]);

  const activeLiveSession = useMemo(
    () => (authMember ? allLiveSessions.find((s) => s.id === activeLiveId) || null : null),
    [authMember, allLiveSessions, activeLiveId]
  );

  const activeVideoRoom = useMemo(() => {
    if (!activeRoomId) return null;
    if (authMember) {
      return (
        allVideoRooms.find((r) => r.id === activeRoomId) ||
        directCalls.find((r) => r.id === activeRoomId) ||
        null
      );
    }
    if (specialTodayActive) {
      const openCandidate = allVideoRooms.find((r) => r.id === activeRoomId) || null;
      if (openCandidate && openCandidate.roomType !== 'direct_call') {
        return openCandidate;
      }
    }
    return null;
  }, [authMember, specialTodayActive, allVideoRooms, directCalls, activeRoomId]);

  // Clear active session/room ONLY if it was active and ended remotely (never wipe pending deep links while loading)
  useEffect(() => {
    if (!activeLiveId) {
      sawActiveLiveRef.current = false;
      return;
    }
    if (activeLiveSession) {
      sawActiveLiveRef.current = true;
      return;
    }
    if (sawActiveLiveRef.current) {
      sawActiveLiveRef.current = false;
      setActiveLiveId(null);
      onNotify('Live broadcast has ended.');
    }
  }, [activeLiveId, activeLiveSession, onNotify]);

  useEffect(() => {
    if (!activeRoomId) {
      sawActiveRoomRef.current = false;
      return;
    }
    if (activeVideoRoom) {
      sawActiveRoomRef.current = true;
      return;
    }
    if (sawActiveRoomRef.current) {
      sawActiveRoomRef.current = false;
      setActiveRoomId(null);
      onNotify('Video room has ended.');
    }
  }, [activeRoomId, activeVideoRoom, onNotify]);

  const fsUser = isVerifiedFirebaseUser(user) ? user : null;

  const isFirestoreLive = Boolean(
    fsUser && activeLiveId && liveSessions.some((s) => s.id === activeLiveId && !s.isStarter)
  );
  const isFirestoreRoom = Boolean(
    fsUser &&
      activeRoomId &&
      (videoRooms.some((r) => r.id === activeRoomId && !r.isStarter) ||
        directCalls.some((r) => r.id === activeRoomId))
  );

  // Subscribe to Firestore participants & chat for Firestore-backed Live Sessions
  useEffect(() => {
    if (!activeLiveId || !isFirestoreLive) {
      setLiveParticipants([]);
      setLiveMessages([]);
      return;
    }
    const unsubP = subscribeLiveSessionParticipants(activeLiveId, setLiveParticipants);
    const unsubM = subscribeLiveSessionMessages(activeLiveId, setLiveMessages);
    return () => {
      unsubP();
      unsubM();
    };
  }, [activeLiveId, isFirestoreLive]);

  // Subscribe to Firestore participants & chat for Firestore-backed Video Rooms
  useEffect(() => {
    if (!activeRoomId || !isFirestoreRoom) {
      setRoomParticipants([]);
      setRoomMessages([]);
      return;
    }
    const unsubP = subscribeVideoRoomParticipants(activeRoomId, setRoomParticipants);
    const unsubM = subscribeVideoRoomMessages(activeRoomId, setRoomMessages);
    return () => {
      unsubP();
      unsubM();
    };
  }, [activeRoomId, isFirestoreRoom]);

  // Current registered member's identity (or Today-Only Open Guest identity)
  const isGuestMode = !authMember && Boolean(specialTodayActive);
  const selfUid = authMember?.uid || (isGuestMode ? guestUid : '');
  const selfName =
    authMember?.displayName ||
    (isGuestMode ? guestDisplayName.trim() || 'Mobile Guest' : 'Member');

  const isOpenGuestInVideoRoom = Boolean(
    !authMember &&
      specialTodayActive &&
      activeVideoRoom &&
      activeVideoRoom.roomType !== 'direct_call'
  );

  const myLiveParticipantRecord = useMemo(() => {
    if (!activeLiveSession || activeLiveSession.isStarter || !isFirestoreLive) {
      return null;
    }
    return liveParticipants.find((p) => p.userId === selfUid) || null;
  }, [activeLiveSession, isFirestoreLive, liveParticipants, selfUid]);

  const activeMediaRoomKey = authMember
    ? activeLiveSession
      ? `live:${activeLiveSession.id}`
      : activeVideoRoom
        ? `video:${activeVideoRoom.id}`
        : null
    : isOpenGuestInVideoRoom && activeVideoRoom
      ? `video:${activeVideoRoom.id}`
      : null;

  const isHostOfActiveLive = Boolean(
    activeLiveSession &&
      !activeLiveSession.isStarter &&
      activeLiveSession.hostId === selfUid
  );

  // Use a two-step role computation synced with WebSocket stage approvals
  const baseLiveRole: LiveParticipantRole = useMemo(() => {
    if (!activeLiveSession) return 'spectator';
    if (activeLiveSession.isStarter) {
      return starterRoleBySession[activeLiveSession.id] || 'spectator';
    }
    if (activeLiveSession.hostId === selfUid) return 'host';
    return myLiveParticipantRecord?.role || 'spectator';
  }, [activeLiveSession, starterRoleBySession, selfUid, myLiveParticipantRecord]);

  const [wsApprovedLiveRoleOverride, setWsApprovedLiveRoleOverride] = useState<
    'none' | 'requested' | 'participant'
  >('none');

  const myLiveRole: LiveParticipantRole = useMemo(() => {
    if (baseLiveRole === 'host' || baseLiveRole === 'participant') return baseLiveRole;
    if (wsApprovedLiveRoleOverride === 'participant') return 'participant';
    if (wsApprovedLiveRoleOverride === 'requested') return 'requested';
    return baseLiveRole;
  }, [baseLiveRole, wsApprovedLiveRoleOverride]);

  const canPublishMedia = Boolean(
    (authMember &&
      (activeVideoRoom ||
        (activeLiveSession && (myLiveRole === 'host' || myLiveRole === 'participant')))) ||
      isOpenGuestInVideoRoom
  );

  const isUltraLowDataRoom = Boolean(
    isOpenGuestInVideoRoom ||
      (specialTodayActive && activeVideoRoom?.id === SPECIAL_TODAY_ROOM_ID)
  );

  const {
    localStream,
    camOn,
    micOn,
    isScreenSharing,
    isPlayingMusic,
    musicTrackTitle,
    musicPresetId,
    musicVolume,
    autoPauseMusicOnJoin,
    mediaError,
    authError,
    wsConnected,
    wsReconnecting,
    hasTurnServer,
    guestPassExpiresAtMs,
    guestPassExpired,
    remotePeers,
    reactionBursts,
    latestGiftBanner,
    wsRoomMessages,
    wsStageRequests,
    wsMyStageStatus,
    startLocalMedia,
    stopLocalMedia,
    toggleCam,
    toggleMic,
    toggleScreenShare,
    startCanvasPresentationStream,
    stopPresentationShare,
    startBuiltInMusic,
    startCustomMusicFile,
    stopWaitingMusic,
    setMusicVolume,
    setAutoPauseMusicOnJoin,
    sendBurstEmoji,
    pushGiftCelebration,
    sendWsRoomChat,
    sendStageRequest,
    cancelStageRequest,
    approveWsStageRequest,
    declineWsStageRequest,
    stepDownWsStage,
    removeLocalWsRoomMessage,
    clearLocalWsRoomMessages,
    retryConnections,
  } = useLiveMediaRoom({
    roomKey: activeMediaRoomKey,
    userId: selfUid,
    displayName: selfName,
    role: activeVideoRoom ? 'participant' : myLiveRole,
    canPublishMedia,
    lowDataMode: isDataSaverActive,
    ultraLowDataMode: isUltraLowDataRoom,
    videoOrientation,
    getAuthToken,
    onAuthRequired: () => onRequireAuth('login'),
    onGuestPassExpired: (msg) => onNotify(msg),
    onRoomDeleted: (deletedId) => {
      if (activeRoomId === deletedId) {
        sawActiveRoomRef.current = false;
        setActiveRoomId(null);
        setMemberRooms((prev) => prev.filter((r) => r.id !== deletedId));
        onNotify('This video room was removed.');
      } else if (activeLiveId === deletedId) {
        sawActiveLiveRef.current = false;
        setActiveLiveId(null);
        setMemberLiveSessions((prev) => prev.filter((s) => s.id !== deletedId));
        onNotify('This live broadcast was removed.');
      }
    },
  });

  useEffect(() => {
    if (!isOpenGuestInVideoRoom || !activeRoomId) {
      setGuestJoinedAtMs(null);
      return;
    }
    setGuestJoinedAtMs((prev) => prev ?? Date.now());
  }, [isOpenGuestInVideoRoom, activeRoomId]);

  const guestDeadlineMs = isOpenGuestInVideoRoom
    ? guestPassExpiresAtMs ?? (guestJoinedAtMs !== null ? guestJoinedAtMs + SPECIAL_GUEST_PASS_MS : null)
    : null;
  const guestRemainingMs =
    guestDeadlineMs !== null ? Math.max(0, guestDeadlineMs - nowTickMs) : null;
  const isGuestTimerExpired = Boolean(
    isOpenGuestInVideoRoom &&
      (guestPassExpired || (guestRemainingMs !== null && guestRemainingMs <= 0))
  );

  useEffect(() => {
    if (isGuestTimerExpired) {
      stopLocalMedia();
    }
  }, [isGuestTimerExpired, stopLocalMedia]);

  useEffect(() => {
    if (wsMyStageStatus === 'approved') {
      setWsApprovedLiveRoleOverride('participant');
      onNotify('The Host approved you onto the live stage! Your mic/camera is turning on.');
    } else if (wsMyStageStatus === 'requested') {
      setWsApprovedLiveRoleOverride('requested');
    } else {
      setWsApprovedLiveRoleOverride('none');
    }
  }, [wsMyStageStatus, onNotify]);

  const sharingRemotePeerForRecorder = remotePeers.find((rp) => rp.isScreenSharing) || null;
  const activeSpotlightTileKey =
    pinnedTileId ||
    (isScreenSharing
      ? 'self'
      : sharingRemotePeerForRecorder
        ? sharingRemotePeerForRecorder.peerId
        : null);

  const {
    isRecording,
    isSavingRecording,
    recordingElapsedSec,
    recordingSupported,
    startRecording,
    stopAndSaveRecording,
  } = useSessionRecorder({
    sessionId: activeVideoRoom?.id ?? activeLiveSession?.id ?? null,
    title: activeVideoRoom?.name ?? activeLiveSession?.title ?? 'Vibelife Session',
    sessionType: activeVideoRoom
      ? activeVideoRoom.roomType === 'direct_call'
        ? 'call'
        : 'conference'
      : activeLiveSession
        ? 'live'
        : null,
    selfName,
    canIncludeLocalStream: canPublishMedia,
    localStream,
    remotePeers,
    isScreenSharing,
    spotlightTileKey: activeSpotlightTileKey,
    isDataSaverActive,
    videoOrientation,
    onSaved: (rec) => {
      setSavedRecordings((prev) => [rec, ...prev.filter((r) => r.id !== rec.id)]);
      onNotify(
        `Recording saved in app (${formatRecordingDuration(rec.durationSec)}). Open Recordings to send via WhatsApp or export.`
      );
    },
    onError: (msg) => onNotify(msg),
  });

  // Automatically prompt camera/mic when promoted to participant or joining a video room
  // When cellular Data Saver or Today Ultra-Low Data is active, start with Audio-First (~20 kbps voice)
  const prevCanPublishRef = useRef(false);
  useEffect(() => {
    if (canPublishMedia && !prevCanPublishRef.current && activeMediaRoomKey && !isGuestTimerExpired) {
      startLocalMedia(!(isDataSaverActive || isUltraLowDataRoom), true);
    }
    prevCanPublishRef.current = canPublishMedia;
  }, [canPublishMedia, activeMediaRoomKey, isDataSaverActive, isUltraLowDataRoom, isGuestTimerExpired, startLocalMedia]);

  // Sync camera/mic flags back to Firestore participant doc (only for Firestore-backed rooms/streams)
  useEffect(() => {
    if (!fsUser || !isFirestoreLive || !activeLiveSession) return;
    if (myLiveRole !== 'host' && myLiveRole !== 'participant') return;
    void updateLiveParticipantMedia(activeLiveSession.id, fsUser.uid, camOn, micOn).catch(() => {});
  }, [fsUser, isFirestoreLive, activeLiveSession, myLiveRole, camOn, micOn]);

  useEffect(() => {
    if (!fsUser || !isFirestoreRoom || !activeVideoRoom) return;
    void updateVideoRoomParticipantMedia(activeVideoRoom.id, fsUser.uid, camOn, micOn).catch(() => {});
  }, [fsUser, isFirestoreRoom, activeVideoRoom, camOn, micOn]);

  // --- Computed Live Session Rosters & Messages ---
  const displayedLiveParticipants = useMemo<VibeLiveParticipant[]>(() => {
    if (!activeLiveSession) return [];
    if (activeLiveSession.isStarter) {
      const base = [...(STARTER_LIVE_PARTICIPANTS[activeLiveSession.id] || [])];
      const selfStarterRole = starterRoleBySession[activeLiveSession.id] || 'spectator';
      base.push({
        sessionId: activeLiveSession.id,
        userId: selfUid,
        displayName: `${selfName} (You)`,
        initials: getInitials(selfName),
        role: selfStarterRole,
        camOn: selfStarterRole === 'participant' && camOn,
        micOn: selfStarterRole === 'participant' && micOn,
        joinedAtMs: Date.now(),
        updatedAtMs: Date.now(),
        isStarter: true,
      });
      return base;
    }

    const byUserId = new Map<string, VibeLiveParticipant>();
    for (const p of liveParticipants) {
      byUserId.set(p.userId, p);
    }
    if (!byUserId.has(selfUid)) {
      byUserId.set(selfUid, {
        sessionId: activeLiveSession.id,
        userId: selfUid,
        displayName: `${selfName} (You)`,
        initials: getInitials(selfName),
        role: myLiveRole,
        camOn: (myLiveRole === 'host' || myLiveRole === 'participant') && camOn,
        micOn: (myLiveRole === 'host' || myLiveRole === 'participant') && micOn,
        joinedAtMs: Date.now(),
        updatedAtMs: Date.now(),
      });
    }
    for (const rp of remotePeers) {
      const existing = byUserId.get(rp.userId);
      const rpRole: LiveParticipantRole =
        rp.role === 'host' || rp.role === 'participant' || rp.role === 'requested'
          ? rp.role
          : 'spectator';
      if (!existing) {
        byUserId.set(rp.userId, {
          sessionId: activeLiveSession.id,
          userId: rp.userId,
          displayName: rp.displayName,
          initials: getInitials(rp.displayName),
          role: rpRole,
          camOn: rp.camOn,
          micOn: rp.micOn,
          joinedAtMs: Date.now(),
          updatedAtMs: Date.now(),
        });
      }
    }
    return Array.from(byUserId.values());
  }, [
    activeLiveSession,
    starterRoleBySession,
    selfUid,
    selfName,
    camOn,
    micOn,
    myLiveRole,
    liveParticipants,
    remotePeers,
  ]);

  const stageParticipants = useMemo(
    () =>
      displayedLiveParticipants.filter(
        (p) => p.role === 'host' || p.role === 'participant'
      ),
    [displayedLiveParticipants]
  );

  const stageRequests = useMemo(() => {
    const base = displayedLiveParticipants.filter((p) => p.role === 'requested');
    const seen = new Set(base.map((p) => p.userId));
    const onStageIds = new Set(stageParticipants.map((p) => p.userId));
    const merged = [...base];
    for (const wsReq of wsStageRequests) {
      if (!seen.has(wsReq.userId) && !onStageIds.has(wsReq.userId)) {
        seen.add(wsReq.userId);
        merged.push({
          sessionId: activeLiveSession?.id || '',
          userId: wsReq.userId,
          displayName: wsReq.displayName,
          initials: getInitials(wsReq.displayName),
          role: 'requested',
          camOn: false,
          micOn: false,
          joinedAtMs: wsReq.requestedAtMs,
          updatedAtMs: wsReq.requestedAtMs,
        });
      }
    }
    return merged;
  }, [displayedLiveParticipants, stageParticipants, wsStageRequests, activeLiveSession?.id]);

  const spectatorsList = useMemo(
    () => displayedLiveParticipants.filter((p) => p.role === 'spectator'),
    [displayedLiveParticipants]
  );

  const hiddenLocalMsgSet = useMemo(() => new Set(hiddenLocalMsgIds), [hiddenLocalMsgIds]);

  const displayedLiveMessages = useMemo(() => {
    if (!activeLiveSession) return [];
    const base = activeLiveSession.isStarter
      ? [
          ...(STARTER_LIVE_MESSAGES[activeLiveSession.id] || []),
          ...(starterMessagesBySession[activeLiveSession.id] || []),
        ]
      : liveMessages;
    const liveWsMsgs: VibeLiveMessage[] = wsRoomMessages
      .filter((m) => m.roomId === activeLiveSession.id)
      .map((wm) => ({
        id: wm.id,
        sessionId: activeLiveSession.id,
        senderId: wm.senderId,
        senderName: wm.senderName,
        senderRole: wm.senderRole || 'spectator',
        text: wm.text,
        createdAtMs: wm.createdAtMs,
      }));
    const merged = [...base];
    for (const wm of liveWsMsgs) {
      const exists = merged.some(
        (m) =>
          m.id === wm.id ||
          (m.senderId === wm.senderId &&
            m.text === wm.text &&
            Math.abs(m.createdAtMs - wm.createdAtMs) < 8000)
      );
      if (!exists) merged.push(wm);
    }
    return merged
      .filter((m) => !hiddenLocalMsgSet.has(m.id))
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [activeLiveSession, starterMessagesBySession, liveMessages, wsRoomMessages, hiddenLocalMsgSet]);

  // --- Computed Video Room Roster & Messages ---
  const displayedRoomParticipants = useMemo<VibeVideoRoomParticipant[]>(() => {
    if (!activeVideoRoom) return [];
    const byUserId = new Map<string, VibeVideoRoomParticipant>();
    for (const p of roomParticipants) {
      byUserId.set(p.userId, p);
    }
    if (!byUserId.has(selfUid)) {
      byUserId.set(selfUid, {
        roomId: activeVideoRoom.id,
        userId: selfUid,
        displayName: `${selfName} (You)`,
        initials: getInitials(selfName),
        camOn,
        micOn,
        joinedAtMs: Date.now(),
        updatedAtMs: Date.now(),
        isStarter: activeVideoRoom.isStarter,
      });
    }
    for (const rp of remotePeers) {
      if (!byUserId.has(rp.userId)) {
        byUserId.set(rp.userId, {
          roomId: activeVideoRoom.id,
          userId: rp.userId,
          displayName: rp.displayName,
          initials: getInitials(rp.displayName),
          camOn: rp.camOn,
          micOn: rp.micOn,
          joinedAtMs: Date.now(),
          updatedAtMs: Date.now(),
        });
      }
    }
    return Array.from(byUserId.values());
  }, [activeVideoRoom, selfUid, selfName, camOn, micOn, remotePeers, roomParticipants]);

  const displayedRoomMessages = useMemo(() => {
    if (!activeVideoRoom) return [];
    const baseMessages = activeVideoRoom.isStarter
      ? starterRoomMessages[activeVideoRoom.id] || []
      : roomMessages;
    const roomWsMsgs = wsRoomMessages.filter((m) => m.roomId === activeVideoRoom.id);

    const merged: VibeVideoRoomMessage[] = [...baseMessages];
    for (const wm of roomWsMsgs) {
      const alreadyExists = merged.some(
        (m) =>
          m.id === wm.id ||
          (m.senderId === wm.senderId &&
            m.text === wm.text &&
            Math.abs(m.createdAtMs - wm.createdAtMs) < 8000)
      );
      if (!alreadyExists) {
        merged.push(wm);
      }
    }
    return merged
      .filter((m) => !hiddenLocalMsgSet.has(m.id))
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [activeVideoRoom, starterRoomMessages, roomMessages, wsRoomMessages, hiddenLocalMsgSet]);

  // --- Handlers: Go Live & Broadcasts (Registered Members Only) ---
  const handleStartBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    const cleanTitle = liveTitle.trim().slice(0, VIBE_LIMITS.LIVE_TITLE_MAX);
    if (!cleanTitle) return;

    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(`${cleanTitle} ${liveTopic}`);
      if (scan.hasLeak) {
        await onReportLeak(
          'live',
          scan.categoriesLabel,
          'blocked',
          `Blocked live broadcast title containing potential ${scan.categoriesLabel}.`
        );
        onNotify(`Potential leak blocked (${scan.categoriesLabel}).`);
        return;
      }
    }

    setIsCreatingLive(true);
    try {
      const headers = await getAuthHeaders(true);
      let createdId: string | null = null;
      if (fsUser) {
        const friendIds = friends
          .filter((f) => !f.isStarter)
          .map((f) => f.uid);
        createdId = await createLiveSession(
          fsUser,
          { title: cleanTitle, topic: liveTopic },
          friendIds
        ).catch(() => null);
      }

      if (createdId) {
        await fetch(apiUrl('/api/live-sessions'), {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({
            id: createdId,
            title: cleanTitle,
            topic: liveTopic.trim(),
          }),
        }).catch(() => {});
        setLiveTitle('');
        setLiveTopic('');
        setActiveRoomId(null);
        setActiveLiveId(createdId);
        onNotify('You are now LIVE on Vibelife (Free for Training)!');
      } else {
        const res = await fetch(apiUrl('/api/live-sessions'), {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({
            title: cleanTitle,
            topic: liveTopic.trim(),
          }),
        });
        const data = await res.json().catch(() => null);
        if (res.status === 401) {
          onRequireAuth('login');
          return;
        }
        if (res.ok && data?.session?.id) {
          const created = data.session as VibeLiveSession;
          setMemberLiveSessions((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
          setLiveTitle('');
          setLiveTopic('');
          setActiveRoomId(null);
          setActiveLiveId(created.id);
          onNotify('You are now LIVE on Vibelife (Free for Training)!');
        } else {
          onNotify(data?.error || 'Could not start live broadcast. Please try again.');
        }
      }
    } finally {
      setIsCreatingLive(false);
    }
  };

  const handleOpenLiveStream = async (session: VibeLiveSession) => {
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    stopLocalMedia();
    setActiveRoomId(null);
    setActiveLiveId(session.id);
    if (fsUser && !session.isStarter && liveSessions.some((s) => s.id === session.id)) {
      await joinLiveSessionAsSpectator(session.id, fsUser);
    }
  };

  const handleExitLiveStream = async () => {
    const current = activeLiveSession;
    if (isRecording) {
      await stopAndSaveRecording();
    }
    stopLocalMedia();
    sawActiveLiveRef.current = false;
    setActiveLiveId(null);
    if (
      fsUser &&
      current &&
      !current.isStarter &&
      liveSessions.some((s) => s.id === current.id) &&
      myLiveRole !== 'host'
    ) {
      await leaveLiveSession(current.id, fsUser.uid, myLiveRole);
    }
  };

  const handleEndBroadcast = async () => {
    if (!activeLiveSession) return;
    if (isRecording) {
      await stopAndSaveRecording();
    }
    stopLocalMedia();
    const id = activeLiveSession.id;
    const isStarter = Boolean(activeLiveSession.isStarter);
    sawActiveLiveRef.current = false;
    setActiveLiveId(null);
    if (!isStarter) {
      const headers = await getAuthHeaders(true);
      await fetch(apiUrl(`/api/live-sessions/${encodeURIComponent(id)}/end`), {
        method: 'POST',
        headers,
        credentials: 'include',
      }).catch(() => {});
      setMemberLiveSessions((prev) => prev.filter((s) => s.id !== id));
      if (fsUser && liveSessions.some((s) => s.id === id)) {
        await endLiveSession(id);
      }
    }
    onNotify('Live broadcast ended.');
  };

  const handleRequestStage = async () => {
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    if (!activeLiveSession) return;
    if (activeLiveSession.isStarter) {
      setStarterRoleBySession((prev) => ({
        ...prev,
        [activeLiveSession.id]: 'participant',
      }));
      onNotify('Joined the starter stage! Your camera preview is turning on.');
      return;
    }
    if (fsUser && liveSessions.some((s) => s.id === activeLiveSession.id)) {
      await requestToParticipateLive(
        activeLiveSession.id,
        fsUser,
        activeLiveSession.hostId,
        activeLiveSession.title
      );
    }
    sendStageRequest();
    onNotify('Request sent to the Host to participate live.');
  };

  const handleStepDownToSpectators = async () => {
    if (!activeLiveSession) return;
    stopLocalMedia();
    if (activeLiveSession.isStarter) {
      setStarterRoleBySession((prev) => ({
        ...prev,
        [activeLiveSession.id]: 'spectator',
      }));
      onNotify('Stepped down to Spectators.');
      return;
    }
    cancelStageRequest();
    stepDownWsStage();
    if (fsUser && liveSessions.some((s) => s.id === activeLiveSession.id)) {
      await moveLiveParticipantToSpectators(
        activeLiveSession.id,
        fsUser.uid,
        true,
        myLiveRole === 'participant'
      );
    }
    onNotify('Moved back to Spectators.');
  };

  const handleSendLiveChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    if (!activeLiveSession) return;
    const clean = liveChatInput.trim().slice(0, VIBE_LIMITS.LIVE_MSG_MAX);
    if (!clean) return;

    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(clean);
      if (scan.hasLeak) {
        setLiveLeakWarning(scan);
        await onReportLeak(
          'live',
          scan.categoriesLabel,
          'blocked',
          `Blocked live broadcast message containing potential ${scan.categoriesLabel}.`
        );
        return;
      }
    }

    const roleLabel: VibeLiveMessage['senderRole'] =
      myLiveRole === 'host' || myLiveRole === 'participant'
        ? myLiveRole
        : 'spectator';

    if (activeLiveSession.isStarter) {
      const nextMsg: VibeLiveMessage = {
        id: `local_lmsg_${Date.now()}`,
        sessionId: activeLiveSession.id,
        senderId: selfUid,
        senderName: selfName,
        senderRole: roleLabel,
        text: clean,
        createdAtMs: Date.now(),
      };
      setStarterMessagesBySession((prev) => ({
        ...prev,
        [activeLiveSession.id]: [...(prev[activeLiveSession.id] || []), nextMsg],
      }));
      setLiveChatInput('');
      setLiveLeakWarning(null);
      return;
    }

    sendWsRoomChat(clean, selfName, roleLabel);

    if (fsUser && liveSessions.some((s) => s.id === activeLiveSession.id)) {
      await sendLiveSessionMessage(activeLiveSession.id, fsUser, myLiveRole, clean);
    }
    setLiveChatInput('');
    setLiveLeakWarning(null);
  };

  // --- Handlers: Video Chat Rooms & 1-on-1 Video Calls (Registered Members Only) ---
  const handleCreateVideoRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    const cleanName = roomNameInput.trim().slice(0, VIBE_LIMITS.ROOM_NAME_MAX);
    if (!cleanName) return;

    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(cleanName);
      if (scan.hasLeak) {
        await onReportLeak(
          'live',
          scan.categoriesLabel,
          'blocked',
          `Blocked video room name containing potential ${scan.categoriesLabel}.`
        );
        onNotify(`Potential leak blocked (${scan.categoriesLabel}).`);
        return;
      }
    }

    setIsCreatingRoom(true);
    try {
      const headers = await getAuthHeaders(true);
      let createdRoomId: string | null = null;
      if (fsUser) {
        createdRoomId = await createVideoRoom(fsUser, {
          name: cleanName,
          roomType: 'group',
        }).catch(() => null);
      }

      if (createdRoomId) {
        await fetch(apiUrl('/api/rooms'), {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ id: createdRoomId, name: cleanName }),
        }).catch(() => {});
        setRoomNameInput('');
        setActiveLiveId(null);
        setActiveRoomId(createdRoomId);
        onNotify(`Training Video Room "${cleanName}" started — share the short link with registered trainees!`);
      } else {
        const res = await fetch(apiUrl('/api/rooms'), {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ name: cleanName }),
        });
        const data = await res.json().catch(() => null);
        if (res.status === 401) {
          onRequireAuth('login');
          return;
        }
        if (res.ok && data?.room?.id) {
          const created = data.room as VibeVideoRoom;
          setMemberRooms((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
          setRoomNameInput('');
          setActiveLiveId(null);
          setActiveRoomId(created.id);
          onNotify(`Training Video Room "${cleanName}" started — share the short link with registered trainees!`);
        } else {
          onNotify(data?.error || 'Could not start video room. Please try again.');
        }
      }
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const handleJoinVideoRoom = async (room: VibeVideoRoom) => {
    if (!authMember && (!specialTodayActive || room.roomType === 'direct_call')) {
      onRequireAuth('login');
      return;
    }
    const isAlreadyHost = room.hostId === selfUid;
    if (
      room.roomType !== 'direct_call' &&
      !isAlreadyHost &&
      room.participantCount >= MAX_CONFERENCE_SEATS
    ) {
      onNotify('This video room is currently full. Please try again later.');
      return;
    }
    stopLocalMedia();
    setPinnedTileId(null);
    setAudioPlaybackBlocked(false);
    setActiveLiveId(null);
    setActiveRoomId(room.id);
    if (fsUser && !room.isStarter && videoRooms.some((r) => r.id === room.id)) {
      await joinVideoRoom(room.id, fsUser);
    }
  };

  const handleLeaveVideoRoom = async () => {
    const room = activeVideoRoom;
    if (isRecording) {
      await stopAndSaveRecording();
    }
    stopLocalMedia();
    sawActiveRoomRef.current = false;
    setActiveRoomId(null);
    if (fsUser && room && !room.isStarter && videoRooms.some((r) => r.id === room.id)) {
      await leaveVideoRoom(room.id, fsUser.uid);
    }
  };

  const handleEndVideoRoom = async () => {
    const room = activeVideoRoom;
    if (isRecording) {
      await stopAndSaveRecording();
    }
    stopLocalMedia();
    sawActiveRoomRef.current = false;
    setActiveRoomId(null);
    if (room && !room.isStarter) {
      const headers = await getAuthHeaders(true);
      await fetch(apiUrl(`/api/rooms/${encodeURIComponent(room.id)}/end`), {
        method: 'POST',
        headers,
        credentials: 'include',
      }).catch(() => {});
      setMemberRooms((prev) => prev.filter((r) => r.id !== room.id));
      setMemberRoomsHistory((prev) => [
        { ...room, status: 'ended' },
        ...prev.filter((r) => r.id !== room.id),
      ]);
      if (
        fsUser &&
        (videoRooms.some((r) => r.id === room.id) || directCalls.some((r) => r.id === room.id))
      ) {
        await endVideoRoom(room.id);
      }
    }
    onNotify('Video room closed & saved to Room History.');
  };

  // --- Handlers: Remove Rooms, Chat History & Video Room History ---
  const handleRemoveVideoRoomOrHistory = async (room: VibeVideoRoom) => {
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    if (room.isStarter) {
      onDismissStarterIds?.([room.id]);
      if (activeRoomId === room.id) {
        stopLocalMedia();
        sawActiveRoomRef.current = false;
        setActiveRoomId(null);
      }
      onNotify(`Removed "${room.name}" from view.`);
      return;
    }

    setIsDeletingAction(true);
    try {
      if (activeRoomId === room.id) {
        if (isRecording) await stopAndSaveRecording();
        stopLocalMedia();
        sawActiveRoomRef.current = false;
        setActiveRoomId(null);
      }
      const headers = await getAuthHeaders(false);
      await fetch(apiUrl(`/api/rooms/${encodeURIComponent(room.id)}`), {
        method: 'DELETE',
        headers,
        credentials: 'include',
      }).catch(() => {});

      setMemberRooms((prev) => prev.filter((r) => r.id !== room.id));
      setMemberRoomsHistory((prev) => prev.filter((r) => r.id !== room.id));

      const existsInFirestore =
        videoRooms.some((r) => r.id === room.id) ||
        endedVideoRooms.some((r) => r.id === room.id) ||
        directCalls.some((r) => r.id === room.id);
      if (fsUser && existsInFirestore) {
        await deleteVideoRoomAndHistory(room.id);
      }
      onNotify(`Removed "${room.name}" and its chat history.`);
    } finally {
      setIsDeletingAction(false);
    }
  };

  const handleClearVideoRoomHistory = async () => {
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    setIsDeletingAction(true);
    try {
      const headers = await getAuthHeaders(false);
      await fetch(apiUrl('/api/rooms-history'), {
        method: 'DELETE',
        headers,
        credentials: 'include',
      }).catch(() => {});
      setMemberRoomsHistory((prev) =>
        isAdmin ? [] : prev.filter((r) => r.hostId !== selfUid)
      );

      if (fsUser) {
        const removableFsRooms = endedVideoRooms.filter(
          (r) => isAdmin || r.hostId === fsUser.uid
        );
        await Promise.allSettled(
          removableFsRooms.map((r) => deleteVideoRoomAndHistory(r.id))
        );
      }
      setConfirmClearAction(null);
      onNotify('Video room history cleared.');
    } finally {
      setIsDeletingAction(false);
    }
  };

  const handleRemoveSingleRoomChatMessage = async (msg: {
    id: string;
    senderId: string;
    roomId?: string;
    sourceLabel?: string;
  }) => {
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    const targetRoomId = activeVideoRoom?.id || msg.roomId || '';
    setHiddenLocalMsgIds((prev) => [...prev, msg.id]);
    removeLocalWsRoomMessage(msg.id);

    if (activeVideoRoom?.isStarter) {
      setStarterRoomMessages((prev) => ({
        ...prev,
        [activeVideoRoom.id]: (prev[activeVideoRoom.id] || []).filter((m) => m.id !== msg.id),
      }));
      return;
    }

    if (targetRoomId) {
      const headers = await getAuthHeaders(false);
      await fetch(
        apiUrl(`/api/rooms/${encodeURIComponent(targetRoomId)}/messages/${encodeURIComponent(msg.id)}`),
        { method: 'DELETE', headers, credentials: 'include' }
      ).catch(() => {});
      if (fsUser && isFirestoreRoom && roomMessages.some((m) => m.id === msg.id)) {
        await deleteVideoRoomMessage(targetRoomId, msg.id);
      }
    }
  };

  const handleClearActiveRoomChat = async () => {
    if (!authMember || !activeVideoRoom) {
      onRequireAuth('login');
      return;
    }
    setIsDeletingAction(true);
    try {
      if (activeVideoRoom.isStarter) {
        setStarterRoomMessages((prev) => ({ ...prev, [activeVideoRoom.id]: [] }));
        clearLocalWsRoomMessages(activeVideoRoom.id);
        setConfirmClearAction(null);
        onNotify('Room chat cleared.');
        return;
      }

      const headers = await getAuthHeaders(false);
      await fetch(apiUrl(`/api/rooms/${encodeURIComponent(activeVideoRoom.id)}/messages`), {
        method: 'DELETE',
        headers,
        credentials: 'include',
      }).catch(() => {});

      const isHostOrAdmin = isAdmin || activeVideoRoom.hostId === selfUid;
      if (isHostOrAdmin) {
        clearLocalWsRoomMessages(activeVideoRoom.id);
      } else {
        const ownIds = displayedRoomMessages
          .filter((m) => m.senderId === selfUid)
          .map((m) => m.id);
        setHiddenLocalMsgIds((prev) => [...prev, ...ownIds]);
        ownIds.forEach((id) => removeLocalWsRoomMessage(id));
      }

      if (fsUser && isFirestoreRoom) {
        await clearVideoRoomMessages(activeVideoRoom.id, fsUser.uid, isHostOrAdmin);
      }
      setConfirmClearAction(null);
      onNotify(isHostOrAdmin ? 'Room chat history cleared.' : 'Removed your messages from this room.');
    } finally {
      setIsDeletingAction(false);
    }
  };

  const handleRemoveLiveSession = async (session: VibeLiveSession) => {
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    if (session.isStarter) {
      onDismissStarterIds?.([session.id]);
      if (activeLiveId === session.id) {
        stopLocalMedia();
        sawActiveLiveRef.current = false;
        setActiveLiveId(null);
      }
      onNotify(`Removed "${session.title}".`);
      return;
    }
    setIsDeletingAction(true);
    try {
      if (activeLiveId === session.id) {
        if (isRecording) await stopAndSaveRecording();
        stopLocalMedia();
        sawActiveLiveRef.current = false;
        setActiveLiveId(null);
      }
      const headers = await getAuthHeaders(false);
      await fetch(apiUrl(`/api/live-sessions/${encodeURIComponent(session.id)}`), {
        method: 'DELETE',
        headers,
        credentials: 'include',
      }).catch(() => {});
      setMemberLiveSessions((prev) => prev.filter((s) => s.id !== session.id));
      if (fsUser && liveSessions.some((s) => s.id === session.id)) {
        await deleteLiveSessionAndHistory(session.id);
      }
      onNotify(`Removed live broadcast "${session.title}" and its chat history.`);
    } finally {
      setIsDeletingAction(false);
    }
  };

  const handleRemoveSingleLiveChatMessage = async (msg: VibeLiveMessage) => {
    if (!authMember || !activeLiveSession) {
      onRequireAuth('login');
      return;
    }
    setHiddenLocalMsgIds((prev) => [...prev, msg.id]);
    removeLocalWsRoomMessage(msg.id);

    if (activeLiveSession.isStarter) {
      setStarterMessagesBySession((prev) => ({
        ...prev,
        [activeLiveSession.id]: (prev[activeLiveSession.id] || []).filter(
          (m) => m.id !== msg.id
        ),
      }));
      return;
    }

    const headers = await getAuthHeaders(false);
    await fetch(
      apiUrl(`/api/rooms/${encodeURIComponent(activeLiveSession.id)}/messages/${encodeURIComponent(msg.id)}`),
      { method: 'DELETE', headers, credentials: 'include' }
    ).catch(() => {});

    if (fsUser && isFirestoreLive && liveMessages.some((m) => m.id === msg.id)) {
      await deleteLiveSessionMessage(activeLiveSession.id, msg.id);
    }
  };

  const handleClearActiveLiveChat = async () => {
    if (!authMember || !activeLiveSession) {
      onRequireAuth('login');
      return;
    }
    setIsDeletingAction(true);
    try {
      if (activeLiveSession.isStarter) {
        const starterIds = (STARTER_LIVE_MESSAGES[activeLiveSession.id] || []).map((m) => m.id);
        setHiddenLocalMsgIds((prev) => [...prev, ...starterIds]);
        setStarterMessagesBySession((prev) => ({ ...prev, [activeLiveSession.id]: [] }));
        clearLocalWsRoomMessages(activeLiveSession.id);
        setConfirmClearAction(null);
        onNotify('Broadcast chat cleared.');
        return;
      }

      const headers = await getAuthHeaders(false);
      await fetch(apiUrl(`/api/rooms/${encodeURIComponent(activeLiveSession.id)}/messages`), {
        method: 'DELETE',
        headers,
        credentials: 'include',
      }).catch(() => {});

      const canClearAll = isAdmin || activeLiveSession.hostId === selfUid;
      if (canClearAll) {
        clearLocalWsRoomMessages(activeLiveSession.id);
      } else {
        const ownIds = displayedLiveMessages
          .filter((m) => m.senderId === selfUid)
          .map((m) => m.id);
        setHiddenLocalMsgIds((prev) => [...prev, ...ownIds]);
        ownIds.forEach((id) => removeLocalWsRoomMessage(id));
      }

      if (fsUser && isFirestoreLive) {
        await clearLiveSessionMessages(activeLiveSession.id, fsUser.uid, canClearAll);
      }
      setConfirmClearAction(null);
      onNotify(canClearAll ? 'Broadcast chat history cleared.' : 'Removed your messages.');
    } finally {
      setIsDeletingAction(false);
    }
  };

  const handleDeleteSingleLoungeMessage = async (msg: VibeChatMessage) => {
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    if (msg.id.startsWith('starter_')) {
      onDismissStarterIds?.([msg.id]);
      onNotify('Removed message from Social Lounge.');
      return;
    }
    if (msg.id.startsWith('lounge_')) {
      const headers = await getAuthHeaders(false);
      await fetch(apiUrl(`/api/lounge-messages/${encodeURIComponent(msg.id)}`), {
        method: 'DELETE',
        headers,
        credentials: 'include',
      }).catch(() => {});
      setMemberLoungeMessages((prev) => prev.filter((m) => m.id !== msg.id));
      onNotify('Message removed.');
      return;
    }
    if (fsUser) {
      await deleteChatMessage(msg.id);
      onNotify('Message removed.');
    }
  };

  const handleClearLoungeHistory = async () => {
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    setIsDeletingAction(true);
    try {
      const starterIds = messages.filter((m) => m.id.startsWith('starter_')).map((m) => m.id);
      if (starterIds.length > 0) {
        onDismissStarterIds?.(starterIds);
      }

      const headers = await getAuthHeaders(false);
      await fetch(apiUrl('/api/lounge-messages'), {
        method: 'DELETE',
        headers,
        credentials: 'include',
      }).catch(() => {});
      setMemberLoungeMessages((prev) =>
        isAdmin ? [] : prev.filter((m) => m.senderId !== selfUid)
      );

      if (fsUser) {
        await clearChatMessages(messages, fsUser.uid, isAdmin);
      }
      setConfirmClearAction(null);
      onNotify(isAdmin ? 'Social Lounge chat history cleared.' : 'Your Social Lounge chat history cleared.');
    } finally {
      setIsDeletingAction(false);
    }
  };

  const handleStartDirectVideoCall = async (target: VibePublicProfile) => {
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    if (target.isStarter) {
      onNotify(
        `${target.displayName} is a sample directory profile. Call a registered friend account or start a Training Video Room!`
      );
      return;
    }

    if (fsUser) {
      const roomId = await createVideoRoom(fsUser, {
        name: `Video Call · ${fsUser.displayName || 'Host'} & ${target.displayName}`,
        roomType: 'direct_call',
        calleeId: target.uid,
        calleeName: target.displayName,
      });
      if (roomId) {
        setSubTab('calls');
        setActiveLiveId(null);
        setActiveRoomId(roomId);
        onNotify(`Calling ${target.displayName} on video...`);
      }
      return;
    }

    const headers = await getAuthHeaders(true);
    const res = await fetch(apiUrl('/api/rooms'), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({
        name: `Video Call · ${authMember.displayName || 'Host'} & ${target.displayName}`,
        roomType: 'direct_call',
        calleeId: target.uid,
        calleeName: target.displayName,
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.status === 401) {
      onRequireAuth('login');
      return;
    }
    if (res.ok && data?.room?.id) {
      const created = data.room as VibeVideoRoom;
      setMemberRooms((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
      setSubTab('calls');
      setActiveLiveId(null);
      setActiveRoomId(created.id);
      onNotify(`Started private 1-on-1 video call with ${target.displayName}. Share the link or invite them to Private Calls!`);
    } else {
      onNotify(data?.error || 'Could not start video call right now.');
    }
  };

  const handleSendRoomChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authMember && (!specialTodayActive || !activeVideoRoom || activeVideoRoom.roomType === 'direct_call')) {
      onRequireAuth('login');
      return;
    }
    if (!activeVideoRoom) return;
    const clean = roomChatInput.trim().slice(0, VIBE_LIMITS.ROOM_MSG_MAX);
    if (!clean) return;

    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(clean);
      if (scan.hasLeak) {
        setRoomLeakWarning(scan);
        await onReportLeak(
          'live',
          scan.categoriesLabel,
          'blocked',
          `Blocked video room message containing potential ${scan.categoriesLabel}.`
        );
        return;
      }
    }

    if (activeVideoRoom.isStarter) {
      const sent = sendWsRoomChat(clean, selfName);
      const nextMsg: VibeVideoRoomMessage = sent || {
        id: `local_vmsg_${Date.now()}`,
        roomId: activeVideoRoom.id,
        senderId: selfUid,
        senderName: selfName,
        text: clean,
        createdAtMs: Date.now(),
      };
      setStarterRoomMessages((prev) => ({
        ...prev,
        [activeVideoRoom.id]: [...(prev[activeVideoRoom.id] || []), nextMsg],
      }));
      setRoomChatInput('');
      setRoomLeakWarning(null);
      return;
    }

    sendWsRoomChat(clean, selfName);

    const isFsRoom = Boolean(
      fsUser &&
        (videoRooms.some((r) => r.id === activeVideoRoom.id && !r.isStarter) ||
          directCalls.some((r) => r.id === activeVideoRoom.id))
    );
    if (fsUser && isFsRoom) {
      await sendVideoRoomMessage(activeVideoRoom.id, fsUser, clean);

      if (syndicateAllChats) {
        const syndicatedText = `[${activeVideoRoom.name}] ${clean}`;
        const relayPromises: Array<Promise<unknown>> = [
          sendChatMessage(fsUser, syndicatedText),
          ...videoRooms
            .filter(
              (r) =>
                !r.isStarter &&
                r.status === 'active' &&
                r.id !== activeVideoRoom.id
            )
            .slice(0, 6)
            .map((r) => sendVideoRoomMessage(r.id, fsUser, syndicatedText)),
          ...liveSessions
            .filter((s) => !s.isStarter && s.status === 'live')
            .slice(0, 4)
            .map((s) => sendLiveSessionMessage(s.id, fsUser, 'participant', syndicatedText)),
        ];
        void Promise.allSettled(relayPromises);
      }
    } else if (syndicateAllChats && authMember) {
      const headers = await getAuthHeaders(true);
      void fetch(apiUrl('/api/lounge-messages'), {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          text: `[${activeVideoRoom.name}] ${clean}`,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.message) {
            setMemberLoungeMessages((prev) => [...prev, data.message as VibeChatMessage]);
          }
        })
        .catch(() => {});
    }

    setRoomChatInput('');
    setRoomLeakWarning(null);
  };

  // --- Handlers: Social Lounge Public Chat ---
  const displayedLoungeMessages = useMemo(() => {
    const seen = new Set<string>();
    const combined: VibeChatMessage[] = [];
    for (const m of [...messages, ...memberLoungeMessages]) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        combined.push(m);
      }
    }
    return combined.sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [messages, memberLoungeMessages]);

  const handleSendLoungeChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authMember) {
      onRequireAuth('login');
      return;
    }
    const clean = chatText.trim().slice(0, VIBE_LIMITS.CHAT_TEXT_MAX);
    if (!clean) return;

    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(clean);
      if (scan.hasLeak) {
        setChatLeakWarning(scan);
        await onReportLeak(
          'chat',
          scan.categoriesLabel,
          'blocked',
          `Blocked live chat message containing potential ${scan.categoriesLabel}.`
        );
        return;
      }
    }

    setIsSendingLounge(true);
    try {
      if (fsUser) {
        await sendChatMessage(fsUser, clean);
      } else {
        const headers = await getAuthHeaders(true);
        const res = await fetch(apiUrl('/api/lounge-messages'), {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({ text: clean }),
        });
        if (res.status === 401) {
          onRequireAuth('login');
          return;
        }
        const data = await res.json().catch(() => null);
        if (res.ok && data?.message) {
          setMemberLoungeMessages((prev) => [...prev, data.message as VibeChatMessage]);
        }
      }
      setChatText('');
      setChatLeakWarning(null);
    } finally {
      setIsSendingLounge(false);
    }
  };

  const callableContacts = useMemo(() => {
    const q = callSearch.trim().toLowerCase();
    const combinedMap = new Map<string, VibePublicProfile>();
    for (const f of friends) combinedMap.set(f.uid, f);
    for (const p of directoryProfiles) {
      if (!combinedMap.has(p.uid)) combinedMap.set(p.uid, p);
    }
    return Array.from(combinedMap.values()).filter((p) => {
      if (selfUid && p.uid === selfUid) return false;
      if (!q) return true;
      return (
        p.displayName.toLowerCase().includes(q) ||
        p.handle.toLowerCase().includes(q) ||
        (p.city || '').toLowerCase().includes(q)
      );
    });
  }, [friends, directoryProfiles, selfUid, callSearch]);

  const remoteMusicPeer = remotePeers.find((rp) => Boolean(rp.playingMusicTitle)) || null;
  const presentationModalElement = (
    <PresentationStudioModal
      isOpen={isPresentationModalOpen}
      isScreenSharing={isScreenSharing}
      onClose={() => setIsPresentationModalOpen(false)}
      onStartNativeScreenShare={toggleScreenShare}
      onStartCanvasPresentation={startCanvasPresentationStream}
      onStopPresentation={stopPresentationShare}
      onNotify={onNotify}
      deckControlRef={slideDeckControlRef}
      onSlideStreamStateChange={setSlideStreamStatus}
    />
  );

  const inlineSlideControllerBar =
    slideStreamStatus?.active && isScreenSharing ? (
      <div className="bg-[#101420] border border-[#f5c542]/50 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Presentation className="w-4 h-4 text-[#f5c542] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#f4f6fb] truncate">
              Presenting {slideStreamStatus.sourceLabel}: {slideStreamStatus.title}
            </div>
            <div className="text-[11px] font-mono-tabular text-[#93a0ba]">
              Slide {slideStreamStatus.index + 1} of {slideStreamStatus.total}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={slideStreamStatus.index <= 0}
            onClick={() => slideDeckControlRef.current?.prev()}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#161c2c] border border-[#21293e] text-xs font-semibold text-[#f4f6fb] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Prev</span>
          </button>
          <button
            type="button"
            disabled={slideStreamStatus.index >= slideStreamStatus.total - 1}
            onClick={() => slideDeckControlRef.current?.next()}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#161c2c] border border-[#21293e] text-xs font-semibold text-[#f4f6fb] disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsPresentationModalOpen(true)}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] cursor-pointer"
          >
            Edit Deck
          </button>
          <button
            type="button"
            onClick={() => void stopPresentationShare()}
            className="min-h-[34px] px-2.5 rounded-lg bg-red-500/20 border border-red-500/50 text-xs font-semibold text-red-200 inline-flex items-center gap-1 cursor-pointer"
          >
            <StopCircle className="w-3.5 h-3.5" />
            <span>Stop</span>
          </button>
        </div>
      </div>
    ) : null;

  // =========================================================================
  // ACTIVE LIVE BROADCAST STAGE VIEW (Host / Participants / Spectators)
  // =========================================================================
  if (activeLiveSession) {
    const isHost = isHostOfActiveLive;
    const isOnStage = myLiveRole === 'host' || myLiveRole === 'participant';

    // Match remote WebRTC streams to on-stage speakers
    const remoteStagePeers = remotePeers.filter(
      (p) => (p.role === 'host' || p.role === 'participant') && p.userId !== selfUid
    );

    const liveTileAspectClass =
      videoOrientation === 'portrait'
        ? 'aspect-[9/16] max-w-[300px] sm:max-w-[320px] w-full mx-auto'
        : 'aspect-video w-full';

    return (
      <div className="space-y-4">
        {/* Top Live Broadcast Bar */}
        <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleExitLiveStream}
              aria-label="Back to live directory"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-[#f4f6fb] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#93a0ba]">
                <span className="font-semibold text-red-400">LIVE</span>
                <span aria-hidden="true">·</span>
                <span>Hosted by {activeLiveSession.hostName}</span>
                {activeLiveSession.topic && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#f5c542]">{activeLiveSession.topic}</span>
                  </>
                )}
              </div>
              <h2 className="font-display font-bold text-lg text-[#f4f6fb] truncate">
                {activeLiveSession.title}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-[#c7d0e2] font-mono-tabular shrink-0">
            {isRecording && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-500/20 border border-red-500/50 text-red-300 font-semibold">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                <span>REC {formatRecordingDuration(recordingElapsedSec)}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[#00d2ff]" />
              {stageParticipants.length} on stage
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[#f5c542]" />
              {Math.max(activeLiveSession.spectatorCount, spectatorsList.length)} spectators
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left: Live Video Stage & Controls */}
          <div className="xl:col-span-7 space-y-4">
            {audioPlaybackBlocked && (
              <div className="rounded-2xl bg-emerald-500/15 border border-emerald-500/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-emerald-200">
                  <Volume2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Browser paused live stage audio until you tap once.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={unlockGuestAudio}
                  className="min-h-[38px] px-4 rounded-xl bg-emerald-400 text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Tap to Hear Stage</span>
                </button>
              </div>
            )}

            {remoteMusicPeer?.playingMusicTitle && (
              <div className="rounded-2xl bg-[#00d2ff]/10 border border-[#00d2ff]/40 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#e6ebf5]">
                <div className="flex items-center gap-2 min-w-0">
                  <Music className="w-4 h-4 text-[#00d2ff] shrink-0" />
                  <span className="truncate">
                    Host waiting music playing: <strong>{remoteMusicPeer.playingMusicTitle}</strong>
                  </span>
                </div>
                {audioPlaybackBlocked && (
                  <button
                    type="button"
                    onClick={unlockGuestAudio}
                    className="px-3 py-1 rounded-lg bg-[#00d2ff] text-[#050811] font-bold shrink-0 cursor-pointer"
                  >
                    Tap to Hear
                  </button>
                )}
              </div>
            )}

            <div className="relative bg-[#05070c] border border-[#21293e] rounded-2xl p-3 sm:p-4 overflow-hidden">
              {latestGiftBanner && (
                <div className="mb-3 rounded-xl bg-gradient-to-r from-[#f5c542]/20 via-[#00d2ff]/15 to-[#f5c542]/20 border border-[#f5c542]/60 px-3.5 py-2.5 flex items-center justify-between gap-2 animate-pulse">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xl shrink-0">{latestGiftBanner.giftEmoji}</span>
                    <div className="text-xs text-[#f4f6fb] truncate">
                      <strong className="text-[#f5c542]">{latestGiftBanner.senderName}</strong> sent{' '}
                      <strong>{latestGiftBanner.giftName}</strong> to{' '}
                      <strong className="text-[#00d2ff]">{latestGiftBanner.hostName}</strong>!
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold uppercase text-[#f5c542] shrink-0">
                    Free Live Cheer
                  </span>
                </div>
              )}
              {/* Floating Live Emoji Bursts */}
              {reactionBursts.length > 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 overflow-hidden z-20"
                >
                  {reactionBursts.map((b) => (
                    <div
                      key={b.id}
                      style={{ left: `${b.leftPct}%` }}
                      className="absolute bottom-4 animate-bounce flex flex-col items-center gap-0.5"
                    >
                      <span className="text-2xl drop-shadow">{b.emoji}</span>
                      <span className="text-[10px] font-semibold text-white/90 bg-black/60 px-1.5 rounded">
                        {b.senderName}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Stage Camera Grid (Portrait 9:16 default, widescreen when screen-sharing) */}
              <div
                className={`grid gap-3 ${
                  stageParticipants.length <= 1
                    ? 'grid-cols-1'
                    : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {/* Self local video tile if Host or Approved Participant */}
                {isOnStage && (
                  <div
                    className={`relative rounded-xl overflow-hidden bg-[#101420] border border-[#00d2ff]/50 flex items-center justify-center ${
                      isScreenSharing ? 'aspect-video w-full sm:col-span-2' : liveTileAspectClass
                    }`}
                  >
                    {localStream && camOn ? (
                      <VideoStreamElement
                        stream={localStream}
                        muted
                        mirrored={!isScreenSharing}
                        className={`w-full h-full ${isScreenSharing ? 'object-contain bg-black' : 'object-cover'}`}
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-center p-4">
                        <div className="w-14 h-14 rounded-full bg-[#00d2ff]/15 border border-[#00d2ff]/50 flex items-center justify-center font-display font-bold text-lg text-[#00d2ff]">
                          {getInitials(selfName)}
                        </div>
                        <span className="text-xs text-[#93a0ba]">
                          {mediaError ? 'Camera unavailable' : 'Camera turned off'}
                        </span>
                      </div>
                    )}
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-xs bg-black/65 backdrop-blur-sm px-2.5 py-1 rounded-lg">
                      <span className="font-semibold text-white truncate">
                        {selfName} (You · {myLiveRole === 'host' ? 'Host' : 'Participant'})
                      </span>
                      <span className="text-[#00d2ff] shrink-0">
                        {micOn ? 'Mic On' : 'Muted'}
                      </span>
                    </div>
                  </div>
                )}

                {/* Remote WebRTC Peers on Stage */}
                {remoteStagePeers.map((rp) => (
                  <div
                    key={rp.peerId}
                    className={`relative rounded-xl overflow-hidden bg-[#101420] border border-[#21293e] flex items-center justify-center ${
                      rp.isScreenSharing ? 'aspect-video w-full sm:col-span-2' : liveTileAspectClass
                    }`}
                  >
                    <RemoteAudioElement
                      stream={rp.stream}
                      muted={speakerMuted}
                      unlockNonce={audioUnlockNonce}
                      onAudioBlocked={() => setAudioPlaybackBlocked(true)}
                    />
                    {rp.stream && (rp.camOn || rp.isScreenSharing) ? (
                      <VideoStreamElement
                        stream={rp.stream}
                        muted
                        className={`w-full h-full ${rp.isScreenSharing ? 'object-contain bg-black' : 'object-cover'}`}
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-center p-4">
                        <div className="w-14 h-14 rounded-full bg-[#161c2c] border border-[#21293e] flex items-center justify-center font-display font-bold text-lg text-[#f5c542]">
                          {getInitials(rp.displayName)}
                        </div>
                        <span className="text-xs text-[#93a0ba]">
                          {rp.stream
                            ? rp.micOn
                              ? 'Audio connected'
                              : 'Audio muted'
                            : !rp.camOn && !rp.micOn
                              ? 'On stage · Mic & cam off'
                              : rp.connectionState === 'failed' || rp.connectionState === 'disconnected'
                                ? 'Reconnecting stream...'
                                : 'Connecting audio/video...'}
                        </span>
                      </div>
                    )}
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-xs bg-black/65 backdrop-blur-sm px-2.5 py-1 rounded-lg">
                      <span className="font-semibold text-white truncate">
                        {rp.displayName} ({rp.role === 'host' ? 'Host' : 'Participant'})
                      </span>
                      <span className="text-[#c7d0e2] shrink-0">
                        {rp.micOn ? 'Live Audio' : 'Muted'}
                      </span>
                    </div>
                  </div>
                ))}

                {/* Firestore / Starter Host & Co-Participants cards when no remote stream is connected */}
                {stageParticipants
                  .filter(
                    (sp) =>
                      sp.userId !== selfUid &&
                      !remoteStagePeers.some((rp) => rp.userId === sp.userId)
                  )
                  .map((sp) => (
                    <div
                      key={sp.userId}
                      className={`relative rounded-xl overflow-hidden bg-gradient-to-br from-[#101420] via-[#161c2c] to-[#0a0e18] border border-[#21293e] flex flex-col items-center justify-center p-5 text-center gap-2.5 ${liveTileAspectClass}`}
                    >
                      <div className="w-16 h-16 rounded-full bg-[#00d2ff]/15 border border-[#00d2ff]/40 flex items-center justify-center font-display font-bold text-xl text-[#00d2ff]">
                        {sp.initials}
                      </div>
                      <div>
                        <div className="font-semibold text-sm text-[#f4f6fb]">
                          {sp.displayName}
                        </div>
                        <div className="text-xs text-[#93a0ba]">
                          {sp.role === 'host' ? 'Live Host' : 'Stage Participant'} ·{' '}
                          {sp.isStarter
                            ? 'Live stage active · Request to join on camera'
                            : wsConnected
                              ? 'Awaiting camera feed'
                              : 'Connecting to room...'}
                        </div>
                      </div>
                    </div>
                  ))}
              </div>

              {mediaError && (
                <p className="mt-3 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
                  {mediaError}
                </p>
              )}

              {/* Stage Controls Bar */}
              <div className="mt-4 pt-3 border-t border-[#21293e] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {isOnStage ? (
                    <>
                      <button
                        type="button"
                        onClick={localStream ? toggleCam : () => startLocalMedia(true, true)}
                        className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          camOn
                            ? 'bg-[#161c2c] border-[#21293e] text-[#f4f6fb]'
                            : 'bg-red-500/15 border-red-500/40 text-red-300'
                        }`}
                      >
                        {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                        <span>{camOn ? 'Cam On' : 'Turn Cam On'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={
                          localStream
                            ? toggleMic
                            : () => startLocalMedia(false, true)
                        }
                        className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          micOn
                            ? 'bg-[#161c2c] border-[#21293e] text-[#f4f6fb]'
                            : 'bg-red-500/15 border-red-500/40 text-red-300'
                        }`}
                      >
                        {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                        <span>
                          {localStream ? (micOn ? 'Mic On' : 'Muted') : 'Audio Only'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={toggleScreenShare}
                        className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          isScreenSharing
                            ? 'bg-[#00d2ff] text-[#050811] border-[#00d2ff]'
                            : 'bg-[#161c2c] border-[#21293e] text-[#c7d0e2] hover:border-[#00d2ff]'
                        }`}
                      >
                        <MonitorUp className="w-4 h-4" />
                        <span>{isScreenSharing ? 'Stop Share' : 'Share Screen'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsPresentationModalOpen(true)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#f5c542] text-xs font-semibold text-[#f5c542] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Presentation className="w-4 h-4" />
                        <span>PowerPoint / Outlook</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setVideoOrientation((o) =>
                            o === 'portrait' ? 'landscape' : 'portrait'
                          )
                        }
                        className="min-h-[40px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#c7d0e2] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {videoOrientation === 'portrait' ? (
                          <Smartphone className="w-3.5 h-3.5 text-[#00d2ff]" />
                        ) : (
                          <Monitor className="w-3.5 h-3.5 text-[#00d2ff]" />
                        )}
                        <span>{videoOrientation === 'portrait' ? 'Portrait 9:16' : 'Landscape 16:9'}</span>
                      </button>

                      {onChangeDataSaverMode && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeDataSaverMode(isDataSaverActive ? 'off' : 'on')
                          }
                          className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                            isDataSaverActive
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-[#161c2c] border-[#21293e] text-[#93a0ba]'
                          }`}
                        >
                          <Signal className="w-3.5 h-3.5" />
                          <span>{isDataSaverActive ? 'Cellular Saver' : 'HD Video'}</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-[#93a0ba]">
                      Watching as Spectator · Request to participate to share video, PowerPoint, or Outlook
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {recordingSupported && (
                    <button
                      type="button"
                      disabled={isSavingRecording}
                      onClick={isRecording ? () => void stopAndSaveRecording() : () => void startRecording()}
                      className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                        isRecording
                          ? 'bg-red-500/20 border-red-500/60 text-red-200 hover:bg-red-500/30'
                          : 'bg-[#161c2c] border-[#21293e] text-[#f4f6fb] hover:border-red-400'
                      }`}
                    >
                      {isRecording ? (
                        <>
                          <Square className="w-3.5 h-3.5 fill-red-400 text-red-400" />
                          <span>
                            {isSavingRecording
                              ? 'Saving...'
                              : `Stop & Save (${formatRecordingDuration(recordingElapsedSec)})`}
                          </span>
                        </>
                      ) : (
                        <>
                          <CircleDot className="w-4 h-4 text-red-400" />
                          <span>Record Session</span>
                        </>
                      )}
                    </button>
                  )}

                  {isHost ? (
                    <button
                      type="button"
                      onClick={handleEndBroadcast}
                      className="min-h-[40px] px-4 rounded-xl bg-red-500 hover:bg-red-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <PhoneOff className="w-4 h-4" />
                      <span>End Live Broadcast</span>
                    </button>
                  ) : myLiveRole === 'participant' ? (
                    <button
                      type="button"
                      onClick={handleStepDownToSpectators}
                      className="min-h-[40px] px-4 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-amber-400 text-xs font-semibold text-amber-300 cursor-pointer"
                    >
                      Leave Stage (Back to Spectators)
                    </button>
                  ) : myLiveRole === 'requested' ? (
                    <button
                      type="button"
                      onClick={handleStepDownToSpectators}
                      className="min-h-[40px] px-4 rounded-xl bg-[#f5c542]/15 border border-[#f5c542]/50 text-xs font-semibold text-[#f5c542] cursor-pointer"
                    >
                      Stage Request Sent · Cancel
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleRequestStage}
                      className="min-h-[40px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                    >
                      <Hand className="w-4 h-4" />
                      <span>Request to Participate</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {(isHost || isAdmin || activeLiveSession.isStarter) && (
              <HostMusicControlBar
                isPlayingMusic={isPlayingMusic}
                musicTrackTitle={musicTrackTitle}
                musicPresetId={musicPresetId}
                musicVolume={musicVolume}
                autoPauseMusicOnJoin={autoPauseMusicOnJoin}
                onSelectPresetAndPlay={(id) => void startBuiltInMusic(id)}
                onStartCustomFile={(f) => void startCustomMusicFile(f)}
                onStopMusic={() => void stopWaitingMusic()}
                onChangeVolume={setMusicVolume}
                onToggleAutoPause={setAutoPauseMusicOnJoin}
              />
            )}

            {inlineSlideControllerBar}

            {presentationModalElement}

            {/* Live Reaction Bursts + Persistent Broadcast Reactions */}
            <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-[#93a0ba] mr-1">
                  Send Live Burst:
                </span>
                {BURST_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => sendBurstEmoji(emoji)}
                    className="min-w-[38px] min-h-[38px] rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-base flex items-center justify-center transition-transform hover:scale-110 cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              <ReactionBar
                user={user}
                targetCollection="live_sessions"
                targetId={activeLiveSession.id}
                recipientId={activeLiveSession.hostId}
                targetLabel={activeLiveSession.title}
                compact
                align="right"
                onRequireAuth={onRequireAuth}
              />
            </div>

            {/* Free Live Cheers Tray */}
            {giftCatalog.length > 0 && (
              <div className="bg-[#101420] border border-[#f5c542]/40 rounded-2xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#f5c542]">
                    <Gift className="w-4 h-4" />
                    <span>Send Free Live Cheer to {activeLiveSession.hostName}</span>
                  </div>
                  <span className="text-[11px] text-emerald-400 font-medium">
                    100% free live celebration
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {giftCatalog.map((gift) => (
                    <button
                      key={gift.id}
                      type="button"
                      disabled={Boolean(sendingGiftId)}
                      onClick={async () => {
                        if (!authMember) {
                          onRequireAuth('login');
                          return;
                        }
                        setSendingGiftId(gift.id);
                        try {
                          const headers = await getAuthHeaders(true);
                          const res = await fetch(apiUrl('/api/live/cheer'), {
                            method: 'POST',
                            headers,
                            credentials: 'include',
                            body: JSON.stringify({
                              giftId: gift.id,
                              sessionId: activeLiveSession.id,
                              sessionTitle: activeLiveSession.title,
                              hostId: activeLiveSession.hostId,
                              hostName: activeLiveSession.hostName,
                            }),
                          });
                          const data = await res.json().catch(() => null);
                          if (res.status === 401) {
                            onRequireAuth('login');
                            return;
                          }
                          if (!res.ok) {
                            onNotify(data?.error || 'Could not send Live Cheer right now.');
                            return;
                          }
                          if (data?.gift) {
                            pushGiftCelebration(data.gift);
                          }
                          onNotify(`Sent free ${gift.emoji} ${gift.name} cheer!`);
                        } catch {
                          onNotify('Network error while sending Live Cheer.');
                        } finally {
                          setSendingGiftId(null);
                        }
                      }}
                      style={{ borderColor: `${gift.accentHex}55` }}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#161c2c] border hover:border-[#f5c542] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer transition-transform hover:scale-[1.02]"
                    >
                      <span className="text-base">{gift.emoji}</span>
                      <span>{gift.name}</span>
                      <span className="text-[11px] text-emerald-400">Free</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: Stage Requests, Spectators Roster & Live Chat */}
          <div className="xl:col-span-5 space-y-4">
            {/* Stage Requests (Host Moderation) */}
            {stageRequests.length > 0 && (
              <div className="bg-[#101420] border border-[#f5c542]/50 rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display font-bold text-sm text-[#f5c542] flex items-center gap-1.5">
                    <Hand className="w-4 h-4" />
                    <span>Requests to Participate ({stageRequests.length})</span>
                  </h3>
                </div>
                <div className="space-y-2">
                  {stageRequests.map((req) => (
                    <div
                      key={req.userId}
                      className="bg-[#161c2c] border border-[#21293e] rounded-xl p-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-[#f5c542]/15 text-[#f5c542] font-bold text-xs flex items-center justify-center shrink-0">
                          {req.initials}
                        </div>
                        <span className="text-xs font-semibold text-[#f4f6fb] truncate">
                          {req.displayName}
                        </span>
                      </div>
                      {isHost && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              approveWsStageRequest(req.userId);
                              if (
                                fsUser &&
                                isFirestoreLive &&
                                liveParticipants.some((p) => p.userId === req.userId)
                              ) {
                                await approveLiveParticipant(
                                  activeLiveSession.id,
                                  req.userId,
                                  fsUser,
                                  activeLiveSession.title
                                );
                              }
                              onNotify(`${req.displayName} is now participating on stage!`);
                            }}
                            className="min-h-[32px] px-2.5 rounded-lg bg-[#00d2ff] text-[#050811] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              declineWsStageRequest(req.userId);
                              if (
                                fsUser &&
                                isFirestoreLive &&
                                liveParticipants.some((p) => p.userId === req.userId)
                              ) {
                                await moveLiveParticipantToSpectators(
                                  activeLiveSession.id,
                                  req.userId,
                                  false,
                                  false
                                );
                              }
                            }}
                            className="min-h-[32px] px-2.5 rounded-lg border border-[#21293e] text-xs text-[#93a0ba] hover:text-white cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Participants & Spectators Roster */}
            <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold text-[#f4f6fb]">
                <span>Participants ({stageParticipants.length})</span>
                <span className="text-[#93a0ba]">Spectators ({spectatorsList.length})</span>
              </div>

              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {stageParticipants.map((p) => (
                  <div
                    key={`stage_${p.userId}`}
                    className="flex items-center justify-between gap-2 text-xs bg-[#161c2c] rounded-lg px-2.5 py-1.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-[#00d2ff]/20 text-[#00d2ff] font-bold text-[10px] flex items-center justify-center shrink-0">
                        {p.initials}
                      </span>
                      <span className="text-[#f4f6fb] font-medium truncate">
                        {p.displayName}
                      </span>
                      <span className="text-[#00d2ff] shrink-0">
                        · {p.role === 'host' ? 'Host' : 'Participant'}
                      </span>
                    </div>
                    {isHost && p.role === 'participant' && (
                      <button
                        type="button"
                        onClick={async () => {
                          stepDownWsStage(p.userId);
                          if (
                            fsUser &&
                            isFirestoreLive &&
                            liveParticipants.some((lp) => lp.userId === p.userId)
                          ) {
                            await moveLiveParticipantToSpectators(
                              activeLiveSession.id,
                              p.userId,
                              false,
                              true
                            );
                          }
                        }}
                        className="text-[11px] text-amber-300 hover:underline shrink-0 cursor-pointer"
                      >
                        Move to Spectators
                      </button>
                    )}
                  </div>
                ))}

                {spectatorsList.map((sp) => (
                  <div
                    key={`spec_${sp.userId}`}
                    className="flex items-center justify-between gap-2 text-xs bg-[#161c2c]/60 rounded-lg px-2.5 py-1.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-[#101420] border border-[#21293e] text-[#93a0ba] font-bold text-[10px] flex items-center justify-center shrink-0">
                        {sp.initials}
                      </span>
                      <span className="text-[#c7d0e2] truncate">{sp.displayName}</span>
                      <span className="text-[#71809e] shrink-0">· Spectator</span>
                    </div>
                    {isHost && !sp.isStarter && sp.userId !== selfUid && (
                      <button
                        type="button"
                        onClick={async () => {
                          approveWsStageRequest(sp.userId);
                          if (
                            fsUser &&
                            isFirestoreLive &&
                            liveParticipants.some((lp) => lp.userId === sp.userId)
                          ) {
                            await approveLiveParticipant(
                              activeLiveSession.id,
                              sp.userId,
                              fsUser,
                              activeLiveSession.title
                            );
                          }
                          onNotify(`Invited ${sp.displayName} onto the live stage.`);
                        }}
                        className="text-[11px] text-[#00d2ff] hover:underline shrink-0 cursor-pointer"
                      >
                        Invite to Stage
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Live Broadcast Chat */}
            <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 flex flex-col h-[340px]">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#21293e]">
                <span className="text-xs font-semibold text-[#93a0ba]">
                  Broadcast Chat ({displayedLiveMessages.length})
                </span>
                {authMember && displayedLiveMessages.length > 0 && (
                  confirmClearAction === 'clear_live_chat' ? (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        disabled={isDeletingAction}
                        onClick={handleClearActiveLiveChat}
                        className="px-2 py-0.5 rounded bg-red-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Confirm Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAction(null)}
                        className="px-2 py-0.5 rounded bg-[#161c2c] text-[#93a0ba] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAction('clear_live_chat')}
                      className="text-[11px] font-semibold text-red-300 hover:text-red-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Clear Chat</span>
                    </button>
                  )
                )}
              </div>
              <div className="flex-1 overflow-y-auto space-y-2 py-2.5 pr-1">
                {displayedLiveMessages.map((msg) => {
                  const canDeleteMsg =
                    authMember &&
                    (isAdmin ||
                      activeLiveSession.hostId === selfUid ||
                      msg.senderId === selfUid ||
                      activeLiveSession.isStarter);
                  return (
                    <div
                      key={msg.id}
                      className="bg-[#161c2c] rounded-xl px-3 py-2 text-xs leading-relaxed"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span
                            className={`font-semibold ${
                              msg.senderRole === 'host'
                                ? 'text-[#f5c542]'
                                : msg.senderRole === 'participant'
                                  ? 'text-[#00d2ff]'
                                  : 'text-[#c7d0e2]'
                            }`}
                          >
                            {msg.senderName}
                          </span>{' '}
                          <span className="text-[#71809e]">
                            · {msg.senderRole === 'host' ? 'Host' : msg.senderRole === 'participant' ? 'Participant' : 'Spectator'}
                          </span>
                        </div>
                        {canDeleteMsg && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveSingleLiveChatMessage(msg)}
                            aria-label="Remove broadcast message"
                            className="text-[#71809e] hover:text-red-300 p-0.5 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <p className="text-[#e6ebf5] mt-0.5 break-words">{msg.text}</p>
                    </div>
                  );
                })}
              </div>

              {liveLeakWarning && (
                <div
                  role="alert"
                  className="mb-2 rounded-xl bg-amber-500/10 border border-amber-500/40 p-2.5 text-xs text-amber-200 flex items-center justify-between gap-2"
                >
                  <span>Leak blocked ({liveLeakWarning.categoriesLabel})</span>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveChatInput(liveLeakWarning.redactedText);
                      setLiveLeakWarning(null);
                    }}
                    className="px-2 py-1 rounded bg-amber-400 text-[#050811] font-semibold cursor-pointer"
                  >
                    Redact
                  </button>
                </div>
              )}

              <form onSubmit={handleSendLiveChat} className="flex gap-2 pt-2 border-t border-[#21293e]">
                <input
                  type="text"
                  value={liveChatInput}
                  onChange={(e) => {
                    setLiveChatInput(e.target.value);
                    if (liveLeakWarning) setLiveLeakWarning(null);
                  }}
                  maxLength={VIBE_LIMITS.LIVE_MSG_MAX}
                  placeholder="Comment on this live broadcast..."
                  className="flex-1 min-h-[40px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-xs sm:text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
                />
                <button
                  type="submit"
                  disabled={!liveChatInput.trim()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#00d2ff] text-[#050811] font-semibold text-xs inline-flex items-center gap-1 hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ACTIVE VIDEO CHAT ROOM OR 1-ON-1 DIRECT VIDEO CALL VIEW
  // =========================================================================
  if (activeVideoRoom) {
    if (isGuestTimerExpired) {
      return (
        <div className="bg-[#101420] border border-[#00d2ff]/45 rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#00d2ff]/15 border border-[#00d2ff]/40 text-[#00d2ff] flex items-center justify-center mx-auto">
            <Clock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display font-bold text-lg text-[#f4f6fb]">
              45-Minute Free Guest Connection Ended
            </h2>
            <p className="text-xs text-[#c7d0e2] max-w-md mx-auto leading-relaxed">
              Your 45-minute Today-Only guest pass in &ldquo;{activeVideoRoom.name}&rdquo; has ended.
              Log in or register free ($0) for unlimited training video rooms anytime!
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onRequireAuth('login')}
              className="min-h-[42px] px-5 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Log In for Unlimited Time</span>
            </button>
            <button
              type="button"
              onClick={() => onRequireAuth('register')}
              className="min-h-[42px] px-5 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-[#f4f6fb] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4 text-[#00d2ff]" />
              <span>Register Free ($0)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveRoomId(null);
                setSubTab('rooms');
              }}
              className="min-h-[42px] px-4 rounded-xl bg-transparent border border-[#21293e] text-[#93a0ba] hover:text-white text-xs font-semibold cursor-pointer"
            >
              Back
            </button>
          </div>
        </div>
      );
    }

    const isRoomHost = activeVideoRoom.hostId === selfUid;
    const isDirectCall = activeVideoRoom.roomType === 'direct_call';
    const isTodaySpecialRoom = Boolean(
      specialTodayActive && (activeVideoRoom.id === SPECIAL_TODAY_ROOM_ID || isOpenGuestInVideoRoom)
    );
    const connectedCount = Math.max(
      displayedRoomParticipants.length,
      remotePeers.length + 1,
      activeVideoRoom.participantCount
    );
    const origin = getPublicAppOrigin();
    const shortJoinUrl =
      activeVideoRoom.id === SPECIAL_TODAY_ROOM_ID
        ? getSpecialTodayUrl(origin)
        : origin
          ? `${origin}/j/${activeVideoRoom.id}`
          : `/j/${activeVideoRoom.id}`;
    const whatsappInviteUrl = `https://wa.me/?text=${encodeURIComponent(
      activeVideoRoom.id === SPECIAL_TODAY_ROOM_ID
        ? `Join Today's Open Vibelife Video Room (No sign-in needed · 45 mins free · mobile-signal low data): ${shortJoinUrl}`
        : `Join my Vibe ${isDirectCall ? 'private 1-on-1 video call' : 'Free Group Video Room'} "${activeVideoRoom.name}": ${shortJoinUrl}`
    )}`;

    const elapsedMs = Math.max(0, nowTickMs - activeVideoRoom.createdAtMs);

    // Determine active screen share / pinned spotlight tile
    const sharingRemotePeer = remotePeers.find((rp) => rp.isScreenSharing) || null;
    const spotlightTileKey =
      pinnedTileId ||
      (isScreenSharing
        ? 'self'
        : sharingRemotePeer
          ? sharingRemotePeer.peerId
          : null);

    const unifiedSyndicatedMessages =
      chatStreamView === 'all'
        ? [
            ...displayedRoomMessages.map((m) => ({
              id: `room_${m.id}`,
              senderId: m.senderId,
              senderName: m.senderName,
              text: m.text,
              createdAtMs: m.createdAtMs,
              sourceLabel: activeVideoRoom.name,
            })),
            ...messages.slice(-20).map((m) => ({
              id: `lounge_${m.id}`,
              senderId: m.senderId,
              senderName: m.senderName,
              text: m.text,
              createdAtMs: m.createdAtMs,
              sourceLabel: 'Social Lounge',
            })),
          ].sort((a, b) => a.createdAtMs - b.createdAtMs)
        : displayedRoomMessages.map((m) => ({
            id: m.id,
            senderId: m.senderId,
            senderName: m.senderName,
            text: m.text,
            createdAtMs: m.createdAtMs,
            sourceLabel: activeVideoRoom.name,
          }));

    const renderLocalTile = (isSpotlight: boolean) => (
      <div
        className={`relative rounded-xl overflow-hidden bg-[#101420] border ${
          isScreenSharing ? 'border-[#00d2ff]' : 'border-[#00d2ff]/50'
        } flex items-center justify-center ${
          isScreenSharing
            ? 'aspect-video w-full'
            : videoOrientation === 'portrait'
              ? isSpotlight
                ? 'aspect-[9/16] max-w-[360px] w-full mx-auto'
                : 'aspect-[9/16] max-w-[300px] sm:max-w-[320px] w-full mx-auto'
              : 'aspect-video w-full'
        }`}
      >
        {localStream && camOn ? (
          <VideoStreamElement
            stream={localStream}
            muted
            mirrored={!isScreenSharing}
            className={`w-full h-full ${isScreenSharing ? 'object-contain bg-black' : 'object-cover'}`}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 p-4">
            <div className="w-14 h-14 rounded-full bg-[#00d2ff]/15 border border-[#00d2ff]/40 flex items-center justify-center font-display font-bold text-lg text-[#00d2ff]">
              {getInitials(selfName)}
            </div>
            <span className="text-xs text-[#93a0ba]">
              {mediaError ? 'Camera access required' : 'Audio / Camera off'}
            </span>
          </div>
        )}
        <div className="absolute top-2 right-2 flex items-center gap-1.5">
          {isScreenSharing && (
            <span className="px-2 py-0.5 rounded-md bg-[#00d2ff] text-[#050811] text-[10px] font-bold">
              Presenting
            </span>
          )}
          <button
            type="button"
            onClick={() => setPinnedTileId(spotlightTileKey === 'self' ? null : 'self')}
            aria-label={spotlightTileKey === 'self' ? 'Unpin tile' : 'Spotlight tile'}
            className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${
              spotlightTileKey === 'self'
                ? 'bg-[#00d2ff] text-[#050811]'
                : 'bg-black/60 text-white hover:bg-black'
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-xs bg-black/65 px-2.5 py-1 rounded-lg">
          <span className="font-semibold text-white truncate">
            {selfName} (You)
          </span>
          <span className="text-[#00d2ff] shrink-0">
            {micOn ? 'Mic On' : 'Muted'}
          </span>
        </div>
      </div>
    );

    const renderRemoteTile = (rp: (typeof remotePeers)[number], isSpotlight: boolean) => (
      <div
        key={rp.peerId}
        className={`relative rounded-xl overflow-hidden bg-[#101420] border ${
          rp.isScreenSharing ? 'border-[#00d2ff]' : 'border-[#21293e]'
        } flex items-center justify-center ${
          rp.isScreenSharing
            ? 'aspect-video w-full'
            : videoOrientation === 'portrait'
              ? isSpotlight
                ? 'aspect-[9/16] max-w-[360px] w-full mx-auto'
                : 'aspect-[9/16] max-w-[300px] sm:max-w-[320px] w-full mx-auto'
              : 'aspect-video w-full'
        }`}
      >
        {rp.stream && (rp.camOn || rp.isScreenSharing) ? (
          <VideoStreamElement
            stream={rp.stream}
            muted
            className={`w-full h-full ${rp.isScreenSharing ? 'object-contain bg-black' : 'object-cover'}`}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 p-4">
            <div className="w-14 h-14 rounded-full bg-[#161c2c] border border-[#21293e] flex items-center justify-center font-display font-bold text-lg text-[#f5c542]">
              {getInitials(rp.displayName)}
            </div>
            <span className="text-xs text-[#93a0ba]">
              {rp.stream
                ? rp.micOn
                  ? 'Voice connected'
                  : 'Audio muted'
                : !rp.camOn && !rp.micOn
                  ? 'In room · Mic & cam off'
                  : rp.connectionState === 'failed' || rp.connectionState === 'disconnected'
                    ? 'Reconnecting audio/video...'
                    : 'Connecting audio/video...'}
            </span>
          </div>
        )}
        <div className="absolute top-2 right-2 flex items-center gap-1.5">
          {rp.isScreenSharing && (
            <span className="px-2 py-0.5 rounded-md bg-[#00d2ff] text-[#050811] text-[10px] font-bold">
              Presenting
            </span>
          )}
          <button
            type="button"
            onClick={() =>
              setPinnedTileId(spotlightTileKey === rp.peerId ? null : rp.peerId)
            }
            aria-label={spotlightTileKey === rp.peerId ? 'Unpin tile' : 'Spotlight tile'}
            className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${
              spotlightTileKey === rp.peerId
                ? 'bg-[#00d2ff] text-[#050811]'
                : 'bg-black/60 text-white hover:bg-black'
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-xs bg-black/65 px-2.5 py-1 rounded-lg">
          <span className="font-semibold text-white truncate">
            {rp.displayName}
          </span>
          <span className="text-[#c7d0e2] shrink-0">
            {rp.micOn ? 'Mic On' : 'Muted'}
          </span>
        </div>
      </div>
    );

    const gridColsClass =
      remotePeers.length === 0
        ? 'grid-cols-1'
        : remotePeers.length <= 3
          ? 'grid-cols-1 sm:grid-cols-2'
          : remotePeers.length <= 8
            ? 'grid-cols-2 sm:grid-cols-3'
            : remotePeers.length <= 15
              ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5'
              : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6';

    return (
      <div className="space-y-4">
        <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleLeaveVideoRoom}
              aria-label="Leave video room"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-[#f4f6fb] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-xs text-[#93a0ba] flex flex-wrap items-center gap-1.5">
                <span className="text-emerald-400 font-semibold">
                  {isDirectCall ? 'Private 1-on-1 Video Call' : 'Group Video Room'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Hosted by {activeVideoRoom.hostName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular text-[#00d2ff]">
                  {isDirectCall
                    ? `${connectedCount} connected`
                    : `${connectedCount} in room`}
                </span>
              </div>
              <h2 className="font-display font-bold text-lg text-[#f4f6fb] truncate">
                {activeVideoRoom.name}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isRecording && (
              <span className="min-h-[38px] px-3 rounded-xl bg-red-500/20 border border-red-500/50 text-red-300 text-xs font-semibold font-mono-tabular inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                <span>REC {formatRecordingDuration(recordingElapsedSec)}</span>
              </span>
            )}
            {!isDirectCall && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    if (navigator.clipboard) {
                      await navigator.clipboard.writeText(shortJoinUrl);
                      onNotify(`Special invite link copied: ${shortJoinUrl}`);
                    }
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>
                    {activeVideoRoom.id === SPECIAL_TODAY_ROOM_ID
                      ? 'Copy /today Link'
                      : 'Copy Short Link'}
                  </span>
                </button>
                <a
                  href={whatsappInviteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 hover:bg-emerald-500/25 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Invite on WhatsApp</span>
                </a>
              </>
            )}
          </div>
        </div>

        {/* Free Session & Mobile-Signal Ultra-Low-Data Bar */}
        {!isDirectCall && (
          <div className="rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs bg-emerald-500/10 border-emerald-500/40 text-emerald-200">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
              <div className="space-y-1">
                <div>
                  {isTodaySpecialRoom ? (
                    <span>
                      <strong className="text-emerald-300">
                        Today Open Video Room ($0 App Fee · No Sign-In Required)
                      </strong>{' '}
                      ·{' '}
                      {isOpenGuestInVideoRoom && guestRemainingMs !== null ? (
                        <>
                          <strong className="font-mono-tabular text-[#f5c542]">
                            {formatElapsedMs(guestRemainingMs)} remaining
                          </strong>{' '}
                          on 45-min free pass ·{' '}
                        </>
                      ) : (
                        <>
                          <strong className="font-mono-tabular">{formatElapsedMs(elapsedMs)}</strong>{' '}
                          elapsed ·{' '}
                        </>
                      )}
                      Mobile-Signal Ultra-Low-Data Audio (~20 kbps voice, optional 180p video) · Returns to registered-only after today
                    </span>
                  ) : (
                    <span>
                      <strong className="text-emerald-300">Free for Training ($0)</strong> ·{' '}
                      <strong className="font-mono-tabular">{formatElapsedMs(elapsedMs)}</strong> elapsed ·{' '}
                      Group video sessions · Registered members only
                    </span>
                  )}
                </div>
                {isTodaySpecialRoom && (
                  <p className="text-[11px] text-emerald-200/80">
                    Turn your phone&apos;s cellular data signal on (or Wi-Fi) — Vibelife charges $0 and compresses voice audio down to ~20 kbps; your mobile carrier&apos;s normal SIM data rules apply when off Wi-Fi.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!authMember && isOpenGuestInVideoRoom && (
                <input
                  type="text"
                  value={guestDisplayName}
                  onChange={(e) => setGuestDisplayName(e.target.value.slice(0, 32))}
                  aria-label="Your guest display name"
                  placeholder="Your name..."
                  className="min-h-[32px] w-36 bg-[#07090f]/80 border border-emerald-400/40 focus:border-[#00d2ff] rounded-xl px-2.5 text-xs text-[#f4f6fb] outline-none"
                />
              )}
              <button
                type="button"
                onClick={() => {
                  void retryConnections();
                  onNotify('Refreshing audio & video connection...');
                }}
                className="min-h-[32px] px-3 rounded-xl bg-emerald-500/20 border border-emerald-400/40 hover:bg-emerald-500/30 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh Signal</span>
              </button>
            </div>
          </div>
        )}

        {authError && (
          <div className="rounded-2xl bg-amber-500/15 border border-amber-500/45 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => onRequireAuth('login')}
              className="min-h-[34px] px-3.5 rounded-xl bg-[#00d2ff] text-[#050811] font-bold cursor-pointer"
            >
              Log In Again
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-8 space-y-4">
            {/* Dedicated Remote Audio Elements (ensures remote guest voices play even on audio-only or spotlight swaps) */}
            {remotePeers.map((rp) => (
              <RemoteAudioElement
                key={`audio_${rp.peerId}`}
                stream={rp.stream}
                muted={speakerMuted}
                unlockNonce={audioUnlockNonce}
                onAudioBlocked={() => setAudioPlaybackBlocked(true)}
              />
            ))}

            {remoteMusicPeer?.playingMusicTitle && (
              <div className="rounded-2xl bg-[#00d2ff]/10 border border-[#00d2ff]/40 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#e6ebf5]">
                <div className="flex items-center gap-2 min-w-0">
                  <Music className="w-4 h-4 text-[#00d2ff] shrink-0" />
                  <span className="truncate">
                    Host waiting music playing: <strong>{remoteMusicPeer.playingMusicTitle}</strong>
                  </span>
                </div>
                {audioPlaybackBlocked && (
                  <button
                    type="button"
                    onClick={unlockGuestAudio}
                    className="px-3 py-1 rounded-lg bg-[#00d2ff] text-[#050811] font-bold shrink-0 cursor-pointer"
                  >
                    Tap to Hear
                  </button>
                )}
              </div>
            )}

            {audioPlaybackBlocked && (
              <div className="rounded-2xl bg-emerald-500/15 border border-emerald-500/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-emerald-200">
                  <Volume2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Browser paused guest audio until you tap once. Tap to hear everyone in this room.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={unlockGuestAudio}
                  className="min-h-[38px] px-4 rounded-xl bg-emerald-400 text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Tap to Hear Guests</span>
                </button>
              </div>
            )}

            {!localStream && (
              <div className="rounded-2xl bg-[#00d2ff]/10 border border-[#00d2ff]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#e6ebf5]">
                  <Mic className="w-4 h-4 text-[#00d2ff] shrink-0" />
                  <span>
                    Tap once to activate your microphone &amp; camera so other guests can hear and see you.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void startLocalMedia(false, true)}
                    className="min-h-[36px] px-3.5 rounded-xl bg-emerald-400 text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Join Mic Only</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void startLocalMedia(true, true)}
                    className="min-h-[36px] px-3.5 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Join Video + Mic</span>
                  </button>
                </div>
              </div>
            )}

            <div className="bg-[#05070c] border border-[#21293e] rounded-2xl p-3 sm:p-4 space-y-3">
              {/* Spotlight Stage (Active Screen Share / PowerPoint / Pinned Participant) */}
              {spotlightTileKey && (
                <div className="space-y-2">
                  {spotlightTileKey === 'self'
                    ? renderLocalTile(true)
                    : (() => {
                        const target = remotePeers.find((r) => r.peerId === spotlightTileKey);
                        return target ? renderRemoteTile(target, true) : null;
                      })()}
                </div>
              )}

              {/* Responsive Portrait Group Participant Grid */}
              <div
                className={`grid gap-2.5 ${gridColsClass} ${
                  remotePeers.length > 8 ? 'max-h-[68vh] overflow-y-auto pr-1' : ''
                }`}
              >
                {spotlightTileKey !== 'self' && renderLocalTile(false)}
                {remotePeers
                  .filter((rp) => rp.peerId !== spotlightTileKey)
                  .map((rp) => renderRemoteTile(rp, false))}
              </div>

              {mediaError && (
                <p className="mt-3 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
                  {mediaError}
                </p>
              )}

              {wsReconnecting && (
                <p className="mt-3 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
                  Reconnecting live room signal on your network...
                </p>
              )}

              <div className="mt-4 pt-3 border-t border-[#21293e] flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={localStream ? toggleMic : () => startLocalMedia(false, true)}
                  className={`min-h-[44px] px-4 rounded-full border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                    micOn
                      ? 'bg-[#161c2c] border-[#21293e] text-[#f4f6fb]'
                      : 'bg-red-500/20 border-red-500/40 text-red-300'
                  }`}
                >
                  {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  <span>{localStream ? (micOn ? 'Mute' : 'Unmute') : 'Enable Mic'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (speakerMuted || audioPlaybackBlocked) {
                      unlockGuestAudio();
                    } else {
                      setSpeakerMuted(true);
                    }
                  }}
                  className={`min-h-[44px] px-4 rounded-full border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                    !speakerMuted && !audioPlaybackBlocked
                      ? 'bg-[#161c2c] border-[#21293e] text-emerald-300'
                      : 'bg-amber-500/20 border-amber-500/45 text-amber-200'
                  }`}
                >
                  {speakerMuted || audioPlaybackBlocked ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                  <span>
                    {audioPlaybackBlocked
                      ? 'Hear Guests'
                      : speakerMuted
                        ? 'Guests Muted'
                        : 'Speaker On'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={localStream ? toggleCam : () => startLocalMedia(true, true)}
                  className={`min-h-[44px] px-4 rounded-full border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                    camOn
                      ? 'bg-[#161c2c] border-[#21293e] text-[#f4f6fb]'
                      : 'bg-red-500/20 border-red-500/40 text-red-300'
                  }`}
                >
                  {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  <span>{camOn ? 'Stop Video' : 'Start Video'}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleScreenShare}
                  className={`min-h-[44px] px-4 rounded-full border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                    isScreenSharing
                      ? 'bg-[#00d2ff] text-[#050811] border-[#00d2ff]'
                      : 'bg-[#161c2c] border-[#21293e] text-[#c7d0e2]'
                  }`}
                >
                  <MonitorUp className="w-4 h-4" />
                  <span>{isScreenSharing ? 'Stop Share' : 'Share Screen'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsPresentationModalOpen(true)}
                  className="min-h-[44px] px-4 rounded-full border border-[#f5c542]/50 bg-[#161c2c] text-[#f5c542] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:border-[#f5c542]"
                >
                  <Presentation className="w-4 h-4" />
                  <span>PowerPoint / Outlook</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setVideoOrientation((o) =>
                      o === 'portrait' ? 'landscape' : 'portrait'
                    )
                  }
                  className="min-h-[44px] px-3.5 rounded-full border border-[#21293e] bg-[#161c2c] text-[#c7d0e2] hover:border-[#00d2ff] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {videoOrientation === 'portrait' ? (
                    <Smartphone className="w-3.5 h-3.5 text-[#00d2ff]" />
                  ) : (
                    <Monitor className="w-3.5 h-3.5 text-[#00d2ff]" />
                  )}
                  <span>{videoOrientation === 'portrait' ? 'Portrait 9:16' : 'Landscape 16:9'}</span>
                </button>

                {recordingSupported && (
                  <button
                    type="button"
                    disabled={isSavingRecording}
                    onClick={isRecording ? () => void stopAndSaveRecording() : () => void startRecording()}
                    className={`min-h-[44px] px-4 rounded-full border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                      isRecording
                        ? 'bg-red-500/20 border-red-500/60 text-red-200 hover:bg-red-500/30'
                        : 'bg-[#161c2c] border-[#21293e] text-[#f4f6fb] hover:border-red-400'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-red-400 text-red-400" />
                        <span>
                          {isSavingRecording
                            ? 'Saving...'
                            : `Stop & Save (${formatRecordingDuration(recordingElapsedSec)})`}
                        </span>
                      </>
                    ) : (
                      <>
                        <CircleDot className="w-4 h-4 text-red-400" />
                        <span>Record</span>
                      </>
                    )}
                  </button>
                )}

                {onChangeDataSaverMode && (
                  <button
                    type="button"
                    onClick={() => onChangeDataSaverMode(isDataSaverActive ? 'off' : 'on')}
                    className={`min-h-[44px] px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                      isDataSaverActive
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-[#161c2c] border-[#21293e] text-[#93a0ba]'
                    }`}
                  >
                    <Signal className="w-3.5 h-3.5" />
                    <span>{isDataSaverActive ? 'Low Data' : 'HD'}</span>
                  </button>
                )}

                {isRoomHost || (isDirectCall && user?.uid === activeVideoRoom.calleeId) ? (
                  <>
                    <button
                      type="button"
                      onClick={handleEndVideoRoom}
                      className="min-h-[44px] px-5 rounded-full bg-red-500 hover:bg-red-600 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <PhoneOff className="w-4 h-4" />
                      <span>{isDirectCall ? 'End Call' : 'End Conference'}</span>
                    </button>
                    {(isRoomHost || isAdmin) && (
                      <button
                        type="button"
                        disabled={isDeletingAction}
                        onClick={() => void handleRemoveVideoRoomOrHistory(activeVideoRoom)}
                        className="min-h-[44px] px-4 rounded-full bg-[#161c2c] border border-red-500/45 hover:bg-red-500/20 text-red-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Room</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleLeaveVideoRoom}
                    className="min-h-[44px] px-5 rounded-full bg-red-500 hover:bg-red-600 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <PhoneOff className="w-4 h-4" />
                    <span>Leave</span>
                  </button>
                )}
              </div>
            </div>

            {(isRoomHost ||
              isAdmin ||
              activeVideoRoom.isStarter ||
              activeVideoRoom.id === SPECIAL_TODAY_ROOM_ID ||
              isDirectCall) && (
              <HostMusicControlBar
                isPlayingMusic={isPlayingMusic}
                musicTrackTitle={musicTrackTitle}
                musicPresetId={musicPresetId}
                musicVolume={musicVolume}
                autoPauseMusicOnJoin={autoPauseMusicOnJoin}
                onSelectPresetAndPlay={(id) => void startBuiltInMusic(id)}
                onStartCustomFile={(f) => void startCustomMusicFile(f)}
                onStopMusic={() => void stopWaitingMusic()}
                onChangeVolume={setMusicVolume}
                onToggleAutoPause={setAutoPauseMusicOnJoin}
              />
            )}

            {inlineSlideControllerBar}

            {presentationModalElement}
          </div>

          {/* Right: WhatsApp-Style Syndicated Room Chat */}
          <div className="xl:col-span-4 bg-[#101420] border border-[#21293e] rounded-2xl p-4 flex flex-col h-[500px]">
            <div className="pb-2.5 border-b border-[#21293e] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#f4f6fb]">
                  <MessageCircle className="w-4 h-4 text-emerald-400" />
                  <span>Syndicated Chat ({unifiedSyndicatedMessages.length})</span>
                </div>
                <div className="inline-flex bg-[#161c2c] border border-[#21293e] rounded-lg p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setChatStreamView('room')}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                      chatStreamView === 'room'
                        ? 'bg-[#00d2ff] text-[#050811]'
                        : 'text-[#93a0ba]'
                    }`}
                  >
                    This Room
                  </button>
                  <button
                    type="button"
                    onClick={() => setChatStreamView('all')}
                    className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                      chatStreamView === 'all'
                        ? 'bg-emerald-400 text-[#050811]'
                        : 'text-[#93a0ba]'
                    }`}
                  >
                    All Chatrooms
                  </button>
                </div>
              </div>

              {authMember && chatStreamView === 'room' && displayedRoomMessages.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  {confirmClearAction === 'clear_room_chat' ? (
                    <div className="flex items-center justify-between w-full bg-red-500/10 border border-red-500/35 rounded-xl px-2.5 py-1.5 text-red-200">
                      <span>Clear room chat history?</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isDeletingAction}
                          onClick={handleClearActiveRoomChat}
                          className="px-2 py-0.5 rounded bg-red-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Yes, Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAction(null)}
                          className="px-2 py-0.5 rounded bg-[#161c2c] text-[#c7d0e2] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAction('clear_room_chat')}
                      className="text-red-300 hover:text-red-200 font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>
                        {isRoomHost || isAdmin || activeVideoRoom.isStarter
                          ? 'Clear Room Chat'
                          : 'Remove My Messages'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {!isDirectCall && authMember && (
                <label className="flex items-center justify-between gap-2 text-[11px] text-[#c7d0e2] bg-[#161c2c] border border-[#21293e] rounded-xl px-2.5 py-1.5 cursor-pointer">
                  <span>Syndicate messages to all Vibe chatrooms</span>
                  <input
                    type="checkbox"
                    checked={syndicateAllChats}
                    onChange={(e) => setSyndicateAllChats(e.target.checked)}
                    className="accent-emerald-400 w-3.5 h-3.5 cursor-pointer"
                  />
                </label>
              )}
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 py-3 pr-1">
              {unifiedSyndicatedMessages.length === 0 ? (
                <p className="text-xs text-[#93a0ba] text-center py-6">
                  Send a WhatsApp-style message — it syncs live and can syndicate across all Vibe chatrooms.
                </p>
              ) : (
                unifiedSyndicatedMessages.map((msg) => {
                  const isMine = msg.senderId === selfUid;
                  const canDeleteRoomMsg =
                    chatStreamView === 'room' &&
                    authMember &&
                    (isMine || isRoomHost || isAdmin || activeVideoRoom.isStarter);
                  const waForwardUrl = `https://wa.me/?text=${encodeURIComponent(
                    `${msg.senderName} (${msg.sourceLabel}): ${msg.text} — Join: ${shortJoinUrl}`
                  )}`;
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                          isMine
                            ? 'bg-emerald-500/20 border border-emerald-500/35 text-[#f4f6fb] rounded-br-sm'
                            : 'bg-[#161c2c] border border-[#21293e] text-[#e6ebf5] rounded-bl-sm'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span className="font-semibold text-[#00d2ff] text-[11px]">
                            {isMine ? 'You' : msg.senderName}
                          </span>
                          {chatStreamView === 'all' ? (
                            <span className="text-[10px] text-[#f5c542] truncate max-w-[110px]">
                              {msg.sourceLabel}
                            </span>
                          ) : canDeleteRoomMsg ? (
                            <button
                              type="button"
                              onClick={() => void handleRemoveSingleRoomChatMessage(msg)}
                              aria-label="Remove room message"
                              className="text-[#71809e] hover:text-red-300 p-0.5 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          ) : null}
                        </div>
                        <p className="break-words">{msg.text}</p>
                        <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-[#93a0ba]">
                          <a
                            href={waForwardUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Forward to WhatsApp"
                            className="hover:text-emerald-300 inline-flex items-center gap-0.5"
                          >
                            <Share2 className="w-2.5 h-2.5" />
                            <span>WhatsApp</span>
                          </a>
                          <span>·</span>
                          <span>{formatRelativeTime(msg.createdAtMs)}</span>
                          {isMine && <CheckCheck className="w-3 h-3 text-emerald-400" />}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {roomLeakWarning && (
              <div
                role="alert"
                className="mb-2 rounded-xl bg-amber-500/10 border border-amber-500/40 p-2 text-xs text-amber-200 flex items-center justify-between gap-2"
              >
                <span>Leak blocked ({roomLeakWarning.categoriesLabel})</span>
                <button
                  type="button"
                  onClick={() => {
                    setRoomChatInput(roomLeakWarning.redactedText);
                    setRoomLeakWarning(null);
                  }}
                  className="px-2 py-1 rounded bg-amber-400 text-[#050811] font-semibold cursor-pointer"
                >
                  Redact
                </button>
              </div>
            )}

            <form onSubmit={handleSendRoomChat} className="flex gap-2 pt-2 border-t border-[#21293e]">
              <input
                type="text"
                value={roomChatInput}
                onChange={(e) => {
                  setRoomChatInput(e.target.value);
                  if (roomLeakWarning) setRoomLeakWarning(null);
                }}
                maxLength={VIBE_LIMITS.ROOM_MSG_MAX}
                placeholder={
                  syndicateAllChats && !isDirectCall
                    ? 'Message & syndicate to all chatrooms...'
                    : 'Type a chat message in this video room...'
                }
                className="flex-1 min-h-[40px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-xs sm:text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
              />
              <button
                type="submit"
                disabled={!roomChatInput.trim()}
                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-400 text-[#050811] font-semibold text-xs inline-flex items-center gap-1 hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // Pending deep-link room/stream gate (Registered Members Only — except active Today-Only open Video Rooms)
  if ((activeRoomId && !activeVideoRoom) || (activeLiveId && !activeLiveSession)) {
    const canBypassGateAsTodayGuest = Boolean(specialTodayActive && activeRoomId && !activeLiveId);
    if (!authMember && !canBypassGateAsTodayGuest) {
      return (
        <div className="bg-[#101420] border border-[#00d2ff]/40 rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#00d2ff]/15 border border-[#00d2ff]/40 text-[#00d2ff] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display font-bold text-lg text-[#f4f6fb]">
              Registered Members Only · Free for Training
            </h2>
            <p className="text-xs text-[#c7d0e2] max-w-md mx-auto leading-relaxed">
              Log in with your registered VibeLife account or register free in seconds to enter this{' '}
              {activeLiveId ? 'live broadcast' : 'video training room'}.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onRequireAuth('login')}
              className="min-h-[42px] px-5 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Log In to Join Room</span>
            </button>
            <button
              type="button"
              onClick={() => onRequireAuth('register')}
              className="min-h-[42px] px-5 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-[#f4f6fb] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4 text-[#00d2ff]" />
              <span>Register Free ($0)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveRoomId(null);
                setActiveLiveId(null);
                setSubTab('rooms');
              }}
              className="min-h-[42px] px-4 rounded-xl bg-transparent border border-[#21293e] text-[#93a0ba] hover:text-white text-xs font-semibold cursor-pointer"
            >
              Back
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-6 sm:p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#00d2ff]/15 border border-[#00d2ff]/40 text-[#00d2ff] flex items-center justify-center mx-auto">
          <Video className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="font-display font-bold text-lg text-[#f4f6fb]">
            {pendingRoomChecked ? 'Training room unavailable or ended' : 'Opening video room...'}
          </h2>
          <p className="text-xs text-[#93a0ba] max-w-md mx-auto">
            {pendingRoomChecked
              ? 'This session may have ended or moved. Tap Retry Join or browse open video rooms below.'
              : `Connecting ${selfName} into the video room...`}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => setRoomRetryNonce((n) => n + 1)}
            className="min-h-[42px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry Join</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveRoomId(null);
              setActiveLiveId(null);
              setSubTab('rooms');
            }}
            className="min-h-[42px] px-5 rounded-xl bg-[#f5c542] text-[#050811] text-xs font-bold cursor-pointer"
          >
            Browse or Start Group Video Room
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // DIRECTORY HUB: GO LIVE STREAMS / VIDEO CHAT ROOMS / VIDEO CALLS & LOUNGE
  // =========================================================================
  return (
    <div className="space-y-5">
      {/* Header + 3-way Sub-tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl text-[#f4f6fb]">
            Live Broadcasts, Group Video Rooms &amp; Private Calls
          </h2>
          <p className="text-xs text-[#93a0ba]">
            Go live with spectators and stage guests, host group video rooms, or place private 1-on-1 video calls
          </p>
        </div>

        <div className="inline-flex flex-wrap bg-[#101420] border border-[#21293e] rounded-xl p-1 gap-1">
          <button
            type="button"
            onClick={() => setSubTab('streams')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'streams'
                ? 'bg-[#00d2ff] text-[#050811]'
                : 'text-[#93a0ba] hover:text-[#f4f6fb]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Live ({allLiveSessions.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rooms')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'rooms'
                ? 'bg-[#f5c542] text-[#050811]'
                : 'text-[#93a0ba] hover:text-[#f4f6fb]'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>Video Rooms ({allVideoRooms.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('calls')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'calls'
                ? 'bg-emerald-400 text-[#050811]'
                : 'text-[#93a0ba] hover:text-[#f4f6fb]'
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>
              Private Video Calls
              {directCalls.length > 0 ? ` (${directCalls.length})` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('recordings')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'recordings'
                ? 'bg-red-400 text-[#050811]'
                : 'text-[#93a0ba] hover:text-[#f4f6fb]'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>Recordings ({savedRecordings.length})</span>
          </button>
        </div>
      </div>

      {/* Cellular Data Optimization Strip */}
      <div className="bg-[#101420] border border-[#21293e] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs text-[#c7d0e2] min-w-0">
          <Signal
            className={`w-4 h-4 shrink-0 ${
              isDataSaverActive ? 'text-emerald-400' : 'text-[#00d2ff]'
            }`}
          />
          <span className="truncate">
            Network: <strong className="text-[#f4f6fb]">{networkLabel}</strong> ·{' '}
            {isDataSaverActive
              ? 'Cellular Data Saver active (360p video & audio-first)'
              : 'Standard HD video active'}
            {!hasTurnServer ? ' · Set TURN_URLS for strict carrier NAT relays' : ''}
          </span>
        </div>

        {onChangeDataSaverMode && (
          <div className="inline-flex items-center gap-1 bg-[#161c2c] border border-[#21293e] rounded-xl p-1 shrink-0">
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 'on', label: 'Low Data' },
                { id: 'off', label: 'HD' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeDataSaverMode(opt.id)}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                  dataSaverMode === opt.id
                    ? 'bg-[#00d2ff] text-[#050811]'
                    : 'text-[#93a0ba] hover:text-[#f4f6fb]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ================= TAB 1: GO LIVE & BROADCASTS ================= */}
      {subTab === 'streams' && (
        <div className="space-y-5">
          {/* Come Out Live Form */}
          <form
            onSubmit={handleStartBroadcast}
            className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-display font-bold text-[#f4f6fb]">
                <Radio className="w-4 h-4 text-red-400" />
                <span>Come Out Live</span>
              </div>
              <span className="text-xs text-[#93a0ba]">
                Viewers join as spectators · Approve guests onto stage anytime
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                value={liveTitle}
                onChange={(e) => setLiveTitle(e.target.value)}
                maxLength={VIBE_LIMITS.LIVE_TITLE_MAX}
                placeholder="Live broadcast title (e.g. Sunset Q&A & Community Check-in)..."
                className="sm:col-span-6 min-h-[44px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
              />
              <input
                type="text"
                value={liveTopic}
                onChange={(e) => setLiveTopic(e.target.value)}
                maxLength={VIBE_LIMITS.LIVE_TOPIC_MAX}
                placeholder="Topic (Optional)"
                className="sm:col-span-3 min-h-[44px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
              />
              <button
                type="submit"
                disabled={isCreatingLive || !liveTitle.trim()}
                className="sm:col-span-3 min-h-[44px] px-4 rounded-xl bg-red-500 hover:bg-red-600 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <Radio className="w-4 h-4" />
                <span>{isCreatingLive ? 'Starting...' : 'Go Live Now'}</span>
              </button>
            </div>
          </form>

          {/* Active Live Streams List */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {allLiveSessions.map((session) => (
              <div
                key={session.id}
                className="bg-[#101420] border border-[#21293e] hover:border-[#00d2ff]/60 transition-colors rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-red-400">
                      <span>LIVE NOW</span>
                      {session.topic && (
                        <>
                          <span aria-hidden="true" className="text-[#71809e]">·</span>
                          <span className="text-[#f5c542] font-medium">{session.topic}</span>
                        </>
                      )}
                    </div>
                    <span className="text-[#93a0ba]">
                      {formatRelativeTime(session.createdAtMs)}
                    </span>
                  </div>

                  <h3 className="font-display font-bold text-base text-[#f4f6fb]">
                    {session.title}
                  </h3>

                  <div className="flex items-center gap-2.5 text-xs text-[#c7d0e2]">
                    <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-[#00d2ff] to-[#f5c542] text-[#050811] font-bold text-[11px] flex items-center justify-center shrink-0">
                      {session.hostInitials}
                    </div>
                    <span>Hosted by {session.hostName}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#21293e]">
                  <div className="flex items-center gap-3 text-xs text-[#93a0ba] font-mono-tabular">
                    <span>{session.participantCount} on stage</span>
                    <span aria-hidden="true">·</span>
                    <span>{session.spectatorCount} spectators</span>
                  </div>

                  <div className="flex items-center gap-2">
                    {authMember && (isAdmin || session.hostId === selfUid || session.isStarter) && (
                      <button
                        type="button"
                        disabled={isDeletingAction}
                        onClick={() => void handleRemoveLiveSession(session)}
                        aria-label={`Remove ${session.title}`}
                        className="min-h-[40px] px-3 rounded-xl bg-[#161c2c] border border-red-500/35 hover:border-red-400 text-red-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenLiveStream(session)}
                      className="min-h-[40px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>
                        {selfUid === session.hostId ? 'Open Stage' : 'Join & Participate'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= TAB 2: VIDEO CHAT ROOMS & HISTORY ================= */}
      {subTab === 'rooms' && (
        <div className="space-y-5">
          {specialTodayActive ? (
            <div className="bg-emerald-500/10 border border-emerald-400/50 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-display font-bold text-emerald-300">
                  <Signal className="w-4 h-4 text-emerald-400" />
                  <span>Today Only (Dec 3) · Special Open Video Room (/today)</span>
                </div>
                <span className="text-xs font-mono-tabular font-semibold text-emerald-200">
                  No Sign-In · 45 Mins Free · Mobile-Signal Low Data
                </span>
              </div>
              <p className="text-xs text-[#e6ebf5] leading-relaxed">
                Open to everyone today with <strong>no sign-in or log-in</strong> for{' '}
                <strong>45 minutes free</strong> (Audio-First ~20 kbps voice &amp; optional 180p video so
                mobile phone signal stretches far with $0 Vibelife fees). Automatically switches back to
                Registered Members Only after today.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                {!authMember && (
                  <input
                    type="text"
                    value={guestDisplayName}
                    onChange={(e) => setGuestDisplayName(e.target.value.slice(0, 32))}
                    placeholder="Enter your name (e.g. Sipho)"
                    className="min-h-[40px] w-full sm:w-52 bg-[#101420] border border-emerald-400/45 focus:border-[#00d2ff] rounded-xl px-3 text-xs text-[#f4f6fb] outline-none"
                  />
                )}
                <button
                  type="button"
                  onClick={() => {
                    const existingToday = allVideoRooms.find(
                      (r) => r.id === SPECIAL_TODAY_ROOM_ID
                    );
                    void handleJoinVideoRoom(
                      existingToday || {
                        id: SPECIAL_TODAY_ROOM_ID,
                        name: 'Today Special Open Video Room · Free 45-Min Guest Pass',
                        roomType: 'group',
                        visibility: 'public',
                        hostId: 'vibelife_host',
                        hostName: 'Vibelife Host',
                        status: 'active',
                        participantCount: 1,
                        createdAtMs: Date.now(),
                      }
                    );
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-400 text-[#050811] text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer whitespace-nowrap"
                >
                  <Video className="w-4 h-4" />
                  <span>Join Today&apos;s Open Room Free</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const todayUrl = getSpecialTodayUrl(getPublicAppOrigin());
                    if (navigator.clipboard) {
                      await navigator.clipboard.writeText(todayUrl);
                      onNotify(`Special today link copied: ${todayUrl}`);
                    }
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#101420] border border-emerald-400/45 hover:border-[#00d2ff] text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Special Link (/today)</span>
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Join Today's Open Vibelife Video Room (No sign-in needed · 45 mins free · mobile-signal low data): ${getSpecialTodayUrl(
                      getPublicAppOrigin()
                    )}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#161c2c] border border-emerald-500/40 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share /today on WhatsApp</span>
                </a>
                {isAdmin && onToggleSpecialToday && (
                  <button
                    type="button"
                    onClick={() => void onToggleSpecialToday(false)}
                    className="min-h-[40px] px-3.5 rounded-xl bg-red-500/15 border border-red-500/40 hover:bg-red-500/25 text-xs font-semibold text-red-200 cursor-pointer whitespace-nowrap"
                  >
                    End Today Pass Early (Back to Normal)
                  </button>
                )}
              </div>
            </div>
          ) : (
            isAdmin &&
            onToggleSpecialToday && (
              <div className="bg-[#101420] border border-[#21293e] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#c7d0e2]">
                  Video Rooms are in standard <strong>Registered Members Only</strong> mode.
                </span>
                <button
                  type="button"
                  onClick={() => void onToggleSpecialToday(true)}
                  className="min-h-[34px] px-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-semibold cursor-pointer"
                >
                  Re-open Today&apos;s Guest Pass
                </button>
              </div>
            )
          )}

          <form
            onSubmit={handleCreateVideoRoom}
            className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-display font-bold text-[#f4f6fb]">
                <Plus className="w-4 h-4 text-[#f5c542]" />
                <span>Start Group Video Room</span>
              </div>
              <span className="text-xs text-emerald-400 font-medium">
                {specialTodayActive
                  ? 'Free for Training ($0) · Open Guest Join Active Today'
                  : 'Free ($0) · Group video · Screen share · Registered members only'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={roomNameInput}
                onChange={(e) => setRoomNameInput(e.target.value)}
                maxLength={VIBE_LIMITS.ROOM_NAME_MAX}
                placeholder="Group video room or training session name..."
                className="flex-1 min-h-[44px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
              />
              <button
                type="submit"
                disabled={isCreatingRoom || !roomNameInput.trim()}
                className="min-h-[44px] px-5 rounded-xl bg-[#f5c542] text-[#050811] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Video className="w-4 h-4" />
                <span>{isCreatingRoom ? 'Opening...' : 'Start Group Room'}</span>
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {allVideoRooms.map((room) => {
              const canRemoveRoom = Boolean(
                authMember && (isAdmin || room.hostId === selfUid || room.isStarter)
              );
              const roomCopyUrl =
                room.id === SPECIAL_TODAY_ROOM_ID
                  ? getSpecialTodayUrl(getPublicAppOrigin())
                  : `${getPublicAppOrigin()}/j/${room.id}`;
              return (
                <div
                  key={room.id}
                  className={`bg-[#101420] border ${
                    room.id === SPECIAL_TODAY_ROOM_ID
                      ? 'border-emerald-400/50'
                      : 'border-[#21293e]'
                  } hover:border-[#f5c542]/60 transition-colors rounded-2xl p-5 flex flex-col justify-between gap-4`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#93a0ba]">
                      <span className="text-emerald-400 font-semibold">
                        {room.id === SPECIAL_TODAY_ROOM_ID && specialTodayActive
                          ? 'Today Open Pass · 45 Mins Free · No Sign-In'
                          : 'Group Video Room · Free ($0)'}
                      </span>
                      <span>{formatRelativeTime(room.createdAtMs)}</span>
                    </div>
                    <h3 className="font-display font-bold text-base text-[#f4f6fb]">
                      {room.name}
                    </h3>
                    <p className="text-xs text-[#c7d0e2]">
                      Hosted by {room.hostName} · {room.participantCount} in room
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#21293e]">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          if (navigator.clipboard) {
                            await navigator.clipboard.writeText(roomCopyUrl);
                            onNotify(`Invite link copied: ${roomCopyUrl}`);
                          }
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#00d2ff] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>
                          {room.id === SPECIAL_TODAY_ROOM_ID ? '/today Link' : 'Short Link'}
                        </span>
                      </button>
                      {canRemoveRoom && (
                        <button
                          type="button"
                          disabled={isDeletingAction}
                          onClick={() => void handleRemoveVideoRoomOrHistory(room)}
                          aria-label={`Remove ${room.name}`}
                          className="min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-red-500/35 hover:border-red-400 text-xs font-semibold text-red-300 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleJoinVideoRoom(room)}
                      className={`min-h-[40px] px-4 rounded-xl text-[#050811] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer ${
                        !authMember && specialTodayActive ? 'bg-emerald-400' : 'bg-[#f5c542]'
                      }`}
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>
                        {!authMember && specialTodayActive
                          ? 'Join Free (No Sign-In)'
                          : 'Join Conference'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Video Room History Panel */}
          <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-[#21293e]">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#f5c542]" />
                <div>
                  <h3 className="font-display font-bold text-sm text-[#f4f6fb]">
                    Video Room History ({allEndedVideoRooms.length})
                  </h3>
                  <p className="text-[11px] text-[#93a0ba]">
                    Past video conferences &amp; calls · Delete individual rooms or clear history
                  </p>
                </div>
              </div>

              {authMember && allEndedVideoRooms.length > 0 && (
                confirmClearAction === 'clear_room_history' ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-red-200">Clear history?</span>
                    <button
                      type="button"
                      disabled={isDeletingAction}
                      onClick={handleClearVideoRoomHistory}
                      className="min-h-[34px] px-3 rounded-xl bg-red-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Confirm Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAction(null)}
                      className="min-h-[34px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] text-[#c7d0e2] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAction('clear_room_history')}
                    className="min-h-[36px] px-3.5 rounded-xl bg-red-500/15 border border-red-500/35 hover:bg-red-500/25 text-xs font-semibold text-red-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Room History</span>
                  </button>
                )
              )}
            </div>

            {allEndedVideoRooms.length === 0 ? (
              <p className="text-xs text-[#93a0ba] py-3 text-center">
                No past video rooms in your history. Closed video rooms and calls appear here so you can review or remove them anytime.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {allEndedVideoRooms.map((pastRoom) => {
                  const canRemoveEntry = Boolean(
                    authMember && (isAdmin || pastRoom.hostId === selfUid)
                  );
                  return (
                    <div
                      key={`hist_${pastRoom.id}`}
                      className="bg-[#161c2c] border border-[#21293e] rounded-xl p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#f4f6fb] truncate">
                          {pastRoom.name}
                        </div>
                        <div className="text-[11px] text-[#93a0ba] truncate">
                          {pastRoom.roomType === 'direct_call' ? '1-on-1 Call' : 'Conference'} · Host: {pastRoom.hostName} · {formatRelativeTime(pastRoom.createdAtMs)}
                        </div>
                      </div>
                      {canRemoveEntry && (
                        <button
                          type="button"
                          disabled={isDeletingAction}
                          onClick={() => void handleRemoveVideoRoomOrHistory(pastRoom)}
                          className="min-h-[34px] px-3 rounded-lg bg-red-500/15 border border-red-500/35 hover:bg-red-500/25 text-red-300 text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 3: 1-ON-1 VIDEO CALLS & SOCIAL LOUNGE ================= */}
      {subTab === 'calls' && (
        <div className="space-y-5">
          {/* Active Direct Calls / Incoming Calls */}
          {directCalls.length > 0 && (
            <div className="bg-[#101420] border border-emerald-500/50 rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-display font-bold text-emerald-400">
                <PhoneIncoming className="w-4 h-4" />
                <span>Active Private Video Calls ({directCalls.length})</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {directCalls.map((call) => {
                  const isCallee = user?.uid === call.calleeId;
                  const canDeleteCall = Boolean(
                    authMember && (isAdmin || call.hostId === selfUid)
                  );
                  return (
                    <div
                      key={call.id}
                      className="p-3.5 rounded-xl bg-[#161c2c] border border-[#21293e] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#f4f6fb] truncate">
                          {isCallee
                            ? `Incoming private call from ${call.hostName}`
                            : `Private video call with ${call.calleeName || 'Friend'}`}
                        </div>
                        <div className="text-xs text-[#93a0ba]">
                          Private 1-on-1 · {formatRelativeTime(call.createdAtMs)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleJoinVideoRoom(call)}
                          className="min-h-[36px] px-3 rounded-lg bg-emerald-400 text-[#050811] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>{isCallee ? 'Answer' : 'Rejoin'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => endVideoRoom(call.id)}
                          aria-label="Decline or end call"
                          className="min-h-[36px] px-2.5 rounded-lg bg-red-500/20 text-red-300 text-xs font-semibold cursor-pointer"
                        >
                          End
                        </button>
                        {canDeleteCall && (
                          <button
                            type="button"
                            disabled={isDeletingAction}
                            onClick={() => void handleRemoveVideoRoomOrHistory(call)}
                            aria-label="Delete call record"
                            className="min-h-[36px] px-2 rounded-lg bg-[#101420] border border-red-500/35 text-red-300 hover:bg-red-500/20 text-xs inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Private 1-on-1 Video Call Contacts Dialer */}
          <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-bold text-sm text-[#f4f6fb]">
                  Start a Private 1-on-1 Video Call
                </h3>
                <p className="text-xs text-[#93a0ba]">
                  Private room visible only to you and the person you ring
                </p>
              </div>
              <input
                type="text"
                value={callSearch}
                onChange={(e) => setCallSearch(e.target.value)}
                placeholder="Filter contacts..."
                className="min-h-[38px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3 text-xs text-[#f4f6fb] placeholder-[#71809e] outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-64 overflow-y-auto pr-1">
              {callableContacts.slice(0, 12).map((person) => (
                <div
                  key={person.uid}
                  className="p-3 rounded-xl bg-[#161c2c] border border-[#21293e] flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-[#101420] border border-[#21293e] text-[#00d2ff] font-display font-bold text-xs flex items-center justify-center shrink-0">
                      {person.initials}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#f4f6fb] truncate">
                        {person.displayName}
                      </div>
                      <div className="text-[11px] text-[#93a0ba] truncate">
                        @{person.handle}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleStartDirectVideoCall(person)}
                    className="min-h-[34px] px-3 rounded-lg bg-emerald-400 text-[#050811] text-xs font-semibold inline-flex items-center gap-1 hover:bg-emerald-300 cursor-pointer shrink-0"
                  >
                    <Phone className="w-3 h-3" />
                    <span>Call</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Public Social Lounge Text Chat */}
          <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 flex flex-col h-[380px]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2 border-b border-[#21293e]">
              <div className="flex items-center gap-2 text-sm font-display font-bold text-[#f4f6fb]">
                <MessageCircle className="w-4 h-4 text-[#00d2ff]" />
                <span>VibeLife Social Lounge</span>
              </div>
              <div className="flex items-center gap-2.5">
                {authMember && displayedLoungeMessages.length > 0 && (
                  confirmClearAction === 'clear_lounge' ? (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        disabled={isDeletingAction}
                        onClick={handleClearLoungeHistory}
                        className="px-2.5 py-1 rounded-lg bg-red-500 text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Confirm Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAction(null)}
                        className="px-2 py-1 rounded-lg bg-[#161c2c] text-[#93a0ba] hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAction('clear_lounge')}
                      className="text-xs font-semibold text-red-300 hover:text-red-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear Chat History</span>
                    </button>
                  )
                )}
                <span className="text-xs text-[#93a0ba]">
                  {authMember ? 'Registered member chat active (Free)' : 'Log in to chat'}
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {displayedLoungeMessages.length === 0 ? (
                <p className="text-xs text-[#93a0ba] text-center py-8">
                  No messages in Social Lounge yet.
                </p>
              ) : (
                displayedLoungeMessages.map((msg) => {
                  const isSelf = msg.senderId === selfUid;
                  const canDeleteLoungeMsg =
                    authMember &&
                    (isSelf || isAdmin || msg.id.startsWith('starter_'));
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                          isSelf
                            ? 'bg-[#00d2ff] text-[#050811] font-medium rounded-br-sm'
                            : 'bg-[#161c2c] text-[#f4f6fb] rounded-bl-sm border border-[#21293e]'
                        }`}
                      >
                        {!isSelf && (
                          <div className="text-xs font-semibold text-[#f5c542] mb-0.5">
                            {msg.senderName}
                          </div>
                        )}
                        <p className="break-words">{msg.text}</p>
                      </div>
                      <div className="flex items-center gap-2 mt-1 px-1">
                        <span className="text-[11px] text-[#71809e]">
                          {formatRelativeTime(msg.createdAtMs)}
                        </span>
                        {canDeleteLoungeMsg && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteSingleLoungeMessage(msg)}
                            aria-label="Remove lounge message"
                            className="text-[11px] text-[#71809e] hover:text-red-300 inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                      <div className="mt-1">
                        <ReactionBar
                          user={user}
                          targetCollection="chat_messages"
                          targetId={msg.id}
                          recipientId={msg.senderId}
                          targetLabel={msg.text}
                          compact
                          align={isSelf ? 'right' : 'left'}
                          onRequireAuth={onRequireAuth}
                        />
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={loungeEndRef} />
            </div>

            {chatLeakWarning && (
              <div
                role="alert"
                className="mt-2 rounded-xl bg-amber-500/10 border border-amber-500/40 p-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Potential leak blocked ({chatLeakWarning.categoriesLabel})</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setChatText(chatLeakWarning.redactedText);
                      await onReportLeak(
                        'chat',
                        chatLeakWarning.categoriesLabel,
                        'redacted',
                        `Redacted ${chatLeakWarning.categoriesLabel} from live chat draft.`
                      );
                      setChatLeakWarning(null);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg bg-amber-400 text-[#050811] font-semibold cursor-pointer"
                  >
                    Redact &amp; Protect
                  </button>
                  <button
                    type="button"
                    onClick={() => setChatLeakWarning(null)}
                    className="min-h-[32px] px-2.5 rounded-lg border border-amber-500/40 text-amber-200 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            <form
              onSubmit={handleSendLoungeChat}
              className="flex gap-2 pt-3 mt-2 border-t border-[#21293e]"
            >
              <input
                type="text"
                value={chatText}
                onChange={(e) => {
                  setChatText(e.target.value);
                  if (chatLeakWarning) setChatLeakWarning(null);
                }}
                maxLength={VIBE_LIMITS.CHAT_TEXT_MAX}
                placeholder="Type a social lounge message..."
                className="flex-1 min-h-[44px] bg-[#161c2c] border border-[#21293e] focus:border-[#00d2ff] rounded-xl px-3.5 text-sm text-[#f4f6fb] placeholder-[#71809e] outline-none"
              />
              <button
                type="submit"
                disabled={isSendingLounge || !chatText.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-[#00d2ff] text-[#050811] font-semibold text-sm inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================= TAB 4: SAVED SESSION RECORDINGS VAULT ================= */}
      {subTab === 'recordings' && (
        <div className="space-y-4">
          <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-display font-bold text-[#f4f6fb]">
                <Film className="w-4 h-4 text-red-400" />
                <span>Saved Recordings Vault</span>
              </div>
              <p className="text-xs text-[#93a0ba] mt-0.5">
                Recordings are saved directly inside Vibelife (no upload data burned). Play back or export straight to WhatsApp and other social apps.
              </p>
            </div>
            <span className="text-xs font-mono-tabular text-[#c7d0e2] bg-[#161c2c] border border-[#21293e] px-3 py-1.5 rounded-xl">
              {savedRecordings.length} saved
            </span>
          </div>

          {/* Inline Video Preview Player */}
          {previewRecordingId && previewUrl && (() => {
            const activePreview = savedRecordings.find((r) => r.id === previewRecordingId);
            if (!activePreview) return null;
            return (
              <div className="bg-[#05070c] border border-[#00d2ff]/50 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display font-bold text-sm sm:text-base text-[#f4f6fb] truncate">
                      {activePreview.title}
                    </h3>
                    <p className="text-xs text-[#93a0ba]">
                      {formatRecordingDuration(activePreview.durationSec)} ·{' '}
                      {formatRecordingBytes(activePreview.sizeBytes)} ·{' '}
                      {getRecordingExtension(activePreview.mimeType).toUpperCase()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewRecordingId(null)}
                    aria-label="Close video preview"
                    className="min-w-[36px] min-h-[36px] rounded-xl bg-[#161c2c] border border-[#21293e] text-[#f4f6fb] flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <video
                  src={previewUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full max-h-[420px] rounded-xl bg-black"
                />
              </div>
            );
          })()}

          {isLoadingRecordings ? (
            <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-6 text-center text-xs text-[#93a0ba]">
              Loading saved recordings...
            </div>
          ) : savedRecordings.length === 0 ? (
            <div className="bg-[#101420] border border-[#21293e] rounded-2xl p-8 text-center space-y-2">
              <Film className="w-8 h-8 text-[#71809e] mx-auto" />
              <h3 className="font-display font-bold text-base text-[#f4f6fb]">
                No saved recordings yet
              </h3>
              <p className="text-xs text-[#93a0ba] max-w-md mx-auto">
                Join or host any Live Broadcast or Video Conference and click <strong>Record</strong> to save the video &amp; audio inside the app for WhatsApp or social export.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {savedRecordings.map((rec) => {
                const fileName = buildRecordingFileName(
                  rec.title,
                  rec.mimeType,
                  rec.createdAtMs
                );
                const extLabel = getRecordingExtension(rec.mimeType).toUpperCase();
                const typeLabel =
                  rec.sessionType === 'conference'
                    ? 'Video Conference'
                    : rec.sessionType === 'call'
                      ? 'Video Call'
                      : 'Live Broadcast';

                const triggerFileDownload = () => {
                  const url = URL.createObjectURL(rec.blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = fileName;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
                };

                const exportToPlatform = async (platform: 'whatsapp' | 'social') => {
                  setExportingId(rec.id);
                  try {
                    const file = new File([rec.blob], fileName, {
                      type: rec.mimeType || 'video/webm',
                    });
                    const canShareFiles =
                      typeof navigator !== 'undefined' &&
                      typeof navigator.share === 'function' &&
                      (!navigator.canShare || navigator.canShare({ files: [file] }));

                    if (canShareFiles) {
                      await navigator.share({
                        files: [file],
                        title: rec.title,
                        text: `Recorded on Vibelife (${formatRecordingDuration(rec.durationSec)})`,
                      });
                      onNotify('Opened share sheet with your video recording.');
                      return;
                    }

                    // Desktop / non-file-share fallback: download video file + launch WhatsApp Web if chosen
                    triggerFileDownload();
                    if (platform === 'whatsapp') {
                      const waUrl = `https://wa.me/?text=${encodeURIComponent(
                        `Check out "${rec.title}" recorded on Vibelife! (Attaching ${fileName})`
                      )}`;
                      const waLink = document.createElement('a');
                      waLink.href = waUrl;
                      waLink.target = '_blank';
                      waLink.rel = 'noopener noreferrer';
                      document.body.appendChild(waLink);
                      waLink.click();
                      document.body.removeChild(waLink);
                      onNotify(
                        `Video saved as ${fileName}. Attach the downloaded video inside the WhatsApp chat!`
                      );
                    } else {
                      onNotify(
                        `Video downloaded as ${fileName}. Upload it directly to WhatsApp, Instagram, TikTok, or Facebook.`
                      );
                    }
                  } catch (err) {
                    if (err instanceof Error && err.name === 'AbortError') {
                      return;
                    }
                    triggerFileDownload();
                    onNotify(
                      `Saved ${fileName} to your device so you can share it on WhatsApp or social apps.`
                    );
                  } finally {
                    setExportingId(null);
                  }
                };

                return (
                  <div
                    key={rec.id}
                    className="bg-[#101420] border border-[#21293e] rounded-2xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[#00d2ff] font-semibold">{typeLabel}</span>
                        <span className="text-[#93a0ba] font-mono-tabular">
                          {extLabel} · {formatRecordingDuration(rec.durationSec)} ·{' '}
                          {formatRecordingBytes(rec.sizeBytes)}
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-base text-[#f4f6fb] truncate">
                        {rec.title}
                      </h3>
                      <p className="text-xs text-[#93a0ba]">
                        {rec.participantsCount} participant
                        {rec.participantsCount === 1 ? '' : 's'} · Saved{' '}
                        {formatRelativeTime(rec.createdAtMs)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#21293e]">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewRecordingId(
                            previewRecordingId === rec.id ? null : rec.id
                          )
                        }
                        className="min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-xs font-semibold text-[#f4f6fb] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 text-[#00d2ff]" />
                        <span>{previewRecordingId === rec.id ? 'Hide' : 'Play'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={exportingId === rec.id}
                        onClick={() => void exportToPlatform('whatsapp')}
                        className="min-h-[38px] px-3 rounded-xl bg-emerald-500/15 border border-emerald-500/45 hover:bg-emerald-500/25 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Send via WhatsApp</span>
                      </button>

                      <button
                        type="button"
                        disabled={exportingId === rec.id}
                        onClick={() => void exportToPlatform('social')}
                        className="min-h-[38px] px-3 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#f5c542] text-xs font-semibold text-[#f5c542] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share / Social</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          triggerFileDownload();
                          onNotify(`Downloading ${fileName}`);
                        }}
                        aria-label={`Download ${rec.title}`}
                        className="min-h-[38px] px-2.5 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-[#00d2ff] text-[#c7d0e2] inline-flex items-center justify-center cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          await deleteRecordingFromVault(rec.id);
                          setSavedRecordings((prev) => prev.filter((r) => r.id !== rec.id));
                          if (previewRecordingId === rec.id) setPreviewRecordingId(null);
                          onNotify('Recording deleted.');
                        }}
                        aria-label={`Delete ${rec.title}`}
                        className="min-h-[38px] px-2.5 rounded-xl bg-[#161c2c] border border-[#21293e] hover:border-red-400 text-red-300 inline-flex items-center justify-center cursor-pointer ml-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
