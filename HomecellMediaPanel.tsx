import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BookOpen,
  Check,
  Hand,
  Headphones,
  MessageCircle,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneOff,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  StopCircle,
  Trash2,
  UserMinus,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useLiveMediaRoom, type RemoteMediaPeer } from '../hooks/useLiveMediaRoom';
import { isVerifiedFirebaseUser } from '../lib/firebase';
import { scanForPersonalInfoLeaks } from '../lib/privacyGuard';
import {
  approveLiveParticipant,
  clearLiveSessionMessages,
  clearVideoRoomMessages,
  deleteLiveSessionMessage,
  deleteVideoRoomMessage,
  endHomecellGroupCall,
  endHomecellLiveStream,
  joinLiveSessionAsSpectator,
  joinVideoRoom,
  leaveLiveSession,
  leaveVideoRoom,
  moveLiveParticipantToSpectators,
  requestToParticipateLive,
  sendLiveSessionMessage,
  sendVideoRoomMessage,
  startHomecellGroupCall,
  startHomecellLiveStream,
  subscribeHomecellLiveSessions,
  subscribeHomecellVideoRooms,
  subscribeLiveSessionMessages,
  subscribeLiveSessionParticipants,
  subscribeVideoRoomMessages,
  subscribeVideoRoomParticipants,
  updateLiveParticipantMedia,
  updateVideoRoomParticipantMedia,
} from '../lib/vibeStore';
import {
  formatRelativeTime,
  getInitials,
  type HomecellMember,
  type HomecellRole,
  type HomecellRoom,
  type LiveParticipantRole,
  type VibeLiveMessage,
  type VibeLiveParticipant,
  type VibeLiveSession,
  type VibeVideoRoom,
  type VibeVideoRoomMessage,
  type VibeVideoRoomParticipant,
} from '../types/vibe';

interface MediaStreamTileProps {
  label: string;
  subLabel?: string;
  stream: MediaStream | null;
  camOn: boolean;
  micOn: boolean;
  isLocal?: boolean;
  audioOnlyMode?: boolean;
  speakerMuted?: boolean;
  roleBadge?: string;
  canModerate?: boolean;
  onMutePeer?: () => void;
  onStepDownPeer?: () => void;
  onKickPeer?: () => void;
}

const MediaStreamTile: React.FC<MediaStreamTileProps> = ({
  label,
  subLabel,
  stream,
  camOn,
  micOn,
  isLocal = false,
  audioOnlyMode = false,
  speakerMuted = false,
  roleBadge,
  canModerate = false,
  onMutePeer,
  onStepDownPeer,
  onKickPeer,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      if (stream) {
        videoRef.current.play().catch(() => {});
      }
    }
    if (audioRef.current) {
      audioRef.current.srcObject = stream;
      if (stream && !isLocal) {
        audioRef.current.play().catch(() => {});
      }
    }
  }, [stream, isLocal, camOn, audioOnlyMode]);

  const showVideo = Boolean(stream && camOn && !audioOnlyMode && stream.getVideoTracks().length > 0);

  return (
    <div className="relative rounded-2xl overflow-hidden bg-[#0D1829] border border-[#1E3252] aspect-video flex flex-col justify-between">
      {!isLocal && <audio ref={audioRef} autoPlay playsInline muted={speakerMuted} className="hidden" />}
      {showVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isLocal || speakerMuted}
          className={`w-full h-full object-cover ${isLocal ? 'scale-x-[-1]' : ''}`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#0F1B2E] to-[#08101D] p-4">
          <div className="w-14 h-14 rounded-full bg-[#2563EB]/25 border border-[#3B82F6]/50 text-[#F4F6FB] font-display font-bold text-lg flex items-center justify-center">
            {getInitials(label)}
          </div>
          <div className="text-xs font-semibold text-[#C7D4EA] truncate max-w-full">
            {audioOnlyMode ? 'Audio Fellowship' : camOn ? 'Connecting video...' : 'Camera off'}
          </div>
        </div>
      )}

      {/* Top Badges */}
      <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-sm border border-white/10 text-[11px] font-semibold text-white">
          <span className="truncate max-w-[140px]">{label}</span>
          {roleBadge && (
            <span className="px-1.5 py-0.5 rounded bg-[#F5C542]/20 text-[#F5C542] text-[10px] font-bold">
              {roleBadge}
            </span>
          )}
        </div>
        <div
          className={`w-7 h-7 rounded-lg flex items-center justify-center backdrop-blur-sm border ${
            micOn
              ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
              : 'bg-red-500/25 border-red-400/40 text-red-300'
          }`}
          title={micOn ? 'Microphone active' : 'Muted'}
        >
          {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
        </div>
      </div>

      {/* Bottom Meta & Staff Controls */}
      {(subLabel || canModerate) && (
        <div className="absolute bottom-2.5 left-2.5 right-2.5 flex flex-wrap items-center justify-between gap-1.5">
          {subLabel ? (
            <span className="px-2 py-0.5 rounded-md bg-black/65 text-[10px] text-[#C7D4EA]">
              {subLabel}
            </span>
          ) : (
            <span />
          )}
          {canModerate && !isLocal && (
            <div className="flex items-center gap-1">
              {onMutePeer && micOn && (
                <button
                  type="button"
                  onClick={onMutePeer}
                  title="Mute participant"
                  className="min-h-[30px] px-2 rounded-lg bg-black/75 hover:bg-amber-600/90 border border-white/15 text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <MicOff className="w-3 h-3" />
                  <span>Mute</span>
                </button>
              )}
              {onStepDownPeer && (
                <button
                  type="button"
                  onClick={onStepDownPeer}
                  title="Move back to viewer"
                  className="min-h-[30px] px-2 rounded-lg bg-black/75 hover:bg-[#2563EB] border border-white/15 text-[11px] font-semibold text-white cursor-pointer"
                >
                  Listener
                </button>
              )}
              {onKickPeer && (
                <button
                  type="button"
                  onClick={onKickPeer}
                  title="Remove from session"
                  className="min-h-[30px] px-2 rounded-lg bg-red-600/85 hover:bg-red-500 border border-red-400/40 text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <UserMinus className="w-3 h-3" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface HomecellMediaPanelProps {
  mode: 'live' | 'call';
  homecell: HomecellRoom;
  members: HomecellMember[];
  myRole: HomecellRole | null;
  isAdmin: boolean;
  user: User | null;
  leakProtectionEnabled: boolean;
  isDataSaverActive: boolean;
  getAuthToken?: () => Promise<string | null>;
  onRequireAuth: () => void;
  onNotify: (msg: string) => void;
  onReportLeak?: (
    surface: 'post' | 'status' | 'comment' | 'chat' | 'page' | 'live' | 'audit',
    categories: string,
    actionTaken: 'blocked' | 'redacted' | 'flagged',
    summary: string
  ) => void;
}

const LIVE_REACTIONS = ['🙏', '❤️', '🔥', '👏', '✨', '📖'];

export const HomecellMediaPanel: React.FC<HomecellMediaPanelProps> = ({
  mode,
  homecell,
  members,
  myRole,
  isAdmin,
  user,
  leakProtectionEnabled,
  isDataSaverActive,
  getAuthToken,
  onRequireAuth,
  onNotify,
  onReportLeak,
}) => {
  const isStaff =
    isAdmin || myRole === 'owner' || myRole === 'leader' || myRole === 'moderator';
  const isMember = Boolean(myRole) || isAdmin;
  const memberIds = useMemo(() => members.map((m) => m.userId), [members]);

  // Firestore session/room discovery scoped strictly to this Homecell
  const [liveSessions, setLiveSessions] = useState<VibeLiveSession[]>([]);
  const [videoRooms, setVideoRooms] = useState<VibeVideoRoom[]>([]);
  const [joinedLiveId, setJoinedLiveId] = useState<string | null>(null);
  const [joinedCallId, setJoinedCallId] = useState<string | null>(null);

  // Start Broadcast / Call composer state
  const [liveTitle, setLiveTitle] = useState(`${homecell.name} Bible Teaching`);
  const [liveTopic, setLiveTopic] = useState(homecell.studyTopic);
  const [sermonNotes, setSermonNotes] = useState('');
  const [isStartingLive, setIsStartingLive] = useState(false);

  const [callName, setCallName] = useState(`${homecell.name} Fellowship Call`);
  const [callAudioOnly, setCallAudioOnly] = useState(false);
  const [isStartingCall, setIsStartingCall] = useState(false);

  // Participants & Chat state
  const [liveParticipants, setLiveParticipants] = useState<VibeLiveParticipant[]>([]);
  const [liveMessages, setLiveMessages] = useState<VibeLiveMessage[]>([]);
  const [callParticipants, setCallParticipants] = useState<VibeVideoRoomParticipant[]>([]);
  const [callMessages, setCallMessages] = useState<VibeVideoRoomMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [speakerMuted, setSpeakerMuted] = useState(false);

  useEffect(() => {
    setLiveTitle(`${homecell.name} Bible Teaching`);
    setLiveTopic(homecell.studyTopic);
    setCallName(`${homecell.name} Fellowship Call`);
    setJoinedLiveId(null);
    setJoinedCallId(null);
  }, [homecell.id, homecell.name, homecell.studyTopic]);

  useEffect(() => {
    if (!user) return;
    if (homecell.visibility === 'private' && !isMember) {
      setLiveSessions([]);
      setVideoRooms([]);
      return;
    }
    const unsubLive = subscribeHomecellLiveSessions(homecell.id, setLiveSessions);
    const unsubVideo = subscribeHomecellVideoRooms(homecell.id, setVideoRooms);
    return () => {
      unsubLive();
      unsubVideo();
    };
  }, [homecell.id, homecell.visibility, isMember, user]);

  const activeLiveSession = useMemo(
    () => liveSessions.find((s) => s.status === 'live') || null,
    [liveSessions]
  );
  const activeCallRoom = useMemo(
    () => videoRooms.find((r) => r.status === 'active') || null,
    [videoRooms]
  );

  const effectiveLive =
    joinedLiveId && activeLiveSession?.id === joinedLiveId ? activeLiveSession : null;
  const effectiveCall =
    joinedCallId && activeCallRoom?.id === joinedCallId ? activeCallRoom : null;

  // Subscribe participants & messages when joined into a live session or group call
  useEffect(() => {
    if (!effectiveLive || !user) {
      setLiveParticipants([]);
      setLiveMessages([]);
      return;
    }
    const unsubP = subscribeLiveSessionParticipants(effectiveLive.id, setLiveParticipants);
    const unsubM = subscribeLiveSessionMessages(effectiveLive.id, setLiveMessages);
    return () => {
      unsubP();
      unsubM();
    };
  }, [effectiveLive, user]);

  useEffect(() => {
    if (!effectiveCall || !user) {
      setCallParticipants([]);
      setCallMessages([]);
      return;
    }
    const unsubP = subscribeVideoRoomParticipants(effectiveCall.id, setCallParticipants);
    const unsubM = subscribeVideoRoomMessages(effectiveCall.id, setCallMessages);
    return () => {
      unsubP();
      unsubM();
    };
  }, [effectiveCall, user]);

  const myLiveParticipant = useMemo(
    () => (user ? liveParticipants.find((p) => p.userId === user.uid) || null : null),
    [liveParticipants, user]
  );
  const isLiveHost = Boolean(
    effectiveLive && user && (effectiveLive.hostId === user.uid || isStaff)
  );
  const liveRole: LiveParticipantRole = isLiveHost
    ? 'host'
    : myLiveParticipant?.role || 'spectator';

  const activeTargetId =
    mode === 'live' ? effectiveLive?.id || null : effectiveCall?.id || null;
  const roomKey =
    mode === 'live'
      ? activeTargetId
        ? `live:${activeTargetId}`
        : null
      : activeTargetId
        ? `video:${activeTargetId}`
        : null;

  const canPublishMedia =
    mode === 'call'
      ? Boolean(effectiveCall && user)
      : Boolean(effectiveLive && user && (liveRole === 'host' || liveRole === 'participant'));

  const media = useLiveMediaRoom({
    roomKey,
    userId: user?.uid || 'guest',
    displayName: user?.displayName || user?.email?.split('@')[0] || 'Member',
    role: mode === 'live' ? liveRole : 'participant',
    canPublishMedia,
    lowDataMode: isDataSaverActive || (mode === 'call' && Boolean(effectiveCall?.audioOnly)),
    ultraLowDataMode: mode === 'call' && Boolean(effectiveCall?.audioOnly),
    videoOrientation: 'landscape',
    getAuthToken,
    onAuthRequired: onRequireAuth,
  });

  // Auto-upgrade live role if approved by WS stage control
  const effectiveLiveRole: LiveParticipantRole =
    mode === 'live' && media.wsMyStageStatus === 'approved' && liveRole !== 'host'
      ? 'participant'
      : liveRole;

  useEffect(() => {
    if (mode !== 'live' || !effectiveLive || !user) return;
    if (effectiveLiveRole === 'host' || effectiveLiveRole === 'participant') {
      void updateLiveParticipantMedia(effectiveLive.id, user.uid, media.camOn, media.micOn);
    }
  }, [mode, effectiveLive, effectiveLiveRole, media.camOn, media.micOn, user]);

  useEffect(() => {
    if (mode !== 'call' || !effectiveCall || !user) return;
    void updateVideoRoomParticipantMedia(effectiveCall.id, user.uid, media.camOn, media.micOn);
  }, [mode, effectiveCall, media.camOn, media.micOn, user]);

  // Surface host moderation alerts (muted / kicked)
  useEffect(() => {
    if (!media.hostModerationNotice) return;
    onNotify(media.hostModerationNotice);
    if (media.authError && (joinedLiveId || joinedCallId)) {
      setJoinedLiveId(null);
      setJoinedCallId(null);
    }
    media.clearHostModerationNotice();
  }, [media, joinedLiveId, joinedCallId, onNotify]);

  // ==================== ACTIONS ====================

  const handleStartLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    if (!isStaff) {
      onNotify('Only Homecell leaders or moderators can start a Live Bible Teaching.');
      return;
    }
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(`${liveTitle} ${sermonNotes}`);
      if (scan.hasLeak) {
        onReportLeak?.('live', scan.categoriesLabel, 'blocked', 'Blocked personal info in live session.');
        onNotify(`Privacy Shield blocked sensitive info (${scan.categoriesLabel}).`);
        return;
      }
    }
    setIsStartingLive(true);
    try {
      const sessionId = await startHomecellLiveStream(homecell, user, memberIds, {
        title: liveTitle,
        topic: liveTopic,
        sermonNotes,
      });
      if (sessionId) {
        setJoinedLiveId(sessionId);
        await media.startLocalMedia(true, true);
        onNotify('Live Bible Teaching started! Homecell members have been notified.');
      }
    } catch {
      onNotify('Could not start Live Bible Teaching right now.');
    } finally {
      setIsStartingLive(false);
    }
  };

  const handleJoinLive = async (session: VibeLiveSession) => {
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    await joinLiveSessionAsSpectator(session.id, user);
    setJoinedLiveId(session.id);
    if (session.hostId === user.uid) {
      await media.startLocalMedia(true, true);
    }
  };

  const handleLeaveLive = async () => {
    if (effectiveLive && user) {
      media.stopLocalMedia();
      await leaveLiveSession(effectiveLive.id, user.uid, liveRole);
    }
    setJoinedLiveId(null);
  };

  const handleEndLive = async () => {
    if (!effectiveLive) return;
    media.stopLocalMedia();
    await endHomecellLiveStream(homecell.id, effectiveLive.id);
    setJoinedLiveId(null);
    onNotify('Live Bible Teaching ended.');
  };

  const handleStartCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    if (!isMember) {
      onNotify('Join this Homecell first to start a fellowship call.');
      return;
    }
    setIsStartingCall(true);
    try {
      const roomId = await startHomecellGroupCall(homecell, user, memberIds, {
        name: callName,
        audioOnly: callAudioOnly,
      });
      if (roomId) {
        setJoinedCallId(roomId);
        await media.startLocalMedia(!callAudioOnly, true);
        onNotify(
          callAudioOnly
            ? 'Group audio fellowship call started!'
            : 'Group video meeting started!'
        );
      }
    } catch {
      onNotify('Could not start Homecell group call.');
    } finally {
      setIsStartingCall(false);
    }
  };

  const handleJoinCall = async (room: VibeVideoRoom, forceAudioOnly = false) => {
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    await joinVideoRoom(room.id, user);
    setJoinedCallId(room.id);
    const useAudioOnly = forceAudioOnly || Boolean(room.audioOnly);
    await media.startLocalMedia(!useAudioOnly, true);
  };

  const handleLeaveCall = async () => {
    if (effectiveCall && user) {
      media.stopLocalMedia();
      await leaveVideoRoom(effectiveCall.id, user.uid);
    }
    setJoinedCallId(null);
  };

  const handleEndCall = async () => {
    if (!effectiveCall) return;
    media.stopLocalMedia();
    await endHomecellGroupCall(homecell.id, effectiveCall.id);
    setJoinedCallId(null);
    onNotify('Homecell meeting ended for all members.');
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isVerifiedFirebaseUser(user)) {
      onRequireAuth();
      return;
    }
    const clean = chatDraft.trim();
    if (!clean) return;
    if (leakProtectionEnabled) {
      const scan = scanForPersonalInfoLeaks(clean);
      if (scan.hasLeak) {
        onReportLeak?.('live', scan.categoriesLabel, 'blocked', 'Blocked personal info in Homecell meeting chat.');
        onNotify(`Privacy Shield blocked sensitive details (${scan.categoriesLabel}).`);
        return;
      }
    }

    setChatDraft('');
    if (mode === 'live' && effectiveLive) {
      const senderRole: 'host' | 'participant' | 'spectator' =
        effectiveLiveRole === 'host'
          ? 'host'
          : effectiveLiveRole === 'participant'
            ? 'participant'
            : 'spectator';
      media.sendWsRoomChat(clean, undefined, senderRole);
      await sendLiveSessionMessage(effectiveLive.id, user, effectiveLiveRole, clean);
    } else if (mode === 'call' && effectiveCall) {
      media.sendWsRoomChat(clean, undefined, 'participant');
      await sendVideoRoomMessage(effectiveCall.id, user, clean);
    }
  };

  const handleMutePeer = (peer: RemoteMediaPeer) => {
    media.muteRemotePeer(peer.userId);
    onNotify(`Muted ${peer.displayName}.`);
  };

  const handleKickPeer = async (peer: RemoteMediaPeer) => {
    media.kickRemotePeer(peer.userId);
    if (mode === 'live' && effectiveLive) {
      const pRole =
        (liveParticipants.find((p) => p.userId === peer.userId)?.role as LiveParticipantRole) ||
        'participant';
      await leaveLiveSession(effectiveLive.id, peer.userId, pRole).catch(() => {});
    } else if (mode === 'call' && effectiveCall) {
      await leaveVideoRoom(effectiveCall.id, peer.userId).catch(() => {});
    }
    onNotify(`Removed ${peer.displayName} from the session.`);
  };

  // Merge Firestore messages + low-latency WS chat messages
  const mergedChat = useMemo(() => {
    const dbList =
      mode === 'live'
        ? liveMessages.map((m) => ({
            id: m.id,
            senderId: m.senderId,
            senderName: m.senderName,
            senderRole: m.senderRole,
            text: m.text,
            createdAtMs: m.createdAtMs,
          }))
        : callMessages.map((m) => ({
            id: m.id,
            senderId: m.senderId,
            senderName: m.senderName,
            senderRole: undefined as string | undefined,
            text: m.text,
            createdAtMs: m.createdAtMs,
          }));
    const seen = new Set(dbList.map((m) => `${m.senderId}:${m.text}`));
    const extraWs = media.wsRoomMessages
      .filter((w) => !seen.has(`${w.senderId}:${w.text}`))
      .map((w) => ({
        id: w.id,
        senderId: w.senderId,
        senderName: w.senderName,
        senderRole: w.senderRole,
        text: w.text,
        createdAtMs: w.createdAtMs,
      }));
    return [...dbList, ...extraWs].sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [mode, liveMessages, callMessages, media.wsRoomMessages]);

  const activeSession = mode === 'live' ? effectiveLive : effectiveCall;

  // ==================== LOBBY (NOT YET JOINED) ====================
  if (!activeSession) {
    if (mode === 'live') {
      return (
        <div className="space-y-4">
          {activeLiveSession ? (
            <div className="bg-gradient-to-br from-rose-950/50 via-[#0D1829] to-[#0B1220] border border-rose-500/40 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/20 border border-red-400/40 text-red-300 text-xs font-bold">
                  <Radio className="w-3.5 h-3.5 animate-pulse" />
                  <span>LIVE BIBLE TEACHING</span>
                </span>
                <span className="text-xs text-[#93A6C4]">
                  Host: <strong className="text-[#F4F6FB]">{activeLiveSession.hostName}</strong>
                </span>
              </div>
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-[#F4F6FB]">
                  {activeLiveSession.title}
                </h3>
                {activeLiveSession.topic && (
                  <p className="text-xs text-[#F5C542] mt-0.5">
                    Topic: {activeLiveSession.topic}
                  </p>
                )}
                {activeLiveSession.sermonNotes && (
                  <div className="mt-2 p-3 rounded-xl bg-[#0B1220]/80 border border-[#1E3252] text-xs text-[#C7D4EA] whitespace-pre-wrap">
                    {activeLiveSession.sermonNotes}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleJoinLive(activeLiveSession)}
                  className="min-h-[44px] px-5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Radio className="w-4 h-4" />
                  <span>
                    {user && activeLiveSession.hostId === user.uid
                      ? 'Resume Teaching Broadcast'
                      : 'Watch & Listen Live'}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 text-center space-y-2">
              <Radio className="w-8 h-8 text-[#64789C] mx-auto" />
              <div className="font-display font-bold text-sm text-[#F4F6FB]">
                No Live Bible Teaching right now
              </div>
              <p className="text-xs text-[#93A6C4] max-w-md mx-auto">
                {isStaff
                  ? 'Start a live teaching broadcast below to preach, share Scripture notes, and invite members on stage.'
                  : 'When a Homecell leader starts a live Bible teaching, you will receive a notification and can watch or join here.'}
              </p>
            </div>
          )}

          {isStaff && !activeLiveSession && (
            <form
              onSubmit={handleStartLive}
              className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#F5C542]" />
                <h4 className="font-display font-bold text-sm text-[#F4F6FB]">
                  Start Live Bible Teaching Session
                </h4>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={liveTitle}
                  onChange={(e) => setLiveTitle(e.target.value)}
                  maxLength={120}
                  required
                  placeholder="Session title (e.g. Walking in Peace)"
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] outline-none"
                />
                <input
                  type="text"
                  value={liveTopic}
                  onChange={(e) => setLiveTopic(e.target.value)}
                  maxLength={80}
                  placeholder="Bible reference or topic (e.g. John 14:27)"
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] outline-none"
                />
              </div>
              <textarea
                value={sermonNotes}
                onChange={(e) => setSermonNotes(e.target.value)}
                maxLength={1500}
                rows={3}
                placeholder="Share sermon outline, key Scriptures, or teaching points (optional)..."
                className="w-full p-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] outline-none resize-y"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isStartingLive || !liveTitle.trim()}
                  className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Radio className="w-4 h-4" />
                  <span>{isStartingLive ? 'Starting Live...' : 'Go Live Now'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      );
    }

    // mode === 'call' lobby
    return (
      <div className="space-y-4">
        {activeCallRoom ? (
          <div className="bg-gradient-to-br from-emerald-950/40 via-[#0D1829] to-[#0B1220] border border-emerald-500/40 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-bold">
                {activeCallRoom.audioOnly ? (
                  <Headphones className="w-3.5 h-3.5" />
                ) : (
                  <Video className="w-3.5 h-3.5" />
                )}
                <span>
                  {activeCallRoom.audioOnly ? 'AUDIO FELLOWSHIP ACTIVE' : 'GROUP VIDEO MEETING ACTIVE'}
                </span>
              </span>
              <span className="text-xs text-[#93A6C4]">
                Host: <strong className="text-[#F4F6FB]">{activeCallRoom.hostName}</strong> ·{' '}
                {activeCallRoom.participantCount} joined
              </span>
            </div>
            <h3 className="font-display font-bold text-base sm:text-lg text-[#F4F6FB]">
              {activeCallRoom.name}
            </h3>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {!activeCallRoom.audioOnly && (
                <button
                  type="button"
                  onClick={() => handleJoinCall(activeCallRoom, false)}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Video className="w-4 h-4" />
                  <span>Join Video Meeting</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleJoinCall(activeCallRoom, true)}
                className="min-h-[44px] px-5 rounded-xl bg-[#13223A] border border-emerald-500/40 hover:border-emerald-400 text-emerald-200 text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Headphones className="w-4 h-4" />
                <span>Join Audio Only</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-5 text-center space-y-2">
            <Phone className="w-8 h-8 text-[#64789C] mx-auto" />
            <div className="font-display font-bold text-sm text-[#F4F6FB]">
              No active Homecell call right now
            </div>
            <p className="text-xs text-[#93A6C4] max-w-md mx-auto">
              Start an interactive group video meeting or low-data audio fellowship call with your Homecell members.
            </p>
          </div>
        )}

        {isMember && !activeCallRoom && (
          <form
            onSubmit={handleStartCall}
            className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Video className="w-4 h-4 text-[#00D2FF]" />
              <h4 className="font-display font-bold text-sm text-[#F4F6FB]">
                Start Group Video or Audio Call
              </h4>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={callName}
                onChange={(e) => setCallName(e.target.value)}
                maxLength={100}
                required
                placeholder="Meeting name (e.g. Wednesday Prayer & Study)"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] outline-none"
              />
              <div className="grid grid-cols-2 gap-2 bg-[#131C30] p-1 rounded-xl border border-[#1C2942]">
                <button
                  type="button"
                  onClick={() => setCallAudioOnly(false)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    !callAudioOnly
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#8EA3C7] hover:text-white'
                  }`}
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>Video Call</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCallAudioOnly(true)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    callAudioOnly
                      ? 'bg-[#2563EB] text-white'
                      : 'text-[#8EA3C7] hover:text-white'
                  }`}
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>Audio Only</span>
                </button>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isStartingCall || !callName.trim()}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {callAudioOnly ? <Headphones className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                <span>
                  {isStartingCall
                    ? 'Connecting...'
                    : callAudioOnly
                      ? 'Start Audio Meeting'
                      : 'Start Video Meeting'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  // ==================== ACTIVE ROOM (LIVE STREAM OR GROUP CALL) ====================
  const isAudioMeeting = mode === 'call' && Boolean(effectiveCall?.audioOnly);
  const canEndSession =
    isStaff ||
    (user &&
      ((mode === 'live' && effectiveLive?.hostId === user.uid) ||
        (mode === 'call' && effectiveCall?.hostId === user.uid)));

  const visiblePeers =
    mode === 'live'
      ? media.remotePeers.filter((p) => p.role === 'host' || p.role === 'participant')
      : media.remotePeers;
  const liveListeners =
    mode === 'live'
      ? media.remotePeers.filter((p) => p.role !== 'host' && p.role !== 'participant')
      : [];

  return (
    <div className="space-y-4">
      {/* Top Room Status & Leave/End Bar */}
      <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-bold ${
                mode === 'live'
                  ? 'bg-red-500/20 border border-red-400/40 text-red-300'
                  : 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
              }`}
            >
              {mode === 'live' ? (
                <Radio className="w-3 h-3 animate-pulse" />
              ) : isAudioMeeting ? (
                <Headphones className="w-3 h-3" />
              ) : (
                <Video className="w-3 h-3" />
              )}
              <span>
                {mode === 'live'
                  ? 'LIVE TEACHING'
                  : isAudioMeeting
                    ? 'AUDIO FELLOWSHIP'
                    : 'GROUP CALL'}
              </span>
            </span>
            <span
              className={`text-[11px] font-medium ${
                media.wsConnected ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {media.wsConnected
                ? 'Live signaling connected'
                : media.wsReconnecting
                  ? 'Reconnecting...'
                  : 'Connecting...'}
            </span>
          </div>
          <h3 className="font-display font-bold text-sm sm:text-base text-[#F4F6FB] truncate mt-1">
            {mode === 'live' ? effectiveLive?.title : effectiveCall?.name}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSpeakerMuted((prev) => !prev)}
            className="min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-semibold text-[#C7D4EA] inline-flex items-center gap-1.5 cursor-pointer"
          >
            {speakerMuted ? <VolumeX className="w-4 h-4 text-amber-300" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
            <span>{speakerMuted ? 'Audio Off' : 'Speaker On'}</span>
          </button>

          <button
            type="button"
            onClick={() => void media.retryConnections()}
            className="min-h-[40px] px-3 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#3B82F6] text-xs font-semibold text-[#C7D4EA] inline-flex items-center gap-1.5 cursor-pointer"
            title="Refresh peer WebRTC connection"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reconnect</span>
          </button>

          <button
            type="button"
            onClick={mode === 'live' ? handleLeaveLive : handleLeaveCall}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-amber-400 text-xs font-semibold text-[#F4F6FB] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <PhoneOff className="w-3.5 h-3.5 text-amber-300" />
            <span>Leave</span>
          </button>

          {canEndSession && (
            <button
              type="button"
              onClick={mode === 'live' ? handleEndLive : handleEndCall}
              className="min-h-[40px] px-3.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <StopCircle className="w-3.5 h-3.5" />
              <span>End for All</span>
            </button>
          )}
        </div>
      </div>

      {/* Sermon Notes Banner (Live Mode) */}
      {mode === 'live' && effectiveLive?.sermonNotes && (
        <div className="bg-[#0D1829] border border-[#F5C542]/30 rounded-2xl p-3.5 space-y-1">
          <div className="text-[11px] font-bold text-[#F5C542] inline-flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5" />
            <span>Sermon Notes &amp; Scripture Outline</span>
          </div>
          <p className="text-xs text-[#E2E8F5] whitespace-pre-wrap leading-relaxed">
            {effectiveLive.sermonNotes}
          </p>
        </div>
      )}

      {(media.mediaError || media.authError) && (
        <div className="bg-amber-500/15 border border-amber-400/40 rounded-xl px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{media.authError || media.mediaError}</span>
        </div>
      )}

      {/* Main Stage Grid + Reaction Burst Overlay */}
      <div className="relative bg-[#0B1220] border border-[#1C2942] rounded-2xl p-3 sm:p-4 space-y-3 overflow-hidden">
        {/* Floating Reactions */}
        {media.reactionBursts.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-14 top-4 z-20 overflow-hidden">
            {media.reactionBursts.map((b) => (
              <div
                key={b.id}
                style={{ left: `${b.leftPct}%` }}
                className="absolute bottom-2 animate-bounce flex flex-col items-center"
              >
                <span className="text-2xl drop-shadow">{b.emoji}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/70 text-white whitespace-nowrap">
                  {b.senderName}
                </span>
              </div>
            ))}
          </div>
        )}

        <div
          className={`grid gap-3 ${
            visiblePeers.length === 0
              ? 'grid-cols-1 max-w-2xl mx-auto'
              : visiblePeers.length === 1
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
          }`}
        >
          {canPublishMedia && (
            <MediaStreamTile
              label={`${user?.displayName || 'You'} (You)`}
              subLabel={mode === 'live' ? (isLiveHost ? 'Teacher' : 'Guest Speaker') : 'In Meeting'}
              stream={media.localStream}
              camOn={media.camOn}
              micOn={media.micOn}
              isLocal
              audioOnlyMode={isAudioMeeting}
              roleBadge={mode === 'live' && isLiveHost ? 'Host' : undefined}
            />
          )}

          {visiblePeers.map((peer) => (
            <MediaStreamTile
              key={peer.peerId}
              label={peer.displayName}
              subLabel={peer.connectionState || 'Connected'}
              stream={peer.stream}
              camOn={peer.camOn}
              micOn={peer.micOn}
              audioOnlyMode={isAudioMeeting}
              speakerMuted={speakerMuted}
              roleBadge={peer.role === 'host' ? 'Host' : peer.role === 'participant' ? 'Speaker' : undefined}
              canModerate={isStaff}
              onMutePeer={() => handleMutePeer(peer)}
              onStepDownPeer={
                mode === 'live' && peer.role === 'participant'
                  ? () => {
                      media.stepDownWsStage(peer.userId);
                      if (effectiveLive) {
                        void moveLiveParticipantToSpectators(effectiveLive.id, peer.userId, false, true);
                      }
                    }
                  : undefined
              }
              onKickPeer={() => void handleKickPeer(peer)}
            />
          ))}
        </div>

        {/* If viewer in Live Teaching */}
        {!canPublishMedia && visiblePeers.length === 0 && (
          <div className="py-6 text-center text-xs text-[#93A6C4]">
            Waiting for the teacher&apos;s broadcast feed...
          </div>
        )}

        {/* Controls Bar */}
        <div className="pt-2 border-t border-[#1C2942] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {canPublishMedia ? (
              <>
                <button
                  type="button"
                  onClick={media.toggleMic}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                    media.micOn
                      ? 'bg-[#131C30] border-[#1C2942] text-[#F4F6FB] hover:border-[#3B82F6]'
                      : 'bg-red-500/20 border-red-400/50 text-red-200'
                  }`}
                >
                  {media.micOn ? <Mic className="w-4 h-4 text-emerald-400" /> : <MicOff className="w-4 h-4" />}
                  <span>{media.micOn ? 'Mute Mic' : 'Unmute Mic'}</span>
                </button>

                {!isAudioMeeting && (
                  <button
                    type="button"
                    onClick={media.toggleCam}
                    className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                      media.camOn
                        ? 'bg-[#131C30] border-[#1C2942] text-[#F4F6FB] hover:border-[#3B82F6]'
                        : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    }`}
                  >
                    {media.camOn ? <Video className="w-4 h-4 text-[#00D2FF]" /> : <VideoOff className="w-4 h-4" />}
                    <span>{media.camOn ? 'Camera On' : 'Camera Off'}</span>
                  </button>
                )}

                {!isAudioMeeting && (
                  <button
                    type="button"
                    onClick={() => void media.toggleScreenShare()}
                    className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                      media.isScreenSharing
                        ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                        : 'bg-[#131C30] border-[#1C2942] text-[#C7D4EA] hover:border-[#3B82F6]'
                    }`}
                  >
                    <MonitorUp className="w-4 h-4" />
                    <span>{media.isScreenSharing ? 'Stop Share' : 'Share Screen'}</span>
                  </button>
                )}

                {mode === 'live' && !isLiveHost && effectiveLive && user && (
                  <button
                    type="button"
                    onClick={() => {
                      media.stepDownWsStage();
                      media.stopLocalMedia();
                      void moveLiveParticipantToSpectators(effectiveLive.id, user.uid, true, true);
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] text-xs font-semibold text-[#C7D4EA] cursor-pointer"
                  >
                    Return to Viewer
                  </button>
                )}
              </>
            ) : mode === 'live' && effectiveLive && user ? (
              media.wsMyStageStatus === 'requested' ? (
                <button
                  type="button"
                  onClick={media.cancelStageRequest}
                  className="min-h-[44px] px-4 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Hand className="w-4 h-4" />
                  <span>Cancel Request to Participate</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    media.sendStageRequest();
                    void requestToParticipateLive(
                      effectiveLive.id,
                      user,
                      effectiveLive.hostId,
                      effectiveLive.title
                    );
                    onNotify('Request sent to the Homecell teacher.');
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Hand className="w-4 h-4" />
                  <span>Ask Question / Request Stage</span>
                </button>
              )
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {LIVE_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => media.sendBurstEmoji(emoji)}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[#131C30] border border-[#1C2942] hover:border-[#F5C542] text-base flex items-center justify-center cursor-pointer"
                title={`Send ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Host/Moderator Stage Requests & Viewer Moderation (Live Mode) */}
      {mode === 'live' && isStaff && effectiveLive && (media.wsStageRequests.length > 0 || liveListeners.length > 0) && (
        <div className="bg-[#0D1829] border border-[#1E3252] rounded-2xl p-4 space-y-3">
          <div className="text-xs font-bold text-[#F5C542] inline-flex items-center gap-1.5">
            <Users className="w-4 h-4" />
            <span>Broadcast Participation &amp; Listener Controls</span>
          </div>

          {media.wsStageRequests.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-[#93A6C4]">
                Requests to Speak / Ask Question ({media.wsStageRequests.length})
              </div>
              {media.wsStageRequests.map((req) => (
                <div
                  key={req.userId}
                  className="p-2.5 rounded-xl bg-[#131C30] border border-[#1C2942] flex items-center justify-between gap-2"
                >
                  <span className="text-xs font-semibold text-[#F4F6FB] truncate">
                    {req.displayName}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        media.approveWsStageRequest(req.userId);
                        if (user) {
                          void approveLiveParticipant(
                            effectiveLive.id,
                            req.userId,
                            user,
                            effectiveLive.title
                          );
                        }
                      }}
                      className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Invite On Stage</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => media.declineWsStageRequest(req.userId)}
                      className="min-h-[34px] px-2.5 rounded-lg bg-[#0B1220] border border-[#1C2942] text-xs text-[#93A6C4] hover:text-white cursor-pointer"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {liveListeners.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[#93A6C4]">
                Listeners Watching ({liveListeners.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {liveListeners.map((listener) => (
                  <div
                    key={listener.peerId}
                    className="px-2.5 py-1.5 rounded-xl bg-[#131C30] border border-[#1C2942] inline-flex items-center gap-2 text-xs text-[#E2E8F5]"
                  >
                    <span>{listener.displayName}</span>
                    <button
                      type="button"
                      onClick={() => media.approveWsStageRequest(listener.userId)}
                      className="text-[11px] text-[#3B82F6] font-semibold hover:underline cursor-pointer"
                    >
                      Invite
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleKickPeer(listener)}
                      className="text-[11px] text-red-400 hover:text-red-300 cursor-pointer"
                      title="Remove disruptive viewer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Live Teaching Comments / Q&A OR In-Meeting Scripture & Discussion Chat */}
      <div className="bg-[#0B1220] border border-[#1C2942] rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#F4F6FB]">
            <MessageCircle className="w-4 h-4 text-[#00D2FF]" />
            <span>
              {mode === 'live'
                ? `Live Teaching Questions & Comments (${mergedChat.length})`
                : `Meeting Bible Discussion (${mergedChat.length})`}
            </span>
          </div>
          {isStaff && mergedChat.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (mode === 'live' && effectiveLive) {
                  void clearLiveSessionMessages(effectiveLive.id, user?.uid || '', true);
                  media.clearLocalWsRoomMessages(effectiveLive.id);
                } else if (mode === 'call' && effectiveCall) {
                  void clearVideoRoomMessages(effectiveCall.id, user?.uid || '', true);
                  media.clearLocalWsRoomMessages(effectiveCall.id);
                }
              }}
              className="text-[11px] text-[#93A6C4] hover:text-red-300 cursor-pointer"
            >
              Clear Chat
            </button>
          )}
        </div>

        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
          {mergedChat.length === 0 ? (
            <p className="text-xs text-[#64789C] py-2">
              {mode === 'live'
                ? 'Ask a Scripture question or encourage the speaker below.'
                : 'Share a verse reference or reflection with everyone in this meeting.'}
            </p>
          ) : (
            mergedChat.map((m) => {
              const canDel = Boolean(user && (m.senderId === user.uid || isStaff));
              return (
                <div
                  key={m.id}
                  className="bg-[#131C30] border border-[#1C2942] rounded-xl px-3 py-2 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="font-bold text-[#F4F6FB]">{m.senderName}</span>
                      {m.senderRole === 'host' && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F5C542]/15 text-[#F5C542] text-[10px] font-semibold">
                          Host
                        </span>
                      )}
                      <span className="text-[#64789C]">{formatRelativeTime(m.createdAtMs)}</span>
                    </div>
                    <p className="text-xs text-[#D7E2F3] mt-0.5 break-words">{m.text}</p>
                  </div>
                  {canDel && (
                    <button
                      type="button"
                      onClick={() => {
                        media.removeLocalWsRoomMessage(m.id);
                        if (mode === 'live' && effectiveLive) {
                          void deleteLiveSessionMessage(effectiveLive.id, m.id);
                        } else if (mode === 'call' && effectiveCall) {
                          void deleteVideoRoomMessage(effectiveCall.id, m.id);
                        }
                      }}
                      className="text-[#64789C] hover:text-red-300 p-1 cursor-pointer shrink-0"
                      aria-label="Delete message"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        <form onSubmit={handleSendChat} className="flex gap-2">
          <input
            type="text"
            value={chatDraft}
            onChange={(e) => setChatDraft(e.target.value)}
            maxLength={400}
            placeholder={
              mode === 'live'
                ? 'Type a Bible question or comment...'
                : 'Share a verse or discussion note in the call...'
            }
            className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#131C30] border border-[#1C2942] focus:border-[#3B82F6] text-xs sm:text-sm text-[#F4F6FB] placeholder:text-[#64789C] outline-none"
          />
          <button
            type="submit"
            disabled={!chatDraft.trim()}
            className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
